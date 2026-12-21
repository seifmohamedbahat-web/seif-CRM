# Connect everything (all free) — step by step

Order that works best: **Vercel + Supabase → Google → GitHub → Meta → rest**. Env vars go in Vercel → Project → Settings → Environment Variables, then **Redeploy**.

## 0 · Install it as an app (phone / PC)
Open your deployed URL in Chrome/Edge/Safari → **Install Seifo as an app** chip (or browser menu → *Install* / iOS: Share → *Add to Home Screen*). It opens in its own window like a desktop/phone app. Runs locally too: `npm i && npm run dev`.

## 1 · Facebook + Instagram (Meta) — inside the CRM, no env vars
1. Instagram → Settings → **Account type → Professional (Business/Creator)**, and link it to a Facebook **Page** (Page → Linked accounts).
2. https://developers.facebook.com/apps/creation/ → use case **Other** → type **Business** → create. Settings → Basic → copy **App ID** + **App secret**.
3. https://developers.facebook.com/tools/explorer/ → choose your app → *Generate Access Token* → tick `pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, instagram_manage_insights, business_management` → approve your Page + Instagram.
4. CRM → **Admin → Connections → Connect Facebook + Instagram** → paste App ID, App secret, token → done. It stores a non-expiring Page token (encrypted) and finds your Page + Instagram IDs itself.
Your own accounts work in the app's *Development* mode — **no app review** needed. Publishing needs a **public image/video URL** (Meta downloads it).

## 2 · TikTok
Direct TikTok API posting needs an audited app, so: connect TikTok in **Windsor.ai** (free for one source) → copy its API key → env `WINDSOR_API_KEY` (stats flow into Analytics). To *post* to TikTok use Postiz (self-hosted, free) or post by hand from the Content page.

## 3 · Google (Drive + Gmail replies)
1. https://console.cloud.google.com → new project → **APIs & Services → Library**: enable **Google Drive API** and **Gmail API**.
2. **OAuth consent screen** → External → add your Gmail as a *test user* → later click **Publish app** (otherwise Google expires the connection every 7 days). Unverified warning on first login is normal for your own app: *Advanced → continue*.
3. **Credentials → Create OAuth client ID → Web application** → redirect URI: `https://YOUR-APP.vercel.app/api/google/callback`.
4. Env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` → redeploy → Connections → **Connect Google**.

## 4 · GitHub (Builder agent edits your site)
Two tokens on purpose (https://github.com/settings/personal-access-tokens/new):
- `GITHUB_TOKEN_HQ` → only your portfolio repo (+ CRM repo): **Contents: R/W, Pull requests: R/W, Deployments: Read, Metadata: Read**.
- `GITHUB_TOKEN_CLIENTS` → only your clients org: same permissions + **Administration: R/W** (to create repos from your template). If GitHub refuses repo creation with a fine-grained token, use a classic token with `repo` scope for this one.
Then CRM → **Brand & site**: set *My site* repo (`you/portfolio`) and *Clients* org + template repo. Your portfolio is already connected to Vercel, so every PR gets a preview automatically.

## 5 · Vercel
https://vercel.com/account/tokens → create token → `VERCEL_TOKEN` (+ `VERCEL_TEAM_ID` if you use a team). Install the **Vercel GitHub app** on the clients org so new client projects can link to their repos.

## 6 · Email sending (cold outreach)
Resend free (100/day): verify a **separate lookalike domain** → `RESEND_API_KEY` + `OUTREACH_FROM="Seif Mohamed <seif@yourlookalike.com>"`. Never your main domain or personal Gmail. Add the reply webhook shown in Connections.

## 7 · AI brain (free)
https://aistudio.google.com/apikey → `GEMINI_API_KEY`. Without any key the agents still work with built-in templates.

Each row in **Connections** has a **Test** button — green dot + passing test = connected.
