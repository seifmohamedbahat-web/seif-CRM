# Seifo CRM

Seif Mohamed's own CRM: leads, clients, follow-ups, meetings, finances and projects, with a Claude-powered assistant that can work on all of it.
Next.js 15, Postgres (Supabase or a local database), deployable on Vercel.

## Run it on your computer

```
npm install
npm run local
```

Open http://localhost:3000 and create the owner account. Nothing else is needed: without a `DATABASE_URL` it uses a private database in `.data/`.

### Use Supabase as the database

1. Supabase → your project → **Connect** → copy the **Session pooler** string.
2. Put it in `.env.local` as `DATABASE_URL=...` (replace `[YOUR-PASSWORD]`).
3. `npm run local` again. It creates or updates the tables by itself.

On Supabase the tables live in their own schema, `crm`, so they never touch tables you already have in `public`, and the public REST API cannot reach them.

## What is in it

| Page | What it does |
|---|---|
| Dashboard | Funnel, follow-ups due, drafts waiting for you, money in |
| Leads, Pipeline | Search, filters, CSV import and export, edit details, timeline |
| Clients | Everyone who works with you: contact, projects, paid per currency, next follow-up |
| Follow-ups | Late, today, later. Done, tomorrow, next week |
| Meetings | Google Calendar event with a Google Meet link, two-way sync, Cal.com bookings |
| Outreach | Approval queue for emails; Instagram and WhatsApp drafts you send by hand |
| Finances | Payments, expenses, payment links for InstaPay, Vodafone Cash, Telda, crypto or bank |
| Projects, Proposals, Content, Analytics | Client work, Upwork and Fiverr drafts, content calendar, numbers |
| Ask Seifo | Chat and voice (Arabic or English). Anything that sends, books, merges or costs money waits for your Confirm |
| Builder | Edits your sites through GitHub pull requests and Vercel previews |
| My accounts | Live lists from GitHub, Vercel, Supabase, Namecheap and Google Drive |
| Connections | Paste keys here. They are encrypted before they are saved. Each row has a Test button |

The **Add** button at the top adds a lead, client, follow-up, meeting, project, payment, payment link or expense from any page.

## What each agent needs

| Agent | Needs | Without it |
|---|---|---|
| Assistant, Copywriter, Reply classifier, Proposals | `ANTHROPIC_API_KEY` | Chat is off; the others use fixed templates or keyword rules |
| Lead agents (Google Maps, Instagram) | `APIFY_TOKEN` | They do not run |
| Email outreach | Resend or SMTP | Approved emails wait |
| Builder | `GITHUB_TOKEN_HQ`, plus Vercel for previews | It does not run |
| Calendar, Meet, Gmail replies | Google OAuth client | Meetings are kept in the CRM only |

Models: `claude-sonnet-5-6` for chat and writing, `claude-opus-5-6` for code, `claude-haiku-5-5` for classifying. Change them with `LLM_MODEL_SMART`, `LLM_MODEL_CODE`, `LLM_MODEL_FAST`.

## How payments work

InstaPay, Telda and Vodafone Cash personal wallets have no API that lets an app read your balance or confirm a transfer. So the CRM does the honest version:

1. You save your payment details in Finances. For crypto that is the public receiving address only; seed phrases and private keys are refused.
2. You create a payment link and send it to the client.
3. The client pays you directly and leaves the transaction number.
4. You see the money in your own app and press **Money arrived**. Only then is it recorded.

Automatic confirmation needs a merchant account with a payment gateway (for example Paymob).

## Put it online

1. Import this repository in Vercel.
2. Set `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, `SETUP_TOKEN` and `APP_URL` (see `.env.example`). Keep the same `AUTH_SECRET`: it encrypts the saved keys.
3. Open `/setup` once and create the owner account.
4. `vercel.json` runs the daily work once a day. For more runs, add `APP_URL` and `CRON_SECRET` as GitHub Actions secrets; `.github/workflows/cron.yml` does the rest.

After an update that changes `db/schema.sql`, run `npm run db:migrate`.

Step-by-step for every service: [docs/CONNECT.md](docs/CONNECT.md)

## Limits

- Instagram and WhatsApp messages are drafted, never sent automatically. Bulk automation gets accounts banned.
- Cold email needs its own domain with SPF, DKIM and DMARC. Do not use your main address.
- Vercel's Hobby plan is for non-commercial use.
- Supabase pauses free projects after a week without activity.

## Check the code

`npm run typecheck`, `npm test`, `npm run build`. The tests use fake Claude and Google servers and a private database; they never call the real services.
