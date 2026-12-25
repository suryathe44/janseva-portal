import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server.js';
import { store } from '../src/store.js';

describe('Phase 6 Officer/Admin/Auditor RBAC, Department Isolation & Audit Chain', () => {
  let app: FastifyInstance;
  let citizenToken: string;
  let fcsOfficerToken: string;
  let revOfficerToken: string;
  let auditorToken: string;
  let adminToken: string;
  let incomeAppId: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    // 1. Register citizen + platform_admin + officers + auditor
    const regCitizen = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'rbac_citizen',
        mobile: '9711111111',
        fullName: 'RBAC Citizen',
        password: 'Citizen@2026#Password',
      },
    });
    citizenToken = regCitizen.json().accessToken;

    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'rbac_fcs_officer',
        mobile: '9722222222',
        fullName: 'FCS Officer',
        password: 'Officer@2026#Password',
      },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'rbac_rev_officer',
        mobile: '9733333333',
        fullName: 'REV Officer',
        password: 'Officer@2026#Password',
      },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'rbac_auditor',
        mobile: '9744444444',
        fullName: 'State Auditor',
        password: 'Auditor@2026#Password',
      },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'rbac_admin',
        mobile: '9755555555',
        fullName: 'Platform Admin',
        password: 'Admin@2026#Password',
      },
    });

    // Bootstrap platform_admin in store, then use /admin/users/:id/role to assign roles
    const adminUser = store.usersByLoginId.get('rbac_admin')!;
    adminUser.role = 'platform_admin';

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'rbac_admin', password: 'Admin@2026#Password' },
    });
    adminToken = adminLogin.json().accessToken;

    const fcsUser = store.usersByLoginId.get('rbac_fcs_officer')!;
    const revUser = store.usersByLoginId.get('rbac_rev_officer')!;
    const audUser = store.usersByLoginId.get('rbac_auditor')!;

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${fcsUser.id}/role`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { role: 'department_officer', departmentCode: 'FCS' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${revUser.id}/role`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { role: 'department_officer', departmentCode: 'REV' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${audUser.id}/role`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { role: 'auditor', departmentCode: null },
    });

    fcsOfficerToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: 'rbac_fcs_officer', password: 'Officer@2026#Password' },
      })
    ).json().accessToken;

    revOfficerToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: 'rbac_rev_officer', password: 'Officer@2026#Password' },
      })
    ).json().accessToken;

    auditorToken = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: 'rbac_auditor', password: 'Auditor@2026#Password' },
      })
    ).json().accessToken;

    // Citizen submits an INCOME_CERT (REV department)
    const sub = await app.inject({
      method: 'POST',
      url: '/api/v1/applications/submit',
      headers: { authorization: `Bearer ${citizenToken}`, 'idempotency-key': crypto.randomUUID() },
      payload: {
        serviceCode: 'INCOME_CERT',
        formData: { applicantName: 'RBAC Citizen', district: 'Lucknow', tehsil: 'Sadar', annualIncome: '72000' },
      },
    });
    incomeAppId = sub.json().applicationId;
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks citizens from officer, admin, and audit endpoints (403 FORBIDDEN)', async () => {
    const q = await app.inject({
      method: 'GET',
      url: '/api/v1/officers/queue',
      headers: { authorization: `Bearer ${citizenToken}` },
    });
    expect(q.statusCode).toBe(403);

    const aud = await app.inject({
      method: 'GET',
      url: '/api/v1/audit/logs',
      headers: { authorization: `Bearer ${citizenToken}` },
    });
    expect(aud.statusCode).toBe(403);

    const adm = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { authorization: `Bearer ${citizenToken}` },
    });
    expect(adm.statusCode).toBe(403);
  });

  it('enforces cross-department isolation (FCS officer cannot review REV application)', async () => {
    const cross = await app.inject({
      method: 'POST',
      url: `/api/v1/officers/applications/${incomeAppId}/review`,
      headers: { authorization: `Bearer ${fcsOfficerToken}` },
      payload: { toStatus: 'UNDER_REVIEW' },
    });
    expect(cross.statusCode).toBe(403);
    expect(cross.json().error).toBe('DEPARTMENT_MISMATCH');
  });

  it('allows matching REV officer to review & approve, and auditor to verify hash chain', async () => {
    const r1 = await app.inject({
      method: 'POST',
      url: `/api/v1/officers/applications/${incomeAppId}/review`,
      headers: { authorization: `Bearer ${revOfficerToken}` },
      payload: { toStatus: 'UNDER_REVIEW' },
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().application.status).toBe('UNDER_REVIEW');

    const r2 = await app.inject({
      method: 'POST',
      url: `/api/v1/officers/applications/${incomeAppId}/review`,
      headers: { authorization: `Bearer ${revOfficerToken}` },
      payload: { toStatus: 'APPROVED', reason: 'Verified income records' },
    });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().application.status).toBe('APPROVED');

    // Auditor verifies tamper-evident audit chain
    const audit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit/logs',
      headers: { authorization: `Bearer ${auditorToken}` },
    });
    expect(audit.statusCode).toBe(200);
    expect(audit.json().chainValid).toBe(true);
    expect(audit.json().total).toBeGreaterThan(0);
  });
});
