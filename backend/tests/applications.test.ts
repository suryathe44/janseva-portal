import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server.js';

describe('Phase 4 Service Registry, OCC Drafts, Idempotency, Timeline & Grievances', () => {
  let app: FastifyInstance;
  let tokenA: string;
  let tokenB: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'app_citizen_a',
        mobile: '9844444444',
        fullName: 'Citizen A',
        password: 'CitizenA@2026#Pass',
      },
    });
    tokenA = regA.json().accessToken;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'app_citizen_b',
        mobile: '9855555555',
        fullName: 'Citizen B',
        password: 'CitizenB@2026#Pass',
      },
    });
    tokenB = regB.json().accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('lists configurable service definitions and fetches a single service', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/services' });
    expect(res.statusCode).toBe(200);
    const codes = res.json().services.map((s: { code: string }) => s.code);
    expect(codes).toContain('RATION_CARD_NEW');
    expect(codes).toContain('INCOME_CERT');

    const one = await app.inject({ method: 'GET', url: '/api/v1/services/RATION_CARD_NEW' });
    expect(one.statusCode).toBe(200);
    expect(one.json().service.slaDays).toBe(30);
  });

  it('enforces Optimistic Concurrency Control (409 DRAFT_CONFLICT) on stale draft versions', async () => {
    const d1 = await app.inject({
      method: 'PUT',
      url: '/api/v1/applications/draft',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        serviceCode: 'RATION_CARD_NEW',
        currentStep: 1,
        formData: { headName: 'Sunita Devi' },
      },
    });
    expect(d1.statusCode).toBe(200);
    expect(d1.json().draft.draftVersion).toBe(1);

    // Update with expectedVersion = 1 -> advances to 2
    const d2 = await app.inject({
      method: 'PUT',
      url: '/api/v1/applications/draft',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        serviceCode: 'RATION_CARD_NEW',
        currentStep: 2,
        expectedVersion: 1,
        formData: { headName: 'Sunita Devi', district: 'Lucknow' },
      },
    });
    expect(d2.statusCode).toBe(200);
    expect(d2.json().draft.draftVersion).toBe(2);

    // Stale tab tries to overwrite with expectedVersion = 1 -> 409 Conflict
    const stale = await app.inject({
      method: 'PUT',
      url: '/api/v1/applications/draft',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        serviceCode: 'RATION_CARD_NEW',
        currentStep: 1,
        expectedVersion: 1,
        formData: { headName: 'Old Tab Value' },
      },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toBe('DRAFT_CONFLICT');
    expect(stale.json().latestDraft.draftVersion).toBe(2);
  });

  it('handles idempotent submission, records timeline events, and blocks IDOR timeline access', async () => {
    const idempKey = crypto.randomUUID();

    const sub1 = await app.inject({
      method: 'POST',
      url: '/api/v1/applications/submit',
      headers: { authorization: `Bearer ${tokenA}`, 'idempotency-key': idempKey },
      payload: {
        serviceCode: 'RATION_CARD_NEW',
        formData: { headName: 'Sunita Devi', district: 'Lucknow', tehsil: 'Mohanlalganj' },
      },
    });
    expect(sub1.statusCode).toBe(202);
    const body1 = sub1.json();

    // Duplicate click with same Idempotency-Key returns exact same trackingNumber
    const sub2 = await app.inject({
      method: 'POST',
      url: '/api/v1/applications/submit',
      headers: { authorization: `Bearer ${tokenA}`, 'idempotency-key': idempKey },
      payload: {
        serviceCode: 'RATION_CARD_NEW',
        formData: { headName: 'Sunita Devi', district: 'Lucknow', tehsil: 'Mohanlalganj' },
      },
    });
    expect(sub2.statusCode).toBe(202);
    expect(sub2.json().trackingNumber).toBe(body1.trackingNumber);

    // Timeline shows DRAFT -> SUBMITTED
    const tl = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${body1.applicationId}/timeline`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(tl.statusCode).toBe(200);
    expect(tl.json().events.map((e: { toStatus: string }) => e.toStatus)).toEqual(['DRAFT', 'SUBMITTED']);

    // Citizen B cannot access Citizen A's timeline (IDOR)
    const idor = await app.inject({
      method: 'GET',
      url: `/api/v1/applications/${body1.applicationId}/timeline`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(idor.statusCode).toBe(404);
  });

  it('registers and tracks grievances idempotently', async () => {
    const gKey = crypto.randomUUID();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/grievances',
      headers: { authorization: `Bearer ${tokenA}`, 'idempotency-key': gKey },
      payload: {
        departmentCode: 'FCS',
        category: 'RATION_CARD_DELAY',
        subject: 'Ration card verification pending over 30 days',
        description: 'Submitted application last month; tehsil verification not yet updated.',
      },
    });
    expect(res.statusCode).toBe(201);
    const tracking = res.json().grievance.trackingNumber as string;
    expect(tracking).toMatch(/^UP-GRV-/);

    const track = await app.inject({
      method: 'GET',
      url: `/api/v1/grievances/track/${tracking}`,
    });
    expect(track.statusCode).toBe(200);
    expect(track.json().status).toBe('OPEN');
  });
});
