import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server.js';

const VALID_JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]).toString('base64');
const VALID_PDF_B64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');

describe('Phase 5 Document Management, Magic-Byte, Malware Quarantine & Signed URLs', () => {
  let app: FastifyInstance;
  let tokenA: string;
  let tokenB: string;
  let appIdA: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'doc_citizen_a',
        mobile: '9866666666',
        fullName: 'Doc Citizen A',
        password: 'DocA@2026#Password',
      },
    });
    tokenA = regA.json().accessToken;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        loginId: 'doc_citizen_b',
        mobile: '9877777777',
        fullName: 'Doc Citizen B',
        password: 'DocB@2026#Password',
      },
    });
    tokenB = regB.json().accessToken;

    const draft = await app.inject({
      method: 'PUT',
      url: '/api/v1/applications/draft',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        serviceCode: 'RATION_CARD_NEW',
        currentStep: 4,
        formData: { headName: 'Sunita Devi' },
      },
    });
    appIdA = draft.json().draft.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects spoofed HTML/XSS disguised with a .jpg extension', async () => {
    const spoofed = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/documents/upload',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        applicationId: appIdA,
        docType: 'HEAD_PHOTO',
        originalFilename: 'photo.jpg',
        declaredMimeType: 'image/jpeg',
        contentBase64: spoofed,
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_FILE_SIGNATURE');
  });

  it('rejects oversized uploads exceeding docType KB limit', async () => {
    // HEAD_PHOTO limit is 30 KB; create a 35 KB JPEG buffer
    const bigJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(35 * 1024, 0x00),
    ]).toString('base64');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/documents/upload',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        applicationId: appIdA,
        docType: 'HEAD_PHOTO',
        originalFilename: 'big.jpg',
        declaredMimeType: 'image/jpeg',
        contentBase64: bigJpeg,
      },
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error).toBe('FILE_TOO_LARGE');
  });

  it('quarantines EICAR malware signature and blocks download', async () => {
    const eicarPdf = Buffer.from(
      '%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n'
    ).toString('base64');

    const up = await app.inject({
      method: 'POST',
      url: '/api/v1/documents/upload',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        applicationId: appIdA,
        docType: 'BANK_PASSBOOK',
        originalFilename: 'infected.pdf',
        declaredMimeType: 'application/pdf',
        contentBase64: eicarPdf,
      },
    });
    expect(up.statusCode).toBe(422);
    expect(up.json().document.scanStatus).toBe('INFECTED');

    const dlUrl = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${up.json().document.id}/download-url`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(dlUrl.statusCode).toBe(403);
    expect(dlUrl.json().error).toBe('FILE_QUARANTINED');
  });

  it('supports versioning, signed download URLs, access logs, and blocks IDOR downloads', async () => {
    const v1 = await app.inject({
      method: 'POST',
      url: '/api/v1/documents/upload',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        applicationId: appIdA,
        docType: 'HEAD_PHOTO',
        originalFilename: 'photo_v1.jpg',
        declaredMimeType: 'image/jpeg',
        contentBase64: VALID_JPEG_B64,
      },
    });
    expect(v1.statusCode).toBe(201);
    expect(v1.json().document.version).toBe(1);

    const v2 = await app.inject({
      method: 'POST',
      url: '/api/v1/documents/upload',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        applicationId: appIdA,
        docType: 'IDENTITY_PROOF',
        originalFilename: 'aadhaar.pdf',
        declaredMimeType: 'application/pdf',
        contentBase64: VALID_PDF_B64,
      },
    });
    expect(v2.statusCode).toBe(201);
    const docId = v2.json().document.id as string;

    // Citizen B cannot get download URL for Citizen A's document (IDOR)
    const idor = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${docId}/download-url`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(idor.statusCode).toBe(404);

    // Citizen A gets short-lived signed URL and downloads with nosniff + attachment
    const signed = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${docId}/download-url`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(signed.statusCode).toBe(200);
    const downloadUrl = signed.json().downloadUrl as string;

    const dl = await app.inject({ method: 'GET', url: downloadUrl });
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(dl.headers['content-disposition']).toContain('attachment');

    const logs = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${docId}/access-logs`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(logs.statusCode).toBe(200);
    expect(logs.json().logs.map((l: { action: string }) => l.action)).toEqual([
      'UPLOAD',
      'SIGNED_URL_ISSUED',
      'DOWNLOADED',
    ]);
  });
});
