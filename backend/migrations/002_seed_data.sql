-- JanSeva Portal - Synthetic Seed Data (Migration 002)
-- Contains ONLY synthetic configuration, roles, and service definitions. No real citizen data.

INSERT INTO role_definitions (code, name_en, description) VALUES
  ('citizen', 'Citizen', 'Apply for services, track status, manage own drafts and documents'),
  ('verifier', 'Verifier', 'Verify uploaded citizen documents and raise document requests'),
  ('inspector', 'Field Inspector', 'Conduct field verification and submit inspection reports'),
  ('department_officer', 'Department Officer', 'Review, approve, or reject assigned applications'),
  ('department_admin', 'Department Administrator', 'Manage department officers, queues, and service versions'),
  ('platform_admin', 'Platform Administrator', 'Manage tenants, departments, AI toggle, and platform settings'),
  ('auditor', 'Auditor', 'Read-only access to tamper-evident audit logs and SLA metrics')
ON CONFLICT (code) DO NOTHING;

INSERT INTO permissions (code, description) VALUES
  ('applications:create', 'Create and submit citizen applications'),
  ('applications:review', 'Review assigned department applications'),
  ('applications:decide', 'Approve or reject applications with recorded reasons'),
  ('documents:verify', 'Verify or reject citizen documents'),
  ('services:configure', 'Create and publish service versions'),
  ('audit:read', 'Inspect tamper-evident audit logs')
ON CONFLICT (code) DO NOTHING;

INSERT INTO departments (code, name_en, name_hi) VALUES
  ('FCS', 'Food and Civil Supplies Department', 'खाद्य एवं रसद विभाग'),
  ('REV', 'Revenue Department (e-Sathi)', 'राजस्व विभाग (ई-साथी)'),
  ('PANCH', 'Panchayati Raj & Urban Bodies', 'पंचायती राज एवं नगरीय निकाय'),
  ('SW', 'Social Welfare Department', 'समाज कल्याण विभाग')
ON CONFLICT (code) DO NOTHING;

INSERT INTO service_definitions (department_id, code, name_en, name_hi, sla_days)
SELECT id, 'RATION_CARD_NEW', 'New Ration Card (NFSA)', 'नया राशन कार्ड (NFSA)', 30 FROM departments WHERE code = 'FCS'
ON CONFLICT (code) DO NOTHING;

INSERT INTO service_definitions (department_id, code, name_en, name_hi, sla_days)
SELECT id, 'INCOME_CERT', 'Income Certificate', 'आय प्रमाण पत्र', 20 FROM departments WHERE code = 'REV'
ON CONFLICT (code) DO NOTHING;

INSERT INTO service_definitions (department_id, code, name_en, name_hi, sla_days)
SELECT id, 'CASTE_CERT', 'Caste Certificate', 'जाति प्रमाण पत्र', 20 FROM departments WHERE code = 'REV'
ON CONFLICT (code) DO NOTHING;

INSERT INTO service_definitions (department_id, code, name_en, name_hi, sla_days)
SELECT id, 'DOMICILE_CERT', 'Domicile Certificate', 'निवास प्रमाण पत्र', 20 FROM departments WHERE code = 'REV'
ON CONFLICT (code) DO NOTHING;

INSERT INTO service_definitions (department_id, code, name_en, name_hi, sla_days)
SELECT id, 'BIRTH_CERT', 'Birth Certificate Registration', 'जन्म प्रमाण पत्र पंजीकरण', 15 FROM departments WHERE code = 'PANCH'
ON CONFLICT (code) DO NOTHING;

INSERT INTO service_definitions (department_id, code, name_en, name_hi, sla_days)
SELECT id, 'PENSION_OLD_AGE', 'Old Age Pension Application', 'वृद्धावस्था पेंशन आवेदन', 30 FROM departments WHERE code = 'SW'
ON CONFLICT (code) DO NOTHING;

-- Publish v1 for each configurable service
INSERT INTO service_versions (service_id, version, fee_inr, eligibility_rules, required_docs, is_published, published_at)
SELECT id, 1,
  CASE WHEN code IN ('INCOME_CERT', 'CASTE_CERT', 'DOMICILE_CERT') THEN 15.00 ELSE 0.00 END,
  CASE WHEN code = 'RATION_CARD_NEW' THEN '{"ruralIncomeCapInr": 200000, "urbanIncomeCapInr": 300000}'::jsonb ELSE '{}'::jsonb END,
  '["IDENTITY_PROOF", "ADDRESS_PROOF"]'::jsonb,
  TRUE, NOW()
FROM service_definitions
ON CONFLICT (service_id, version) DO NOTHING;
