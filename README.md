# Virtual Wallet Monetization / Withdrawal Portal

A customer inquiry portal with a public form, PostgreSQL storage, email notifications, and a protected admin dashboard.

## Included
- Public customer inquiry form with validation and spam honeypot
- Reference number after successful submission
- Email notification to `emmanaion001@gmail.com` through Resend
- Admin login, inquiry search/filter, status updates and CSV export
- PostgreSQL persistence and database-backed sessions
- Security headers, rate limits, secure cookies and environment-based secrets

This is a support inquiry system. It does not verify, release, or process funds or blockchain transactions. Never request passwords, OTPs, recovery phrases or private keys through the form.

## 1. Create the GitHub repository
1. Sign in to GitHub and create a new repository named `virtual-wallet-support-portal`.
2. Upload the contents of this project to the repository root (not the enclosing folder).
3. Ensure `.env` is never uploaded. Only `.env.example` is included.

## 2. Deploy on Render
1. Sign in to Render and choose **New + → Blueprint**.
2. Connect the GitHub repository.
3. Render reads `render.yaml` and proposes a web service plus PostgreSQL database.
4. Before deployment, provide the values requested for `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `RESEND_API_KEY`, and `EMAIL_FROM`.
5. Deploy. Render will provide the public service URL.

You can also create a PostgreSQL database and Web Service separately. For the web service use:
- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/health`

Set all variables shown in `.env.example` in Render's Environment tab.

## 3. Configure email
1. Create a Resend account and verify a domain you control.
2. Generate an API key.
3. Set `RESEND_API_KEY` in Render.
4. Set `EMAIL_FROM` to a sender address on the verified domain, for example `Virtual Wallet Support <support@yourdomain.com>`.
5. `ADMIN_EMAIL` is already set to `emmanaion001@gmail.com`.

Until a valid Resend key and verified sender are configured, inquiries are still stored, but email notifications will not be sent.

## 4. Admin dashboard
Open the deployed site and click **Admin**. Sign in using `ADMIN_USERNAME` and `ADMIN_PASSWORD` from Render's environment variables. Do not share these credentials.

## Local development
Requires Node.js 20+ and PostgreSQL.

```bash
npm install
cp .env.example .env
# Fill in DATABASE_URL, SESSION_SECRET and admin values
npm start
```

Open `http://localhost:3000`.

## Important production notes
- Use a unique admin password of at least 12 characters.
- Keep all secrets in Render environment variables, never in GitHub.
- Configure a verified email sender before relying on email notifications.
- Back up the PostgreSQL database.
- Review privacy, retention and legal requirements before accepting real customer data.
