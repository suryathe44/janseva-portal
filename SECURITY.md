# Security Policy

## Reporting a Vulnerability
Please **do not** open a public GitHub issue for security vulnerabilities.
Report security issues privately via GitHub Security Advisories on `suryathe44/janseva-portal` or contact the maintainer with:
- Affected endpoint or module
- Steps to reproduce (synthetic data only)
- Impact assessment

## Security Design Targets
- **Authentication:** Argon2id password hashing, consistent Unicode NFC normalization, short-lived JWT access tokens (`15m`), rotating `HttpOnly` refresh tokens with reuse detection, and double-submit CSRF protection (`X-CSRF-Token`).
- **PII Encryption:** AES-256-GCM encryption + HMAC-SHA256 blind indexes for mobile numbers; fail-fast startup in `NODE_ENV=production` if secrets are missing.
- **Document Safety:** Server-side magic-byte inspection, per-type size limits, EICAR/ClamAV malware scan integration, private storage keys, and short-lived HMAC-signed download URLs.
- **Auditability:** Append-only, SHA-256 hash-chained `audit_logs` without passwords, OTPs, or tokens.
