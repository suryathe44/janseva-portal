import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import { ApplicationRecord, store } from '../store.js';

const draftSchema = z.object({
  serviceCode: z.string().default('RATION_CARD_NEW'),
  currentStep: z.number().int().min(1).max(6),
  expectedVersion: z.number().int().min(0).optional(),
  formData: z.record(z.unknown()),
});

const submitSchema = z.object({
  serviceCode: z.string().default('RATION_CARD_NEW'),
  formData: z.record(z.unknown()),
});

export async function applicationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/applications/draft', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const serviceCode = (request.query as { serviceCode?: string }).serviceCode ?? 'RATION_CARD_NEW';
    const draftKey = `${user.sub}:${serviceCode}`;
    const draft = store.draftsByUserAndService.get(draftKey);

    return reply.send({ draft: draft ?? null });
  });

  // Auto-save draft with Optimistic Concurrency Control (OCC)
  app.put('/api/v1/applications/draft', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const parsed = draftSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_DRAFT', message: 'Draft payload is malformed.' });
    }

    const { serviceCode, currentStep, expectedVersion, formData } = parsed.data;
    const draftKey = `${user.sub}:${serviceCode}`;
    const existing = store.draftsByUserAndService.get(draftKey);

    if (existing) {
      if (expectedVersion !== undefined && expectedVersion > 0 && expectedVersion !== existing.draftVersion) {
        return reply.code(409).send({
          error: 'DRAFT_CONFLICT',
          message: 'A newer draft was saved from another tab or device. Loaded latest version.',
          messageHi: 'दूसरे टैब या डिवाइस से नया ड्राफ्ट सहेजा गया था। नवीनतम संस्करण लोड किया गया।',
          latestDraft: existing,
        });
      }
      existing.currentStep = currentStep;
      existing.formData = formData;
      existing.draftVersion += 1;
      existing.updatedAt = new Date().toISOString();
      return reply.send({ draft: existing });
    }

    const created: ApplicationRecord = {
      id: store.newId(),
      trackingNumber: null,
      userId: user.sub,
      serviceCode,
      status: 'DRAFT',
      currentStep,
      formData,
      draftVersion: 1,
      idempotencyKey: null,
      submittedAt: null,
      updatedAt: new Date().toISOString(),
    };
    store.appsById.set(created.id, created);
    store.draftsByUserAndService.set(draftKey, created);
    store.recordAppEvent(created.id, null, 'DRAFT', user.sub);
    return reply.send({ draft: created });
  });

  // Idempotent submission with state transition & timeline event
  app.post('/api/v1/applications/submit', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const idempotencyKey = request.headers['idempotency-key'];
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16) {
      return reply.code(400).send({
        error: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Missing Idempotency-Key header to protect against duplicate submissions.',
      });
    }

    const cacheKey = `${user.sub}:${idempotencyKey}`;
    const cached = store.idempotencyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return reply.code(cached.statusCode).send(cached.body);
    }

    const parsed = submitSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Application data is incomplete.' });
    }

    const { serviceCode, formData } = parsed.data;
    const draftKey = `${user.sub}:${serviceCode}`;
    const existingDraft = store.draftsByUserAndService.get(draftKey);

    const trackingNumber = store.nextTrackingNumber(serviceCode);
    const submittedAt = new Date().toISOString();

    let finalApp: ApplicationRecord;
    if (existingDraft) {
      existingDraft.status = 'SUBMITTED';
      existingDraft.formData = formData;
      existingDraft.trackingNumber = trackingNumber;
      existingDraft.idempotencyKey = idempotencyKey;
      existingDraft.submittedAt = submittedAt;
      existingDraft.updatedAt = submittedAt;
      finalApp = existingDraft;
      store.draftsByUserAndService.delete(draftKey);
      store.recordAppEvent(finalApp.id, 'DRAFT', 'SUBMITTED', user.sub);
    } else {
      finalApp = {
        id: store.newId(),
        trackingNumber,
        userId: user.sub,
        serviceCode,
        status: 'SUBMITTED',
        currentStep: 5,
        formData,
        draftVersion: 1,
        idempotencyKey,
        submittedAt,
        updatedAt: submittedAt,
      };
      store.appsById.set(finalApp.id, finalApp);
      store.recordAppEvent(finalApp.id, null, 'SUBMITTED', user.sub);
    }

    store.appendAudit(user.sub, 'APPLICATION_SUBMITTED', 'application', finalApp.id, {
      trackingNumber,
      serviceCode,
    });

    const responseBody = {
      ok: true,
      trackingNumber,
      applicationId: finalApp.id,
      status: finalApp.status,
      submittedAt,
    };

    store.idempotencyCache.set(cacheKey, {
      statusCode: 202,
      body: responseBody,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });

    return reply.code(202).send(responseBody);
  });

  app.get('/api/v1/applications/my', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const list = Array.from(store.appsById.values())
      .filter((a) => a.userId === user.sub && a.status !== 'DRAFT')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return reply.send({ applications: list });
  });

  // Citizen's application timeline (IDOR-protected)
  app.get('/api/v1/applications/:id/timeline', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const found = store.appsById.get(id);
    if (!found || (found.userId !== user.sub && user.role === 'citizen')) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Application not found.' });
    }

    const events = store.appEvents.filter((e) => e.applicationId === found.id);
    return reply.send({ applicationId: found.id, status: found.status, events });
  });

  app.get('/api/v1/applications/track/:trackingNumber', async (request, reply) => {
    const { trackingNumber } = request.params as { trackingNumber: string };
    const normalized = trackingNumber.trim().toUpperCase();
    const found = Array.from(store.appsById.values()).find(
      (a) => a.trackingNumber === normalized
    );

    if (!found) {
      return reply.code(404).send({
        error: 'NOT_FOUND',
        message: 'No application found with this Tracking Number.',
        messageHi: 'इस ट्रैकिंग नंबर से कोई आवेदन नहीं मिला।',
      });
    }

    const formData = found.formData as Record<string, unknown>;
    return reply.send({
      trackingNumber: found.trackingNumber,
      serviceCode: found.serviceCode,
      status: found.status,
      district: (formData.district as string) ?? 'Lucknow',
      tehsil: (formData.tehsil as string) ?? '—',
      applicantMasked: String(formData.headName || formData.applicantName || 'Citizen')
        .replace(/(?<=.{2})./g, '*'),
      submittedAt: found.submittedAt,
      updatedAt: found.updatedAt,
      slaDays: found.serviceCode === 'RATION_CARD_NEW' ? 30 : 20,
    });
  });

  app.get('/api/v1/applications/verify/:trackingNumber', async (request, reply) => {
    const { trackingNumber } = request.params as { trackingNumber: string };
    const normalized = trackingNumber.trim().toUpperCase();
    const found = Array.from(store.appsById.values()).find(
      (a) => a.trackingNumber === normalized
    );

    if (!found || found.status !== 'APPROVED') {
      return reply.code(404).send({
        verified: false,
        message: 'Certificate not found or not yet approved.',
        messageHi: 'प्रमाण पत्र नहीं मिला या अभी स्वीकृत नहीं हुआ है।',
      });
    }

    const formData = found.formData as Record<string, unknown>;
    return reply.send({
      verified: true,
      trackingNumber: found.trackingNumber,
      serviceCode: found.serviceCode,
      holderName: (formData.applicantName || formData.headName || 'Citizen') as string,
      district: (formData.district as string) ?? 'Lucknow',
      tehsil: (formData.tehsil as string) ?? 'Mohanlalganj',
      issuedAt: found.updatedAt,
      issuingAuthority: 'Tehsildar / District Supply Officer (Digital Signature)',
    });
  });
}
