import { getConfig } from '@/lib/config';
import { getEmbedder } from '@/lib/services';

/** For the "About" window. It says which services are on, and never shows an address or a key. */
export async function GET(req: Request) {
  if (!new URL(req.url).searchParams.has('services')) return Response.json({ status: 'ok' });
  const { llm, voice } = getConfig();
  const embedder = await getEmbedder();
  return Response.json({ status: 'ok', llm: llm?.model ?? null, embedding: embedder?.model ?? null, voice: voice !== null });
}
