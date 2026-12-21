import { z } from 'zod';
import { runTurn, type AgentEvent, type Trace } from '@/agent/agent';
import { lyingLlm } from '@/agent/llm';
import { PoliciesSchema, StateSchema } from '@/agent/state';
import { errorResponse, isRateLimited, logRequest, MAX_DOCUMENT_BYTES, readJson } from '@/lib/http';
import { LanguageSchema } from '@/lib/schemas';
import { getEmbedder, getLlm } from '@/lib/services';
import { getNews } from '@/news/feeds';
import { registerSentence } from '@/lib/voice';

const ROUTE = '/api/chat';

const ChatBodySchema = z.object({
  message: z.string().trim().min(1).max(600),
  state: StateSchema,
  /** The person's policies and claims. They live in the browser, so they come with every message. */
  policies: PoliciesSchema,
  language: LanguageSchema,
  /** Demo switch: swap the language model for one that always lies. */
  testGuardrails: z.boolean().optional(),
});
export type ChatBody = z.infer<typeof ChatBodySchema>;

/** What the browser receives, one JSON object per line. Each sentence also has the id used to play it. */
export type ChatStreamEvent =
  | Exclude<AgentEvent, { type: 'sentence' }>
  | (Extract<AgentEvent, { type: 'sentence' }> & { speechId: string });

export async function POST(req: Request) {
  const startedAt = Date.now();
  if (isRateLimited(req.headers)) {
    logRequest({ route: ROUTE, status: 429, startedAt });
    return errorResponse(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  }

  const body = ChatBodySchema.safeParse(await readJson(req, MAX_DOCUMENT_BYTES));
  if (!body.success) {
    logRequest({ route: ROUTE, status: 400, startedAt });
    return errorResponse(400, 'INVALID_REQUEST', 'The request is not valid.');
  }

  const { message, state, policies, language, testGuardrails } = body.data;
  const llm = testGuardrails ? lyingLlm : getLlm();
  // Option A: the conversational chat requires a configured AI model (Calendar, PDF reader & My Cover stay usable offline).
  if (!llm) {
    logRequest({ route: ROUTE, status: 503, startedAt });
    return errorResponse(503, 'AI_NOT_CONFIGURED', 'Configure LLM_BASE_URL, LLM_MODEL, and LLM_API_KEY in .env to use CoverWell AI chat.');
  }
  const embedder = await getEmbedder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ChatStreamEvent) =>
        controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`));
      let status = 200;
      let trace: Trace | undefined;
      try {
        for await (const event of runTurn(message, state, { policies, llm, embedder, language, now: new Date(), news: () => getNews(language) })) {
          if (event.type === 'done') trace = event.trace;
          send(event.type === 'sentence' ? { ...event, speechId: registerSentence(event.text, event.language) } : event);
        }
      } catch (error) {
        status = 500;
        console.error('The turn failed:', error instanceof Error ? error.name : 'unknown error');
        send({ type: 'error', code: 'INTERNAL_ERROR' });
      } finally {
        logRequest({ route: ROUTE, status, startedAt, trace });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
