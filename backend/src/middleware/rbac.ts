import { FastifyReply, FastifyRequest } from 'fastify';
import { AccessTokenPayload, PlatformRole } from '../crypto.js';
import { requireAuth } from '../routes/auth.js';

export function requireRole(...allowedRoles: PlatformRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<AccessTokenPayload | undefined> => {
    const user = await requireAuth(request, reply);
    if (!user) return undefined;

    if (!allowedRoles.includes(user.role)) {
      reply.code(403).send({
        error: 'FORBIDDEN',
        message: 'You do not have permission to perform this action.',
        messageHi: 'आपको यह कार्य करने की अनुमति नहीं है।',
      });
      return undefined;
    }
    return user;
  };
}

export function canAccessDepartment(user: AccessTokenPayload, targetDeptCode: string): boolean {
  if (user.role === 'platform_admin' || user.role === 'auditor') return true;
  if (!user.departmentCode) return false;
  return user.departmentCode === targetDeptCode;
}
