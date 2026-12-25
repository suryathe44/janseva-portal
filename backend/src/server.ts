import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { config } from './config.js';
import { authRoutes } from './routes/auth.js';
import { applicationRoutes } from './routes/applications.js';
import { serviceRoutes } from './routes/services.js';
import { grievanceRoutes } from './routes/grievances.js';
import { documentRoutes } from './routes/documents.js';
import { officerRoutes } from './routes/officers.js';
import { adminRoutes } from './routes/admin.js';
import { auditRoutes } from './routes/audit.js';
import { aiAssistantRoutes } from './routes/aiAssistant.js';

export async function buildApp(options: { logger?: boolean } = {}) {
  const app = Fastify({ logger: options.logger ?? true, bodyLimit: 1024 * 1024 }); // 1 MB JSON limit

  await app.register(helmet);
  await app.register(cors, {
    origin: config.corsOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token'],
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  // Never expose raw stack traces or generic "Some error has occurred"
  app.setErrorHandler((err, _request, reply) => {
    app.log.error(err);
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    reply.code(status).send({
      error: status === 429 ? 'RATE_LIMITED' : 'SERVICE_BUSY',
      message:
        status === 429
          ? 'Too many requests. Please wait a few seconds and try again.'
          : 'Our servers are experiencing high load. Your draft is safely saved—please retry in a moment.',
      messageHi:
        status === 429
          ? 'बहुत अधिक अनुरोध। कृपया कुछ सेकंड प्रतीक्षा करें।'
          : 'सर्वर पर अधिक लोड है। आपका ड्राफ्ट सुरक्षित है—कृपया कुछ क्षण बाद पुनः प्रयास करें।',
    });
  });

  app.get('/health', async () => ({ status: 'ok', service: 'janseva-api' }));

  await app.register(authRoutes);
  await app.register(applicationRoutes);
  await app.register(serviceRoutes);
  await app.register(grievanceRoutes);
  await app.register(documentRoutes);
  await app.register(officerRoutes);
  await app.register(adminRoutes);
  await app.register(auditRoutes);
  await app.register(aiAssistantRoutes);

  return app;
}

async function bootstrap() {
  const app = await buildApp();
  await app.listen({ port: config.port, host: config.host });
}

if (require.main === module) {
  bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
