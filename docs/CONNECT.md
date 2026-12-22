# Connect your accounts

Everything is in the CRM under **Settings → Connectors**. Each row says how the service is free. There are two ways in:

- **Sign in**: the service opens, you press Allow, and you come back. Nothing to copy.
- **Connect**: paste a key. The box **Paste your keys** at the top knows which service most keys are from, saves them and tries them at once.

Keys and sign-ins are encrypted before they are saved. You can also set the same names as environment variables; those win. **Check everything** asks all of them for a real answer.

Replace `YOUR-APP` with your address. On your own computer that is `http://localhost:3000`.

## 1. Gemini, the AI of everything
Make a free key at https://aistudio.google.com/apikey and paste it. The chat, the voice and every agent use it. There is no model to choose.

**OpenRouter** (press Sign in) answers with its free models when Google cannot.

## 2. Google: Calendar, Meet, Gmail, Drive, Docs, Sheets, YouTube
1. https://console.cloud.google.com → new project → **APIs & Services → Library**: enable **Google Calendar API**, **Google Drive API**, **Gmail API**, **Google Docs API**, **Google Sheets API** and **YouTube Data API v3**.
2. **OAuth consent screen** → External → add your Gmail as a *test user*. Later press **Publish app**, otherwise Google ends the sign-in every 7 days. The warning on the first login is normal for your own app: *Advanced → continue*.
3. **Credentials → Create OAuth client ID → Web application** → redirect addresses: `https://YOUR-APP/api/google/callback` and `http://localhost:3000/api/google/callback`.
4. Connectors → **Google** → paste both values, or drop the downloaded file in → **Sign in**.

YouTube keeps videos uploaded by a new Google project private until Google has checked the project. You can switch each one to public in YouTube Studio. Google Keep has no API for personal accounts, so notes are saved as Google Docs.

## 3. Facebook, Instagram and more, through Metricool
Metricool → connect your networks there (Instagram needs a Professional account). Then Connectors → **Metricool** → **Sign in**. The CRM reads your followers, posts and views, and publishes what you approved. The free plan has 20 posts a month and one brand.

A file has to have a public address for Metricool. For videos that are only on your laptop you can post by hand, or use your own Meta app: the steps are under the list in Connectors. Your own accounts work in the app's *Development* mode without a review.

## 4. TikTok
Quickest: connect TikTok inside Metricool. Or with your own app:

1. https://developers.tiktok.com/apps → create an app. Add **Login Kit**, **Display API** and **Content Posting API**.
2. Login Kit: choose **Desktop** for the CRM on your computer (**Web** for the online one) and add the redirect address shown in Connectors.
3. While TikTok has not reviewed the app, use its **Sandbox** and add your own TikTok account there as a target user.
4. Connectors → **TikTok** → paste the client key and secret → **Sign in**.

A video you publish goes to your TikTok inbox as a draft. You open TikTok, add the caption and post it.

## 5. LinkedIn
1. linkedin.com/developers/apps → Create app. LinkedIn asks for a company page to attach it to.
2. Products: add **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn**.
3. Auth: copy the Client ID and Secret into Connectors, and add the redirect address shown there.
4. Press **Sign in**. It lasts 60 days.

It can post to your profile. LinkedIn does not let apps send private messages, so those are drafts you send by hand.

## 6. Leads
- **Apify**: Sign in. $5 of credit every month for the lead agents.
- **Apollo**: Sign in. On a lead with its own website press **Find emails**. Each email found costs one Apollo credit.
- **Tomba**: Sign in. It finds the emails of a company from its website, 25 searches a month. It is asked only when the website and Apollo have none.

## 7. Email
**Cold emails to leads** go out from your own Gmail. Two things are needed: Google connected and the CRM online, so the demo and unsubscribe links open for other people. The CRM sends up to the daily cap (Brand and site), reads the answers before every run, and stops writing to anyone who answered, unsubscribed or has a dead address.

Gmail allows about 500 emails a day and does not allow unwanted commercial mail. Many spam reports can limit your account, so keep the number low. To protect your main address later, get a mailbox on a separate domain and fill in the `SMTP_*` values: the CRM then writes from that one by itself.

**Emails to you** (new lead, new client, payment) go through Resend (Sign in) or Gmail. Resend is never used for leads: its rules forbid cold email.

## 8. Meetings
- **The recorder of the CRM** needs nothing. Meetings → **Record and take notes**, choose the tab of the call and share its sound. It understands Egyptian Arabic and English.
- **Fathom** joins your Google Meet, Zoom and Teams calls by itself. Make a free account with your Google account, set Auto-capture to **All Meetings**, then Settings → **API Access** → make a key and paste it.

Tell people when you record a call.

## 9. Cal.com (consultations)
Press **Sign in**, then Allow. Your bookings, with the guest and the price, come into **Consultations** by themselves. The CRM can only read them.

## 10. Money
- **Shopify Partner:** Dev Dashboard → Organization settings → Users → Security → Partner API clients. Give it financial access, then paste the token and your Partner ID (the number in your partners.shopify.com address).
- **Shopify affiliate (impact.com):** app.impact.com → your profile picture → **Settings → Technical → API** → **Create Access Token**, with read access to Actions and Programs, and write access to Tracking Links if Seifo should make links for you. Paste the **Account SID** and **Auth Token**.
- **Trust Wallet:** open the coin in the app → **Receive** → copy the address → paste it. The CRM knows the network from the address (Ethereum, BNB Smart Chain, TRON, Bitcoin). Only the public address, never the secret words. Only the real coin contracts count, because scammers send worthless tokens with the same name.
- **Vodafone Cash, InstaPay, Telda, banks:** they have no API for personal accounts, but they send a message when money arrives. Finances shows a private address. Your phone sends those messages there: on iPhone with a Shortcuts automation, on Android with an app that forwards SMS or notifications. Codes, adverts and money going out are dropped and never saved.

Nothing here signs in to your money or can move it.

## 11. GitHub, Vercel, Supabase, Namecheap
- **GitHub** and **Vercel**, on your own computer: **Use this computer's sign-in**. It uses the sign-in that Git and the Vercel program already have; nothing is saved. For the online copy paste a token.
- **Supabase:** Sign in. It only fills My accounts; the CRM's own database is `DATABASE_URL`.
- **Namecheap:** type your domain names, for example `shop.com, other.net`. My accounts then shows when each one renews. No key is needed.

## 12. Voice
The live conversation is Google's and needs only the Gemini key. **ElevenLabs** (Sign in) reads texts out with its voices, 10,000 credits a month. When they are used up, Gemini reads.

## On your phone
A phone only installs a page that has an https address, so the CRM has to be online first:

```
npm run online
```

It asks for your Supabase address (hidden while you paste), moves your data there, and points this computer at the same database. If you have signed in to the Vercel program (`vercel login`), it then offers to put the CRM online by itself and prints the address.

1. Open the address on the phone and log in with the same email and password.
2. Android: Chrome menu → **Install app**. iPhone: Safari → Share → **Add to Home Screen**. From here on open it from its icon.
3. Menu → **Notifications** → **Turn on**. On iPhone this works only from the icon.
4. Allow the microphone the first time you talk.

These stay on your own computer: videos, laptop control, and GitHub and Vercel through this computer's sign-in.
