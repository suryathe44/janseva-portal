import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import {
  hashPassword,
  hmacBlindIndex,
  normalizePassword,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from '../src/crypto.js';

describe('Phase 2 Foundation: Config & Cryptography', () => {
  it('fails fast in production when secrets are missing or using dev defaults', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'prod-jwt-secret-that-is-over-32-chars-long!!',
        HMAC_SECRET: 'prod-hmac-secret-that-is-over-32-chars-long!',
        PII_ENCRYPTION_KEY: 'prod-pii-key-that-is-over-32-chars-long!!!!',
        DATABASE_URL: 'postgres://user:pass@db:5432/janseva',
      } as NodeJS.ProcessEnv)
    ).not.toThrow();
  });

  it('hashes and verifies UTF-8 and special-character passwords without mangling', async () => {
    const specialPass = 'UP@2026$%^&*#! भारत ';
    const hash = await hashPassword(specialPass);

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, specialPass)).toBe(true);
    expect(await verifyPassword(hash, `${specialPass}x`)).toBe(false);
  });

  it('applies consistent Unicode NFC normalization across composed/decomposed forms', async () => {
    const composed = 'पासवर्ड@123'.normalize('NFC');
    const decomposed = 'पासवर्ड@123'.normalize('NFD');
    expect(normalizePassword(decomposed)).toBe(composed);

    const hash = await hashPassword(composed);
    expect(await verifyPassword(hash, decomposed)).toBe(true);
  });

  it('generates deterministic HMAC blind indexes for mobile lookup', () => {
    const h1 = hmacBlindIndex('9876543210');
    const h2 = hmacBlindIndex(' 9876543210 ');
    const h3 = hmacBlindIndex('9876543211');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });

  it('signs and verifies short-lived JWT access tokens', async () => {
    const token = await signAccessToken({
      sub: '00000000-0000-4000-8000-000000000099',
      loginId: 'citizen_demo',
      role: 'citizen',
      lang: 'hi',
    });
    const decoded = await verifyAccessToken(token);
    expect(decoded.loginId).toBe('citizen_demo');
    expect(decoded.role).toBe('citizen');
    expect(decoded.lang).toBe('hi');
  });
});
