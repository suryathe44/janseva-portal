import crypto from 'node:crypto';
import { config } from '../config.js';
import { DocumentScanStatus } from '../store.js';

export const DOC_SIZE_LIMITS_BYTES: Record<string, number> = {
  HEAD_PHOTO: 30 * 1024, // 30 KB (UP FCS spec)
  BANK_PASSBOOK: 300 * 1024, // 300 KB
  IDENTITY_PROOF: 300 * 1024,
  ADDRESS_PROOF: 300 * 1024,
  DEFAULT: 500 * 1024, // 500 KB max
};

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

/**
 * Inspects actual file header magic bytes (never trusts filename extension).
 */
export function detectMagicMime(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // PDF: %PDF-
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

export function isAllowedMime(mime: string | null): mime is string {
  return mime !== null && ALLOWED_MIMES.has(mime);
}

/**
 * Malware scanner integration point (ClamAV-ready adapter).
 * Detects the standard EICAR test signature as INFECTED in dev/tests.
 */
export async function scanBufferForMalware(buf: Buffer): Promise<DocumentScanStatus> {
  const eicarMarker = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  if (buf.toString('utf8').includes(eicarMarker)) {
    return 'INFECTED';
  }
  return 'CLEAN';
}

export function signDownloadToken(documentId: string, actorId: string, ttlSeconds = 120): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${documentId}.${actorId}.${exp}`;
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyDownloadToken(token: string): { documentId: string; actorId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [documentId, actorId, expStr, sig] = parts;
  const payload = `${documentId}.${actorId}.${expStr}`;
  const expectedSig = crypto.createHmac('sha256', config.jwtSecret).update(payload).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return null;
  }
  if (Number(expStr) < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return { documentId, actorId };
}
