# JanSeva API Reference (`/api/v1`)

## Authentication (`/api/v1/auth`)
- `POST /api/v1/auth/register` — Register citizen account (UTF-8 passwords, AES-256-GCM mobile encryption).
- `POST /api/v1/auth/login` — Sign in with User ID or 10-digit mobile.
- `POST /api/v1/auth/refresh` — Rotate refresh token (requires `janseva_refresh` cookie + `X-CSRF-Token` header).
- `POST /api/v1/auth/logout` — Revoke session family and clear cookies.
- `POST /api/v1/auth/change-password` — Verify current password, update hash, and revoke prior sessions.
- `GET /api/v1/auth/sessions` & `DELETE /api/v1/auth/sessions/:sessionId` — Device/session management.
- `POST /api/v1/auth/otp/request` & `POST /api/v1/auth/otp/verify` — Rate-limited OTP with 30s cooldown.

## Services, Applications & Grievances
- `GET /api/v1/services` & `GET /api/v1/services/:code` — Configurable service catalog.
- `GET /api/v1/applications/draft` & `PUT /api/v1/applications/draft` — Auto-save with `expectedVersion` OCC (`409 DRAFT_CONFLICT`).
- `POST /api/v1/applications/submit` — Idempotent submission (`Idempotency-Key` header).
- `GET /api/v1/applications/:id/timeline` — IDOR-protected status transition history.
- `GET /api/v1/applications/track/:trackingNumber` & `GET /api/v1/applications/verify/:trackingNumber` — Public tracking & verification.
- `POST /api/v1/grievances`, `GET /api/v1/grievances/my`, `GET /api/v1/grievances/track/:trackingNumber` — Grievance redressal.

## Documents (`/api/v1/documents`)
- `POST /api/v1/documents/upload` — Magic-byte validated, versioned, malware-scanned upload.
- `GET /api/v1/documents/:id/download-url` & `GET /api/v1/documents/download?token=...` — Short-lived signed downloads.
- `GET /api/v1/documents/:id/access-logs` — Document access audit trail.

## Officers, Admin, Audit & AI Assistant
- `GET /api/v1/officers/queue`, `POST /api/v1/officers/applications/:id/review`, `GET /api/v1/officers/analytics`
- `GET /api/v1/admin/users`, `PATCH /api/v1/admin/users/:id/role`, `POST /api/v1/admin/services`, `PATCH /api/v1/admin/ai-assistant`
- `GET /api/v1/audit/logs` — Tamper-evident hash-chained audit logs (`auditor` / `platform_admin`).
- `GET /api/v1/ai-assistant/status` & `POST /api/v1/ai-assistant/query` — Optional grounded AI assistant.
