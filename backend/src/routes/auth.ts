import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import {
  AccessTokenPayload,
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

const registerSchema = z.object({
  loginId: z.string().min(4).max(32).regex(/^[a-zA-Z0-9_.-]+$/, 'Login ID may contain letters, numbers, _, ., -'),
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  fullName: z.string().min(2).max(100),
  // Accepts ALL UTF-8 & special characters ($, %, ^, &, @, #, Hindi, spaces) without mangling
  password: z.string().min(8).max(128),
  preferredLang: z.enum(['hi', 'en']).default('hi'),
});

const loginSchema = z.object({
  identifier: z.string().min(3).max(64), // loginId or 10-digit mobile
  password: z.string().min(1).max(128),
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

function setRefreshCookie(reply: FastifyReply, refreshToken: string): void {
  reply.setCookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: config.refreshTokenTtlSeconds,
  });
}

async function issueSessionTokens(user: UserRecord, reply: FastifyReply, existingFamilyId?: string) {
  const accessPayload: AccessTokenPayload = {
    sub: user.id,
    loginId: user.loginId,
    role: user.role,
    lang: user.preferredLang,
  };
  const accessToken = await signAccessToken(accessPayload);
  const refreshToken = generateOpaqueToken();
  const refreshTokenHash = sha256Hex(refreshToken);
  const tokenFamilyId = existingFamilyId ?? store.newId();

  store.sessionsByHash.set(refreshTokenHash, {
    id: store.newId(),
    userId: user.id,
    tokenFamilyId,
    refreshTokenHash,
    isRevoked: false,
    expiresAt: Date.now() + config.refreshTokenTtlSeconds * 1000,
    createdAt: new Date().toISOString(),
  });

  setRefreshCookie(reply, refreshToken);
  return accessToken;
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
      mobileMasked: `XXXXXX${mobile.slice(-4)}`,
      fullName: fullName.trim(),
      passwordHash,
      role: 'citizen',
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

    const accessToken = await issueSessionTokens(user, reply);
    return reply.code(201).send({
      accessToken,
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        mobileMasked: user.mobileMasked,
        role: user.role,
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

    const accessToken = await issueSessionTokens(user, reply);
    return reply.send({
      accessToken,
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        mobileMasked: user.mobileMasked,
        role: user.role,
        preferredLang: user.preferredLang,
      },
    });
  });

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const rawRefresh = request.cookies[REFRESH_COOKIE];
    if (!rawRefresh) {
      return reply.code(401).send({ error: 'NO_REFRESH_TOKEN', message: 'Please sign in again.' });
    }

    const hash = sha256Hex(rawRefresh);
    const session = store.sessionsByHash.get(hash);
    if (!session || session.expiresAt < Date.now()) {
      return reply.code(401).send({ error: 'INVALID_REFRESH_TOKEN', message: 'Session expired. Please sign in.' });
    }

    // Reuse detection: if a rotated token is replayed, revoke the entire token family
    if (session.isRevoked) {
      store.revokeTokenFamily(session.tokenFamilyId);
      store.appendAudit(session.userId, 'REFRESH_TOKEN_REUSE_DETECTED', 'session', session.id);
      reply.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
      return reply.code(401).send({ error: 'SESSION_COMPROMISED', message: 'Security alert: please sign in again.' });
    }

    session.isRevoked = true;
    const user = store.usersById.get(session.userId);
    if (!user) {
      return reply.code(401).send({ error: 'USER_NOT_FOUND', message: 'Account no longer exists.' });
    }

    const accessToken = await issueSessionTokens(user, reply, session.tokenFamilyId);
    return reply.send({
      accessToken,
      user: {
        id: user.id,
        loginId: user.loginId,
        fullName: user.fullName,
        mobileMasked: user.mobileMasked,
        role: user.role,
        preferredLang: user.preferredLang,
      },
    });
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const rawRefresh = request.cookies[REFRESH_COOKIE];
    if (rawRefresh) {
      const session = store.sessionsByHash.get(sha256Hex(rawRefresh));
      if (session) {
        store.revokeTokenFamily(session.tokenFamilyId);
        store.appendAudit(session.userId, 'LOGOUT', 'session', session.id);
      }
    }
    reply.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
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

    // In production: publish to RabbitMQ NotifyWorker (SMS Gateway). Never return OTP in prod API response.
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
