# Study Grove

Study Grove is a React + Express + MongoDB community practice app.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`, set `MONGODB_URI` and a long `SESSION_SECRET`.
4. Add admin email addresses to `ADMIN_EMAILS`.
5. Run `npm run dev` and open the Vite URL.

The question and material bank, exam sessions, and account records are stored in MongoDB. The seed questions provide a starter bank; admins can add verified questions and materials from the Admin desk. A mock refuses to start when the selected bank has fewer unique questions than requested, so it never pads a paper with duplicates.

## OAuth setup

Create OAuth apps with Google, Discord, and Reddit. Add each client ID and secret from `.env.example` and register its callback URL exactly as shown there. Add the deployed API callback URLs to each provider console when deploying. The app supports email and password accounts as well. Do not commit `.env` or provider secrets.

## Deploy to Vercel

Push this repository to GitHub and import it into Vercel. Vercel builds the React client as static files and runs the Express API from `api/[...path].js` as a function. MongoDB Atlas provides the shared database (its free tier and limits can change).

Set these variables in Vercel Project Settings → Environment Variables:

- `MONGODB_URI` — MongoDB Atlas connection string; allow Vercel deployments in the Atlas network access settings.
- `SESSION_SECRET` — a long, random secret.
- `APP_ORIGIN` — the deployed site URL, such as `https://your-project.vercel.app`.
- `ADMIN_EMAILS` — comma-separated email addresses that should receive admin access.
- Optional OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, and corresponding `DISCORD_*` / `REDDIT_*` values. Each callback is `https://your-project.vercel.app/api/auth/<provider>/callback`.

Without `MONGODB_URI`, the static site can load but account, question-bank, mock, and material APIs return a database-unavailable response. OAuth providers only appear as usable after their credentials and callback URLs are configured.
