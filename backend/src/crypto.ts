import argon2 from 'argon2';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { config } from './config.js';

const jwtKey = new TextEncoder().encode(config.jwtSecret);

/**
 * Normalizes passwords with Unicode NFC without stripping or URL-decoding
 * special characters ($, %, ^, &, @, #, Hindi/UTF-8, spaces).
 */
export function normalizePassword(rawPassword: string): string {
  return rawPassword.normalize('NFC');
}

export async function hashPassword(rawPassword: string): Promise<string> {
  const normalized = normalizePassword(rawPassword);
  return argon2.hash(normalized, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, rawPassword: string): Promise<boolean> {
  const normalized = normalizePassword(rawPassword);
  return argon2.verify(hash, normalized);
}

/**
 * Blind index for encrypted PII (mobile/email) so we can look up users in O(1)
 * without storing plaintext mobile numbers in searchable columns.
 */
export function hmacBlindIndex(value: string): string {
  return crypto
    .createHmac('sha256', config.hmacSecret)
    .update(value.trim().toLowerCase())
    .digest('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function encryptPii(plaintext: string): string {
  const key = crypto.createHash('sha256').update(config.piiEncryptionKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptPii(ciphertext: string): string {
  const [ivB64, tagB64, dataB64] = ciphertext.split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Invalid encrypted PII format');
  const key = crypto.createHash('sha256').update(config.piiEncryptionKey).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export type PlatformRole =
  | 'citizen'
  | 'verifier'
  | 'inspector'
  | 'department_officer'
  | 'department_admin'
  | 'platform_admin'
  | 'auditor';

export interface AccessTokenPayload {
  sub: string;
  loginId: string;
  role: PlatformRole;
  departmentCode: string | null;
  lang: 'hi' | 'en';
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${config.accessTokenTtlSeconds}s`)
    .sign(jwtKey);
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, jwtKey);
  return payload as unknown as AccessTokenPayload;
}
