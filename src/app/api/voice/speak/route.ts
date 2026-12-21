import { z } from 'zod';
import { getConfig } from '@/lib/config';
import { errorResponse, isRateLimited, logRequest, readJson } from '@/lib/http';
import { speak } from '@/lib/voice';

const ROUTE = '/api/voice/speak';
// An id, not text: only sentences that the agent has answered with can be spoken. See src/lib/voice.ts.
const SpeakBodySchema = z.object({ speechId: z.uuid() });

export async function POST(req: Request) {
  const startedAt = Date.now();
  const fail = (status: number, code: string, message: string) => {
    logRequest({ route: ROUTE, status, startedAt });
    return errorResponse(status, code, message);
  };

  if (isRateLimited(req.headers)) return fail(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  const { voice } = getConfig();
  if (!voice) return fail(501, 'VOICE_NOT_CONFIGURED', 'Voice is not set up.');
  const body = SpeakBodySchema.safeParse(await readJson(req));
  if (!body.success) return fail(400, 'INVALID_REQUEST', 'The request is not valid.');

  try {
    const audio = await speak(body.data.speechId, voice);
    if (!audio) return fail(404, 'SENTENCE_NOT_FOUND', 'That sentence has expired. Ask the question again.');
    logRequest({ route: ROUTE, status: 200, startedAt });
    return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  } catch {
    return fail(502, 'VOICE_UNAVAILABLE', 'The voice service did not respond.');
  }
}
