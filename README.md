# Seifo CRM

Seif Mohamed's own CRM: leads, clients, follow-ups, meetings, finances and projects, with an assistant (Claude, Gemini or ChatGPT) that can work on all of it, by text or by voice.
Next.js 15, Postgres (Supabase or a local database), deployable on Vercel.

## Run it on your computer

```
npm install
npm run local
```

Open http://localhost:3000 and create the owner account. Nothing else is needed: without a `DATABASE_URL` it uses a private database in `.data/`.

### As a desktop app (Windows)

```
npm run desktop
```

This puts a Seifo CRM icon on the Desktop. It opens the CRM in its own window, without a terminal; closing the window stops it. What the CRM prints is in `.data/seifo.log`. While it is open it listens for “Hey Seifo” or “Hey Seif, wake up”. The second one reads you the news: new leads, clients, access requests, finished work and what is due.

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
| Content | Give it a video by name or drop it in. It checks the sound, size and cuts, says what to fix and at which second, writes the captions, and publishes after you approve. It also reads your accounts and tells you what does well |
| Notifications | The bell, email and phone alerts for access requests, new leads, new clients, replies, payments and finished agent work. Choose which ones are emailed |
| Money that arrived | Crypto transfers and the messages of Vodafone Cash, InstaPay, Telda and your bank, matched to your payment links |
| Expenses | Write down what you spend, choose a category or write your own, and see gross and net profit per month, year or all time |
| Projects, Proposals, Analytics | Client work, Upwork and Fiverr drafts, numbers |
| Ask Seifo | Chat and voice (Arabic or English), with any model you connected. Say “Hey Seifo” or «يا سيفو» and it answers out loud. On your own computer it can open apps, sites and files. Anything that sends, books, merges or costs money waits for your Confirm |
| Builder | Claude Code builds new sites on your computer; live sites change through GitHub pull requests and Vercel previews |
| My accounts | Live lists from GitHub, Vercel, Supabase, Namecheap, Shopify Partner, impact.com, LinkedIn and Google Drive |
| Connections | Paste keys here. They are encrypted before they are saved. Each row has a Test button |

The **Add** button at the top adds a lead, client, follow-up, meeting, project, payment, payment link or expense from any page.

## What each agent needs

| Agent | Needs | Without it |
|---|---|---|
| Assistant, Copywriter, Study agent, Reply classifier, Proposals | A Claude, Gemini or OpenAI key | Chat is off; the others use fixed templates or keyword rules |
| Lead agents (Google Business, Instagram, LinkedIn) | `APIFY_TOKEN` | They do not run |
| Email outreach | Google (your Gmail) or SMTP | Approved emails wait |
| Builder, Demo builder | Claude Code installed and signed in on this computer | Demos use templates |
| Builder on live sites | `GITHUB_TOKEN_HQ`, plus Vercel for previews | It does not run |
| Natural voice | ElevenLabs or OpenAI key | The browser voice. Edge has Egyptian Arabic, Chrome does not |
| Video analysis | A Gemini key (it watches and listens). With Claude it sees pictures only. ffmpeg on this computer for the technical check | Technical check only |
| Notification emails | Resend, SMTP or Google | The bell still works |
| Calendar, Meet, Gmail replies | Google OAuth client | Meetings are kept in the CRM only |

Choose the model for each job in **AI and voice**, or switch inside a chat. Defaults: `claude-sonnet-5-6` for chat and writing, `claude-opus-5-6` for code, `claude-haiku-5-5` for classifying.

## Accounts

The first person to open the CRM becomes the owner. Anyone else can press **Create an account** on the sign-in page, but the account opens nothing until the owner approves it in Team and roles.

## Computer control

Only for the owner, only when the CRM runs on their own computer, and only from a fixed list: open apps, sites and files, find files, volume, music, lock the screen. Unknown sites, opening a file and letting Claude Code work in a folder wait for Confirm. It cannot delete files, shut down or run commands. Turn it off in AI and voice.

## How payments work

InstaPay, Telda and Vodafone Cash personal wallets have no API that lets an app read your balance or confirm a transfer. So the CRM does the honest version:

1. You save your payment details in Finances. For crypto that is the public receiving address only; seed phrases and private keys are refused.
2. You create a payment link and send it to the client.
3. The client pays you directly and leaves the transaction number.
4. You see the money in your own app and press **Money arrived**. Only then is it recorded.

Automatic confirmation needs a merchant account with a payment gateway (for example Paymob).

## Put it online

The short way is `npm run online`; it does steps 2 to 4 with you. By hand:

1. Import this repository in Vercel.
2. Set `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, and `SETUP_TOKEN` (`APP_URL` only for your own domain) (see `.env.example`). Keep the same `AUTH_SECRET`: it encrypts the saved keys.
3. New database? Open `/setup` once and create the owner account.
4. Using the CRM on your computer too? Give it the same `DATABASE_URL` and `AUTH_SECRET`, and set **Public address** in Connections, so demo, payment and unsubscribe links open for clients. Until then emails are held.
5. `vercel.json` runs the daily work once a day. For more runs, add `APP_URL` and `CRON_SECRET` as GitHub Actions secrets; `.github/workflows/cron.yml` does the rest.

After an update that changes `db/schema.sql`, run `npm run db:migrate`.

Step-by-step for every service: [docs/CONNECT.md](docs/CONNECT.md)

## Limits

- Google Business Profiles have no email field. Emails come from the business's Facebook page, so some leads only have a phone.
- Instagram, LinkedIn and WhatsApp messages are drafted, never sent automatically. Bulk automation gets accounts banned.
- Cold email needs its own domain with SPF, DKIM and DMARC. Do not use your main address. The US (CAN-SPAM) needs a real postal address and an unsubscribe link in every email. Canada (CASL) is stricter: a business must have published its email with no “do not contact” note, and the message must fit its work.
- Vercel's Hobby plan is for non-commercial use.
- Supabase pauses free projects after a week without activity.

## Check the code

`npm run typecheck`, `npm test`, `npm run build`. The tests use fake Claude and Google servers and a private database; they never call the real services.
