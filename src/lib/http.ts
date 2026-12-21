// Small request helpers shared by the API routes.
import type { Trace } from '@/agent/agent';

export const MAX_JSON_BYTES = 64 * 1024;
/** A long policy, sent as text. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const REQUESTS_PER_MINUTE = 40;
const WINDOW_MS = 60_000;

// In memory, so it only works for one server process. Fine for a prototype.
const windows = new Map<string, { count: number; resetAt: number }>();

export function isRateLimited(headers: Headers, now = Date.now()): boolean {
  // Forget expired clients so the map cannot grow forever.
  for (const [key, window] of windows) if (now >= window.resetAt) windows.delete(key);

  const client = headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  const window = windows.get(client) ?? { count: 0, resetAt: now + WINDOW_MS };
  window.count += 1;
  windows.set(client, window);
  return window.count > REQUESTS_PER_MINUTE;
}

/** Reads a JSON body up to a byte limit. Returns undefined when it is too large or not valid JSON. */
export async function readJson(req: Request, maxBytes = MAX_JSON_BYTES): Promise<unknown> {
  if (!req.body) return undefined;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    return undefined;
  }
}

export function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** One JSON line per request. Never pass question text, answers or request bodies to this function. */
export function logRequest(entry: { route: string; status: number; startedAt: number; trace?: Trace }): void {
  const { startedAt, ...rest } = entry;
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...rest, durationMs: Date.now() - startedAt }));
}
