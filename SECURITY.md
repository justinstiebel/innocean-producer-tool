# Security

How the producer tool is protected, and what must be set by hand in the
hosted services before launch.

## How access works

- Sign-in is passwordless: Microsoft (Entra ID) or a one-time email link.
  Only addresses on the allowlist (`allowed_email_domains`, `allowed_emails`)
  get an account. Password sign-ins never receive a session
  (`custom_access_token_hook`).
- Every table has row-level security. People see a job only if they are on
  its team; admins (Head of Production) see all. The app never uses the
  service-role key.
- Writable columns are limited per table, so ids, timestamps, `created_by`,
  `added_by`, `is_admin`, file sizes and types can't be set from outside.
- Files sit in a private bucket. Uploads go through a one-time link issued by
  the server after checking role, type and size; the server then checks the
  file's first bytes and deletes anything that doesn't match. Downloads use
  60-second signed links and always download as attachments.
- Session cookies are HttpOnly, SameSite=Lax and Secure on HTTPS.
- Every response carries CSP, HSTS (on HTTPS), nosniff, X-Frame-Options,
  Referrer-Policy and Permissions-Policy headers. Plain HTTP is redirected.
- Cross-site POSTs are refused. Sign-in and writes are rate limited.
- Security events are logged as JSON lines with a `security_event` field
  (emails and IPs are hashed). Data changes are in the `audit_log` table.

## Tests

- `npm test`: unit tests, including redirects, file checks, headers.
- `npm run test:db`: database access rules on a throwaway Postgres.
- `npm run test:security`: attack checks against a local stack
  (`npx supabase start`, then `npm run build && npm start`). Never run it
  against the live site.

## Before launch (hosted Supabase dashboard)

1. Authentication > Sign In / Providers > Email: **Confirm email ON**.
2. Authentication > Hooks: enable **Customize access token** with
   `public.custom_access_token_hook`.
3. Authentication > Providers > Azure: set the **Azure Tenant URL** to
   Innocean's tenant (`https://login.microsoftonline.com/<tenant-id>`), not
   `common`, so only Innocean's directory can sign in.
4. Authentication > URL Configuration: Site URL = the live https address;
   redirect URLs = exactly `https://<live-domain>/auth/callback**`. Remove
   localhost.
5. Authentication > Email: email OTP expiry 900 s, a custom SMTP sender on
   an Innocean or CPL domain with SPF, DKIM and DMARC.
6. Authentication > Rate Limits: keep the defaults or lower; consider
   CAPTCHA (Turnstile) on sign-in.
7. Authentication > Sessions (Pro): inactivity timeout, e.g. 12 hours.
8. Database > Settings: **Enforce SSL** on; Network restrictions if possible.
9. Database > Backups: Point-in-time recovery, and try one restore.
10. Organization > Billing: spend cap on.

## Hosting

- Set `NEXT_PUBLIC_SITE_URL` to the https address. The app refuses to start
  in production without it, and the build refuses any `NEXT_PUBLIC_`
  variable that looks like a secret.
- Set `LOG_HASH_SALT` to a random value so log fingerprints can't be
  reversed by guessing.
- Add an alert on log lines with `security_event` (e.g. more than 20
  `auth.rate_limited` or `access.denied` in 10 minutes).
- The in-memory rate limiter is per server instance. If the app runs on
  many instances, move it to a shared store (e.g. Upstash Redis).

## If a key leaks

1. Supabase > Project Settings > API Keys: create a new secret or publishable
   key, then revoke the old one.
2. Update the hosting environment variables and redeploy.
3. Check `audit_log` and the security logs for the exposure window.
