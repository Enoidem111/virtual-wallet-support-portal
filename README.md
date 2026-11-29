# Virtual Wallet Support Portal

A Node.js/Express + PostgreSQL portal for customer accounts, digital-asset withdrawal request tracking, administrator review and support inquiries.

## Included
- Public homepage and How It Works page
- Customer registration, login and private dashboard
- Withdrawal request submission and reference numbers
- Customer-only request history
- Separate administrator login and dashboard
- Admin review statuses: Pending, Under Review, Approved, Rejected
- Customer support inquiry form
- Optional Resend email notifications
- PostgreSQL schema and Render configuration

## Important scope and safety
This is a request-management portal. It does not custody assets, connect to wallets, execute transfers, verify blockchain transactions or guarantee withdrawal approval. An `Approved` status is only an administrative record. A real transfer must be independently completed and verifiable on the relevant blockchain.
The forms intentionally do not collect wallet passwords, private keys, recovery phrases, OTPs, government ID images, dates of birth or residential addresses. If identity checks are legally required, use a reputable specialist KYC provider and redirect users to its secure hosted flow.

## Local setup
1. Install Node.js 20+ and PostgreSQL.
2. Copy `.env.example` to `.env` and fill in values.
3. Use a long random `SESSION_SECRET`.
4. Set `ADMIN_USERNAME` and a strong unique `ADMIN_PASSWORD` before first startup. The initial administrator is created at startup. If that username already exists, its password is not overwritten by environment changes.
5. Run `npm install`, then `npm start`.
6. Open `http://localhost:3000`.

## Existing Render deployment
- Keep the existing Render web service and existing PostgreSQL database.
- Set `DATABASE_URL` to the database's **Internal Database URL** when the web service and database are in the same Render region.
- Set `SESSION_SECRET`, `ADMIN_USERNAME` and `ADMIN_PASSWORD` in the existing service's Environment settings.
- Optional email requires `RESEND_API_KEY`, a verified `RESEND_FROM` sender, and `SUPPORT_NOTIFICATION_EMAIL` (default in the sample is emmanaion001@gmail.com).
- Push the project contents to the existing GitHub repository and let the existing Render service deploy.
- Do not create a second database just for this update.

## Database note
The server creates missing tables using `database/schema.sql` at startup. It adds the new customer/request tables but does not drop existing tables. Back up the existing database before deployment.

## Production checklist
- Replace all example secrets.
- Use the Render internal database URL.
- Configure a verified email sender if notifications are required.
- Test registration, login, request creation, customer isolation, admin status updates and logout.
- Add a password-reset process and an explicit privacy policy before public launch.
