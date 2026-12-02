# Mocks Arena

Mocks Arena is a community CUET practice app built with React, Express, and MongoDB.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`, then set `MONGODB_URI` and a long random `SESSION_SECRET`.
4. Add administrator email addresses to `ADMIN_EMAILS`.
5. Run `npm run dev` and open the Vite URL.

Question and material content is stored in MongoDB. The app no longer fills an empty database with sample questions: admins can add original questions or content they have permission to republish from the Admin desk. Each question supports a source name, source URL, year, and PYQ flag for attribution. Mocks sample distinct database records and will not repeat a question within one paper.

## Content sources and rights

Mocks Arena does not scrape or republish CUETMOCK or AfterBoards question text without permission. CUETMOCK's terms prohibit copying, scraping, and redistribution of its service content. The NTA CUET site says permission is required before reproducing its material. Link to those resources or request written permission before adding their question text to this database.

## Authentication

Authentication runs in the Express API and stores users and sessions in MongoDB. Email/password sign-up and sign-in need `MONGODB_URI` and `SESSION_SECRET`; passwords are hashed before storage. Google, Discord, and Reddit are optional OAuth providers. Their secrets belong only in `.env` locally and Vercel Environment Variables in production. Never put secrets in React/Vite variables or commit `.env`.

### Local setup

1. Copy `.env.example` to `.env` and set `MONGODB_URI` and `SESSION_SECRET`.
2. Start both the API and React app with `npm run dev`.
3. Use these exact local callback URLs when creating provider apps:
   - Google: `http://localhost:4000/api/auth/google/callback`
   - Discord: `http://localhost:4000/api/auth/discord/callback`
   - Reddit: `http://localhost:4000/api/auth/reddit/callback`
4. Put each provider's client ID and secret in the matching `*_CLIENT_ID` and `*_CLIENT_SECRET` entries in `.env`. The callback URL in `.env` must exactly match the URL registered with that provider.

### Google

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project, configure the OAuth consent screen (Google Auth Platform), and create an OAuth client with application type **Web application**.
2. Add the callback URL above under **Authorized redirect URIs**. Add the production callback too when enabling the live site.
3. Copy the client ID and client secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. If the consent screen is in Testing, add the accounts you will use as test users.

### Discord

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
2. Open **OAuth2**, add the exact callback URL to **Redirects**, then copy the client ID and reset/copy the client secret into `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`.
3. The app requests `identify` and `email` only; it does not need a bot or server installation.

### Reddit

1. Sign in to Reddit and open [App preferences](https://www.reddit.com/prefs/apps). Create an OAuth app of type **web app** and set its redirect URI to the exact callback URL.
2. Use the app's ID as `REDDIT_CLIENT_ID` (the short value shown under the app name) and its secret as `REDDIT_CLIENT_SECRET`.
3. Reddit sign-in requests only the `identity` scope. Reddit does not provide an email through this flow, so a Reddit account is linked by its Reddit identity and does not automatically merge with an email account.

### Vercel production setup

In Vercel, open the Mocks Arena project → **Settings → Environment Variables**. Add the MongoDB URI, a unique random `SESSION_SECRET` of at least 32 characters, and `APP_ORIGIN` set to the public HTTPS site origin (for the current deployment: `https://study-grove-ten.vercel.app`). Add the three OAuth client IDs and secrets, and set each callback variable to its matching production callback:

- `GOOGLE_CALLBACK_URL=https://study-grove-ten.vercel.app/api/auth/google/callback`
- `DISCORD_CALLBACK_URL=https://study-grove-ten.vercel.app/api/auth/discord/callback`
- `REDDIT_CALLBACK_URL=https://study-grove-ten.vercel.app/api/auth/reddit/callback`

Register those same production callback URLs in each provider console. Apply the variables to Production (and Preview if desired), save, then redeploy so the serverless API receives them. Check `https://study-grove-ten.vercel.app/api/health`; each configured provider should show `true` and the database should show `connected`.

Email/password has no provider dashboard or third-party API key. MongoDB provides account storage and sessions. Email verification and password reset email are not implemented yet, so email/password accounts can sign in immediately after registration and there is no “forgot password” recovery flow today.

## Admin roles and materials

There are three staff roles. `SUPER_ADMIN_EMAILS` is the owner bootstrap list; set it to the owner's sign-in email in `.env` locally and in Vercel Environment Variables, then redeploy. The matching account must sign in through Google or Discord with that same provider-verified email to receive `superadmin` access; password-only registration never grants a staff role. Super Admins can inspect user mock history, daily plans, and starred questions, and assign existing users or pending email invites as Admins, Moderators, or Students. An invite is applied after the person signs in through Google or Discord with a verified matching email; otherwise, a Super Admin can assign the role to their account after they register. There is no email invitation sender yet. Admins can import question files, edit or remove questions, publish study materials, and manage the inbuilt music library. Moderators can publish or remove study materials, but cannot manage questions, music, or user accounts. On first connection after the security update, existing staff roles without an approved grant are reset to Student; use verified Google/Discord sign-in for the owner, then review and reassign any remaining staff accounts.

PDF study materials are uploaded directly from the browser to a private Cloudflare R2 bucket using short-lived signed URLs. MongoDB stores the material metadata and R2 object key; existing PDFs stored in MongoDB remain readable. Study materials have their own subject-filtered library page, separate from Chapter PYQs. The Admin Desk accepts PDFs up to 300 MB.

Admins can upload question banks as JSON or CSV files with up to 5,000 questions per file; the client imports in batches of 25. JSON rows use `subject`, `unit`, `chapter`, `prompt`, four `options`, `answer` (0–3 or A–D), and `explanation`. CSV headers can use `optionA`, `optionB`, `optionC`, and `optionD` instead of `options`. Duplicate prompts are skipped. Admins can filter the question bank by subject and chapter, edit entries, and remove them.

Progress & history includes a Class XII syllabus checklist. It saves locally for guests and syncs to MongoDB for signed-in accounts. The General Test can be excluded from the completion percentage. Admins can add custom audio tracks in the music library under Lofi or Other; audio files are stored in R2, with a 100 MB per-track cap. The player includes a separate YouTube tab for personal playlists.

### Configure Cloudflare R2

1. In Cloudflare, create an R2 bucket (for example `mocks-arena-materials`). Keep the bucket private.
2. Create an R2 API token with **Object Read & Write** permission scoped only to this bucket. Copy the Account ID, Access Key ID, and Secret Access Key when shown; the secret is shown only once.
3. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` in local `.env` and in Vercel → Project Settings → Environment Variables (Production, and Preview if needed). Keep these server-only; never prefix them with `VITE_`.
4. In the bucket's CORS policy, allow your exact site origin(s), `PUT` and `GET` methods, and the `Content-Type` request header. For local development, allow `http://localhost:5173`; for production, allow your Vercel deployment origin. Save the policy.
5. Redeploy the Vercel project. Admin Desk requests 10-minute upload URLs for PDFs and audio, sends files directly to R2, then saves metadata in MongoDB. Downloads and playback use temporary signed URLs.

The free R2 allowance and account limits can change; see [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/). Monitor usage in Cloudflare. The app currently caps individual PDF files at 300 MB.

## Deploy to Vercel

Push the repository to GitHub and import it into Vercel. Vercel builds the React client and routes `/api/*` requests through `api/index.js` to the Express application.

Set `MONGODB_URI`, a unique random `SESSION_SECRET` of at least 32 characters, HTTPS `APP_ORIGIN`, `ADMIN_EMAILS`, and `SUPER_ADMIN_EMAILS` in Vercel Project Settings → Environment Variables. Add the owner's sign-in email to `SUPER_ADMIN_EMAILS`, configure Google or Discord OAuth using a verified matching email, then redeploy. Add the Vercel deployment to MongoDB Atlas Network Access. OAuth is optional for learners; it is required for the email-based staff bootstrap. Configure the matching `*_CLIENT_ID`, `*_CLIENT_SECRET`, and `*_CALLBACK_URL` variables in both Vercel and each provider console.
