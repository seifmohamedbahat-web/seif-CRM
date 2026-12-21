# Seifo — Agency OS (CRM + AI agents)

Seif Mohamed's own CRM, lead-gen machine and voice agent. Next.js 15 + Postgres (Supabase), deployed on Vercel.
UI follows the portfolio at seifo-portfolio.vercel.app (dark `#050505`, blue `#2563eb`, Inter, tracked uppercase labels).

## What it does

| Area | What's real in the code |
|---|---|
| **Leads** | Table with search/filters/sort/CSV import+export, lead page with timeline, pipeline board, 15 statuses (leads are never deleted) |
| **Lead agent · Email** | Apify Google Maps → keeps businesses **without a real website** → saves company + contact (emails from Maps data when present) |
| **Lead agent · Instagram** | Apify Instagram search → business accounts with no real website (Linktree/WhatsApp links count as "no site") → pulls email/phone from the bio |
| **Demo builder** | Per-lead demo site at `/demo/<slug>` (AR/EN, RTL, themed by industry), AI-written copy that is **forbidden from inventing reviews/prices/stats**, tracks opens, 3+ opens = "hot lead" |
| **Copywriter** | Cold email day 0/3/7 + DM drafts in Egyptian Arabic / Gulf Arabic / English, <90 words, demo link, one question |
| **Cold-email outreach** | Approval queue → daily cap → sends via Resend or SMTP → `List-Unsubscribe` one-click + footer → stops on reply/unsubscribe/meeting |
| **Instagram/WhatsApp outreach** | Drafts + *Copy → Open profile → I sent it* queue. **Not automated on purpose** (see below) |
| **Replies** | Webhook `/api/webhooks/reply`, Gmail sync, or paste-in → classified (interested / question / not now / not interested / unsubscribe) → sequence stops → reply drafted with your booking link |
| **Meetings** | Cal.com webhook (HMAC-verified) → `meeting_booked`; confirm / attended / no-show |
| **Money** | Deposits & balances; logging a deposit moves the lead to `deposit_paid` |
| **Proposals** | Paste Upwork/Fiverr job → proposal + short Fiverr version + screening answers (**draft only, never submitted**) |
| **Content** | Calendar (written → designed → approved → published), captions per platform, publish via Meta Graph API (IG/FB) or Postiz |
| **Analytics** | Funnel, daily social snapshots (Meta + Windsor.ai/TikTok), weekly report in Egyptian Arabic |
| **Builder agent** | Chat that edits your portfolio **through a GitHub PR → Vercel preview → Publish / Revert**; creates client projects (repo from template in the *clients* org + Vercel project + Drive folder) |
| **Seifo (voice)** | Floating orb on every page + full page. Speak or type, Arabic or English, hands-free mode, answers spoken back. Same tools and same permissions as you |
| **Admin** | Roles (Owner / Sales / Leads / Content / Client builder), invites, activity log, connections page with live tests, brand/outreach settings |
| **Security** | Every server action, API route **and agent tool** checks the role server-side; RLS enabled on every table; secrets only in env vars; Client builder physically cannot use the HQ GitHub token |

## Deploy (all free tiers)

1. **Supabase** → New project (Frankfurt) → Project Settings → Database → copy the **Transaction pooler** connection string (port 6543).
2. **GitHub** → push this folder to a repo in your own org (e.g. `seif-hq/agency-os`).
3. **Vercel** → Import that repo → add env vars (see `.env.example`). Minimum to boot:
   `DATABASE_URL`, `AUTH_SECRET`, `APP_URL`, `CRON_SECRET`. For real AI add `GEMINI_API_KEY` (free).
4. Deploy, then open `https://<your-url>/setup` → create the owner account (this also creates all tables).
   Or locally: `npm run db:setup` with `DATABASE_URL` in `.env.local`.
5. Log in → **Admin → Connections** and add the rest one by one (each row tells you which env var and where to get it, with a **Test** button).
6. **Cron**: `vercel.json` runs the whole pipeline daily. For several runs a day (free), add repo secrets `APP_URL` + `CRON_SECRET` and use `.github/workflows/cron.yml`.
7. **Webhooks**: Connections page lists the exact URLs for Cal.com, reply email and Google OAuth.

Run locally: `cp .env.example .env.local`, fill `DATABASE_URL` + `AUTH_SECRET`, `npm i`, `npm run db:setup`, `npm run dev`.

## Connect accounts / install as an app
See `docs/CONNECT.md` (Meta wizard is built into the Connections page; PWA install works on phone and desktop).

## Daily loop

`research` (Apify runs start) → `process` (ingest runs, build demos, draft outreach for every lead with a channel) → *you approve* → `send` (approved emails within today's cap) → `brief` (summary, optional phone call).
Turn on **Agents → Daily automation** and set the searches. Leave **auto-approve OFF** until replies look healthy.

## Honest limits

- **Cold email needs its own setup.** Use a *separate lookalike domain* with SPF/DKIM/DMARC, warmed up for ~2 weeks, via Resend (free 100/day) or SMTP. Never cold-email from your main domain or personal Gmail.
- **Instagram/WhatsApp DMs are drafted, not auto-sent.** There is no official API for cold DMs, and bulk automation gets accounts banned — your own plan lists this as a hard rule.
- **"Controls my whole computer"** is not possible from a web app. Seifo controls everything *inside the CRM and the connected accounts* (GitHub, Vercel, Drive, Gmail, Meta…). Real desktop control needs a local app (e.g. Claude desktop/computer-use) — a separate piece.
- **Phone calls**: optional outbound briefing call to your number via Bland (pay per minute, free signup credit). Two-way "do things by phone" is not wired.
- **Vercel Hobby is non-commercial.** Free is fine to build/test; move to Pro ($20) before you send demos to real clients, as your own plan says.
- **Free-tier realities**: Supabase free pauses after a week of inactivity; Apify's free $5 ≈ a few hundred leads/month; Gemini free tier has rate limits.
- Leads without any email get DM/WhatsApp drafts — businesses with no website rarely have a domain email, so expect most leads there.

## Test status

Verified end-to-end in a sandbox with a real Postgres and mock Apify / LLM / SMTP / GitHub / Vercel servers: login + lockout messages, research → ingest (website owners excluded), demo build, drafting, approval, SMTP delivery with unsubscribe headers, reply webhook + classification + sequence stop, Cal.com signature check + status change, one-click unsubscribe + suppression, daily cron stage, DM queue, content + proposals, chat tool-calling loop, RBAC (page redirects, tool refusals, scoped leads, instant disable), Builder PR → preview → publish → revert, client project creation.
**Not yet exercised against live accounts** (needs your keys): real Apify actor output shape, Meta Graph publishing, Postiz, Windsor, Google OAuth/Drive/Gmail, Bland, and the real GitHub/Vercel APIs. Each has a **Test** button in Connections — run those first and tell me what fails.
LLM model IDs are defaults (`gemini-2.5-flash`, `llama-3.3-70b-versatile`, …); override with `LLM_MODEL_FAST` / `LLM_MODEL_SMART` if a provider renames one.

## Layout

```
db/schema.sql            all tables + RLS (idempotent)
src/lib/                 auth, rbac, llm, settings, integrations/*, agents/* (leads, demo, copy, outreach, classify, proposals, content, analytics, pipeline, tools, chat)
src/actions/             server actions (auth, crm, admin) — each checks the role
src/app/(app)/           dashboard, leads, outreach, agents, builder, content, proposals, analytics, settings/*
src/app/demo/[slug]      public demo sites     src/app/unsubscribe/[token]  public opt-out
src/app/api/             chat, cron, webhooks (reply, cal), unsubscribe, demo view, google oauth, csv export
```
