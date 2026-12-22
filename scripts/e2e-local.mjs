// End-to-end check against a local Supabase (`npx supabase start`) and
// `npm run dev`. Signs in through the real email link, creates a job,
// adds a teammate, uploads a file and checks what each role can see.
//
//   SUPABASE_SECRET_KEY=... node scripts/e2e-local.mjs
//
// Screenshots land in ./e2e-screens.

import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { fakeBudgetPdf } from "./fake-budget.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const MAIL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!SECRET) throw new Error("Set SUPABASE_SECRET_KEY (from `npx supabase status`).");

const run = Date.now().toString(36);
// Account's format, unique per run, typed lower-case to check it's normalised.
const jobNumber = `KSKBPE26-${String(Date.now() % 100000).padStart(5, "0")}`;
const who = (name) => `${name}.${run}@innocean.eu`;
const users = {
  producer: who("producer"),
  account: who("account"),
  outsider: who("outsider"),
};
const fullNames = { producer: "Pia Producer", account: "Anna Account", outsider: "Olli Outside" };

mkdirSync("e2e-screens", { recursive: true });
const admin = createClient(API, SECRET, { auth: { persistSession: false } });
let passed = 0;
const ok = (label) => { passed++; console.log(`ok - ${label}`); };

// People sign in once before they can be added to a job.
for (const [key, email] of Object.entries(users)) {
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: fullNames[key] } });
  assert.ifError(error);
}
ok("allowed addresses can be created");

{
  const { error } = await admin.auth.admin.createUser({ email: `x.${run}@gmail.com`, email_confirm: true });
  assert.ok(error, "a gmail address should be refused");
  ok("other domains are refused at sign-up");
}

async function latestLink(email) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const body = await res.json();
    const msg = body.messages?.[0];
    if (msg) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json();
      const link = (full.HTML || full.Text).match(/https?:\/\/[^"'\s<>]+verify[^"'\s<>]+/)?.[0];
      if (link) return link.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No sign-in email for ${email}`);
}

const browser = await chromium.launch();

async function signIn(email, next = "") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${APP}/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.fill('input[name="email"]', email);
  await page.click("text=Email me a sign-in link");
  await page.waitForSelector("text=a sign-in link is on its way");
  await page.goto(await latestLink(email));
  await page.waitForURL((u) => !u.pathname.startsWith("/auth") && !u.pathname.startsWith("/login"), { timeout: 15000 });
  return { context, page };
}

// Grow the window to the page's height so sticky bars stay in place.
async function shot(page, name) {
  const size = page.viewportSize();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(height, 4000)) });
  await page.screenshot({ path: `e2e-screens/${name}.png` });
  await page.setViewportSize(size);
}

// Signed-out visitors go to login.
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${APP}/jobs`);
  assert.match(page.url(), /\/login\?next=%2Fjobs/);
  await shot(page, "01-login");
  ok("signed-out visitors land on the login page");

  // Unknown addresses get the same answer and no email.
  await page.fill('input[name="email"]', `nobody.${run}@gmail.com`);
  await page.click("text=Email me a sign-in link");
  await page.waitForSelector("text=a sign-in link is on its way");
  const res = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"nobody.${run}@gmail.com"`)}`)).json();
  assert.equal(res.messages?.length ?? 0, 0);
  ok("unknown addresses get no link and no hint");
  await ctx.close();
}

// Producer: sign in, create a job, add a teammate, upload, edit.
const producer = await signIn(users.producer);
const p = producer.page;
assert.match(p.url(), /\/jobs$/);
await p.waitForSelector("text=No jobs yet");
ok("producer signs in by email link");

await p.click("text=New job");
await p.fill('input[name="title"]', "TUCSON launch film");
await p.fill('input[name="job_number"]', jobNumber.toLowerCase());
await p.fill('input[name="client"]', "Hyundai Motor Europe");
await p.fill('input[name="campaign"]', "TUCSON");
await p.fill('input[name="budget_target_net"]', "250.000");
await shot(p, "02-new-job");
await p.click("text=Create job");
await p.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
const jobUrl = p.url();
await p.waitForSelector("text=€250,000");
await p.waitForSelector(`text=${jobNumber}`);
ok("producer creates a job (German-style budget read as 250,000)");
{
  // The same Account number can't open a second job; a wrong format is caught.
  await p.goto(`${APP}/jobs/new`);
  await p.fill('input[name="job_number"]', jobNumber);
  await p.fill('input[name="title"]', "Duplicate");
  await p.click("text=Create job");
  await p.waitForSelector("text=already a job with that number");
  assert.equal(await p.inputValue('input[name="title"]'), "Duplicate", "typed values survive an error");
  await p.fill('input[name="job_number"]', "KSKBPE-501");
  await p.click("text=Create job");
  await p.waitForSelector("text=like KSKBPE26-501");
  await p.goto(jobUrl);
  ok("job numbers are unique and in Account's format; an error keeps what was typed");
}
await p.waitForSelector(".next-step >> text=Add the team");
ok("a new job points to the next step: add the team");
await p.click('.next-step a:has-text("Add the team")');
await p.waitForURL(/\/team$/);

await p.fill('form:has(input[name="email"]) input[name="email"]', users.account);
await p.selectOption('form:has(input[name="email"]) select[name="role"]', "account");
await p.click('button:has-text("Add")');
await p.waitForSelector(`text=Added ${fullNames.account}`);
ok("producer adds an account person");

{
  // Someone who hasn't signed in yet: saved to the people list and invited.
  const newbie = who("newbie");
  await p.fill('form:has(input[name="email"]) input[name="email"]', newbie);
  await p.fill('form:has(input[name="email"]) input[name="full_name"]', "Nina Newbie");
  await p.selectOption('form:has(input[name="email"]) select[name="role"]', "creative");
  await p.click('button:has-text("Add")');
  await p.waitForSelector("text=They'll see the job the first time they sign in");
  await p.reload();
  await p.waitForSelector('li.person.invited:has-text("Nina Newbie") >> text=Hasn’t signed in yet');
  // First sign-in turns the invite into a team place.
  const { error } = await admin.auth.admin.createUser({ email: newbie, email_confirm: true });
  assert.ifError(error);
  await p.reload();
  await p.waitForSelector('li.person:not(.invited):has-text("Nina Newbie")');
  await p.locator('li.person:has-text("Nina Newbie") button:has-text("Remove")').click();
  await p.waitForSelector('li.person:has-text("Nina Newbie")', { state: "detached" });
  ok("someone who hasn't signed in is saved, invited, and joins on first sign-in");
}

{
  const sel = 'li.person:has-text("Anna Account") select[name="role"]';
  // Wait for the role change itself, not the assistant's background read.
  const posted = (role) => p.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes(role));
  await Promise.all([posted("viewer"), p.selectOption(sel, "viewer")]);
  await p.reload();
  assert.equal(await p.locator(sel).inputValue(), "viewer");
  await Promise.all([posted("account"), p.selectOption(sel, "account")]);
  await p.reload();
  assert.equal(await p.locator(sel).inputValue(), "account");
  ok("changing a role saves straight away");
}

await p.goto(`${jobUrl}/files`);
await p.selectOption('form:has(input[type="file"]) select', "bid");
await p.setInputFiles('input[type="file"]', { name: "Bid Ölberg v1.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% test bid\n") });
await p.click('button:has-text("Upload")');
await p.waitForSelector("text=Uploaded Bid Ölberg v1.pdf");
await p.waitForSelector('a:has-text("Bid Ölberg v1.pdf")');
ok("producer uploads a bid");

const href = await p.getAttribute('a:has-text("Bid Ölberg v1.pdf")', "href");
const dl = await producer.context.request.get(`${APP}${href}`);
assert.equal(dl.status(), 200);
assert.match(await dl.text(), /test bid/);
ok("the uploaded file downloads again through a signed link");

// Primary button: hover swaps in a win and the plane loops.
{
  const cta = p.locator('form:has(input[type="file"]) .cta');
  await p.reload({ waitUntil: "networkidle" });
  await cta.hover();
  await p.waitForTimeout(300);
  assert.equal(await cta.locator(".cta-win").evaluate((e) => getComputedStyle(e).opacity), "1");
  assert.equal(await cta.locator(".cta-win").innerText(), "Send it in");
  assert.equal(await cta.locator(".plane svg").evaluate((e) => getComputedStyle(e).animationName), "plane-fly");
  await p.locator('form:has(input[type="file"])').screenshot({ path: "e2e-screens/08-cta-hover.png" });
  await p.mouse.move(0, 0);
  ok("primary button hover shows a win and the plane loops");
}

await p.goto(jobUrl);
await p.waitForSelector('.gl:has-text("Cost"), .highlight:has-text("Bottom line"), .highlight:has-text("Budget")');
await p.waitForSelector('.avatars [title^="Anna Account"]', { state: "attached" });
await shot(p, "03-overview");
ok("overview shows highlights, the team and latest changes");
assert.equal(await p.locator("details#details").getAttribute("open"), null);
await p.click("details#details > summary");
await p.selectOption('select[name="status"]', "bidding");
await p.click("text=Save changes");
await p.waitForSelector("text=Saved.");
await p.reload();
await p.click("details#activity > summary");
await p.waitForSelector("text=changed status to Triple bid");
await p.waitForSelector("text=uploaded bid");
await p.waitForSelector(`text=as Account`);
await p.click("details#activity > summary");
await p.waitForSelector('.flow-steps li[aria-current="step"] >> text=Triple bid');
await p.click('button[aria-label="Move to Approve"]');
await p.waitForSelector('.flow-steps li[aria-current="step"] >> text=Approve');
await p.click("details#details > summary");
await p.selectOption('select[name="status"]', "bidding");
await p.click("text=Save changes");
await p.waitForSelector("text=Saved.");
await p.reload();
await p.waitForSelector('.flow-steps li[aria-current="step"] >> text=Triple bid');
await shot(p, "03-job-producer");
ok("details and activity are folded; status change, upload and teammate are logged");

if (process.env.AI_FAKE === "1") {
  // A slow background read must never hold up a click.
  let release;
  const held = new Promise((r) => (release = r));
  await p.route("**/check", async (route) => {
    await held;
    await route.continue();
  });
  await admin.from("job_state").delete().eq("job_id", jobUrl.split("/").pop());
  const asked = p.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/check"));
  await p.reload();
  await asked;
  await p.locator(`a[href="${new URL(jobUrl).pathname}/files"]`).first().click();
  await p.waitForURL(`${jobUrl}/files`, { timeout: 15000 });
  const answered = p.waitForResponse((r) => r.url().endsWith("/check"));
  release();
  assert.equal((await answered).status(), 204);
  await p.unroute("**/check");
  await p.goto(jobUrl);
  ok("clicks go through while the assistant is still reading the job");
}
// The producer's read: fixed checks always; the assistant's read when AI is on.
await p.waitForSelector("section.assistant >> text=Worth a look");
await p.waitForSelector("section.assistant .rag");
await p.waitForSelector("section.assistant .check-item");
{
  const first = p.locator("section.assistant .check-item strong").first();
  const title = await first.textContent();
  await p.click(`section.assistant button[aria-label="Not now: ${title}"]`);
  await p.waitForSelector(`section.assistant button[aria-label="Not now: ${title}"]`, { state: "detached" });
}
if (process.env.AI_FAKE === "1") {
  await p.waitForSelector("text=Test read: the job is moving", { timeout: 20000 });
  // The studio: the conversation is on the job's home; the assistant
  // proposes a card, the producer shapes it and taps to confirm.
  assert.equal(await p.locator(".ask-fab").count(), 0);
  assert.equal(await p.locator(".chatbar").count(), 1);
  await p.fill(".chatbar .studio-compose textarea", "PPM is on 10 Feb, 10 to 11");
  await p.keyboard.press("Enter");
  await p.waitForSelector(".studio-ai >> text=Test answer about");
  await p.waitForSelector('.studio-chip:has-text("What is missing?")');
  await p.waitForSelector('.sfact >> text=2 of 3');
  const card = p.locator(".scard").filter({ has: p.locator('input[aria-label="Title"]') }).first();
  await card.locator('input[aria-label="Title"]').fill("PPM with client");
  await card.locator('button:has-text("Add to timings")').click();
  await p.waitForSelector(".scard.is-done");
  await shot(p, "03b-studio");
  {
    const { data } = await admin.from("timings").select("title").eq("job_id", jobUrl.split("/").pop()).eq("title", "PPM with client");
    assert.equal(data?.length, 1);
    await admin.from("timings").delete().eq("job_id", jobUrl.split("/").pop()).eq("title", "PPM with client");
  }
  ok("studio: the assistant proposes a date card; the producer edits it and confirms, and it lands in the timings");
}
await p.click('button[aria-label="Minimise the chat"]');
await p.waitForSelector(".chatbar:not(.is-open)");
await shot(p, "03a-producers-read");
ok("producer's read shows checks, dismisses a point, and honours the noise level");

// ⌘K / Ctrl K quick actions.
{
  await p.goto(`${APP}/jobs`, { waitUntil: "networkidle" });
  await p.keyboard.press("Control+k");
  await p.waitForSelector('[role="dialog"][aria-label="Quick actions"]');
  await p.keyboard.type("tucson laun");
  await shot(p, "07-command-menu");
  await p.keyboard.press("Enter");
  await p.waitForURL(jobUrl);
  await p.click(".search-widget");
  await p.waitForSelector('[role="dialog"]');
  await p.keyboard.type("new job");
  await p.keyboard.press("Enter");
  await p.waitForURL(/\/jobs\/new$/);
  await p.goto(jobUrl);
  ok("Ctrl K and the search widget open quick actions; Enter jumps to a job or action");
}

// Phase 2: briefs with versions.
{
  await p.goto(`${jobUrl}/briefs`);
  const creative = 'section#creative_brief';
  // Upload the brief document: version 1.
  await p.setInputFiles(`${creative} input[type="file"]`, { name: "Creative brief TUCSON.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% creative brief\n") });
  await p.click(`${creative} button[aria-label="Upload brief"]`);
  await p.waitForSelector(`${creative} >> text=Saved as version 1`);
  await p.waitForSelector(`${creative} .file-chip:has-text("Creative brief TUCSON.pdf")`);
  // Add the readable text: version 2, same file.
  await p.click(`${creative} summary:has-text("Type or paste the text instead")`);
  await p.fill(`${creative} textarea[name="body"]`, "# Idea\nHero film, 60s. The TUCSON at dawn on a coastal road.\n- 60s hero\n- 15s cut-down");
  await p.fill(`${creative} input[name="change_note"]`, "Client added a 15s cut-down");
  await p.click(`${creative} button[aria-label="Save as new version"]`);
  await p.waitForSelector(`${creative} >> text=Version 2`);
  await p.reload();
  await p.waitForSelector(`${creative} .brief-doc h3:has-text("Idea")`);
  await p.waitForSelector(`${creative} .brief-doc li:has-text("15s cut-down")`);
  await p.waitForSelector(`${creative} .file-chip:has-text("Creative brief TUCSON.pdf")`);
  await p.waitForSelector(`${creative} >> text=Earlier versions`);
  await p.waitForSelector(`${creative} >> text=Client added a 15s cut-down`);
  await shot(p, "09-briefs");
  await p.goto(jobUrl);
  await p.waitForSelector(".next-step >> text=Write the production brief");
  ok("briefs are uploaded and versioned, with readable text; the next step moves on to the production brief");
  await p.goto(`${jobUrl}/briefs`);
  await p.click('section#production_brief summary:has-text("Start from the INNOCEAN template")');
  const tpl = await p.inputValue('section#production_brief textarea[name="body"]');
  assert.ok(tpl.includes("- Job number: ") && tpl.includes("# 11. Usage rights"), "template has header and numbered notes");
  await p.goto(jobUrl);
  ok("the production brief can start from the INNOCEAN template with the job's header filled in");
}

// Phase 2: bids, comparison, flags, agency costs, bottom line.
let northUrl;
{
  // The form is open while there are no bids, then folds away.
  const openAddBid = async () => {
    await p.waitForSelector("#add-bid > summary");
    if (!(await p.locator('#add-bid input[name="vendor"]').isVisible())) await p.click("#add-bid > summary");
  };
  const addBid = async (vendor, director, ep, file) => {
    await p.goto(`${jobUrl}/bids`);
    await openAddBid();
    await p.fill('input[name="vendor"]', vendor);
    await p.fill('input[name="director"]', director);
    if (ep) await p.fill('input[name="executive_producer"]', ep);
    if (file) await p.setInputFiles('input[name="bid_file"]', file);
    await p.click('button:has-text("Add bid")');
    await p.waitForURL(/\/bids\/[0-9a-f-]{36}\?view=edit$/);
    return p.url();
  };
  const fillLines = async (lines) => {
    for (const [c, v] of Object.entries(lines)) await p.fill(`input[name="line_${c}"]`, v);
    await p.click('button[aria-label="Save bid"]');
    await p.waitForSelector("text=Bid saved.");
  };
  const north = await addBid("North Films", "Ida Nord", "Mia Ek", { name: "North bid.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% bid\n") });
  assert.equal(await p.inputValue('input[name="executive_producer"]'), "Mia Ek");
  assert.equal(await p.locator('select[name="file_id"] option:checked').textContent(), "North bid.pdf");
  await p.fill('input[name="shoot_country"]', "Spain");
  await p.fill('input[name="shoot_days"]', "2");
  await p.fill('input[name="qty_crew"]', "2");
  await p.selectOption('select[name="unit_crew"]', "day");
  await p.selectOption('select[name="unit_music_sound"]', "separate");
  await p.click('summary:has-text("Terms from the bid letter")');
  await p.fill('input[name="offer_valid_until"]', "2027-03-31");
  await p.fill('input[name="payment_terms"]', "50 % on award, 50 % on delivery");
  await fillLines({ crew: "60.000", equipment: "25000", post_production: "30000", production_fee: "14000", contingency: "5000" });
  await p.reload();
  assert.equal(await p.inputValue('input[name="line_crew"]'), "60000");
  ok("a bid's cost lines save and come back (German thousands read right)");
  await p.hover('.cost-line:has(input[name="line_post_production"])');
  await p.click('button[aria-label="Break down Postproduction into lines"]');
  const subs = p.locator('.sub-lines[aria-label="Postproduction lines"]');
  await subs.locator('input[aria-label="Line"]').nth(0).fill("Edit");
  await subs.locator('input[aria-label="How many"]').nth(0).fill("2");
  await subs.locator('input[aria-label="Rate"]').nth(0).fill("10000");
  await subs.locator('button:has-text("Add a line")').click();
  await subs.locator('input[aria-label="Line"]').nth(1).fill("Grade");
  await subs.locator('input[aria-label="Rate"]').nth(1).fill("10000");
  assert.equal(await p.inputValue('input[name="line_post_production"]'), "30000");
  await p.click('button[aria-label="Save bid"]');
  await p.waitForSelector("text=Bid saved.");
  await p.reload();
  assert.equal(await p.locator('.sub-lines[aria-label="Postproduction lines"] input[aria-label="Line"]').count(), 2);
  assert.equal(await p.inputValue('input[name="line_post_production"]'), "30000");
  ok("a cost section breaks down into detail lines that add up to its total");
  assert.equal(await p.inputValue('input[name="shoot_country"]'), "Spain");
  assert.equal(await p.inputValue('input[name="qty_crew"]'), "2");
  assert.equal(await p.inputValue('select[name="unit_crew"]'), "day");
  assert.equal(await p.inputValue('select[name="unit_music_sound"]'), "separate");
  assert.equal(await p.inputValue('input[name="offer_valid_until"]'), "2027-03-31");
  ok("a bid records its shoot country, shoot days and how each line is counted, a line quoted separately, and the bid letter's terms");

  await addBid("Polar Pictures", "Lars Pol");
  await fillLines({ crew: "90000", equipment: "26000", production_fee: "30000" });
  await shot(p, "10-bid-detail");

  await p.goto(`${jobUrl}/bids`);
  await p.waitForSelector(".bid-card >> text=EP Mia Ek");
  await p.waitForSelector(".bs-table");
  // What to check sits on each bid, folded.
  for (const s of await p.locator(".bid-check > summary").all()) await s.click();
  await p.waitForSelector("text=Salaries: 50 % above the other bids");
  await p.waitForSelector("text=Postproduction: nothing listed");
  await p.waitForSelector("text=Profit and markup is 26 % of direct costs.");
  // The bottom line is a small bidding sheet: quick-add a line, type, it saves as you go.
  await p.click('#agency-sheet button.chip:has-text("Travel to the shoot")');
  const travel = p.locator("#agency-sheet tr.sheet-row").last();
  assert.equal(await travel.locator('input[name="label"]').inputValue(), "Travel to the shoot");
  await travel.locator('input[name="label"]').fill("Agency producer travel");
  await travel.locator('input[name="rate"]').fill("3000");
  await travel.locator('input[name="rate"]').press("Tab");
  await p.locator("#bottom-line h2, h1").first().click();
  await p.waitForSelector('#agency-sheet tr.sheet-row.saved input[value="Agency producer travel"]');
  // Edit in place: the total follows as you type, and saves when you leave the row.
  await travel.locator('input[name="rate"]').fill("4.000");
  await p.waitForSelector("#bottom-line >> text=€138,000");
  await p.locator("h1").first().click();
  await p.waitForSelector('#agency-sheet tr.sheet-row.saved input[value="Agency producer travel"]');
  // Days x rate, then removed again.
  await p.click('#agency-sheet button.chip:has-text("Agency producer")');
  const days = p.locator("#agency-sheet tr.sheet-row").last();
  await days.locator('input[name="quantity"]').fill("2");
  await days.locator('input[name="rate"]').fill("850");
  await p.waitForSelector("#agency-sheet >> text=€1,700");
  await p.locator("h1").first().click();
  await p.waitForSelector('#agency-sheet tr.sheet-row.saved input[value="Agency producer"]');
  await days.locator('button[aria-label="Remove Agency producer"]').click();
  await p.waitForSelector('#agency-sheet input[value="Agency producer"]', { state: "detached" });
  await p.reload();
  assert.equal(await p.locator('#agency-sheet tr.sheet-row input[name="rate"]').first().inputValue(), "4000");
  assert.equal(await p.locator('#agency-sheet input[value="Agency producer"]').count(), 0);
  await p.waitForSelector("#bottom-line >> text=North Films (lowest bid so far)");
  // 134,000 + 4,000 = 138,000 against 250,000
  await p.waitForSelector("#bottom-line >> text=€138,000");
  await p.waitForSelector("#bottom-line >> text=€112,000 under");
  // What-if: count the other bid instead.
  await p.click('#bottom-line .segmented label:has-text("Polar Pictures")');
  await p.waitForSelector("#bottom-line >> text=A what-if");
  await p.waitForSelector("#bottom-line >> text=€150,000");
  ok("comparison flags lines to question; the bottom-line sheet adds lines, works out days x rate, saves as you go");

  await p.goto(north);
  await p.selectOption('select[name="status"]', "awarded");
  await p.click('button[aria-label="Save bid"]');
  await p.waitForSelector("text=Bid saved.");
  await p.goto(`${jobUrl}/bids`);
  await p.waitForSelector("#bottom-line >> text=North Films (awarded)");
  // NDA first: a production company's NDA is marked signed on its bid.
  const ndaRow = p.locator('.bid-list > li:has(a:text-is("North Films"))');
  await ndaRow.locator('button.nda-chip:has-text("NDA needed")').click();
  await ndaRow.locator('button.nda-chip:has-text("NDA ✓")').waitFor();
  ok("a production company's NDA is marked signed on its bid");
  await p.click('.bid-list > li a:text-is("Polar Pictures")');
  await p.waitForSelector("section#nda >> text=Not sent yet");
  await p.fill('section#nda textarea[name="nda_address"]', "Hafenstrasse 1, 20359 Hamburg, Germany");
  await p.fill('section#nda input[name="nda_signatory"]', "Lea Polar");
  await p.fill('section#nda input[name="nda_signatory_title"]', "Managing Director");
  await p.click('section#nda button:has-text("Mark as sent")');
  await p.waitForSelector("section#nda >> text=waiting for the signature");
  assert.equal(await p.inputValue('section#nda input[name="nda_signatory"]'), "Lea Polar");
  await p.goto(`${jobUrl}/bids`);
  ok("a bid's NDA keeps the vendor's four details and is marked as sent");

  // Vendors: told to the chat, confirmed on a card, shown by kind of content.
  await p.goto(`${jobUrl}/vendors`);
  await p.waitForSelector("h1 >> text=Vendors");
  await p.waitForSelector("text=No vendors yet");
  await p.fill(".chatbar textarea", "Invite Polar Pictures for the stills, photographer Ines Licht, ines@polar.example");
  await p.keyboard.press("Enter");
  await p.waitForSelector(".chatbar .scard >> text=Vendor");
  await p.click('.chatbar button:has-text("Save vendor")');
  await p.waitForSelector(".chatbar .scard.is-done");
  await p.click('.chatbar button[aria-label="Minimise the chat"]');
  await p.reload();
  await p.waitForSelector("section#vendors-photo >> text=Polar Pictures");
  await p.waitForSelector("section#vendors-photo >> text=Ines Licht");
  await p.waitForSelector("section#vendors-photo >> text=Invited to pitch");
  await p.waitForSelector("section#vendors-photo a[href='mailto:ines@polar.example']");
  // And by hand: a film company with its director, accepted.
  await p.click('summary:has-text("Add a vendor yourself")');
  const add = p.locator("#add-vendor");
  await add.locator('input[name="company"]').fill("North Films");
  await add.locator('select[name="status"]').selectOption("accepted");
  await add.locator('button:has-text("Add a director")').click();
  await add.locator('input[aria-label="Lead name"]').fill("Ida Nord");
  await add.locator('select[aria-label="Lead status"]').selectOption("accepted");
  await add.locator('button[aria-label="Add vendor"]').click();
  await p.waitForSelector("section#vendors-film >> text=Ida Nord");
  await p.waitForSelector("section#vendors-film .lead-accepted >> text=Ida Nord");
  await shot(p, "11b-vendors");
  ok("vendors: told to the chat or added by hand, with contacts and creative leads by kind of content");
  await p.goto(`${jobUrl}/bids`);
  await shot(p, "11-bids");
  ok("awarding a bid makes it the bottom line");

  // A follow-up bid adds to the awarded one instead of competing with it.
  await p.goto(`${jobUrl}/bids`);
  await openAddBid();
  await p.fill('input[name="vendor"]', "North Films");
  await p.selectOption('#bids select[name="kind"]', "follow_up");
  await p.selectOption('#bids select[name="follows_bid_id"]', { label: "North Films" });
  await p.click('button:has-text("Add bid")');
  await p.waitForURL(/\/bids\/[0-9a-f-]{36}\?view=edit$/);
  await fillLines({ talent: "8000" });
  await p.goto(`${jobUrl}/bids`);
  await p.waitForSelector(".bid-row.follow-up >> text=Follow-up from North Films");
  assert.equal(await p.locator(".bs-table thead th").count(), 3);
  await p.waitForSelector("#bottom-line >> text=incl. €8,000 in follow-ups");
  await p.waitForSelector("#bottom-line >> text=€146,000");
  ok("a follow-up bid adds to the awarded bid and stays out of the comparison");
  northUrl = north;
  await p.goto(jobUrl);
}

// Phase 3: treatments and the client view.
{
  // One step: upload the file inside the Add form.
  await p.goto(`${jobUrl}/treatments`);
  await p.fill('#add input[name="vendor"]', "North Films");
  await p.selectOption('#add select[name="bid_id"]', { label: "North Films" });
  await p.setInputFiles('#add input[type="file"]', { name: "North treatment.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% treatment\n") });
  await p.click('button:has-text("Add treatment")');
  await p.waitForSelector(".treatment-row >> text=North Films");
  await p.waitForSelector(".treatment-row >> text=To summarise");
  // The list stays a list: the breakdown opens on a click.
  await p.click(".treatment-row >> text=North Films");
  await p.waitForSelector("h1 >> text=North Films");
  await p.waitForSelector(".file-chip >> text=North treatment.pdf");
  // No API key locally: the manual route is offered instead of AI.
  if (process.env.AI_FAKE !== "1") {
    await p.waitForSelector("text=Write a short, neutral one below");
    assert.equal(await p.locator('button:has-text("Summarise with AI")').count(), 0);
  }
  await p.click('summary:has-text("Write the summary")');
  await p.fill('input[name="logline"]', "A family drives to the coast at dawn, told in one take.");
  await p.fill('textarea[name="approach"]', "Handheld, natural light, real family cast.");
  await p.click('button[aria-label="Save summary"]');
  await p.waitForSelector("text=Summary saved.");
  await p.reload();
  await p.waitForSelector(".logline >> text=A family drives to the coast at dawn");
  await p.waitForSelector("text=Written by the team");
  await shot(p, "12-treatments");
  ok("a treatment is added and summarised by hand when AI is off");

  await p.goto(`${jobUrl}/client`);
  await p.waitForSelector(".option >> text=North Films");
  await p.waitForSelector(".option >> text=A family drives to the coast at dawn");
  await p.waitForSelector(".option >> text=Recommended by production");
  await p.waitForSelector(".option >> text=€146,000");
  assert.equal(await p.locator("text=What to check").count(), 0);
  await p.waitForSelector(".bid-sheet >> text=Sum Additional Costs");
  await p.waitForSelector(".bid-sheet tr >> text=Agency producer travel");
  await p.waitForSelector(".bid-sheet >> text=18. Total Production Costs");
  await p.waitForSelector(".bid-sheet >> text=Approved:");
  await shot(p, "13-client-view");
  ok("client view shows each option's idea and cost as a triple bid sheet, without internal notes");
  await p.goto(jobUrl);
}

// A bid online: the vendor's budget PDF is read into its lines, shown as the
// triple bid sheet, and stays one tap away as the original.
{
  const jobId = new URL(jobUrl).pathname.split("/")[2];
  const { data: maker } = await admin.from("jobs").select("created_by").eq("id", jobId).single();
  const { data: sj, error } = await admin.from("jobs").insert({ job_number: jobNumber.replace(/^KSKBPE/, "SHEET"), title: "Sheet film", currency: "EUR", created_by: maker.created_by }).select("id").single();
  assert.ifError(error);
  await admin.from("job_members").upsert({ job_id: sj.id, user_id: maker.created_by, role: "producer" }, { onConflict: "job_id,user_id" });
  // An older bid, with Studio and Stock still under Location and Sundries.
  const { data: old, error: oe } = await admin.from("bids").insert({ job_id: sj.id, vendor: "Older Films", shoot_city: "Lisbon", shoot_days: 4, status: "received", currency: "EUR" }).select("id").single();
  assert.ifError(oe);
  await admin.from("bid_lines").insert([
    { bid_id: old.id, job_id: sj.id, category: "crew", amount_net: 90000, detail: [{ label: "Director", qty: 1, rate: 60000 }, { label: "Camera crew", qty: 1, rate: 30000 }] },
    { bid_id: old.id, job_id: sj.id, category: "studio_location", amount_net: 9000, detail: [{ label: "Studio: Studio", qty: 1, rate: 4000 }, { label: "Location: Location", qty: 1, rate: 5000 }] },
    { bid_id: old.id, job_id: sj.id, category: "other", amount_net: 3000, detail: [{ label: "Stock, processing, drives", qty: 1, rate: 1000 }, { label: "Sundries", qty: 1, rate: 2000 }] },
  ]);
  const { pdf, total } = await fakeBudgetPdf(browser, { company: "Budget Films", title: "Sheet film" });
  const totalText = `€${total.toLocaleString("en-GB")}`;

  await p.goto(`${APP}/jobs/${sj.id}/bids`);
  await p.click("#add-bid > summary");
  await p.fill('input[name="vendor"]', "Budget Films");
  await p.setInputFiles('input[name="bid_file"]', { name: "Budget Films V1.pdf", mimeType: "application/pdf", buffer: pdf });
  await p.click('button:has-text("Add bid")');
  await p.waitForURL(/\?view=edit$/);
  await p.click("text=Read the lines from the PDF");
  await p.waitForSelector(`.read-budget >> text=${totalText}`);
  await p.click("text=Use these lines");
  await p.waitForSelector("text=The budget's lines are in.");
  await p.click('.bid-views a:text-is("Bid")');
  await p.waitForSelector(`#sheet .wi-tile >> text=${totalText}`);
  await p.click('.bs-toggle:has-text("d) Camera Crew")');
  await p.waitForSelector(".bs-lines li:has-text('Focus Puller') >> text=5 × €560");
  await shot(p, "21-bid-online");
  await p.click('.bid-views a:has-text("Vendor")');
  await p.waitForSelector(".pdf-page canvas");
  await p.waitForSelector("text=14 pages");
  await shot(p, "21b-vendor-pdf");
  ok("a vendor's budget PDF is read into the bid line by line, and opens online");

  await p.click(".bid-views .bid-compare");
  await p.waitForURL(/\/bids#compare$/);
  const cells = async (label) => (await p.locator(`.bs-table tr:has(> th:has-text("${label}"))`).first().locator("td.bs-s").allTextContents()).map((t) => t.replace(/k?$/, ""));
  const numbered = (await p.locator(".bs-costs > tr > th").allTextContents()).map((t) => Number(/^\s*(\d+)\. /.exec(t)?.[1])).filter(Boolean);
  assert.deepEqual(numbered, Array.from({ length: 18 }, (_, i) => i + 1));
  assert.match((await cells("6. Studio Costs"))[0], /4,000/);
  assert.match((await cells("8. Hard Drives"))[0], /1,000/);
  assert.match((await cells("12. Sundries"))[0], /2,000/);
  await p.click('.bs-toggle:has-text("a) Director")');
  await p.waitForSelector(".bs-lines >> text=4 × €18,000");
  await p.click('.bs-tools button:text-is("18 rows")');
  assert.equal(await p.locator(".bs-row").count(), 0);
  await p.click('.bs-tools button:text-is("Every line")');
  await shot(p, "21c-side-by-side");
  ok("bids stand side by side in the 18 rows of the triple bid sheet, down to every line");

  // Reading the sheet: percentages, comparisons, filters and outliers.
  await p.click('.bs-tools button:text-is("18 rows")');
  const totalRow = p.locator('.bs-table tr:has(> th:has-text("18. Total Production Costs"))');
  await p.click('.bs-analyse button:has-text("of total")');
  assert.match(await totalRow.locator("td.bs-a").first().innerText(), /100 %/);
  await p.selectOption(".bs-against select", "average");
  await p.waitForSelector('.bs-table thead th.bs-base:has-text("Average")');
  assert.match(await totalRow.locator("td.bs-a").first().innerText(), /[+−=]/);
  await p.click('.bs-analyse button:has-text("Outliers")');
  await p.click('.bs-found button:has-text("10 %+")');
  await p.waitForSelector(".bs-found li");
  await p.click('.bs-found button:has-text("Only these rows")');
  await p.waitForSelector('.bs-table th:has-text("Sum of these rows")');
  await p.click('.bs-analyse button:has-text("Outliers")');
  await p.click('.bs-analyse button:has-text("Filter")');
  await p.click('.bs-filter button:has-text("3. Salaries")');
  assert.equal(await p.locator(".bs-costs > tr.bs-section").count(), 1);
  await p.click('.bs-filter button:has-text("Clear filters")');
  assert.equal(await p.locator('.bs-table th:has-text("Sum of these rows")').count(), 0);
  ok("the sheet shows shares and differences, filters by category and lists the outliers");
}

// What if: a page to play on. It moves bids between cities and dates in the
// plan, and leaves the job exactly as it was.
{
  const jobId = new URL(jobUrl).pathname.split("/")[2];
  const { data: maker } = await admin.from("jobs").select("created_by").eq("id", jobId).single();
  const { data: wj, error: wjError } = await admin.from("jobs").insert({ job_number: jobNumber.replace(/^KSKBPE/, "WHATIF"), title: "What if film", currency: "EUR", created_by: maker.created_by }).select("id").single();
  assert.ifError(wjError);
  await admin.from("job_members").upsert({ job_id: wj.id, user_id: maker.created_by, role: "producer" }, { onConflict: "job_id,user_id" });
  const crew = (director, gaffer, days) => [{ label: "Director", qty: 1, rate: director }, { label: "Gaffer", qty: days, rate: gaffer }];
  const wiBids = [
    ["Bright Films", "Barcelona", 50000, 600, 20000],
    ["Salt Pictures", "Lisbon", 40000, 500, 28000],
    ["Halden", "Ljubljana", 80000, 400, 16000],
  ];
  for (const [vendor, shoot_city, director, gaffer, travel] of wiBids) {
    const { data: b, error } = await admin.from("bids").insert({ job_id: wj.id, vendor, shoot_city, shoot_days: 4, status: "received", currency: "EUR" }).select("id").single();
    assert.ifError(error);
    const detail = crew(director, gaffer, 4);
    const { error: le } = await admin.from("bid_lines").insert([
      { bid_id: b.id, job_id: wj.id, category: "crew", amount_net: director + gaffer * 4, detail },
      { bid_id: b.id, job_id: wj.id, category: "travel", amount_net: travel, detail: [{ label: "Crew", qty: 1, rate: travel }] },
    ]);
    assert.ifError(le);
  }
  const day = (d, t = "10:00") => `${d}T${t}:00+01:00`;
  await admin.from("timings").insert([
    { job_id: wj.id, kind: "meeting", title: "PPM", starts_at: day("2027-01-29"), all_day: false },
    { job_id: wj.id, kind: "shoot", title: "Shoot", starts_at: day("2027-02-11", "00:00"), ends_at: day("2027-02-14", "23:59"), all_day: true },
    { job_id: wj.id, kind: "delivery", title: "Master delivery", starts_at: day("2027-03-19"), all_day: false },
  ]);
  const snapshot = async () => {
    const tables = await Promise.all(["bids", "bid_lines", "timings"].map((t) => admin.from(t).select("*").eq("job_id", wj.id)));
    return tables.flatMap((t) => (t.data ?? []).map((row) => JSON.stringify(row))).sort().join("\n");
  };
  const before = await snapshot();

  await p.goto(`${APP}/jobs/${wj.id}/bids`);
  await p.click('a:has-text("What if…")');
  await p.waitForURL(/what-if\?of=bids/);
  await p.waitForSelector("text=As they stand, Salt Pictures is lowest");
  await p.click('button.wi-pick:has-text("Ljubljana")');
  await p.waitForSelector("text=If everyone shot in Ljubljana, Salt Pictures would still be lowest");
  // Director 50,000 stays; gaffer 4 x 400 and travel 16,000 come from Halden.
  await p.waitForSelector('.wi-bar:has-text("Bright Films") >> text=€67,600');
  await p.click(".wi-how > summary");
  await p.waitForSelector("text=Ljubljana figures come from Halden.");
  assert.equal(await p.locator(".wi-bar .wi-assumed").count(), 0);
  await p.click('button.wi-pick:text-is("2")');
  await p.waitForSelector('.wi-bar:has-text("Bright Films") >> text=€8,800 assumed');
  await p.click('button.wi-pick:has-text("Per hour")');
  await p.click('.bs-toggle:has-text("3. Salaries")');
  await shot(p, "20-what-if-bids");
  ok("what if: every bid moves to one city at that city's figures, per hour, with assumptions marked");

  await p.goto(`${APP}/jobs/${wj.id}/timings`);
  await p.click('a:has-text("What if…")');
  await p.waitForURL(/what-if\?of=timing/);
  await p.click('button.wi-pick:has-text("Takes longer")');
  await p.click('button.wi-pick:text-is("1")');
  await p.waitForSelector("text=“Master delivery” moves from Fri 19 Mar to Mon 22 Mar");
  await p.selectOption(".wi-sentence select", { label: "PPM (Fri 29 Jan)" });
  await p.click('button.wi-pick:has-text("Starts later")');
  await p.click('button.wi-pick:has-text("2 weeks")');
  await p.locator('.wi-levers > label select').selectOption({ label: "Shoot (Thu 11 Feb)" });
  await p.waitForSelector("text=you are 2 days short before “Shoot”");
  await shot(p, "21-what-if-timing");
  assert.equal(await snapshot(), before);
  ok("what if: a slipped date shows what moves and what no longer fits; the job itself is unchanged");

  // Usage: the renewal price in the terms is used as offered; new countries are assumed.
  const offeredBy = (await admin.from("bids").select("id").eq("job_id", wj.id).eq("vendor", "Bright Films").single()).data;
  const { error: rightsError } = await admin.from("buyout_proposals").insert([
    { job_id: wj.id, bid_id: offeredBy.id, line: "Lead", kind: "actor", name: "Lead driver", media: ["tv", "online"], territories: "Germany, Austria", term_months: 12, fee: 12000, renewal_terms: "+12 months for 80% of the fee" },
  ]);
  assert.equal(rightsError, null);
  const allTables = async () => JSON.stringify(await Promise.all(["jobs", "job_members", "bids", "bid_lines", "timings", "buyouts", "buyout_proposals", "agency_costs"].map(async (t) => (await admin.from(t).select("*").eq(t === "jobs" ? "id" : "job_id", wj.id)).data.map((r) => JSON.stringify(r)).sort())));
  const beforeMore = await allTables();
  await p.goto(`${APP}/jobs/${wj.id}/buyouts`);
  await p.click('a:has-text("What if…")');
  await p.waitForURL(/what-if\?of=usage/);
  await p.click('button.wi-pick:has-text("A second year")');
  await p.waitForSelector("text=Adding a second year would cost about €9,600.");
  assert.equal(await p.locator(".wi-assumed").count(), 0);
  await p.fill('input[placeholder="e.g. France, Poland"]', "France");
  await p.waitForSelector("text=Adding a second year and France would cost about €15,600.");
  await p.waitForSelector('.wi-tile:has-text("Extra cost") >> text=+€15,600');
  await p.waitForSelector('.wi-tile:has-text("Of that assumed") >> text=€6,000');
  await shot(p, "22-what-if-usage");
  ok("what if: a second year uses the renewal price in the bid; a new country is worked out and marked assumed");

  // Team and margin are for the Head of Production and admins.
  assert.equal(await p.locator('.segmented-links a:has-text("Margin")').count(), 0);
  await p.goto(`${APP}/jobs/${wj.id}/what-if?of=margin`);
  await p.waitForSelector("text=As they stand");
  assert.equal(await p.locator("text=The department").count(), 0);
  const whoAmI = (await admin.from("profiles").select("id, is_head").eq("email", users.producer).single()).data;
  await admin.from("profiles").update({ is_head: true }).eq("id", whoAmI.id);
  await p.goto(`${APP}/jobs/${wj.id}/team`);
  await p.click('a:has-text("What if…")');
  await p.waitForURL(/what-if\?of=team/);
  await p.fill('input[type="date"] >> nth=0', "2027-02-08");
  await p.fill('input[type="date"] >> nth=1', "2027-02-19");
  await p.waitForSelector("text=is away, 1 date needs someone else.");
  await p.waitForSelector('.wi-chips li:has-text("Thu 11 Feb") >> text=Shoot');
  await shot(p, "23-what-if-team");
  await p.click('.segmented-links a:has-text("Margin")');
  await p.waitForSelector("text=As it stands, the department keeps €0");
  await p.click('.wi-lever:has-text("Our markup") >> button:text-is("10%")');
  await p.waitForSelector("text=/The department would keep €[1-9]/");
  await shot(p, "24-what-if-margin");
  await admin.from("profiles").update({ is_head: whoAmI.is_head }).eq("id", whoAmI.id);
  assert.equal(await allTables(), beforeMore);
  ok("what if: team and margin open for the Head of Production only; the job itself is unchanged");

  const signedOut = await browser.newPage();
  await signedOut.goto(`${APP}/jobs/${wj.id}/what-if`);
  assert.match(signedOut.url(), /\/login/);
  await signedOut.close();
}


// Phase 4: timings and calendar invites.
{
  await p.goto(`${jobUrl}/timings`);
  await p.fill('#add input[name="title"]', "Pre-production meeting");
  await p.fill('#add input[name="date"]', "2027-03-02");
  await p.fill('#add input[name="start_time"]', "10:00");
  await p.fill('#add input[name="end_time"]', "12:00");
  await p.fill('#add input[name="location"]', "Frankfurt, room 4");
  await p.click('#add button:has-text("Add the job team")');
  assert.match(await p.inputValue('#add textarea[name="attendees"]'), new RegExp(users.account.replace(/[.]/g, "\\.")));
  await p.click('#add button[aria-label="Add to timings"]');
  await p.waitForSelector("text=Added to the timings.");
  // The month view opens on the month of the next date.
  await p.reload();
  await p.waitForSelector(".cal-nav >> text=March 2027");
  await p.waitForSelector(".cal-pill >> text=Pre-production meeting");
  await p.goto(`${jobUrl}/timings?view=list`);
  await p.waitForSelector(".timing >> text=Pre-production meeting");
  await p.waitForSelector(".timing >> text=Tue 2 Mar, 10:00–12:00");
  await p.waitForSelector(".timing >> text=2 invited");

  const href = await p.getAttribute('a:has-text("Send invite")', "href");
  const res = await producer.context.request.get(`${APP}${href}`);
  assert.equal(res.status(), 200);
  assert.match(res.headers()["content-type"], /text\/calendar.*method=REQUEST/);
  const ics = (await res.text()).replace(/\r\n /g, "");
  assert.match(ics, /DTSTART:20270302T090000Z/);
  assert.match(ics, new RegExp(`ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${users.account.replace(/[.]/g, "\\.")}`));
  assert.match(ics, new RegExp(`SUMMARY:${jobNumber} Pre-production meeting`));
  ok("a date is added with the team invited; the invite file is right");

  // Move it: the invite's sequence goes up so calendars update the meeting.
  await p.click('.timing summary:has-text("Change or remove")');
  await p.fill('.timing input[name="start_time"]', "14:00");
  await p.fill('.timing input[name="end_time"]', "16:00");
  await p.click('.timing button[aria-label="Save changes"]');
  await p.waitForSelector("text=Send the invite again so calendars update");
  const again = (await (await producer.context.request.get(`${APP}${href}`)).text()).replace(/\r\n /g, "");
  assert.match(again, /SEQUENCE:1/);
  assert.match(again, /DTSTART:20270302T130000Z/);
  ok("moving a date updates the same invite");

  // A vendor's calendar comes in under their name; a newer file updates it.
  const vendorIcs = (shootEnd) => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:North Films",
    "BEGIN:VEVENT", "UID:shoot@north", "SUMMARY:Shoot days", "DTSTART;VALUE=DATE:20270322", `DTEND;VALUE=DATE:${shootEnd}`, "END:VEVENT",
    "BEGIN:VEVENT", "UID:ppm@north", "SUMMARY:PPM at North", "DTSTART;TZID=W. Europe Standard Time:20270310T100000", "DTEND;TZID=W. Europe Standard Time:20270310T120000", "END:VEVENT",
    "BEGIN:VEVENT", "UID:weekly@north", "SUMMARY:Weekly call", "DTSTART:20270301T090000Z", "RRULE:FREQ=WEEKLY", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const importIcs = async (body) => {
    await p.fill('#import-calendar input[name="source"]', "North Films");
    await p.setInputFiles('#import-calendar input[name="calendar"]', { name: "north.ics", mimeType: "text/calendar", buffer: Buffer.from(body) });
    await p.click('#import-calendar button:has-text("Import dates")');
  };
  await p.goto(`${jobUrl}/timings`);
  await importIcs(vendorIcs("20270324"));
  await p.waitForSelector("text=From North Films: 2 added. 1 repeating event was left out.");
  await p.reload();
  await p.waitForSelector(".cal-pill.src-0 >> text=PPM at North");
  assert.equal(await p.locator(".cal-pill >> text=Shoot days").count(), 2);
  await importIcs(vendorIcs("20270325"));
  await p.waitForSelector("text=From North Films: 1 updated.");
  await p.reload();
  assert.equal(await p.locator(".cal-pill >> text=Shoot days").count(), 3);
  await shot(p, "14-timings");
  await p.click('.cal-filter a:has-text("Agency")');
  await p.waitForURL(/who=agency/);
  assert.equal(await p.locator(".cal-pill >> text=Shoot days").count(), 0);
  await p.waitForSelector(".cal-pill >> text=Pre-production meeting");
  await p.click('.segmented-links a:has-text("Week")');
  await p.waitForSelector(".cal-week");
  ok("vendor calendars import in their own colour, update on re-upload, and filter by whose dates");

  // Like a calendar app: drag across days, a window opens, fill it in.
  await p.goto(`${jobUrl}/timings?at=2027-03`);
  await p.waitForSelector('.cal-interactive .cal-day[data-day="2027-03-15"]');
  await p.locator('.cal-day[data-day="2027-03-17"]').scrollIntoViewIfNeeded();
  const cell = async (d) => (await p.locator(`.cal-day[data-day="${d}"]`).boundingBox());
  const from = await cell("2027-03-15");
  const to = await cell("2027-03-17");
  await p.mouse.move(from.x + from.width / 2, from.y + from.height - 6);
  await p.mouse.down();
  await p.mouse.move(to.x + to.width / 2, to.y + to.height - 6, { steps: 6 });
  await p.mouse.up();
  await p.waitForSelector("dialog.cal-dialog[open]");
  assert.equal(await p.inputValue('dialog.cal-dialog input[name="date"]'), "2027-03-15");
  assert.equal(await p.inputValue('dialog.cal-dialog input[name="end_date"]'), "2027-03-17");
  await p.fill('dialog.cal-dialog input[name="title"]', "Shoot days");
  await p.click('dialog.cal-dialog button[aria-label="Add to timings"]');
  await p.waitForSelector("dialog.cal-dialog[open]", { state: "detached" }).catch(() => {});
  await p.waitForSelector('.cal-day[data-day="2027-03-16"] .cal-pill.src-agency >> text=Shoot days');
  // Click a date to change it in the same window.
  await p.click('.cal-day[data-day="2027-03-15"] .cal-pill.src-agency');
  await p.waitForSelector("dialog.cal-dialog[open] >> text=Change this date");
  assert.equal(await p.inputValue('dialog.cal-dialog input[name="title"]'), "Shoot days");
  await shot(p, "14b-timings-dialog");
  await p.click('dialog.cal-dialog button[aria-label="Close"]');
  ok("drag across days opens a new date; clicking a date opens it to change");

  // The vendor's timing against the original.
  await p.click('.segmented-links a:has-text("Compare")');
  await p.waitForSelector(".compare-table");
  await p.waitForSelector('.compare-table tr:has-text("Shoot days") >> text=7 days later');
  await p.waitForSelector('.compare-table tr:has-text("Pre-production meeting") >> text=8 days later');
  await shot(p, "14c-timings-compare");
  ok("a vendor's timing lines up against the original, with how far each date moved");

  // Buyouts come from bids: a line is flagged on the bid, then accepted on Buyouts.
  await p.goto(`${jobUrl}/buyouts`);
  await p.waitForSelector("text=They come from the bids");
  assert.equal(await p.locator("#add").count(), 0);
  await p.goto(northUrl);
  if (process.env.AI_FAKE === "1") {
    // The assistant read the bid on upload and proposed its test line.
    await p.waitForSelector('#buyouts button[aria-label="Not a buyout: Main track"]');
    await p.click('#buyouts button[aria-label="Not a buyout: Main track"]');
    await p.waitForSelector('#buyouts button[aria-label="Not a buyout: Main track"]', { state: "detached" });
    ok("the assistant reads a new bid and proposes its buyout lines");
  }
  await p.click('#buyouts summary:has-text("Flag a line yourself")');
  await p.fill('#flag-line input[name="line"]', "Talent usage, 12 months TV and online, DE/AT");
  await p.fill('#flag-line input[name="name"]', "Lead actress");
  await p.click('#flag-line button:has-text("Flag as buyout")');
  await p.waitForSelector("text=Flagged.");
  await p.fill('#flag-line input[name="line"]', "Catering");
  await p.fill('#flag-line input[name="name"]', "Catering");
  await p.click('#flag-line button:has-text("Flag as buyout")');
  await p.reload();
  await p.waitForSelector("#buyouts >> text=2 to check");
  await p.click('#buyouts button[aria-label="Not a buyout: Catering"]');
  await p.waitForSelector(`#buyouts >> text=${process.env.AI_FAKE === "1" ? 2 : 1} lines marked as not a buyout.`.replace("1 lines", "1 line"));
  await p.goto(`${jobUrl}/bids`);
  await p.waitForSelector(".bid-card >> text=1 buyout");
  await p.goto(`${jobUrl}/buyouts`);
  await p.waitForSelector('#check >> text=Lead actress');
  await p.click('#check summary:has-text("Check and accept")');
  await p.fill('#check input[name="holder"]', "Agentur X");
  await p.check('#check input[name="media"][value="tv"]');
  await p.check('#check input[name="media"][value="online"]');
  await p.fill('#check input[name="territories"]', "Germany, Austria");
  const start = new Date(Date.now() - 340 * 86_400_000).toISOString().slice(0, 10);
  await p.fill('#check input[name="starts_on"]', start);
  await p.fill('#check input[name="months"]', "12");
  await p.fill('#check input[name="fee"]', "12.000");
  await p.click('#check button[aria-label="Accept into the tracker"]');
  await p.waitForSelector("#list >> text=Lead actress");
  await p.reload();
  assert.equal(await p.locator("#check").count(), 0);
  await p.waitForSelector(".timing >> text=Lead actress");
  await p.waitForSelector(".buyout-status.due");
  await p.waitForSelector("text=TV, Online video");
  await p.waitForSelector(".buyout-when >> text=€12,000");
  await p.waitForSelector(".next-step >> text=Lead actress");
  await p.goto(`${APP}/buyouts`);
  await p.waitForSelector("section#due >> text=Lead actress");
  await p.waitForSelector(`section#due >> text=${jobNumber}`);
  await shot(p, "15-buyouts");
  ok("buyouts come from a bid: flagged on the bid, accepted into the tracker, shown as running out across jobs");
  await p.goto(jobUrl);
}

await p.goto(`${jobUrl}/team`);
const removeLast = await p.locator('li.person:has-text("Pia Producer") button:has-text("Remove")').first();
await removeLast.click();
await p.waitForURL(/error=team/);
await p.waitForSelector("text=A job needs at least one producer");
ok("the last producer can't be removed");

// Jobs list screenshot.
await p.goto(`${APP}/jobs`);
await shot(p, "00-jobs");
await p.goto(jobUrl);

// Account person: reads, can't edit or upload.
const account = await signIn(users.account, new URL(jobUrl).pathname);
const a = account.page;
assert.equal(a.url(), jobUrl);
await a.waitForSelector("text=TUCSON launch film");
assert.equal(await a.locator('input[type="file"]').count(), 0);
assert.equal(await a.locator("text=Save changes").count(), 0);
assert.ok(await a.locator('input[name="title"]').isDisabled());
assert.equal(await a.locator('button:has-text("Remove")').count(), 0);
await shot(a, "04-job-account");
ok("account person sees the job read-only, no upload, no team changes");
assert.equal(await a.locator("section.assistant").count(), 0);
assert.equal(await a.locator(".ask-fab").count(), 0);
{
  const r = await account.context.request.post(`${jobUrl}/assistant`, { data: { messages: [{ role: "user", content: "Costs?" }] }, headers: { origin: APP } });
  assert.ok([404, 503].includes(r.status()), `account got ${r.status()} from the assistant`);
}
{
  const r = await account.context.request.post(`${jobUrl}/check`, { headers: { origin: APP } });
  assert.ok([404, 503].includes(r.status()), `account got ${r.status()} from the background read`);
}
ok("account person sees no assistant and cannot ask it");

{
  await a.goto(`${jobUrl}/bids`);
  await a.waitForSelector(".bs-table");
  assert.equal(await a.locator('button:has-text("Add bid")').count(), 0);
  await a.goto(`${jobUrl}/briefs`);
  assert.equal(await a.locator('section#production_brief textarea').count(), 0);
  assert.equal(await a.locator('section#client_brief textarea').count(), 1);
  ok("account sees bids read-only and can add the client brief only");
  await a.goto(`${jobUrl}/client`);
  await a.waitForSelector(".option >> text=North Films");
  assert.equal(await a.locator(".bs-analyse").count(), 0); // the client view is the sheet, nothing more
  await a.goto(`${jobUrl}/treatments`);
  assert.equal(await a.locator('button:has-text("Add treatment")').count(), 0);
  await a.click(".treatment-row >> text=North Films");
  await a.waitForSelector(".logline");
  assert.equal(await a.locator('summary:has-text("Correct the summary")').count(), 0);
  ok("account opens the client view and reads treatments, without editing");
  await a.goto(`${jobUrl}/timings?view=list`);
  await a.waitForSelector(".timing >> text=Pre-production meeting");
  assert.equal(await a.locator("#import-calendar").count(), 0);
  assert.equal(await a.locator('a:has-text("Send invite")').count(), 0);
  const plain = await account.context.request.get(`${APP}/jobs/${new URL(jobUrl).pathname.split("/")[2]}/timings/ics`);
  assert.doesNotMatch(await plain.text(), /ATTENDEE|METHOD:REQUEST/);
  const sneaky = await account.context.request.get(`${APP}${await a.getAttribute('a:has-text("My calendar")', "href")}&invite=1`);
  assert.doesNotMatch(await sneaky.text(), /ATTENDEE|METHOD:REQUEST/);
  ok("account sees timings and adds them to a calendar, but can't send invites");
  await a.goto(`${APP}/buyouts`);
  await a.waitForSelector("text=Lead actress");
  await a.goto(`${jobUrl}/buyouts`);
  assert.equal(await a.locator("#add").count(), 0);
  assert.equal(await a.locator('summary:has-text("Check and accept")').count(), 0);
  ok("account sees buyouts across jobs but can't add them");
}

const dlA = await account.context.request.get(`${APP}${href}`);
assert.equal(dlA.status(), 200);
ok("account person can open job files");

// Admin area: only for admins, bottom left.
{
  assert.equal(await p.locator('a.nav-item:has-text("Admin")').count(), 0);
  const { data: me } = await admin.from("profiles").select("id").eq("email", users.producer).single();
  await admin.from("profiles").update({ is_admin: true }).eq("id", me.id);
  await p.goto(`${APP}/admin`);
  await p.waitForSelector('a.nav-item:has-text("Admin")');
  await p.waitForSelector(`section#people >> text=${fullNames.account}`);
  await p.waitForSelector("section#sign-in >> text=innocean.eu");
  await p.waitForSelector(`section#jobs >> text=${jobNumber}`);
  await p.fill('section#sign-in input[name="value"]:not([type="hidden"])', `freelancer.${run}@gmail.com`);
  await p.click('section#sign-in button[aria-label="Allow"]');
  await p.waitForSelector("text=can now sign in");
  const { error: allowed } = await admin.auth.admin.createUser({ email: `freelancer.${run}@gmail.com`, email_confirm: true });
  assert.ifError(allowed);
  await shot(p, "16-admin");

  // Head of Production: set by an admin, sees the board of all jobs.
  const accessSel = `li.admin-person:has-text("${users.account}") select[name="access"]`;
  await p.selectOption(accessSel, "head");
  let acc = null;
  for (let i = 0; i < 40 && !acc?.is_head; i++) {
    await p.waitForTimeout(250);
    acc = (await admin.from("profiles").select("is_head, is_admin").eq("email", users.account).single()).data;
  }
  assert.ok(acc.is_head && !acc.is_admin);
  await a.goto(`${APP}/overview`);
  await a.waitForSelector("h1 >> text=Production overview");
  await a.waitForSelector(`.portfolio >> text=${jobNumber}`, { state: "attached" });
  await a.waitForSelector(`.rag-team i[title="${fullNames.producer}"]`, { state: "attached" });
  await a.waitForSelector(".rag-summary .rag-red");
  await a.waitForSelector('a.nav-item:has-text("Production overview")');
  if (process.env.AI_FAKE === "1") {
    assert.equal(await a.locator(".ask-fab").count(), 0);
    await a.fill(".chatbar textarea", "Who has room?");
    await a.keyboard.press("Enter");
    await a.waitForSelector(".chatbar .studio-ai >> text=Test answer about");
    await a.waitForSelector(".chatbar .sfact >> text=Active jobs");
    // Management › Team: tell the chat who joins, confirm the card.
    await a.click('a.nav-item:has-text("Team")');
    await a.waitForSelector("h1 >> text=Team");
    await a.waitForSelector(`.face-card >> text=${fullNames.producer}`);
    const nora = `nora.neu.${run}@innocean.eu`;
    await a.fill(".chatbar textarea", `Nora Neu joins as producer, ${nora}`);
    await a.keyboard.press("Enter");
    await a.waitForSelector('.chatbar .scard >> text=Add to the team');
    await a.click('.chatbar button:has-text("Add person")');
    await a.waitForSelector(".chatbar .scard.is-done");
    const { data: added } = await admin.from("people").select("id, full_name").eq("email", nora);
    assert.equal(added?.[0]?.full_name, "Nora Neu");
    await shot(a, "17b-team");
    await admin.from("people").delete().eq("email", nora);
    ok("team page: the head says who joins in the chat, confirms the card, and the person is saved");
    await a.goto(`${APP}/overview`);
  }
  assert.equal(await a.locator('a.nav-item:has-text("Admin")').count(), 0);
  await shot(a, "17-overview");
  // Revenue: a freelancer bought at 700 and sold at 850 a day, booked on the job.
  await a.click('a.nav-item:has-text("Revenue")');
  await a.waitForSelector("h1 >> text=Revenue");
  await a.click('summary:has-text("Add a freelancer")');
  await a.fill('#add-freelancer input[name="name"]', `Fred Freelance ${run}`);
  await a.fill('#add-freelancer input[name="buy_rate"]', "700");
  await a.fill('#add-freelancer input[name="sell_rate"]', "850");
  await a.click('#add-freelancer button[type="submit"]');
  await a.waitForSelector(`.rev-table >> text=Fred Freelance ${run}`);
  if (!(await a.locator('#add-booking select[name="freelancer_id"]').isVisible())) await a.click('summary:has-text("Book a freelancer on a job")');
  await a.selectOption('#add-booking select[name="freelancer_id"]', { label: `Fred Freelance ${run} (700 / 850)` });
  await a.selectOption('#add-booking select[name="job_id"]', { label: `${jobNumber} TUCSON launch film` });
  await a.fill('#add-booking input[name="days_sold"]', "10");
  await a.click('#add-booking button[type="submit"]');
  await a.waitForSelector(`#bookings tr:has-text("Fred Freelance ${run}") >> text=€1,500`);
  await a.fill(`#bookings tr:has-text("Fred Freelance ${run}") input[name="days_worked"]`, "12");
  await a.click(`#bookings tr:has-text("Fred Freelance ${run}") button:has-text("Save")`);
  await a.waitForSelector(`.rev-flags >> text=Fred Freelance ${run} on TUCSON launch film has worked 12 days`);
  await shot(a, "18-revenue");
  {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await a.context().storageState() });
    const ph = await phone.newPage();
    for (const [path, name] of [["/overview", "19-phone-overview"], ["/overview/revenue", "19b-phone-revenue"]]) {
      await ph.goto(`${APP}${path}`);
      await ph.waitForSelector("h1");
      const over = await ph.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `${path} is ${over}px wider than a phone screen`);
      await shot(ph, name);
    }
    await phone.close();
  }
  ok("head of production sees revenue, adds a freelancer, books them and sees the margin and overrun");
  await admin.from("profiles").update({ is_head: false }).eq("id", (await admin.from("profiles").select("id").eq("email", users.account).single()).data.id);
  ok("admin makes someone Head of Production; they see what needs them, what is coming, and the team");

  await admin.from("profiles").update({ is_admin: false }).eq("id", me.id);
  await a.goto(`${APP}/admin`);
  await a.waitForSelector("text=could not be found");
  await a.goto(`${APP}/overview`);
  await a.waitForSelector("text=could not be found");
  await a.goto(`${APP}/overview/revenue`);
  await a.waitForSelector("text=could not be found");
  ok("admin manages people, sign-in and jobs; others can't open Admin");
}

// Outsider: same company, not on the job.
const outsider = await signIn(users.outsider);
const o = outsider.page;
await o.waitForSelector("text=No jobs yet");
// Pages stream, so a production build answers 200 with the not-found page
// (marked noindex). What matters: none of the job shows.
await o.goto(jobUrl);
await o.waitForSelector("text=could not be found");
assert.equal(await o.locator("text=TUCSON launch film").count(), 0);
const dlO = await outsider.context.request.get(`${APP}${href}`);
assert.equal(dlO.status(), 404);
ok("outsider can't see the job or its files");
await o.goto(`${jobUrl}/bids`);
await o.waitForSelector("text=could not be found");
assert.equal(await o.locator("text=North Films").count(), 0);
ok("outsider can't see the bids");
{
  const r = await outsider.context.request.get(`${jobUrl}/timings/ics`);
  assert.equal(r.status(), 404);
  ok("outsider can't download the timings");
}

// Mobile check: no input under 16px (stops iPhone zoom).
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await producer.context.storageState() });
  const m = await ctx.newPage();
  await m.goto(jobUrl);
  const small = await m.$$eval("input, select, textarea", (els) =>
    els.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length,
  );
  assert.equal(small, 0);
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `page is ${overflow}px wider than a phone screen`);
  await shot(m, "05-job-mobile");
  await m.click('button[aria-label="Open menu"]');
  await m.waitForSelector(".sidenav >> text=This job");
  await m.waitForTimeout(400);
  await shot(m, "05b-phone-menu");
  if (process.env.AI_FAKE === "1") {
    await m.goto(jobUrl);
    await m.fill(".chatbar .studio-compose textarea", "Client wants a PPM on 10 Feb");
    await m.keyboard.press("Enter");
    await m.waitForSelector(".scard");
    await m.locator(".scard").first().scrollIntoViewIfNeeded();
    await m.screenshot({ path: "e2e-screens/05f-phone-studio.png" });
  }
  for (const [path, name] of [["/bids", "05c-phone-bids"], ["/timings", "05d-phone-timings"], ["/briefs", "05e-phone-briefs"]]) {
    await m.goto(`${jobUrl}${path}`);
    await m.waitForSelector("h1");
    await shot(m, name);
  }
  const calm = await browser.newContext({ reducedMotion: "reduce", storageState: await producer.context.storageState() });
  const r = await calm.newPage();
  await r.goto(`${jobUrl}/files`);
  await r.locator('form:has(input[type="file"]) .cta').hover();
  assert.equal(await r.locator('form:has(input[type="file"]) .cta .plane svg').evaluate((e) => getComputedStyle(e).animationName), "none");
  ok("reduced-motion setting stops the plane");
  const dark = await browser.newContext({ colorScheme: "dark", storageState: await producer.context.storageState() });
  const d = await dark.newPage();
  await d.goto(jobUrl);
  await shot(d, "06-job-dark");
  ok("fits a phone screen with 16px inputs; dark mode renders");
}

await browser.close();
console.log(`\nAll ${passed} end-to-end checks passed.`);
