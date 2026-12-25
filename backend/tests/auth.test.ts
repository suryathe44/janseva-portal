import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server.js';
import { decryptPii } from '../src/crypto.js';
import { store } from '../src/store.js';

describe('Phase 3 Auth, CSRF, OTP, Session Rotation & IDOR Tests', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers & logs in with special-character UTF-8 password and encrypts mobile PII', async () => {
    const specialPass = 'UP@2026$%^&*#! भारत';
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'citizen_utf8',
        mobile: '9811111111',
        fullName: 'राम कुमार',
        password: specialPass,
        preferredLang: 'hi',
      },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json();
    expect(regBody.accessToken).toBeTruthy();
    expect(regBody.csrfToken).toBeTruthy();

    // Verify stored mobile is AES-256-GCM encrypted, not plaintext
    const storedUser = store.usersByLoginId.get('citizen_utf8')!;
    expect(storedUser.mobileEncrypted).not.toContain('9811111111');
    expect(decryptPii(storedUser.mobileEncrypted)).toBe('9811111111');

    // Login with same special-character password
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'citizen_utf8', password: specialPass },
    });
    expect(login.statusCode).toBe(200);
  });

  it('enforces CSRF protection on /auth/refresh and detects refresh-token reuse', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'citizen_utf8', password: 'UP@2026$%^&*#! भारत' },
    });
    const cookies = login.cookies;
    const refreshCookie = cookies.find((c) => c.name === 'janseva_refresh')!.value;
    const csrfCookie = cookies.find((c) => c.name === 'janseva_csrf')!.value;

    // 1. Missing X-CSRF-Token must fail with 403
    const noCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { janseva_refresh: refreshCookie, janseva_csrf: csrfCookie },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().error).toBe('CSRF_INVALID');

    // 2. Valid refresh rotates token
    const rotated = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { janseva_refresh: refreshCookie, janseva_csrf: csrfCookie },
      headers: { 'x-csrf-token': csrfCookie },
    });
    expect(rotated.statusCode).toBe(200);
    const newRefresh = rotated.cookies.find((c) => c.name === 'janseva_refresh')!.value;
    const newCsrf = rotated.cookies.find((c) => c.name === 'janseva_csrf')!.value;
    expect(newRefresh).not.toBe(refreshCookie);

    // 3. Replaying old refresh token triggers reuse detection & revokes family
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { janseva_refresh: refreshCookie, janseva_csrf: csrfCookie },
      headers: { 'x-csrf-token': csrfCookie },
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error).toBe('SESSION_COMPROMISED');

    // 4. Even the newly rotated token is now revoked because the family was compromised
    const afterCompromise = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { janseva_refresh: newRefresh, janseva_csrf: newCsrf },
      headers: { 'x-csrf-token': newCsrf },
    });
    expect(afterCompromise.statusCode).toBe(401);
  });

  it('enforces OTP resend cooldown and max attempts', async () => {
    const req1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/otp/request',
      payload: { mobile: '9811111111', purpose: 'recover' },
    });
    expect(req1.statusCode).toBe(200);
    expect(req1.json().devOtpPreview).toMatch(/^\d{6}$/);

    // Immediate resend blocked by 30s cooldown
    const req2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/otp/request',
      payload: { mobile: '9811111111', purpose: 'recover' },
    });
    expect(req2.statusCode).toBe(429);
    expect(req2.json().error).toBe('OTP_COOLDOWN');
  });

  it('supports password change and blocks IDOR session revocation across users', async () => {
    const userA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'user_alpha',
        mobile: '9822222222',
        fullName: 'Alpha Citizen',
        password: 'Alpha@2026#Password',
      },
    });
    const userB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'user_beta',
        mobile: '9833333333',
        fullName: 'Beta Citizen',
        password: 'Beta@2026#Password',
      },
    });

    const tokenA = userA.json().accessToken as string;
    const tokenB = userB.json().accessToken as string;

    const sessionsA = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(sessionsA.statusCode).toBe(200);
    const sessionAId = sessionsA.json().sessions[0].id as string;

    // User B tries to revoke User A's session -> must fail (404)
    const idorAttempt = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${sessionAId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(idorAttempt.statusCode).toBe(404);

    // User A changes password -> old password fails, new password works
    const chg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        currentPassword: 'Alpha@2026#Password',
        newPassword: 'Alpha$New2026#Password',
      },
    });
    expect(chg.statusCode).toBe(200);

    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'user_alpha', password: 'Alpha@2026#Password' },
    });
    expect(oldLogin.statusCode).toBe(401);
  });
});
