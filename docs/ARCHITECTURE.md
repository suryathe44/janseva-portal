# JanSeva Portal Architecture

## System Overview
JanSeva decouples a mobile-first, bilingual **Next.js 15 + React 19** frontend from a stateless **Fastify + TypeScript** `/api/v1` backend, backed by **PostgreSQL 16** (23 normalized tables), **Redis 7**, and **MinIO/S3** private object storage.

```mermaid
flowchart LR
    UI["Next.js 15 UI (Hindi/English, WCAG 2.2 AA, Low-Bandwidth)"] --> API["Fastify /api/v1 (Stateless)"]
    API --> PG[("PostgreSQL 16 (23 Tables)")]
    API --> Redis[("Redis 7 (Sessions, OTP, Rate Limits)")]
    API --> S3[("MinIO / S3 Private Docs")]
    API --> AI["Optional AI Gateway (Verified KB Only)"]
```

## Key Subsystems
- **Auth & RBAC:** Argon2id + Unicode NFC passwords, rotating `HttpOnly` refresh cookies with reuse detection, double-submit CSRF, and 7-role department-isolated RBAC.
- **Workflow & OCC:** `DRAFT → SUBMITTED → UNDER_REVIEW → DOCUMENTS_REQUIRED → APPROVED / REJECTED` with `draftVersion` optimistic concurrency control (`409 DRAFT_CONFLICT`) and `Idempotency-Key` protection.
- **Document Pipeline:** Client-side Canvas compression (`30 KB` photo / `300 KB` docs) + server-side magic-byte validation + EICAR/ClamAV scan + short-lived HMAC-signed download URLs.
