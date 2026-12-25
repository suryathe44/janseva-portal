# Privacy & Data Protection Notice

JanSeva Portal is an **independent open-source civic-tech platform** (Apache-2.0) designed with India's **Digital Personal Data Protection Act, 2023 (DPDP Act)** principles in mind.

## Core Privacy Controls
1. **Data Minimization:** Only fields required for the selected configurable service are collected.
2. **Encryption at Rest:** Citizen mobile numbers and sensitive identifiers are encrypted with AES-256-GCM; lookups use HMAC-SHA256 blind indexes.
3. **Zero-PII AI Policy:** The optional AI Citizen Assistant is disabled by default (`AI_ASSISTANT_ENABLED=false`), retrieves only from versioned public service definitions, and logs only anonymized interaction metadata (never raw citizen prompts).
4. **No Unauthorized Official Integrations:** No Aadhaar, DigiLocker, or government payment gateways are integrated without authorized credentials and legal review.
5. **Pre-Deployment Legal Review:** Organizations deploying JanSeva in production must have qualified legal and security reviewers validate retention schedules, consent notices, and DPDP compliance.
