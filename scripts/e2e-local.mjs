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

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const MAIL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!SECRET) throw new Error("Set SUPABASE_SECRET_KEY (from `npx supabase status`).");

const run = Date.now().toString(36);
const who = (name) => `${name}.${run}@innocean.eu`;
const users = {
  producer: who("producer"),
  account: who("account"),
  outsider: who("outsider"),
};

mkdirSync("e2e-screens", { recursive: true });
const admin = createClient(API, SECRET, { auth: { persistSession: false } });
let passed = 0;
const ok = (label) => { passed++; console.log(`ok - ${label}`); };

// People sign in once before they can be added to a job.
for (const email of Object.values(users)) {
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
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

const shot = (page, name) => page.screenshot({ path: `e2e-screens/${name}.png`, fullPage: true });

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
await p.fill('input[name="job_number"]', `HMEAVA27-${run}`);
await p.fill('input[name="client"]', "Hyundai Motor Europe");
await p.fill('input[name="campaign"]', "TUCSON");
await p.fill('input[name="budget_target_net"]', "250.000");
await shot(p, "02-new-job");
await p.click("text=Create job");
await p.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
const jobUrl = p.url();
await p.waitForSelector("text=€250,000");
ok("producer creates a job (German-style budget read as 250,000)");

await p.fill('form:has(input[name="email"]) input[name="email"]', users.account);
await p.selectOption('form:has(input[name="email"]) select[name="role"]', "account");
await p.click('button:has-text("Add")');
await p.waitForSelector(`text=Added ${users.account}`);
ok("producer adds an account person");

await p.fill('form:has(input[name="email"]) input[name="email"]', `ghost.${run}@innocean.eu`);
await p.click('button:has-text("Add")');
await p.waitForSelector("text=hasn't signed in yet");
ok("adding someone who never signed in explains what to do");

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

await p.selectOption('select[name="status"]', "bidding");
await p.click("text=Save changes");
await p.waitForSelector("text=Saved.");
await p.reload();
await p.waitForSelector("text=changed status to Bidding");
await p.waitForSelector("text=uploaded bid");
await p.waitForSelector(`text=as Account`);
await shot(p, "03-job-producer");
ok("activity shows the status change, the upload and the new teammate");

const removeLast = await p.locator('tr:has-text("producer.") button:has-text("Remove")').first();
await removeLast.click();
await p.waitForURL(/error=team/);
await p.waitForSelector("text=A job needs at least one producer");
ok("the last producer can't be removed");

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

const dlA = await account.context.request.get(`${APP}${href}`);
assert.equal(dlA.status(), 200);
ok("account person can open job files");

// Outsider: same company, not on the job.
const outsider = await signIn(users.outsider);
const o = outsider.page;
await o.waitForSelector("text=No jobs yet");
const res = await o.goto(jobUrl);
assert.equal(res.status(), 404);
const dlO = await outsider.context.request.get(`${APP}${href}`);
assert.equal(dlO.status(), 404);
ok("outsider can't see the job or its files");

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
  const dark = await browser.newContext({ colorScheme: "dark", storageState: await producer.context.storageState() });
  const d = await dark.newPage();
  await d.goto(jobUrl);
  await shot(d, "06-job-dark");
  ok("fits a phone screen with 16px inputs; dark mode renders");
}

await browser.close();
console.log(`\nAll ${passed} end-to-end checks passed.`);
