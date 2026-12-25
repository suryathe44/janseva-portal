import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import { GrievanceRecord, store } from '../store.js';

const createGrievanceSchema = z.object({
  departmentCode: z.string().min(2).max(16).default('REV'),
  category: z.string().min(2).max(64),
  subject: z.string().min(5).max(200),
  description: z.string().min(10).max(2000),
});

export async function grievanceRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/v1/grievances', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    const idempotencyKey = request.headers['idempotency-key'];
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16) {
      return reply.code(400).send({
        error: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Missing Idempotency-Key header for grievance submission.',
      });
    }

    const cacheKey = `${user.sub}:grievance:${idempotencyKey}`;
    const cached = store.idempotencyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return reply.code(cached.statusCode).send(cached.body);
    }

    const parsed = createGrievanceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid grievance details.',
      });
    }

    const now = new Date().toISOString();
    const record: GrievanceRecord = {
      id: store.newId(),
      trackingNumber: `UP-GRV-${new Date().getFullYear()}-${String(store.grievancesById.size + 1).padStart(8, '0')}`,
      userId: user.sub,
      departmentCode: parsed.data.departmentCode.toUpperCase(),
      category: parsed.data.category,
      subject: parsed.data.subject.trim(),
      description: parsed.data.description.trim(),
      status: 'OPEN',
      resolutionNotes: null,
      createdAt: now,
      updatedAt: now,
    };

    store.grievancesById.set(record.id, record);
    store.appendAudit(user.sub, 'GRIEVANCE_CREATED', 'grievance', record.id, {
      trackingNumber: record.trackingNumber,
    });

    const body = { ok: true, grievance: record };
    store.idempotencyCache.set(cacheKey, {
      statusCode: 201,
      body,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });
    return reply.code(201).send(body);
  });

  app.get('/api/v1/grievances/my', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;
    const grievances = Array.from(store.grievancesById.values())
      .filter((g) => g.userId === user.sub)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return reply.send({ grievances });
  });

  app.get('/api/v1/grievances/track/:trackingNumber', async (request, reply) => {
    const { trackingNumber } = request.params as { trackingNumber: string };
    const found = Array.from(store.grievancesById.values()).find(
      (g) => g.trackingNumber === trackingNumber.trim().toUpperCase()
    );
    if (!found) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Grievance not found.' });
    }
    return reply.send({
      trackingNumber: found.trackingNumber,
      departmentCode: found.departmentCode,
      category: found.category,
      status: found.status,
      updatedAt: found.updatedAt,
    });
  });
}
