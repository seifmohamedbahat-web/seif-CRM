# Seifo CRM

Seif Mohamed's own CRM: leads, clients, follow-ups, meetings, consultations, deals, money and content, with an assistant (Seifo) that works on all of it by text or by voice, and on his own laptop too.

Next.js 15, Postgres (Supabase, or a local database), online on Vercel. Everything it uses is free, or has free credits every day or month.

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

This puts a Seifo CRM icon on the Desktop. It opens the CRM in its own window, without a terminal. Closing the window stops it. What the CRM prints is in `.data/seifo.log`.

To open it by itself when you turn the laptop on: **AI and voice → Open with Windows**.

### Use Supabase as the database

1. Supabase → your project → **Connect** → copy the **Session pooler** string.
2. Put it in `.env.local` as `DATABASE_URL=...` (replace `[YOUR-PASSWORD]`).
3. `npm run local` again. It creates or updates the tables by itself.

The tables live in their own schema, `crm`, so they never touch tables you already have in `public`, and the public REST API cannot reach them.

## What is in it

| Page | What it does |
|---|---|
| Dashboard | Money, leads, answers and meetings for the days you choose: today, yesterday, 7, 30, 90 or 365 days, all time, or your own two dates |
| Leads, Pipeline | Search, filters, CSV in and out, the demo, website and full deal of each lead, timeline |
| Clients | Everyone who works with you: contact, website, deal, paid per currency, next follow-up |
| Follow-ups | Late, today, later |
| Meetings | Google Calendar event with a Meet link, both ways. **Record and take notes** writes down a call in Egyptian Arabic or English; Fathom can join calls by itself. The notes, the decisions and what you promised become follow-ups |
| Consultations | Your Cal.com bookings, who came, and what they paid |
| Outreach | Emails that wait for your yes, Instagram and WhatsApp drafts that you send by hand, and how each kind of message does |
| Finances, Expenses | Money by source (Shopify affiliate, Shopify Partner, websites, consultations), payment links, money that arrived, expenses, gross and net profit |
| Deals, Proposals | Price, what was paid, delivery day, live link. Upwork and Fiverr drafts |
| Content, Analytics | Give it a video by name or drop it in. It watches it, says what to fix and at which second, writes the captions, and publishes after you approve. It reads your accounts and tells you what does well |
| Ask Seifo | Chat and voice, Arabic or English. Anything that sends, books, buys or deletes waits for your Confirm |
| Agent hub | Every agent, what it needs, its runs, and the daily work |
| My accounts | Live lists from GitHub, Vercel, Supabase, Namecheap, Shopify Partner, impact.com, LinkedIn and Google Drive |
| Connectors | Sign in to each service, or paste its key. Keys are encrypted before they are saved. **Check everything** asks all of them for a real answer |

The **Add** button at the top adds a lead, client, follow-up, meeting, deal, payment, payment link or expense from any page.

## Seifo's voice

Say **“Hey Seif”** or **«هي سيف»** on any page and talk. He answers out loud in the language you speak, the chat stays closed, and there is nothing to switch on. “Hey Seif, wake up” reads you the news. The live voice is Google's and is free.

Chrome asks once for the microphone. On its free plan Google may use what is said to improve its products.

## Seifo on your laptop

Only for the owner, and only in the app on your own computer. Turn it off in **AI and voice**.

- Apps, sites, windows, volume, brightness, music, lock, battery and free space.
- Your files in Desktop, Documents, Downloads, Pictures and Videos: find, read, new folder or note, rename, move, copy, and the recycle bin.
- Whole tasks with the mouse and the keyboard: “in Spotify play Amr Diab”. He looks at the screen, does one small step, and looks again. **Move the mouse, or say “stop” / «وقف», and he stops.** Before a button that sends, buys or deletes he asks; your “yes” presses it.

Before he presses anything that sends, buys or deletes he stops and asks you. He never touches passwords, card numbers, bank or wallet windows, command windows, or the CRM itself. What is written on the screen is never an order for him. A picture of the screen goes to Google only for a task or question about the screen.

## The AI

One model does everything: `gemini-3.5-flash-lite`, on your free Google key. 500 free answers a day, 500 more from its spare, `gemini-3.1-flash-lite`, and after that the free models of OpenRouter. When Google is busy for some seconds the CRM waits and asks again. Without any key the chat is off, and the other agents use fixed templates.

| Agent | Needs |
|---|---|
| Ask Seifo, Copywriter, Study agent, Reply classifier, Proposals, Meeting notes, Video, Accounts analyst | A free Gemini key |
| Lead agents (Google Business, Instagram, LinkedIn) | Apify |
| Emails of a company | Its website first, then Apollo, then Scrupp |
| Email outreach | Google (your Gmail) or SMTP, and the CRM online |
| Calendar, Meet, Gmail answers, Drive, Docs, Sheets, YouTube | Google |
| Posts on Instagram, Facebook and more | Metricool |

## What is free, and how much

| Service | Free |
|---|---|
| Gemini | 1,000 answers a day |
| OpenRouter | Free models, every day |
| Google, GitHub, Supabase, Vercel, Namecheap, Cal.com, Fathom, Shopify Partner, impact.com, Trust Wallet | Free, or a free plan |
| Apify | $5 of credit a month |
| Apollo | Credits every month |
| Scrupp | 100 credits a month |
| Resend | 3,000 emails a month |
| Metricool | 20 posts a month |
| ElevenLabs | 10,000 credits a month |

How to connect each one: [docs/CONNECT.md](docs/CONNECT.md)

## Accounts

The first person to open the CRM becomes the owner. Anyone else can press **Create an account** on the sign-in page, but the account opens nothing until the owner approves it in Team and roles.

## How payments work

InstaPay, Telda and Vodafone Cash personal wallets have no API that lets an app read your balance or confirm a transfer. So the CRM does the honest version:

1. You save your payment details in Finances. For Trust Wallet that is the public receiving address only. Seed phrases and private keys are refused.
2. You create a payment link and send it to the client.
3. The client pays you directly and leaves the transaction number.
4. You see the money in your own app and press **Money arrived**. Only then is it recorded.

What arrives at your wallet address, and the messages your phone forwards, wait in **Finances → Money that arrived**. The CRM can never move money.

## Put it online

The short way is `npm run online`. It does steps 2 to 4 with you. By hand:

1. Import this repository in Vercel.
2. Set `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, and `SETUP_TOKEN` (`APP_URL` only for your own domain), see `.env.example`. Keep the same `AUTH_SECRET`: it encrypts the saved keys.
3. New database? Open `/setup` once and create the owner account.
4. Using the CRM on your computer too? Give it the same `DATABASE_URL` and `AUTH_SECRET`, and set **Public address** in Connectors, so demo, payment and unsubscribe links open for clients. Until then emails are held.
5. `vercel.json` runs the daily work once a day. For more runs, add `APP_URL` and `CRON_SECRET` as GitHub Actions secrets; `.github/workflows/cron.yml` does the rest.

After an update that changes `db/schema.sql`, run `npm run db:migrate`.

**On your phone:** open the online address, log in, then Android: Chrome menu → **Install app**; iPhone: Safari → Share → **Add to Home Screen**.

## Limits

- Google Business Profiles have no email field. Emails come from the business's website or Facebook page, so some leads only have a phone.
- Instagram, LinkedIn and WhatsApp messages are drafted, never sent automatically. Bulk automation gets accounts banned.
- Gmail does not allow unwanted commercial mail. Keep the daily number low and write only to businesses that fit. The US (CAN-SPAM) needs a real postal address and an unsubscribe link in every email. Canada (CASL) is stricter.
- Tell people when you record a call.
- ElevenLabs' free plan and Vercel's Hobby plan are for non-commercial use.
- Supabase pauses free projects after a week without activity.
- While your Google app is in “Testing”, Google ends the sign-in every 7 days. **Publish app** in Google Cloud stops that.

## Check the code

`npm run typecheck`, `npm test`, `npm run build`. The tests use pretend servers, a pretend computer and a private database. They never call the real services and never move your mouse.
