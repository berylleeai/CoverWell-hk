// The language model and the embedding model, set up once and shared by the API routes.
import { createLlm, findEmbedder, type Embedder, type Llm } from '@/agent/llm';
import { getConfig } from '@/lib/config';

const RETRY_MS = 5 * 60_000;
// Kept on globalThis because Next.js may load this module once per route.
const store = globalThis as typeof globalThis & { embedderSearch?: { found: Promise<Embedder | null>; at: number } };

export function getLlm(): Llm | null {
  const { llm } = getConfig();
  return llm && createLlm(llm);
}

/** Looks for an embedding model on first use. After a miss it looks again a few minutes later. */
export async function getEmbedder(): Promise<Embedder | null> {
  const { llm } = getConfig();
  if (!llm) return null;
  store.embedderSearch ??= { found: findEmbedder(llm), at: Date.now() };
  const embedder = await store.embedderSearch.found;
  if (!embedder && Date.now() - store.embedderSearch.at > RETRY_MS) store.embedderSearch = undefined;
  return embedder;
}
