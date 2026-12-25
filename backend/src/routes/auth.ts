import crypto from 'node:crypto';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import {
  AccessTokenPayload,
  encryptPii,
  generateOpaqueToken,
  generateOtpCode,
  hashPassword,
  hmacBlindIndex,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from '../crypto.js';
import { store, UserRecord } from '../store.js';

const REFRESH_COOKIE = 'janseva_refresh';
const CSRF_COOKIE = 'janseva_csrf';

const registerSchema = z.object({
  loginId: z.string().min(4).max(32).regex(/^[a-zA-Z0-9_.-]+$/, 'Login ID may contain letters, numbers, _, ., -'),
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  fullName: z.string().min(2).max(100),
  password: z.string().min(8).max(128),
  preferredLang: z.enum(['hi', 'en']).default('hi'),
});

const loginSchema = z.object({
  identifier: z.string().min(3).max(64),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

const otpRequestSchema = z.object({
  mobile: z.string().regex(/^[6-9]\d{9}$/),
  purpose: z.enum(['register', 'login', 'recover']),
});

const otpVerifySchema = z.object({
  mobile: z.string().regex(/^[6-9]\d{9}$/),
  purpose: z.enum(['register', 'login', 'recover']),
  otp: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(128).optional(),
});

function setAuthCookies(reply: FastifyReply, refreshToken: string): string {
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  reply.setCookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: config.refreshTokenTtlSeconds,
  });
  reply.setCookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false, // readable by frontend JS for double-submit X-CSRF-Token header
    secure: config.isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: config.refreshTokenTtlSeconds,
  });
  return csrfToken;
}

function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  reply.clearCookie(CSRF_COOKIE, { path: '/' });
}

function verifyCsrf(request: FastifyRequest, reply: FastifyReply): boolean {
  const cookieToken = request.cookies[CSRF_COOKIE];
  const headerToken = request.headers['x-csrf-token'];
  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 16 ||
    cookieToken !== headerToken
  ) {
    reply.code(403).send({
      error: 'CSRF_INVALID',
      message: 'Security check failed (CSRF token missing or invalid). Please refresh and try again.',
      messageHi: 'सुरक्षा जांच विफल (CSRF टोकन अमान्य)। कृपया पेज रीफ्रेश करें।',
    });
    return false;
  }
  return true;
}

async function issueSessionTokens(
  user: UserRecord,
  request: FastifyRequest,
  reply: FastifyReply,
  existingFamilyId?: string
) {
  const accessPayload: AccessTokenPayload = {
    sub: user.id,
    loginId: user.loginId,
    role: user.role,
    departmentCode: user.departmentCode,
    lang: user.preferredLang,
  };
  const accessToken = await signAccessToken(accessPayload);
  const refreshToken = generateOpaqueToken();
  const refreshTokenHash = sha256Hex(refreshToken);
  const tokenFamilyId = existingFamilyId ?? store.newId();
  const nowIso = new Date().toISOString();

  store.sessionsByHash.set(refreshTokenHash, {
    id: store.newId(),
    userId: user.id,
    tokenFamilyId,
    refreshTokenHash,
    ipAddress: request.ip || '127.0.0.1',
    userAgent: String(request.headers['user-agent'] ?? 'unknown').slice(0, 200),
    isRevoked: false,
    expiresAt: Date.now() + config.refreshTokenTtlSeconds * 1000,
    createdAt: nowIso,
    lastUsedAt: nowIso,
  });

  const csrfToken = setAuthCookies(reply, refreshToken);
  return { accessToken, csrfToken };
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<AccessTokenPayload | undefined> {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    reply.code(401).send({
      error: 'AUTH_REQUIRED',
      message: 'Your session has expired or you are not logged in. Please sign in again.',
      messageHi: 'आपका सत्र समाप्त हो गया है। कृपया पुनः लॉग इन करें।',
    });
    return undefined;
  }
  try {
    return await verifyAccessToken(authHeader.slice(7));
  } catch {
    reply.code(401).send({
      error: 'TOKEN_EXPIRED',
      message: 'Access token expired. Refreshing session automatically.',
      messageHi: 'टोकन समाप्त हो गया है। सत्र स्वतः नवीनीकृत किया जा रहा है।',
    });
    return undefined;
  }
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/v1/auth/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid registration details.',
      });
    }

    const { loginId, mobile, fullName, password, preferredLang } = parsed.data;
    const normalizedLoginId = loginId.toLowerCase();
    const mobileHmac = hmacBlindIndex(mobile);

    if (store.usersByLoginId.has(normalizedLoginId)) {
      return reply.code(409).send({
        error: 'LOGIN_ID_TAKEN',
        message: 'This User ID is already registered. Try another or recover your account.',
        messageHi: 'यह यूज़र आईडी पहले से पंजीकृत है। कृपया दूसरी चुनें।',
      });
    }
    if (store.usersByMobileHmac.has(mobileHmac)) {
      return reply.code(409).send({
        error: 'MOBILE_EXISTS',
        message: 'This mobile number is already linked to an account. Use Forgot ID/Password to recover.',
        messageHi: 'यह मोबाइल नंबर पहले से पंजीकृत है।',
      });
    }

    const passwordHash = await hashPassword(password);
    const user: UserRecord = {
      id: store.newId(),
      loginId: normalizedLoginId,
      mobileHmac,
      mobileEncrypted: encryptPii(mobile),
      mobileMasked: `XXXXXX${mobile.slice(-4)}`,
      fullName: fullName.trim(),
      passwordHash,
      role: 'citizen',
      departmentCode: null,
      status: 'active',
      preferredLang,
      failedLoginCount: 0,
      lockedUntil: null,
      createdAt: new Date().toISOString(),
    };

    store.usersById.set(user.id, user);
    store.usersByLoginId.set(user.loginId, user);
    store.usersByMobileHmac.set(user.mobileHmac, user);
    store.appendAudit(user.id, 'USER_REGISTERED', 'user', user.id, { lang: preferredLang });

    const { accessToken, csrfToken } = await issueSessionTokens(user, request, reply);
    return reply.code(201).send({
      accessToken,
      csrfToken,
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        mobileMasked: user.mobileMasked,
        role: user.role,
        departmentCode: user.departmentCode,
        preferredLang: user.preferredLang,
      },
    });
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Please enter both User ID/Mobile and Password.',
      });
    }

    const { identifier, password } = parsed.data;
    const isMobile = /^[6-9]\d{9}$/.test(identifier.trim());
    const user = isMobile
      ? store.usersByMobileHmac.get(hmacBlindIndex(identifier.trim()))
      : store.usersByLoginId.get(identifier.trim().toLowerCase());

    if (!user) {
      return reply.code(401).send({
        error: 'INVALID_CREDENTIALS',
        message: 'Invalid User ID/Mobile or Password.',
        messageHi: 'गलत यूज़र आईडी/मोबाइल या पासवर्ड।',
      });
    }

    if (user.lockedUntil && user.lockedUntil > Date.now()) {
      const waitMins = Math.ceil((user.lockedUntil - Date.now()) / 60000);
      return reply.code(423).send({
        error: 'ACCOUNT_LOCKED',
        message: `Too many failed attempts. Please wait ${waitMins} minute(s) or reset via OTP.`,
        messageHi: `अधिक गलत प्रयासों के कारण खाता अस्थायी रूप से लॉक है। ${waitMins} मिनट बाद प्रयास करें।`,
      });
    }

    const valid = await verifyPassword(user.passwordHash, password);
    if (!valid) {
      user.failedLoginCount += 1;
      if (user.failedLoginCount >= 5) {
        user.lockedUntil = Date.now() + 15 * 60 * 1000;
      }
      store.appendAudit(user.id, 'LOGIN_FAILED', 'user', user.id);
      return reply.code(401).send({
        error: 'INVALID_CREDENTIALS',
        message: 'Invalid User ID/Mobile or Password.',
        messageHi: 'गलत यूज़र आईडी/मोबाइल या पासवर्ड।',
      });
    }

    user.failedLoginCount = 0;
    user.lockedUntil = null;
    store.appendAudit(user.id, 'LOGIN_SUCCESS', 'user', user.id);

    const { accessToken, csrfToken } = await issueSessionTokens(user, request, reply);
    return reply.send({
      accessToken,
      csrfToken,
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        mobileMasked: user.mobileMasked,
        role: user.role,
        departmentCode: user.departmentCode,
        preferredLang: user.preferredLang,
      },
    });
  });

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const rawRefresh = request.cookies[REFRESH_COOKIE];
    if (!rawRefresh) {
      return reply.code(401).send({ error: 'NO_REFRESH_TOKEN', message: 'Please sign in again.' });
    }
    if (!verifyCsrf(request, reply)) return;

    const hash = sha256Hex(rawRefresh);
    const session = store.sessionsByHash.get(hash);
    if (!session || session.expiresAt < Date.now()) {
      return reply.code(401).send({ error: 'INVALID_REFRESH_TOKEN', message: 'Session expired. Please sign in.' });
    }

    if (session.isRevoked) {
      store.revokeTokenFamily(session.tokenFamilyId);
      store.appendAudit(session.userId, 'REFRESH_TOKEN_REUSE_DETECTED', 'session', session.id);
      clearAuthCookies(reply);
      return reply.code(401).send({ error: 'SESSION_COMPROMISED', message: 'Security alert: please sign in again.' });
    }

    session.isRevoked = true;
    session.lastUsedAt = new Date().toISOString();
    const user = store.usersById.get(session.userId);
    if (!user) {
      return reply.code(401).send({ error: 'USER_NOT_FOUND', message: 'Account no longer exists.' });
    }

    const { accessToken, csrfToken } = await issueSessionTokens(user, request, reply, session.tokenFamilyId);
    return reply.send({
      accessToken,
      csrfToken,
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        mobileMasked: user.mobileMasked,
        role: user.role,
        departmentCode: user.departmentCode,
        preferredLang: user.preferredLang,
      },
    });
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const rawRefresh = request.cookies[REFRESH_COOKIE];
    if (rawRefresh) {
      if (!verifyCsrf(request, reply)) return;
      const session = store.sessionsByHash.get(sha256Hex(rawRefresh));
      if (session) {
        store.revokeTokenFamily(session.tokenFamilyId);
        store.appendAudit(session.userId, 'LOGOUT', 'session', session.id);
      }
    }
    clearAuthCookies(reply);
    return reply.send({ ok: true });
  });

  app.post('/api/v1/auth/change-password', async (request, reply) => {
    const authUser = await requireAuth(request, reply);
    if (!authUser) return;

    const parsed = changePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Provide current and new password (min 8 chars).' });
    }

    const user = store.usersById.get(authUser.sub);
    if (!user) {
      return reply.code(404).send({ error: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const ok = await verifyPassword(user.passwordHash, parsed.data.currentPassword);
    if (!ok) {
      return reply.code(401).send({ error: 'INVALID_CREDENTIALS', message: 'Current password is incorrect.' });
    }

    user.passwordHash = await hashPassword(parsed.data.newPassword);
    // Revoke all existing refresh sessions on password change
    for (const sess of store.sessionsByHash.values()) {
      if (sess.userId === user.id) sess.isRevoked = true;
    }
    store.appendAudit(user.id, 'PASSWORD_CHANGED', 'user', user.id);

    const { accessToken, csrfToken } = await issueSessionTokens(user, request, reply);
    return reply.send({ ok: true, accessToken, csrfToken });
  });

  app.get('/api/v1/auth/sessions', async (request, reply) => {
    const authUser = await requireAuth(request, reply);
    if (!authUser) return;

    const currentHash = request.cookies[REFRESH_COOKIE] ? sha256Hex(request.cookies[REFRESH_COOKIE]) : null;
    const sessions = Array.from(store.sessionsByHash.values())
      .filter((s) => s.userId === authUser.sub && !s.isRevoked && s.expiresAt > Date.now())
      .map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        isCurrent: s.refreshTokenHash === currentHash,
      }));

    return reply.send({ sessions });
  });

  app.delete('/api/v1/auth/sessions/:sessionId', async (request, reply) => {
    const authUser = await requireAuth(request, reply);
    if (!authUser) return;

    const { sessionId } = request.params as { sessionId: string };
    const target = Array.from(store.sessionsByHash.values()).find(
      (s) => s.id === sessionId && s.userId === authUser.sub && !s.isRevoked
    );

    if (!target) {
      return reply.code(404).send({ error: 'SESSION_NOT_FOUND', message: 'Active session not found.' });
    }

    store.revokeTokenFamily(target.tokenFamilyId);
    store.appendAudit(authUser.sub, 'SESSION_REVOKED', 'session', target.id);
    return reply.send({ ok: true });
  });

  app.post('/api/v1/auth/otp/request', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = otpRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid mobile number or purpose.' });
    }

    const { mobile, purpose } = parsed.data;
    const key = `${purpose}:${hmacBlindIndex(mobile)}`;
    const existing = store.otpsByKey.get(key);
    const now = Date.now();

    if (existing && existing.resendAvailableAt > now) {
      const waitSeconds = Math.ceil((existing.resendAvailableAt - now) / 1000);
      return reply.code(429).send({
        error: 'OTP_COOLDOWN',
        waitSeconds,
        message: `Please wait ${waitSeconds}s before requesting another OTP.`,
        messageHi: `कृपया नया OTP मांगने से पहले ${waitSeconds} सेकंड प्रतीक्षा करें।`,
      });
    }

    const otp = generateOtpCode();
    store.otpsByKey.set(key, {
      codeHash: sha256Hex(otp),
      purpose,
      expiresAt: now + config.otpTtlSeconds * 1000,
      resendAvailableAt: now + config.otpResendCooldownSeconds * 1000,
      attempts: 0,
    });

    store.appendAudit(null, 'OTP_DISPATCHED', 'otp', null, { purpose, mobileLast4: mobile.slice(-4) });

    return reply.send({
      sent: true,
      resendAfterSeconds: config.otpResendCooldownSeconds,
      expiresInSeconds: config.otpTtlSeconds,
      ...(config.isProd ? {} : { devOtpPreview: otp }),
    });
  });

  app.post('/api/v1/auth/otp/verify', async (request, reply) => {
    const parsed = otpVerifySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Enter a valid 6-digit OTP.' });
    }

    const { mobile, purpose, otp, newPassword } = parsed.data;
    const mobileHmac = hmacBlindIndex(mobile);
    const key = `${purpose}:${mobileHmac}`;
    const record = store.otpsByKey.get(key);

    if (!record || record.expiresAt < Date.now()) {
      return reply.code(400).send({
        error: 'OTP_EXPIRED',
        message: 'OTP has expired. Please request a new one.',
        messageHi: 'OTP समाप्त हो गया है। कृपया नया OTP मंगाएं।',
      });
    }

    if (record.attempts >= 5) {
      store.otpsByKey.delete(key);
      return reply.code(429).send({
        error: 'OTP_MAX_ATTEMPTS',
        message: 'Too many wrong OTP attempts. Please request a fresh OTP.',
      });
    }

    if (sha256Hex(otp) !== record.codeHash) {
      record.attempts += 1;
      return reply.code(401).send({
        error: 'OTP_INVALID',
        message: `Incorrect OTP. ${5 - record.attempts} attempt(s) remaining.`,
        messageHi: `गलत OTP। ${5 - record.attempts} प्रयास शेष हैं।`,
      });
    }

    store.otpsByKey.delete(key);

    if (purpose === 'recover') {
      const user = store.usersByMobileHmac.get(mobileHmac);
      if (!user) {
        return reply.code(404).send({ error: 'USER_NOT_FOUND', message: 'No account found for this mobile number.' });
      }
      if (newPassword) {
        user.passwordHash = await hashPassword(newPassword);
        user.failedLoginCount = 0;
        user.lockedUntil = null;
        store.appendAudit(user.id, 'PASSWORD_RECOVERED', 'user', user.id);
      }
      return reply.send({
        recovered: true,
        loginId: user.loginId,
        message: newPassword ? 'Password reset successful. You can now sign in.' : `Your User ID is ${user.loginId}`,
      });
    }

    return reply.send({ verified: true });
  });
}
