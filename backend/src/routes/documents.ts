import crypto from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import {
  detectMagicMime,
  DOC_SIZE_LIMITS_BYTES,
  isAllowedMime,
  scanBufferForMalware,
  signDownloadToken,
  verifyDownloadToken,
} from '../services/documents.js';
import { DocumentMetadataRecord, store } from '../store.js';

const uploadSchema = z.object({
  applicationId: z.string().uuid(),
  docType: z.string().min(2).max(48),
  originalFilename: z.string().min(1).max(200),
  declaredMimeType: z.string().min(3).max(64),
  contentBase64: z.string().min(4),
});

function canAccessApplication(userId: string, role: string, applicationId: string): boolean {
  const appRecord = store.appsById.get(applicationId);
  if (!appRecord) return false;
  if (appRecord.userId === userId) return true;
  return role !== 'citizen';
}

export async function documentRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/v1/documents/upload', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const parsed = uploadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid document upload payload.' });
    }

    const { applicationId, docType, originalFilename, declaredMimeType, contentBase64 } = parsed.data;
    const appRecord = store.appsById.get(applicationId);
    if (!appRecord || appRecord.userId !== user.sub) {
      return reply.code(404).send({ error: 'APPLICATION_NOT_FOUND', message: 'Application not found.' });
    }

    const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    const maxBytes = DOC_SIZE_LIMITS_BYTES[docType] ?? DOC_SIZE_LIMITS_BYTES.DEFAULT;

    if (buffer.length === 0) {
      return reply.code(400).send({ error: 'EMPTY_FILE', message: 'Uploaded file is empty.' });
    }
    if (buffer.length > maxBytes) {
      return reply.code(413).send({
        error: 'FILE_TOO_LARGE',
        message: `File exceeds ${Math.round(maxBytes / 1024)} KB limit for ${docType}.`,
        messageHi: `फ़ाइल ${Math.round(maxBytes / 1024)} KB की सीमा से अधिक है।`,
      });
    }

    const detectedMime = detectMagicMime(buffer);
    if (!isAllowedMime(detectedMime)) {
      return reply.code(400).send({
        error: 'INVALID_FILE_SIGNATURE',
        message: 'Invalid or unsupported file signature. Only genuine JPEG, PNG, or PDF files are allowed.',
        messageHi: 'अमान्य फ़ाइल प्रकार। केवल असली JPEG, PNG या PDF फ़ाइल ही अपलोड करें।',
      });
    }

    const scanStatus = await scanBufferForMalware(buffer);
    const existingVersions = Array.from(store.docsById.values()).filter(
      (d) => d.applicationId === applicationId && d.docType === docType
    );
    const nextVersion = existingVersions.length + 1;
    const id = store.newId();
    const objectKey = `private/${applicationId}/${docType}/v${nextVersion}-${id}`;
    const sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex');

    const record: DocumentMetadataRecord = {
      id,
      applicationId,
      uploadedBy: user.sub,
      docType,
      objectKey,
      originalFilename: originalFilename.replace(/[/\\]/g, '_'),
      declaredMimeType,
      detectedMagicMime: detectedMime,
      fileSizeBytes: buffer.length,
      sha256Checksum,
      scanStatus,
      version: nextVersion,
      createdAt: new Date().toISOString(),
    };

    store.docsById.set(id, record);
    store.docBlobsByKey.set(objectKey, buffer);
    store.docAccessLogs.push({
      id: store.docAccessLogs.length + 1,
      documentId: id,
      actorId: user.sub,
      action: scanStatus === 'INFECTED' ? 'QUARANTINED' : 'UPLOAD',
      ipAddress: request.ip || '127.0.0.1',
      createdAt: new Date().toISOString(),
    });
    store.appendAudit(user.sub, 'DOCUMENT_UPLOADED', 'document', id, {
      docType,
      version: nextVersion,
      scanStatus,
    });

    return reply.code(scanStatus === 'INFECTED' ? 422 : 201).send({
      document: record,
      ...(scanStatus === 'INFECTED'
        ? { error: 'FILE_QUARANTINED', message: 'Uploaded file failed malware scan and was quarantined.' }
        : {}),
    });
  });

  app.get('/api/v1/documents/application/:applicationId', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const { applicationId } = request.params as { applicationId: string };
    if (!canAccessApplication(user.sub, user.role, applicationId)) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Application not found.' });
    }

    const documents = Array.from(store.docsById.values())
      .filter((d) => d.applicationId === applicationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    return reply.send({ documents });
  });

  app.get('/api/v1/documents/:id/download-url', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const doc = store.docsById.get(id);
    if (!doc || !canAccessApplication(user.sub, user.role, doc.applicationId)) {
      return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }

    if (doc.scanStatus !== 'CLEAN') {
      return reply.code(403).send({
        error: 'FILE_QUARANTINED',
        message: 'Document cannot be downloaded until it passes malware scanning.',
      });
    }

    const token = signDownloadToken(doc.id, user.sub, 120);
    store.docAccessLogs.push({
      id: store.docAccessLogs.length + 1,
      documentId: doc.id,
      actorId: user.sub,
      action: 'SIGNED_URL_ISSUED',
      ipAddress: request.ip || '127.0.0.1',
      createdAt: new Date().toISOString(),
    });

    return reply.send({
      downloadUrl: `/api/v1/documents/download?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 120,
    });
  });

  app.get('/api/v1/documents/download', async (request, reply) => {
    const token = (request.query as { token?: string }).token;
    const verified = token ? verifyDownloadToken(token) : null;
    if (!verified) {
      return reply.code(403).send({ error: 'INVALID_OR_EXPIRED_URL', message: 'Signed download URL is invalid or expired.' });
    }

    const doc = store.docsById.get(verified.documentId);
    const blob = doc ? store.docBlobsByKey.get(doc.objectKey) : undefined;
    if (!doc || !blob || doc.scanStatus !== 'CLEAN') {
      return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND', message: 'Document unavailable.' });
    }

    store.docAccessLogs.push({
      id: store.docAccessLogs.length + 1,
      documentId: doc.id,
      actorId: verified.actorId,
      action: 'DOWNLOADED',
      ipAddress: request.ip || '127.0.0.1',
      createdAt: new Date().toISOString(),
    });

    return reply
      .header('Content-Type', doc.detectedMagicMime)
      .header('Content-Disposition', `attachment; filename="${doc.originalFilename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(blob);
  });

  app.get('/api/v1/documents/:id/access-logs', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const doc = store.docsById.get(id);
    if (!doc || !canAccessApplication(user.sub, user.role, doc.applicationId)) {
      return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }

    const logs = store.docAccessLogs.filter((l) => l.documentId === doc.id);
    return reply.send({ logs });
  });
}
