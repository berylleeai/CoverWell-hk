import { getConfig } from '@/lib/config';
import { checkIdentifiers } from '@/agent/guard';
import { errorResponse, isRateLimited, logRequest, MAX_AUDIO_BYTES } from '@/lib/http';
import { transcribe } from '@/lib/voice';

const ROUTE = '/api/voice/transcribe';

export async function POST(req: Request) {
  const startedAt = Date.now();
  const fail = (status: number, code: string, message: string) => {
    logRequest({ route: ROUTE, status, startedAt });
    return errorResponse(status, code, message);
  };

  if (isRateLimited(req.headers)) return fail(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  const { voice } = getConfig();
  if (!voice) return fail(501, 'VOICE_NOT_CONFIGURED', 'Voice is not set up. Type your question instead.');
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX_AUDIO_BYTES) {
    return fail(413, 'AUDIO_TOO_LARGE', 'The recording is too long.');
  }

  const form = await req.formData().catch(() => null);
  const audio = form?.get('file');
  if (!(audio instanceof File)) return fail(400, 'INVALID_REQUEST', 'No recording was received.');

  try {
    const text = await transcribe(audio, form?.get('language') === 'zh-HK' ? 'zh-HK' : 'en', voice);
    // A spoken identifier is blocked in the same way as a typed one.
    const guard = checkIdentifiers(text);
    if (!guard.ok) return fail(422, 'IDENTIFIER_FOUND', `Blocked: this sounds like personal data (${guard.kind}).`);
    logRequest({ route: ROUTE, status: 200, startedAt });
    return Response.json({ text });
  } catch {
    return fail(502, 'VOICE_UNAVAILABLE', 'The voice service did not respond. Type your question instead.');
  }
}
