# JanSeva Portal

**India's Open-Source, AI-Ready Digital Citizen Services Platform**

> **Independent Open-Source Project (Apache-2.0):** JanSeva Portal is an independent, non-affiliated open-source civic-tech platform designed to be adaptable by state governments, municipalities, and public-service organizations. It does not claim official government endorsement or integrate unauthorized government APIs.

## Core Capabilities
- **Resilient Authentication:** UTF-8 & special-character passwords (`Argon2id` + Unicode NFC), rotating `HttpOnly` refresh cookies with reuse detection, double-submit CSRF, OTP cooldowns, AES-256-GCM PII encryption, and device/session revocation.
- **Configurable Service Registry & Workflows:** Ration Card (NFSA), Income/Caste/Domicile Certificates, Birth Certificate, Old Age Pension, and Public Grievances with `draftVersion` optimistic concurrency control (`409 DRAFT_CONFLICT`), `Idempotency-Key` submissions, and timeline events.
- **Secure Document Management:** Client-side Canvas auto-compression (`30 KB` photo / `300 KB` docs), server-side magic-byte validation, EICAR/ClamAV scan integration, versioning, and short-lived HMAC-signed download URLs.
- **Officer, Admin & Auditor Portals:** 7-role RBAC with department isolation, queue review/analytics, and SHA-256 hash-chained tamper-evident audit logs.
- **Citizen-First & AI-Ready:** Bilingual English + Hindi (`हिंदी`), WCAG 2.2 AA focus/live-region support, Low-Bandwidth Mode, and an admin-toggleable grounded AI Citizen Assistant.

## Quickstart

```bash
# 1. Start PostgreSQL, Redis, and MinIO (optional for full infra)
cp .env.example .env
docker compose up -d

# 2. Backend API (http://localhost:4000)
cd backend
npm install
npm run build
npm test
npm run dev

# 3. Frontend Portal (http://localhost:3000)
cd ../frontend
npm install
npm run dev
```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [API Reference](docs/API.md)
- [Deployment & Load Testing](docs/DEPLOYMENT.md)
- [Security Policy](SECURITY.md) | [Privacy Notice](PRIVACY.md) | [Contributing](CONTRIBUTING.md) | [License](LICENSE)
