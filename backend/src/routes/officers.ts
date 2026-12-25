import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { canAccessDepartment, requireRole } from '../middleware/rbac.js';
import { ApplicationStatus, store } from '../store.js';

const reviewSchema = z.object({
  toStatus: z.enum(['UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'APPROVED', 'REJECTED']),
  reason: z.string().max(500).optional(),
});

const ALLOWED_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  DRAFT: [],
  SUBMITTED: ['UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'REJECTED'],
  UNDER_REVIEW: ['DOCUMENTS_REQUIRED', 'APPROVED', 'REJECTED'],
  DOCUMENTS_REQUIRED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: [],
};

const OFFICER_ROLES = [
  'verifier',
  'inspector',
  'department_officer',
  'department_admin',
  'platform_admin',
] as const;

export async function officerRoutes(app: FastifyInstance): Promise<void> {
  const guard = requireRole(...OFFICER_ROLES);

  app.get('/api/v1/officers/queue', async (request, reply) => {
    const officer = await guard(request, reply);
    if (!officer) return;

    const { status, district } = request.query as { status?: string; district?: string };
    const queue = Array.from(store.appsById.values())
      .filter((a) => {
        if (a.status === 'DRAFT') return false;
        const svc = store.servicesByCode.get(a.serviceCode);
        const deptCode = svc?.departmentCode ?? 'REV';
        if (!canAccessDepartment(officer, deptCode)) return false;
        if (status && a.status !== status) return false;
        if (district && String(a.formData.district ?? '').toLowerCase() !== district.toLowerCase()) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return reply.send({ queue });
  });

  app.post('/api/v1/officers/applications/:id/review', async (request, reply) => {
    const officer = await guard(request, reply);
    if (!officer) return;

    const { id } = request.params as { id: string };
    const appRecord = store.appsById.get(id);
    if (!appRecord) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Application not found.' });
    }

    const svc = store.servicesByCode.get(appRecord.serviceCode);
    const deptCode = svc?.departmentCode ?? 'REV';
    if (!canAccessDepartment(officer, deptCode)) {
      return reply.code(403).send({
        error: 'DEPARTMENT_MISMATCH',
        message: 'Cross-department access denied. You can only review applications in your assigned department.',
      });
    }

    const parsed = reviewSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid review payload.' });
    }

    const { toStatus, reason } = parsed.data;
    if ((toStatus === 'REJECTED' || toStatus === 'DOCUMENTS_REQUIRED') && (!reason || reason.trim().length < 5)) {
      return reply.code(400).send({
        error: 'REASON_REQUIRED',
        message: 'A clear reason (min 5 characters) is required when rejecting or requesting documents.',
      });
    }

    const allowed = ALLOWED_TRANSITIONS[appRecord.status] ?? [];
    if (!allowed.includes(toStatus)) {
      return reply.code(409).send({
        error: 'INVALID_TRANSITION',
        message: `Cannot transition application from ${appRecord.status} to ${toStatus}.`,
      });
    }

    const prevStatus = appRecord.status;
    appRecord.status = toStatus;
    appRecord.updatedAt = new Date().toISOString();
    store.recordAppEvent(appRecord.id, prevStatus, toStatus, officer.sub, reason ?? null);
    store.appendAudit(officer.sub, `APP_${toStatus}`, 'application', appRecord.id, {
      fromStatus: prevStatus,
      toStatus,
      departmentCode: deptCode,
    });

    return reply.send({ application: appRecord });
  });

  app.get('/api/v1/officers/analytics', async (request, reply) => {
    const officer = await guard(request, reply);
    if (!officer) return;

    const apps = Array.from(store.appsById.values()).filter((a) => {
      if (a.status === 'DRAFT') return false;
      const svc = store.servicesByCode.get(a.serviceCode);
      return canAccessDepartment(officer, svc?.departmentCode ?? 'REV');
    });

    const summary = {
      total: apps.length,
      submitted: apps.filter((a) => a.status === 'SUBMITTED').length,
      underReview: apps.filter((a) => a.status === 'UNDER_REVIEW').length,
      documentsRequired: apps.filter((a) => a.status === 'DOCUMENTS_REQUIRED').length,
      approved: apps.filter((a) => a.status === 'APPROVED').length,
      rejected: apps.filter((a) => a.status === 'REJECTED').length,
    };

    return reply.send({ departmentCode: officer.departmentCode ?? 'ALL', summary });
  });
}
