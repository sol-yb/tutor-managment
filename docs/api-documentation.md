# API documentation

The backend API is versioned under `/api/v1`. Swagger UI is available at `/api/docs`.

## Authentication

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/verify-email/confirm`
- `POST /api/v1/auth/password-reset/request`
- `POST /api/v1/auth/password-reset/confirm`

## Public

- `GET /api/v1/subjects`
- `GET /api/v1/grade-levels`
- `GET /api/v1/tutors`
- `GET /api/v1/tutors/:id`

## Family

- `GET /api/v1/family/dashboard` returns live family counts.
- `GET/PUT /api/v1/family/profile`
- `GET/POST/PUT/DELETE /api/v1/family/students`
- `GET /api/v1/family/lessons`, `/api/v1/family/homework`, `/api/v1/family/progress`, and `/api/v1/family/reviews`
- `GET /api/v1/requests`, `POST /api/v1/requests`, and `PUT /api/v1/requests/:id/family-confirmation`
- `GET /api/v1/family/payments` and `POST /api/v1/payments/initialize`
- `GET /api/v1/notifications`, `GET /api/v1/conversations`, and `GET /api/v1/support/tickets`

## Tutor

- `GET /api/v1/tutor/dashboard` returns live tutor counts.
- `GET/PUT /api/v1/tutor/profile`, `GET/PUT /api/v1/tutor/availability`, and `POST /api/v1/tutor/application/submit`
- `POST /api/v1/tutor/documents`, `GET /api/v1/tutor/documents/:id/download`
- `GET /api/v1/tutor/students`, `GET /api/v1/tutor/lessons`, `GET /api/v1/tutor/homework`, and `GET /api/v1/tutor/earnings`
- Tutor actions include assignment responses, lesson scheduling and attendance, homework assignment/grading, and progress report creation.

## Administrator

- `GET /api/v1/admin/dashboard`, `GET /api/v1/admin/families`, and `GET /api/v1/admin/tutor-applications`
- Subject and grade-level management, tutoring request assignment, and tutor application decisions.
- `GET/PUT /api/v1/admin/settings`, support ticket status management, and financial reports/exports.

All protected endpoints require `Authorization: Bearer <access-token>`. Refresh sessions use secure HTTP-only cookies. Mutating family and tutor requests enforce ownership on the backend.

## Added workflows

- `GET/PUT /api/v1/tutor/availability`
- `POST /api/v1/terms/accept`
- `POST /api/v1/homework/:id/submissions`
- `PUT /api/v1/homework/submissions/:id/grade`
- `POST /api/v1/engagements/:id/series`
- `POST /api/v1/admin/tutor-payouts`
- `POST /api/v1/payments/chapa/webhook`
- `GET /api/v1/admin/reports/payments.csv`
- `GET /api/v1/admin/reports/payments.pdf`

The S3-compatible document provider is optional; configured credentials enable private cloud storage while local private storage remains the fallback.

## `GET /health`

Returns `{ "status": "ok" }`.

## `POST /api/auth/login`

Accepts `{ "email": string, "password": string }` and returns a short-lived access token plus the authenticated user's safe public fields.
