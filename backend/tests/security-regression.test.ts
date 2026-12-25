import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server.js';

describe('Phase 9 Security Regression Suite (OWASP Top 10 & Safe Errors)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sets Helmet security headers on API responses', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  it('handles SQLi-style payloads safely without 500 or stack trace leaks', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: "' OR '1'='1'; DROP TABLE users; --",
        password: "' OR 1=1 --",
      },
    });
    expect(res.statusCode).toBe(401);
    const body = res.json();
    expect(body.error).toBe('INVALID_CREDENTIALS');
    expect(JSON.stringify(body)).not.toContain('at Object.');
    expect(JSON.stringify(body)).not.toContain('SELECT');
  });

  it('rejects malformed JSON and never exposes internal stack traces', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{"identifier": "bad-json"',
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.message).toBeTruthy();
    expect(JSON.stringify(body)).not.toContain('SyntaxError');
  });

  it('blocks unauthenticated access to protected endpoints', async () => {
    const endpoints = [
      { method: 'GET' as const, url: '/api/v1/applications/my' },
      { method: 'GET' as const, url: '/api/v1/auth/sessions' },
      { method: 'GET' as const, url: '/api/v1/officers/queue' },
      { method: 'GET' as const, url: '/api/v1/audit/logs' },
      { method: 'GET' as const, url: '/api/v1/admin/users' },
    ];
    for (const ep of endpoints) {
      const res = await app.inject(ep);
      expect(res.statusCode).toBe(401);
    }
  });
});
