import { z } from 'zod';
import { lyingLlm } from '@/agent/llm';
import { draftReminder, type Reminder } from '@/agent/reminder';
import { healthSteps } from '@/lib/data';
import { errorResponse, isRateLimited, logRequest, readJson } from '@/lib/http';
import { LanguageSchema } from '@/lib/schemas';
import { getLlm } from '@/lib/services';
import { getNews } from '@/news/feeds';

const ROUTE = '/api/reminder';
const MAX_DRAFTS = 100;

const ReminderBodySchema = z.object({
  stepId: z.string(),
  language: LanguageSchema,
  /** The headline that brought the step forward. Only its address, so nobody can slip in other words. */
  newsUrl: z.string().nullable(),
  /** Ask for a new draft instead of the one that was made before. */
  again: z.boolean().optional(),
  testGuardrails: z.boolean().optional(),
});
export type ReminderBody = z.infer<typeof ReminderBodySchema>;

// A draft depends on public facts only, so everybody can share it.
const drafts = new Map<string, Reminder>();

export async function POST(req: Request) {
  const startedAt = Date.now();
  if (isRateLimited(req.headers)) return errorResponse(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');

  const body = ReminderBodySchema.safeParse(await readJson(req));
  const step = body.success && healthSteps.find((s) => s.id === body.data.stepId);
  if (!body.success || !step) return errorResponse(400, 'INVALID_REQUEST', 'The request is not valid.');

  const { language, newsUrl, again, testGuardrails } = body.data;
  const news = newsUrl ? ((await getNews(language)).find((item) => item.url === newsUrl) ?? null) : null;
  const key = JSON.stringify([step.id, language, news?.url]);
  let reminder = again || testGuardrails ? undefined : drafts.get(key);
  if (!reminder) {
    reminder = await draftReminder({ step, news, language }, testGuardrails ? lyingLlm : getLlm());
    if (drafts.size >= MAX_DRAFTS) drafts.clear();
    if (reminder.draftedBy === 'llm') drafts.set(key, reminder);
  }
  logRequest({ route: ROUTE, status: 200, startedAt });
  return Response.json(reminder);
}
