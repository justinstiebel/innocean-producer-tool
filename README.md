# INNOCEAN Production

One place for every INNOCEAN production job: briefings, timings, bids, agency costs, buyouts and treatment summaries, each versioned, plus a clean view the account team can take to the client.

Built by Creative Process Labs. INNOCEAN owns the code and the data.

## What's in it so far (phase 1: foundation)

- **Sign-in** with a Microsoft work account or a one-time email link. Only allowed email domains (`innocean.eu` to start) and named addresses can sign in.
- **Jobs** with job number, client, brand, campaign, status, bidding mode, net budget target, currency, cost approval and notes.
- **Team per job** with four roles:

  | Role | Can do |
  | --- | --- |
  | Producer | Everything on the job, including the team |
  | Account | Read the job and its files |
  | Creative | Read, and upload scripts and the creative brief |
  | Viewer | Read only |

  A Head of Production (admin) sees every job and is the only one who can delete a job.
- **Files** (briefs, scripts, bids, treatments, timings, contracts) in private storage, opened through short-lived links.
- **Activity log** of every change, upload and team change, written by the database and not editable.

Access rules are enforced in the database (row-level security), not only in the screens.

## Run it locally

Needs Node 22 and Docker.

```bash
npm install
npx supabase start            # local database, auth, storage and a test mailbox
cp .env.example .env.local    # then paste the publishable key from `npx supabase status`
npm run dev                   # http://localhost:3000
```

Sign-in emails land in the local test mailbox at http://127.0.0.1:54324.

## Tests

```bash
npm test                 # unit tests (forms, permissions, file names, formatting)
npm run test:db          # access rules on a throwaway Postgres 16 (needs Postgres server binaries)
SUPABASE_SECRET_KEY=... node scripts/e2e-local.mjs   # full browser run against `supabase start` + `npm run dev`
```

## Going live (not done yet)

1. Create a Supabase project in an EU region (Frankfurt) and run `npx supabase link` then `npx supabase db push`.
2. In Supabase Auth: set the site URL to the app's domain, add `https://<domain>/auth/callback` as a redirect URL, and turn on the Azure (Microsoft) provider with INNOCEAN's Entra app registration.
3. Add further allowed domains or single addresses in the `allowed_email_domains` and `allowed_emails` tables. Make the Head of Production an admin with `update profiles set is_admin = true where email = '...'`.
4. Host the app in the EU on a proper custom domain (Hyundai's firewall blocks generic hosting addresses), with the three variables from `.env.example`.

## Placeholders

INNOCEAN's brand files (logo, colours, typeface) haven't arrived yet. The look uses neutral placeholders in `src/app/globals.css` (`--brand-*`), so swapping them in is one file.
