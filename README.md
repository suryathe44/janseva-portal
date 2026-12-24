# JanSeva Portal (Modern GovTech Citizen Portal MVP)

A modern, resilient replacement for legacy Indian state government citizen portals (e.g., UP e-District / e-Sathi / Food & Civil Supplies), engineered to eliminate session drops, special-character password bugs, duplicate submission errors, and data loss on slow networks.

## Key Engineering Solutions

1. **Special-Character & UTF-8 Passwords (`Argon2id`)**
   - Passwords are sent strictly inside JSON bodies (never URL-encoded query strings), normalized via Unicode `NFC`, and hashed with **Argon2id** (`64 MiB`, `t=3`, `p=1`).
   - All special characters (`$`, `%`, `^`, `&`, `@`, `#`, spaces, Hindi/Devanagari) work identically on registration and login.

2. **Zero Session Drops & Browser-Button Safe**
   - Short-lived stateless **JWT Access Tokens (15 min)** stored in memory + rotating **`HttpOnly`, `SameSite=Lax` Refresh Tokens** with token-family reuse detection.
   - Browser Back, Forward, and Refresh buttons silently restore the session via `POST /api/v1/auth/refresh`.

3. **Dual Auto-Save Drafts & Idempotent Submission**
   - Multi-step Ration Card form auto-saves immediately to `localStorage` and debounces (`700ms`) to `PUT /api/v1/applications/draft`.
   - Final submission sends a UUIDv4 `Idempotency-Key` header (`POST /api/v1/applications/submit`), ensuring double-clicks or network retries return the exact same tracking receipt (`UP-RC-YYYY-XXXXXXXX`) without errors.

4. **Client-Side Document Pre-Check & Auto-Compression**
   - `frontend/src/lib/imageCompress.ts` uses HTML5 Canvas to resize and compress smartphone photos/passbooks to strict KB limits (e.g. `50 KB` photo, `200 KB` passbook) before upload.

5. **Bilingual UX (English + Hindi) & Tamper-Evident Audit Logs**
   - Instant English/Hindi toggle (`frontend/src/lib/i18n.ts`).
   - Hash-chained `audit_logs` in `db/schema.sql` and `backend/src/store.ts`.

## Local Quickstart

```bash
# 1. Start Backend API (http://localhost:4000)
cd backend
npm install
npm run dev

# 2. Start Frontend Portal (http://localhost:3000)
cd ../frontend
npm install
npm run dev
```

## Database Schema

See [db/schema.sql](db/schema.sql) for the full PostgreSQL 16 schema (`users`, `user_sessions`, `applications`, `family_members`, `document_metadata`, `audit_logs`).
