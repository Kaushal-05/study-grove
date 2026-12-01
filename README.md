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

Email and password accounts are available. Google, Discord, and Reddit OAuth can be enabled with the provider credentials in `.env.example`; register each callback URL exactly as shown there. Do not commit `.env` or provider secrets.

## Deploy to Vercel

Push the repository to GitHub and import it into Vercel. Vercel builds the React client and runs the Express API through `api/[...path].js`.

Set `MONGODB_URI`, `SESSION_SECRET`, `APP_ORIGIN`, and `ADMIN_EMAILS` in Vercel Project Settings → Environment Variables. Add the Vercel deployment to MongoDB Atlas Network Access. OAuth is optional; configure the matching `*_CLIENT_ID`, `*_CLIENT_SECRET`, and `*_CALLBACK_URL` variables in both Vercel and each provider console.
