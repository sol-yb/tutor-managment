# Melihik Tutor

Full-stack home tutoring management platform.

## Foundation

- React, Vite, TypeScript, Tailwind CSS, and React Router frontend.
- Express, TypeScript, Prisma, PostgreSQL, JWT, bcrypt, Zod, and rate limiting backend.
- Initial RBAC roles: `SYSTEM_ADMIN`, `TUTOR`, and `FAMILY`.

## Run locally

1. Run `docker compose up -d`.
2. Copy `backend/.env.example` to `backend/.env`, set strong JWT secrets, and configure `SMTP_HOST`, `SMTP_PORT`, and `EMAIL_FROM`. Set `SMTP_SECURE` when needed, and set `SMTP_USER` and `SMTP_PASSWORD` (or `SMTP_PASS`) when required by your mail provider.
3. Run `npm install` in both `frontend` and `backend`.
4. In `backend`, run `npm run prisma:generate`, `npm run prisma:migrate`, and `npm run prisma:seed`.
5. Run `npm run dev` in both application directories.

## Email verification and tutor approval

Registration requires email delivery to be configured. Both account types must verify the emailed link before signing in. Families can sign in after verification. Tutors receive limited application access after verification to complete their profile, add qualifications, and upload supporting documents; the application must be submitted and approved by an administrator before normal tutor sign-in is allowed. Administrators review the submitted profile, qualifications, and documents from Tutor Applications. If SMTP settings are missing, registration is blocked with an explicit error. If delivery fails after account creation, correct the SMTP settings and use the registration form's resend-verification action.

Before a tutor can submit an application, an administrator must publish the current `TERMS_AND_CONDITIONS`, `TUTOR_TERMS_AND_REGULATIONS`, and `CODE_OF_CONDUCT` documents. Tutors must accept each current version. The seed script also inserts the ten default subjects and is safe to rerun.
