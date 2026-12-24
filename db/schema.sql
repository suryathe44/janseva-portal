-- JanSeva Portal - Production PostgreSQL Schema
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE user_role AS ENUM ('citizen', 'verifier', 'inspector', 'admin', 'super_admin');
CREATE TYPE account_status AS ENUM ('pending_verification', 'active', 'locked', 'suspended');
CREATE TYPE app_status AS ENUM (
    'draft', 'queued', 'submitted', 'under_verification',
    'field_inspection', 'objection_raised', 'approved', 'rejected'
);
CREATE TYPE scan_status AS ENUM ('pending_upload', 'scanning', 'clean', 'infected', 'rejected');

CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    login_id            VARCHAR(64) UNIQUE NOT NULL,
    mobile_hmac         BYTEA UNIQUE NOT NULL,
    mobile_encrypted    BYTEA NOT NULL,
    email_hmac          BYTEA UNIQUE,
    email_encrypted     BYTEA,
    full_name           TEXT NOT NULL,
    password_hash       TEXT NOT NULL,
    role                user_role NOT NULL DEFAULT 'citizen',
    status              account_status NOT NULL DEFAULT 'pending_verification',
    preferred_lang      CHAR(2) NOT NULL DEFAULT 'hi',
    failed_login_count  SMALLINT NOT NULL DEFAULT 0,
    locked_until        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_family_id     UUID NOT NULL,
    refresh_token_hash  BYTEA UNIQUE NOT NULL,
    device_fingerprint  TEXT,
    ip_address          INET NOT NULL,
    user_agent          TEXT,
    is_revoked          BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at          TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_sessions_user_active ON user_sessions(user_id) WHERE is_revoked = FALSE;

CREATE TABLE applications (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tracking_number     VARCHAR(32) UNIQUE,
    user_id             UUID NOT NULL REFERENCES users(id),
    service_code        VARCHAR(32) NOT NULL,
    status              app_status NOT NULL DEFAULT 'draft',
    current_step        SMALLINT NOT NULL DEFAULT 1,
    form_data           JSONB NOT NULL DEFAULT '{}'::jsonb,
    draft_version       INTEGER NOT NULL DEFAULT 1,
    idempotency_key     UUID UNIQUE,
    district_code       VARCHAR(16),
    tehsil_code         VARCHAR(16),
    assigned_officer_id UUID REFERENCES users(id),
    rejection_reason    TEXT,
    submitted_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_apps_user_status ON applications(user_id, status);
CREATE INDEX idx_apps_officer_queue ON applications(district_code, status)
    WHERE status IN ('submitted', 'under_verification', 'field_inspection');

CREATE TABLE family_members (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    full_name           TEXT NOT NULL,
    relation_to_head    VARCHAR(32) NOT NULL,
    gender              VARCHAR(16) NOT NULL,
    dob                 DATE NOT NULL,
    aadhaar_last4       CHAR(4),
    aadhaar_vault_ref   TEXT,
    is_head_of_family   BOOLEAN NOT NULL DEFAULT FALSE,
    monthly_income_inr  NUMERIC(10, 2) DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_family_app ON family_members(application_id);

CREATE TABLE document_metadata (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    uploaded_by         UUID NOT NULL REFERENCES users(id),
    doc_type            VARCHAR(40) NOT NULL,
    object_key          TEXT UNIQUE NOT NULL,
    original_filename   TEXT NOT NULL,
    mime_type           VARCHAR(64) NOT NULL,
    file_size_bytes     INTEGER NOT NULL,
    sha256_checksum     BYTEA NOT NULL,
    virus_scan_status   scan_status NOT NULL DEFAULT 'pending_upload',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_docs_app ON document_metadata(application_id);

CREATE TABLE audit_logs (
    id                  BIGSERIAL PRIMARY KEY,
    actor_id            UUID REFERENCES users(id),
    actor_role          user_role,
    action              VARCHAR(64) NOT NULL,
    resource_type       VARCHAR(32) NOT NULL,
    resource_id         UUID,
    ip_address          INET,
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
    prev_hash           BYTEA NOT NULL,
    row_hash            BYTEA NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
