import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../middleware/rbac.js';
import { store } from '../store.js';

const updateRoleSchema = z.object({
  role: z.enum([
    'citizen',
    'verifier',
    'inspector',
    'department_officer',
    'department_admin',
    'platform_admin',
    'auditor',
  ]),
  departmentCode: z.string().min(2).max(16).nullable().default(null),
});

const upsertServiceSchema = z.object({
  code: z.string().min(3).max(40),
  departmentCode: z.string().min(2).max(16),
  nameEn: z.string().min(3).max(120),
  nameHi: z.string().min(2).max(120),
  slaDays: z.number().int().min(1).max(180),
  feeInr: z.number().min(0).max(5000),
});

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRole('platform_admin', 'department_admin');
  const platformOnlyGuard = requireRole('platform_admin');

  app.get('/api/v1/admin/users', async (request, reply) => {
    const admin = await adminGuard(request, reply);
    if (!admin) return;

    const users = Array.from(store.usersById.values())
      .filter((u) => admin.role === 'platform_admin' || u.departmentCode === admin.departmentCode)
      .map((u) => ({
        id: u.id,
        loginId: u.loginId,
        fullName: u.fullName,
        mobileMasked: u.mobileMasked,
        role: u.role,
        departmentCode: u.departmentCode,
        status: u.status,
      }));

    return reply.send({ users });
  });

  app.patch('/api/v1/admin/users/:id/role', async (request, reply) => {
    const admin = await platformOnlyGuard(request, reply);
    if (!admin) return;

    const { id } = request.params as { id: string };
    const user = store.usersById.get(id);
    if (!user) {
      return reply.code(404).send({ error: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const parsed = updateRoleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid role assignment.' });
    }

    const prevRole = user.role;
    user.role = parsed.data.role;
    user.departmentCode = parsed.data.departmentCode;
    store.appendAudit(admin.sub, 'USER_ROLE_UPDATED', 'user', user.id, {
      prevRole,
      newRole: user.role,
      departmentCode: user.departmentCode,
    });

    return reply.send({
      user: {
        id: user.id,
        loginId: user.loginId,
        role: user.role,
        departmentCode: user.departmentCode,
      },
    });
  });

  app.post('/api/v1/admin/services', async (request, reply) => {
    const admin = await adminGuard(request, reply);
    if (!admin) return;

    const parsed = upsertServiceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid service definition.' });
    }

    const code = parsed.data.code.toUpperCase();
    const existing = store.servicesByCode.get(code);
    const nextVersion = existing ? existing.version + 1 : 1;

    const svc = {
      code,
      departmentCode: parsed.data.departmentCode.toUpperCase(),
      nameEn: parsed.data.nameEn,
      nameHi: parsed.data.nameHi,
      slaDays: parsed.data.slaDays,
      feeInr: parsed.data.feeInr,
      version: nextVersion,
      eligibilityRules: existing?.eligibilityRules ?? {},
      requiredDocs: existing?.requiredDocs ?? ['IDENTITY_PROOF', 'ADDRESS_PROOF'],
      isActive: true,
    };

    store.servicesByCode.set(code, svc);
    store.appendAudit(admin.sub, 'SERVICE_VERSION_PUBLISHED', 'service', null, { code, version: nextVersion });

    return reply.code(201).send({ service: svc });
  });

  app.patch('/api/v1/admin/ai-assistant', async (request, reply) => {
    const admin = await platformOnlyGuard(request, reply);
    if (!admin) return;

    const body = request.body as { enabled?: boolean };
    if (typeof body?.enabled !== 'boolean') {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Provide boolean "enabled".' });
    }

    store.aiAssistantEnabled = body.enabled;
    store.appendAudit(admin.sub, 'AI_ASSISTANT_TOGGLED', 'platform_setting', null, {
      enabled: store.aiAssistantEnabled,
    });
    return reply.send({ enabled: store.aiAssistantEnabled });
  });
}
