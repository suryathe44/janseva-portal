-- JanSeva Portal - Normalized 23-Table PostgreSQL Schema (Migration 001)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==========================================
-- 1. DEPARTMENTS & RBAC
-- ==========================================
CREATE TABLE IF NOT EXISTS departments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       VARCHAR(64) NOT NULL DEFAULT 'up-state',
    code            VARCHAR(32) UNIQUE NOT NULL,
    name_en         TEXT NOT NULL,
    name_hi         TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_definitions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(40) UNIQUE NOT NULL, -- citizen, verifier, inspector, department_officer, department_admin, platform_admin, auditor
    name_en         TEXT NOT NULL,
    description     TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(64) UNIQUE NOT NULL, -- e.g. applications:review, documents:download, audit:read
    description     TEXT NOT NULL
);

-- ==========================================
-- 2. USERS, PROFILES, SESSIONS & OTP
-- ==========================================
CREATE TABLE IF NOT EXISTS users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           VARCHAR(64) NOT NULL DEFAULT 'up-state',
    login_id            VARCHAR(64) UNIQUE NOT NULL,
    mobile_hmac         BYTEA UNIQUE NOT NULL,
    mobile_encrypted    BYTEA NOT NULL,
    email_hmac          BYTEA UNIQUE,
    email_encrypted     BYTEA,
    password_hash       TEXT NOT NULL,
    status              VARCHAR(32) NOT NULL DEFAULT 'pending_verification',
    failed_login_count  SMALLINT NOT NULL DEFAULT 0,
    locked_until        TIMESTAMPTZ,
    deleted_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_profiles (
    user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    full_name           TEXT NOT NULL,
    preferred_lang      CHAR(2) NOT NULL DEFAULT 'hi',
    state_code          VARCHAR(16) NOT NULL DEFAULT 'UP',
    district_code       VARCHAR(32),
    tehsil_code         VARCHAR(32),
    block_code          VARCHAR(32),
    village_or_ward     TEXT,
    pincode             CHAR(6),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id             UUID NOT NULL REFERENCES role_definitions(id) ON DELETE CASCADE,
    department_id       UUID REFERENCES departments(id) ON DELETE CASCADE,
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, role_id, department_id)
);

CREATE TABLE IF NOT EXISTS user_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_fingerprint  TEXT,
    ip_address          INET NOT NULL,
    user_agent          TEXT,
    revoked_at          TIMESTAMPTZ,
    last_used_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_active ON user_sessions(user_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id          UUID NOT NULL REFERENCES user_sessions(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_family_id     UUID NOT NULL,
    token_hash          BYTEA UNIQUE NOT NULL,
    is_revoked          BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at          TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_refresh_family ON refresh_tokens(token_family_id);

CREATE TABLE IF NOT EXISTS otp_challenges (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_hmac         BYTEA NOT NULL,
    purpose             VARCHAR(32) NOT NULL,
    code_hash           BYTEA NOT NULL,
    attempts            SMALLINT NOT NULL DEFAULT 0,
    resend_available_at TIMESTAMPTZ NOT NULL,
    expires_at          TIMESTAMPTZ NOT NULL,
    consumed_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_target_purpose ON otp_challenges(target_hmac, purpose) WHERE consumed_at IS NULL;

-- ==========================================
-- 3. CONFIGURABLE SERVICE REGISTRY
-- ==========================================
CREATE TABLE IF NOT EXISTS service_definitions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           VARCHAR(64) NOT NULL DEFAULT 'up-state',
    department_id       UUID NOT NULL REFERENCES departments(id),
    code                VARCHAR(40) UNIQUE NOT NULL,
    name_en             TEXT NOT NULL,
    name_hi             TEXT NOT NULL,
    sla_days            SMALLINT NOT NULL DEFAULT 20,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_versions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_id          UUID NOT NULL REFERENCES service_definitions(id) ON DELETE CASCADE,
    version             INTEGER NOT NULL,
    fee_inr             NUMERIC(10, 2) NOT NULL DEFAULT 0,
    eligibility_rules   JSONB NOT NULL DEFAULT '{}'::jsonb,
    required_docs       JSONB NOT NULL DEFAULT '[]'::jsonb,
    form_schema         JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_published        BOOLEAN NOT NULL DEFAULT FALSE,
    published_at        TIMESTAMPTZ,
    UNIQUE (service_id, version)
);

-- ==========================================
-- 4. APPLICATIONS, DRAFTS, EVENTS & FAMILY
-- ==========================================
CREATE TABLE IF NOT EXISTS applications (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           VARCHAR(64) NOT NULL DEFAULT 'up-state',
    tracking_number     VARCHAR(40) UNIQUE,
    user_id             UUID NOT NULL REFERENCES users(id),
    department_id       UUID NOT NULL REFERENCES departments(id),
    service_version_id  UUID NOT NULL REFERENCES service_versions(id),
    status              VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    district_code       VARCHAR(32),
    tehsil_code         VARCHAR(32),
    submitted_payload   JSONB,
    submitted_at        TIMESTAMPTZ,
    deleted_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_apps_user ON applications(user_id, status);
CREATE INDEX IF NOT EXISTS idx_apps_dept_queue ON applications(department_id, status, district_code);

CREATE TABLE IF NOT EXISTS application_drafts (
    application_id      UUID PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
    current_step        SMALLINT NOT NULL DEFAULT 1,
    payload_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    draft_version       INTEGER NOT NULL DEFAULT 1,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS application_events (
    id                  BIGSERIAL PRIMARY KEY,
    application_id      UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    from_status         VARCHAR(32),
    to_status           VARCHAR(32) NOT NULL,
    actor_id            UUID REFERENCES users(id),
    reason              TEXT,
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_events ON application_events(application_id, created_at);

CREATE TABLE IF NOT EXISTS family_members (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    full_name           TEXT NOT NULL,
    relation_to_head    VARCHAR(32) NOT NULL,
    gender              VARCHAR(16) NOT NULL,
    dob                 DATE NOT NULL,
    aadhaar_last4       CHAR(4),
    monthly_income_inr  NUMERIC(10, 2) NOT NULL DEFAULT 0,
    is_head_of_family   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_family_app ON family_members(application_id);

-- ==========================================
-- 5. DOCUMENTS, OFFICERS, NOTIFICATIONS & GRIEVANCES
-- ==========================================
CREATE TABLE IF NOT EXISTS document_metadata (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    uploaded_by         UUID NOT NULL REFERENCES users(id),
    doc_type            VARCHAR(48) NOT NULL,
    object_key          TEXT UNIQUE NOT NULL,
    original_filename   TEXT NOT NULL,
    mime_type           VARCHAR(64) NOT NULL,
    detected_magic_mime VARCHAR(64),
    file_size_bytes     INTEGER NOT NULL,
    sha256_checksum     BYTEA NOT NULL,
    scan_status         VARCHAR(24) NOT NULL DEFAULT 'pending_upload',
    version             INTEGER NOT NULL DEFAULT 1,
    retention_until     TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_docs_app ON document_metadata(application_id);

CREATE TABLE IF NOT EXISTS document_access_logs (
    id                  BIGSERIAL PRIMARY KEY,
    document_id         UUID NOT NULL REFERENCES document_metadata(id) ON DELETE CASCADE,
    actor_id            UUID NOT NULL REFERENCES users(id),
    action              VARCHAR(32) NOT NULL, -- upload_url, download_url, verify, reject
    ip_address          INET,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS officer_assignments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    officer_id          UUID NOT NULL REFERENCES users(id),
    role_type           VARCHAR(32) NOT NULL, -- verifier, inspector, department_officer
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_at              TIMESTAMPTZ NOT NULL,
    completed_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_officer_queue ON officer_assignments(officer_id) WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS idempotency_records (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key     UUID NOT NULL,
    endpoint            VARCHAR(128) NOT NULL,
    status_code         SMALLINT NOT NULL,
    response_json       JSONB NOT NULL,
    expires_at          TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, idempotency_key, endpoint)
);

CREATE TABLE IF NOT EXISTS notifications (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel             VARCHAR(16) NOT NULL, -- sms, email, in_app
    template_key        VARCHAR(64) NOT NULL,
    payload_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              VARCHAR(24) NOT NULL DEFAULT 'queued',
    attempts            SMALLINT NOT NULL DEFAULT 0,
    sent_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS grievance_records (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           VARCHAR(64) NOT NULL DEFAULT 'up-state',
    tracking_number     VARCHAR(40) UNIQUE NOT NULL,
    user_id             UUID NOT NULL REFERENCES users(id),
    department_id       UUID REFERENCES departments(id),
    category            VARCHAR(64) NOT NULL,
    subject             TEXT NOT NULL,
    description         TEXT NOT NULL,
    status              VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    resolution_notes    TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 6. TAMPER-EVIDENT AUDIT & AI METADATA
-- ==========================================
CREATE TABLE IF NOT EXISTS audit_logs (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           VARCHAR(64) NOT NULL DEFAULT 'up-state',
    actor_id            UUID REFERENCES users(id),
    actor_role          VARCHAR(40),
    action              VARCHAR(64) NOT NULL,
    resource_type       VARCHAR(40) NOT NULL,
    resource_id         UUID,
    ip_address          INET,
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
    prev_hash           BYTEA NOT NULL,
    row_hash            BYTEA NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_interaction_metadata (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID REFERENCES users(id) ON DELETE SET NULL,
    service_code        VARCHAR(40),
    query_category      VARCHAR(48) NOT NULL,
    cited_doc_ids       JSONB NOT NULL DEFAULT '[]'::jsonb,
    escalated_to_human  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
