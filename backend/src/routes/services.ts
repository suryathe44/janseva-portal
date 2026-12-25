import { FastifyInstance } from 'fastify';
import { store } from '../store.js';

export async function serviceRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/services', async () => {
    const services = Array.from(store.servicesByCode.values()).filter((s) => s.isActive);
    return { services };
  });

  app.get('/api/v1/services/:code', async (request, reply) => {
    const { code } = request.params as { code: string };
    const svc = store.servicesByCode.get(code.trim().toUpperCase());
    if (!svc || !svc.isActive) {
      return reply.code(404).send({
        error: 'SERVICE_NOT_FOUND',
        message: 'Requested service definition was not found.',
      });
    }
    return { service: svc };
  });
}
