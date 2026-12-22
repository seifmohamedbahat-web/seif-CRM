# Connect your accounts

Everything below is pasted in the CRM under **Connections** (encrypted before it is saved). The box **Paste any key** at the top knows which service most keys are from, saves them and tries them at once. You can also set the same names as environment variables; those win.

Replace `YOUR-APP` with your address. On your own computer that is `http://localhost:3000`.

## 0. AI: Claude, Gemini or ChatGPT
Create a key at https://platform.claude.com/settings/keys, then Connections → **Claude** → Connect. The key is checked before it is saved.

## Install it on your phone
A phone only installs a page that has an https address, so the CRM has to be online first. One command does it:

```
npm run online
```

It asks for your Supabase address (hidden while you paste), moves your data there, and points this computer at the same database. If you have signed in to the Vercel program (`vercel login`), it then offers to put the CRM online by itself and prints the address. Otherwise it copies the settings Vercel needs and prints the steps.

To be asked only for the password, give it the address without one: `npm run online -- --yes --db=postgresql://postgres.YOUR-PROJECT@YOUR-POOLER.supabase.com:5432/postgres`. `--yes` puts it online without asking.

On the phone:
1. Open the address it printed and log in with the same email and password.
2. Android: Chrome menu → **Install app**. iPhone: Safari → Share → **Add to Home Screen**. From here on open it from its icon.
3. Menu → **Notifications** → **Turn on for this device**. On iPhone this works only from the icon.
4. Allow the microphone the first time you press **Talk**.

These stay on your own computer: Claude Code (Builder), videos and computer control. GitHub and Vercel through “this computer's sign-in” work there too; for the phone, paste a token for each in Connections.

## 1. Facebook + Instagram (Meta): inside the CRM, no env vars
1. Instagram → Settings → **Account type → Professional (Business/Creator)**, and link it to a Facebook **Page** (Page → Linked accounts).
2. https://developers.facebook.com/apps/creation/ → use case **Other** → type **Business** → create. Settings → Basic → copy **App ID** + **App secret**.
3. https://developers.facebook.com/tools/explorer/ → choose your app → *Generate Access Token* → tick `pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, instagram_manage_insights, business_management` → approve your Page + Instagram.
4. CRM → **Admin → Connections → Connect Facebook + Instagram** → paste App ID, App secret, token → done. It stores a non-expiring Page token (encrypted) and finds your Page + Instagram IDs itself.
Your own accounts work in the app's *Development* mode: **no app review** needed. Videos from your computer are sent to Meta directly. Images need a public address.

## 2. TikTok
1. https://developers.tiktok.com/apps → create an app. Add **Login Kit**, **Display API** and **Content Posting API**.
2. Login Kit: choose **Desktop** for the CRM on your computer (**Web** for the online one) and add the redirect address shown at the bottom of Connections.
3. While TikTok has not reviewed the app, use its **Sandbox** and add your own TikTok account there as a target user.
4. Connections → **TikTok** → paste the client key and secret → **Connect TikTok**.

A video you publish goes to your TikTok inbox as a draft. You open TikTok, add the caption and post it. TikTok keeps at most five waiting drafts per day.

## 3. Google (Calendar, Meet, Gmail, Drive, YouTube)
1. https://console.cloud.google.com → new project → **APIs & Services → Library**: enable **Google Calendar API**, **Google Drive API**, **Gmail API** and **YouTube Data API v3**.
2. **OAuth consent screen** → External → add your Gmail as a *test user* → later click **Publish app** (otherwise Google expires the connection every 7 days). Unverified warning on first login is normal for your own app: *Advanced → continue*.
3. **Credentials → Create OAuth client ID → Web application** → redirect URI: `https://YOUR-APP/api/google/callback` (and `http://localhost:3000/api/google/callback` for your computer).
4. Connections → Google → paste both values → **Connect Google**. If you connected before Calendar was added, press **Reconnect**. The same goes for YouTube.
5. YouTube keeps videos uploaded by a new Google project private until Google has checked the project. You can switch each one to public in YouTube Studio.

## 4. GitHub (Builder agent edits your site)
Quickest, on your own computer: Connections → **GitHub: your repos** → **Use this computer's sign-in**. It uses the GitHub sign-in Git already has; nothing is saved. That sign-in reaches all your repos, so use a token when you want to allow fewer.

Two tokens on purpose (https://github.com/settings/personal-access-tokens/new):
- `GITHUB_TOKEN_HQ` → only your portfolio repo (+ CRM repo): **Contents: R/W, Pull requests: R/W, Deployments: Read, Metadata: Read**.
- `GITHUB_TOKEN_CLIENTS` → only your clients org: same permissions + **Administration: R/W** (to create repos from your template). If GitHub refuses repo creation with a fine-grained token, use a classic token with `repo` scope for this one.
Then CRM → **Brand & site**: set *My site* repo (`you/portfolio`) and *Clients* org + template repo. Your portfolio is already connected to Vercel, so every PR gets a preview automatically.

## 5. Vercel
Quickest, on your own computer: run `vercel login` once, then Connections → **Vercel** → **Use this computer's sign-in**. Or with a token:

https://vercel.com/account/tokens → create token → `VERCEL_TOKEN` (+ `VERCEL_TEAM_ID` if you use a team). Install the **Vercel GitHub app** on the clients org so new client projects can link to their repos.

## 6. Email
**Cold emails to leads** go out from your own Gmail. Two things are needed: Google connected (section 3) and the CRM online, so the demo and unsubscribe links open for other people. You approve every email in Outreach. The CRM sends up to the daily cap (Brand & site → Outreach, 15 to start), reads the answers before every run, stops writing to anyone who answered, unsubscribed or has a dead address, and counts the days of a follow-up from when the email before it really went out.

Gmail allows about 500 emails a day and does not allow unwanted commercial mail. Many spam reports can limit your account, so keep the number low and write only to businesses that fit. To protect your main address later, get a mailbox on a separate domain and fill in the `SMTP_*` values: the CRM then writes from that one by itself.

**Emails to you** (new lead, new client, payment) go through Resend or Gmail. Resend is never used for leads: its rules forbid cold email.

## 7. Namecheap
Connections → Namecheap → type your domain names in the first box, for example `shop.com, other.net`. My accounts then shows when each one renews, from the public domain registry. No key is needed, and it works online too.

Namecheap opens its API only to some accounts (it asks for a minimum balance, number of domains or past spending). If yours shows it: Profile → Tools → **API Access** → turn it on, whitelist the public IP address the CRM runs from, and paste your username, the key and that IP. The CRM only reads your domain list. On Vercel the outgoing IP changes, so this way works only from your computer.

## 8. Supabase projects
https://supabase.com/dashboard/account/tokens → create a token → Connections → **Supabase (all your projects)**. This only fills My accounts; the CRM's own database is `DATABASE_URL`.

Each row in **Connections** has a **Test** button, and **Check everything** at the top asks all of them for a real answer.

## 9. Claude Code (Builder and Demo builder)
Install Claude Code, run `claude auth login` in a terminal and choose your Claude subscription (or add API credit at platform.claude.com). The CRM finds it by itself. The Builder runs only on Claude Code, with its own models: Sonnet, Opus, Haiku and Fable (Fable needs usage credits). `claude update` brings newer ones. **Test Claude Code** on the Builder page asks it one real question. To pay with the Claude key saved in Connections instead, turn that on in AI and voice.

## 10. Gemini and ChatGPT
Gemini key: aistudio.google.com/apikey. OpenAI key: platform.openai.com/api-keys. Paste them in Connections, then pick models in AI and voice.

## 11. ElevenLabs (Seifo's voice)
elevenlabs.io → Settings → API keys. Allow Text to Speech and Voices (read). Pick the voice in AI and voice.

## 12. LinkedIn (your account)
1. linkedin.com/developers/apps → Create app. LinkedIn asks for a company page to attach it to.
2. Products tab: add **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn**.
3. Auth tab: copy the Client ID and Secret into Connections, and add the redirect URL shown at the bottom of the Connections page.
4. Press **Connect LinkedIn**. The sign-in lasts 60 days.

It can post to your profile. LinkedIn does not let apps send private messages, so those are drafts you send by hand.

## 13. Shopify Partner
Dev Dashboard → Organization settings → Users → Security → Partner API clients. Give it financial access, then paste the token and your Partner ID (the number in your partners.shopify.com address).

## 14. Google Sheets and Docs
Same Google connection as step 3. In Google Cloud also enable **Google Sheets API** and **Google Docs API**. Google Keep has no API for personal accounts, so notes are saved as Google Docs.

## 15. impact.com (affiliate)
1. app.impact.com → your profile picture → **Settings → Technical → API** → **Create Access Token**.
2. On the Scopes step switch on three groups and tick these lines: **Actions** → Retrieve actions; **Programs** → Retrieve programs and Retrieve campaigns (the CRM reads campaigns); **Tracking Links** → Create tracking link, if Seifo should make links for you. Leave everything else off.
3. Copy the **Account SID** and **Auth Token** into Connections → **impact.com**. They are checked before they are saved.

My accounts then shows your commissions and programs. Ask Seifo “how much did I make from impact.com?” or “give me my Shopify affiliate link”.

## 16. Money that arrives
Nothing here signs in to your money or can move it. What arrives waits in **Finances → Money that arrived** until you add it as income.

- **Crypto:** Finances → How clients pay you → Crypto wallet → your public receiving address. USDT on TRON (TRC20) and Bitcoin work at once. USDT and USDC on Ethereum need a free Etherscan key. Only the real coin contracts count, because scammers send worthless tokens with the same name.
- **Vodafone Cash, InstaPay, Telda, banks:** they have no API for personal accounts, but they send a message when money arrives. When the CRM is online, Finances shows a private address. Your phone sends those messages there: on iPhone with a Shortcuts automation, on Android with an app that forwards SMS or notifications. Codes, adverts and money going out are dropped and never saved.

## 17. Apollo
Create a key at https://app.apollo.io/#/settings/integrations/api, allow people search and people enrichment, and paste it in Connections → **Apollo**. On a lead with its own website press **Find emails**. Searching is free; each email found costs one Apollo credit. A free Apollo account needs a work email address to use the API.
