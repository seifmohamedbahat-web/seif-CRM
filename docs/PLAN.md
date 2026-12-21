# Plan → what was built (request by request)

| You asked for | Built | Status |
|---|---|---|
| CRM + full system, real backend, admin panel | Next.js 15 + Postgres/Supabase, 18 tables, RLS, 5 roles, invites, activity log, connections page | ✅ tested |
| UI/UX like seifo-portfolio.vercel.app | Same tokens: `#050505`, blue `#2563eb/#60a5fa`, cyan accent, Inter, tracked blue eyebrow labels, heavy tight headings, grid+glow background, rounded cards, glow primary buttons | ✅ |
| Agent 1: Instagram outreach leads (no website) | Apify Instagram search → accounts without a real site → email/phone from bio | ✅ logic tested on mock data · ⚠ live actor output unverified |
| Agent 2: Email leads (no website) | Apify Google Maps → no-website businesses → contact + email when present | ✅ same |
| Agent 3: daily cold email with a custom demo per company | Pipeline: ingest → demo → drafts → (approval) → send, capped, unsubscribe, stops on reply; cron daily | ✅ tested with SMTP mock |
| Agent 4: outreach messages on your Instagram account | **Drafts + manual-send queue** (copy → open profile → "I sent it"); no bulk automation | ⚠ deliberate deviation |
| Analytics from TikTok / Facebook / Instagram in the dashboard | Meta Graph (IG/FB) + Windsor.ai (TikTok) daily snapshots → charts + weekly report | ⚠ needs your tokens |
| Post content from footage you give it | Content calendar, captions per platform, publish via Meta Graph (needs public media URL) or Postiz | ⚠ needs your tokens |
| Voice agent "Seifo", like Jarvis, talks to you | Browser voice (Arabic/English, hands-free) everywhere + Bland phone call to +20 101 264 8914 for briefings | ✅ UI · ⚠ phone needs Bland key |
| Controls the whole device A→Z | Controls everything inside the CRM and connected accounts. **Not** your computer | ❌ not possible from a web app |
| Connect GitHub, Vercel, social, Drive, Google | Connections page: GitHub (2 tokens), Vercel, Meta, Windsor, Postiz, Google OAuth (Drive+Gmail), Apify, Hunter, Resend/SMTP, Cal.com, Bland — each with a Test button | ⚠ live APIs unverified |
| Lead database inside the CRM | `companies` + `contacts` + messages/demos/meetings/payments per lead | ✅ |
| Agent that edits your site on GitHub → Vercel redeploys | Builder: read files → PR → Vercel preview → Publish (merge) / Revert; never touches `main` directly; refuses `.env` files | ✅ tested vs GitHub mock |
| Second agent that builds client websites for leads | `create_demo` + `create_client_project` (repo from template in clients org, `site.config.json`, Vercel project, Drive folder) | ✅ tested vs mock |
| Zero cost | Free tiers: Supabase, Vercel Hobby, Gemini/Groq (AI), Apify $5 credit, Resend 100/day, Cal.com, Postiz self-host. Template mode works with no AI key at all | ⚠ see limits |
| Everything today | Built and tested today; going live needs ~30 min of account setup (README) | ✅ |
