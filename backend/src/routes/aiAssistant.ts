import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from './auth.js';
import { answerCitizenQuery } from '../services/aiAssistant.js';
import { store } from '../store.js';

const querySchema = z.object({
  query: z.string().min(2).max(500),
  serviceCode: z.string().max(40).optional(),
});

export async function aiAssistantRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/ai-assistant/status', async () => ({
    enabled: store.aiAssistantEnabled,
  }));

  app.post('/api/v1/ai-assistant/query', async (request, reply) => {
    const user = await requireAuth(request, reply);
    if (!user) return;

    if (!store.aiAssistantEnabled) {
      return reply.code(503).send({
        error: 'AI_DISABLED',
        message: 'AI Assistant is currently disabled by the platform administrator.',
        messageHi: 'एआई सहायक वर्तमान में व्यवस्थापक द्वारा बंद किया गया है।',
      });
    }

    const parsed = querySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Please enter a valid question (2–500 chars).' });
    }

    const response = answerCitizenQuery(parsed.data.query, parsed.data.serviceCode);

    // Log metadata ONLY — never store raw sensitive citizen conversation text
    store.aiInteractionLogs.push({
      id: store.newId(),
      userId: user.sub,
      serviceCode: parsed.data.serviceCode ?? null,
      queryCategory: response.escalatedToHuman ? 'SAFETY_ESCALATION' : 'SERVICE_GUIDANCE',
      citedDocIds: response.citations.map((c) => c.docId),
      escalatedToHuman: response.escalatedToHuman,
      createdAt: new Date().toISOString(),
    });

    return reply.send(response);
  });
}
