import { FastifyInstance } from 'fastify';
import { sha256Hex } from '../crypto.js';
import { requireRole } from '../middleware/rbac.js';
import { store } from '../store.js';

export async function auditRoutes(app: FastifyInstance): Promise<void> {
  const guard = requireRole('auditor', 'platform_admin');

  app.get('/api/v1/audit/logs', async (request, reply) => {
    const auditor = await guard(request, reply);
    if (!auditor) return;

    const logs = store.auditLogs;
    // Verify hash-chain integrity on read
    let chainValid = true;
    for (let i = 0; i < logs.length; i++) {
      const entry = logs[i];
      const expectedPrev = i === 0 ? '0'.repeat(64) : logs[i - 1].rowHash;
      const expectedHash = sha256Hex(
        `${expectedPrev}|${entry.actorId ?? 'anon'}|${entry.action}|${entry.resourceType}|${entry.resourceId ?? ''}|${entry.createdAt}`
      );
      if (entry.prevHash !== expectedPrev || entry.rowHash !== expectedHash) {
        chainValid = false;
        break;
      }
    }

    return reply.send({
      chainValid,
      total: logs.length,
      logs: [...logs].reverse().slice(0, 100),
    });
  });
}
