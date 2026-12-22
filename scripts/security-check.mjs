// Security checks against a local Supabase (`npx supabase start`) and the
// app running in production mode (`npm run build && npm start`).
// Never point this at the live site: it fires attack payloads and
// trips rate limits on purpose.
//
//   SUPABASE_SECRET_KEY=... node scripts/security-check.mjs

import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const MAIL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const SECRET = process.env.SUPABASE_SECRET_KEY;
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!SECRET || !PUBLISHABLE) throw new Error("Set SUPABASE_SECRET_KEY and SUPABASE_PUBLISHABLE_KEY (from `npx supabase status`).");
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(APP)) throw new Error("Only run this against a local app.");

const run = Date.now().toString(36);
const jobNumber = `SEC26-${String(Date.now()).slice(-5)}`;
const admin = createClient(API, SECRET, { auth: { persistSession: false } });
const anon = createClient(API, PUBLISHABLE, { auth: { persistSession: false } });
let passed = 0;
const ok = (label) => { passed++; console.log(`ok - ${label}`); };

// --- Headers, HTTPS, exposed files ---------------------------------------------
{
  const res = await fetch(`${APP}/login`, { redirect: "manual" });
  const h = res.headers;
  assert.match(h.get("content-security-policy") ?? "", /default-src 'self'.*frame-ancestors 'none'/);
  assert.equal(h.get("x-content-type-options"), "nosniff");
  assert.equal(h.get("x-frame-options"), "DENY");
  assert.equal(h.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok(h.get("permissions-policy"));
  assert.equal(h.get("x-powered-by"), null);
  ok("security headers present (CSP, nosniff, frame, referrer, permissions); no X-Powered-By");
  // HSTS and the HTTP-to-HTTPS redirect switch on when NEXT_PUBLIC_SITE_URL
  // is https://; they are covered by src/lib/security.test.ts.

  for (const path of ["/.env", "/.env.local", "/.git/config", "/package.json", "/supabase/config.jsonc", "/backup.sql", "/node_modules/next/package.json", "/next.config.ts"]) {
    const r = await fetch(`${APP}${path}`, { redirect: "manual" });
    assert.ok([307, 404].includes(r.status), `${path} answered ${r.status}`);
    if (r.status === 307) assert.match(r.headers.get("location") ?? "", /\/login/);
    const body = await r.text();
    assert.doesNotMatch(body, /SUPABASE|\[core\]|"dependencies"/);
  }
  ok("source, env and git files are not served");

  const chunks = await (await fetch(`${APP}/login`)).text();
  const scripts = [...chunks.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]);
  for (const s of scripts) {
    const js = await (await fetch(`${APP}${s}`)).text();
    assert.doesNotMatch(js, /sb_secret_|service_role|SUPABASE_SECRET/);
    assert.doesNotMatch(js, /sourceMappingURL=/);
  }
  ok(`no secrets or source maps in the ${scripts.length} browser bundles`);
}

// --- CSRF ---------------------------------------------------------------------
{
  const r = await fetch(`${APP}/auth/signout`, { method: "POST", redirect: "manual", headers: { origin: "https://evil.example" } });
  assert.equal(r.status, 403);
  const r2 = await fetch(`${APP}/jobs/new`, { method: "POST", redirect: "manual", headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }, body: "title=x" });
  assert.equal(r2.status, 403);
  ok("cross-site POSTs are refused (CSRF)");
}

// --- Database rules reached directly with the public key -------------------------
{
  const { error } = await anon.rpc("email_is_allowed", { p_email: "anyone@innocean.eu" });
  assert.ok(error, "anon could query the allowlist");
  for (const table of ["jobs", "job_files", "job_members", "profiles", "audit_log", "allowed_emails"]) {
    const { data } = await anon.from(table).select("*").limit(1);
    assert.equal(data?.length ?? 0, 0, `anon read ${table}`);
  }
  const { data: objs } = await anon.storage.from("job-files").list();
  assert.equal(objs?.length ?? 0, 0);
  ok("the public key alone reads nothing and can't query the allowlist");

  // Even a confirmed account with a password gets no session from it.
  const email = `pw.${run}@innocean.eu`;
  const { error: created } = await admin.auth.admin.createUser({ email, password: "CorrectHorse!Battery9", email_confirm: true });
  assert.ifError(created);
  const { data: s1, error: pw } = await anon.auth.signInWithPassword({ email, password: "CorrectHorse!Battery9" });
  assert.ok(pw && !s1.session, "password sign-in returned a session");
  const { data: s2 } = await anon.auth.signUp({ email: `pw2.${run}@innocean.eu`, password: "CorrectHorse!Battery9" });
  assert.equal(s2?.session ?? null, null, "password sign-up returned a session");
  ok("passwords never give a session (sign-in and sign-up refused)");
}

// --- Sign in two people ------------------------------------------------------------
async function latestLink(email) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const msg = (await res.json()).messages?.[0];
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
async function signIn(email) {
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  assert.ifError(error);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${APP}/login`);
  await page.fill('input[name="email"]', email);
  await page.click("text=Email me a sign-in link");
  await page.waitForSelector("text=a sign-in link is on its way");
  const link = await latestLink(email);
  await page.goto(link);
  await page.waitForURL((u) => u.pathname === "/jobs", { timeout: 15000 });
  return { context, page, link };
}

const producer = await signIn(`sec-producer.${run}@innocean.eu`);
const outsider = await signIn(`sec-outsider.${run}@innocean.eu`);
const p = producer.page;

// --- Cookies & sessions ---------------------------------------------------------------
{
  const cookies = await producer.context.cookies();
  const auth = cookies.filter((c) => c.name.startsWith("sb-"));
  assert.ok(auth.length > 0);
  for (const c of auth) {
    assert.equal(c.httpOnly, true, `${c.name} is readable by scripts`);
    assert.equal(c.sameSite, "Lax");
  }
  const visible = await p.evaluate(() => document.cookie);
  assert.doesNotMatch(visible, /sb-/);
  ok("session cookies are HttpOnly and SameSite=Lax (Secure is added on HTTPS)");

  const reuse = await browser.newContext();
  const rp = await reuse.newPage();
  await rp.goto(producer.link);
  await rp.waitForURL((u) => u.pathname.startsWith("/login"));
  assert.match(rp.url(), /error=callback|\/login/);
  await reuse.close();
  ok("a sign-in link works only once");
}

// --- Job, XSS, SQL injection, mass assignment ----------------------------------
let jobUrl;
{
  await p.goto(`${APP}/jobs/new`);
  await p.fill('input[name="title"]', `<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>`);
  await p.fill('input[name="client"]', "' OR 1=1 --");
  await p.fill('input[name="job_number"]', `SEC-${run}'; drop table jobs; --`);
  await p.click("text=Create job");
  await p.waitForSelector("text=Use the job number as Account issues it"); // the hostile number is refused
  assert.match(p.url(), /\/jobs\/new/);
  await p.fill('input[name="title"]', `<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>`);
  await p.fill('input[name="client"]', "' OR 1=1 --");
  await p.fill('input[name="job_number"]', jobNumber);
  await p.click("text=Create job");
  await p.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
  jobUrl = p.url();
  await p.goto(`${APP}/jobs`);
  await p.waitForSelector(`text=${jobNumber}`);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  await p.goto(jobUrl);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  assert.equal(await p.locator("img[src=x]").count(), 0);
  ok("script and HTML in fields are shown as text (XSS)");

  const { count } = await admin.from("jobs").select("*", { count: "exact", head: true });
  assert.ok(count >= 1);
  const { data: job } = await admin.from("jobs").select("client, job_number").eq("id", jobUrl.split("/").pop()).single();
  assert.equal(job.client, "' OR 1=1 --");
  ok("SQL-looking input is stored as plain text; the jobs table is intact");

  const token = (await producer.context.cookies()).find((c) => c.name.endsWith("auth-token"))?.value;
  assert.ok(token);
  const session = JSON.parse(Buffer.from(token.replace(/^base64-/, ""), "base64url").toString());
  const asProducer = createClient(API, PUBLISHABLE, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
  });
  const jobId = jobUrl.split("/").pop();
  const { error: e1 } = await asProducer.from("profiles").update({ is_admin: true }).eq("email", `sec-producer.${run}@innocean.eu`);
  assert.ok(e1);
  const { error: e2 } = await asProducer.from("jobs").update({ created_by: null, created_at: "2000-01-01" }).eq("id", jobId);
  assert.ok(e2);
  const { error: e3 } = await asProducer.from("job_files").insert({ job_id: jobId, kind: "bid", name: "x", storage_path: `${jobId}/ghost.pdf`, uploaded_by: session.user.id });
  assert.ok(e3);
  ok("extra fields (is_admin, created_by, timestamps) and fake file rows are refused");
}

// --- Uploads -------------------------------------------------------------------------
{
  await p.goto(`${jobUrl}/files`);
  await p.selectOption('form:has(input[type="file"]) select', "bid");
  await p.setInputFiles('input[type="file"]', { name: "invoice.html", mimeType: "text/html", buffer: Buffer.from("<script>alert(1)</script>") });
  await p.click('button:has-text("Upload")');
  await p.waitForSelector("text=can't be uploaded");
  ok("HTML files are refused");

  await p.setInputFiles('input[type="file"]', { name: "bid.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html><script>alert(1)</script></html>") });
  await p.click('button:has-text("Upload")');
  await p.waitForSelector("text=doesn't look like a real .pdf");
  const { data: left } = await admin.storage.from("job-files").list(jobUrl.split("/").pop());
  assert.equal(left?.length ?? 0, 0, "the disguised file was left in storage");
  ok("a web page renamed to .pdf is refused and removed from storage");

  await p.setInputFiles('input[type="file"]', { name: "Bid A.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n% real bid\n") });
  await p.click('button:has-text("Upload")');
  await p.waitForSelector("text=Uploaded Bid A.pdf");
  const href = await p.getAttribute('a:has-text("Bid A.pdf")', "href");
  const dl = await producer.context.request.get(`${APP}${href}`);
  assert.equal(dl.status(), 200);
  assert.match(dl.headers()["content-disposition"] ?? "", /attachment/);
  ok("a real PDF uploads and downloads as an attachment, not inline");

  const dlO = await outsider.context.request.get(`${APP}${href}`);
  assert.equal(dlO.status(), 404);
  await outsider.page.goto(jobUrl);
  const seen = await outsider.page.content();
  assert.doesNotMatch(seen, new RegExp(jobNumber));
  assert.doesNotMatch(seen, /Bid A\.pdf/);
  assert.match(seen, /404|not found|could not be found/i);
  ok("someone not on the job gets 404 for the job and its file (IDOR)");

  // Direct storage upload with the outsider's own token.
  const token = (await outsider.context.cookies()).find((c) => c.name.endsWith("auth-token"))?.value;
  const s = JSON.parse(Buffer.from(token.replace(/^base64-/, ""), "base64url").toString());
  const asOutsider = createClient(API, PUBLISHABLE, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${s.access_token}` } },
  });
  const { error: up } = await asOutsider.storage.from("job-files").upload(`${jobUrl.split("/").pop()}/x.pdf`, Buffer.from("%PDF-1.7"), { contentType: "application/pdf" });
  assert.ok(up);
  const { error: up2 } = await admin.storage.from("job-files").upload(`${jobUrl.split("/").pop()}/x.html`, Buffer.from("<html>"), { contentType: "text/html" });
  assert.ok(up2, "bucket accepted text/html");
  ok("storage refuses outsiders and HTML content types");
}

// --- Error messages -------------------------------------------------------------------
{
  const r = await fetch(`${APP}/jobs/not-a-real-id`, { headers: { cookie: (await producer.context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } });
  const body = (await r.text()).replace(/\bstack-(sm|lg)\b/g, ""); // our own CSS class names
  assert.doesNotMatch(body, /at .*\.(ts|js):\d+|PostgrestError|stack/i);
  ok("errors show no stack traces or database details");
}

// --- Rate limiting -----------------------------------------------------------------------
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${APP}/login`);
  let limited = false;
  for (let i = 0; i < 5 && !limited; i++) {
    await page.fill('input[name="email"]', `ratelimit.${run}@innocean.eu`);
    await page.click("text=Email me a sign-in link");
    await page.waitForSelector("text=/a sign-in link is on its way|Too many/");
    limited = (await page.locator("text=Too many").count()) > 0;
    if (!limited) await page.goto(`${APP}/login`);
  }
  assert.ok(limited, "repeated sign-in links were never slowed down");
  await ctx.close();
  ok("repeated sign-in link requests are rate limited");
}

// --- Sign out ends the session ---------------------------------------------------------
{
  await p.goto(`${APP}/jobs`);
  await p.click('button:has-text("Sign out")');
  await p.waitForURL(/\/login/);
  const left = (await producer.context.cookies()).filter((c) => c.name.startsWith("sb-") && c.value);
  assert.equal(left.length, 0);
  await p.goto(`${APP}/jobs`);
  assert.match(p.url(), /\/login/);
  ok("sign out clears the session cookie and the app asks to sign in again");
}

await browser.close();
console.log(`\nAll ${passed} security checks passed.`);
