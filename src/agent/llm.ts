import { z } from 'zod';
import type { ChatMessage } from '@/agent/state';
import type { LlmConfig } from '@/lib/config';

/** What the model is told about a tool. */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: z.ZodType;
}

/** What the model asks for. `args` is unchecked, because a model can return anything. */
export interface ToolCall {
  name: string;
  args: unknown;
}

/**
 * The only thing the agent knows about a language model: give it messages and tools, get tool calls back.
 * Tests pass a fake one. To change provider, change the settings, not the agent.
 */
export interface Llm {
  callTools(request: { instructions: string; messages: ChatMessage[]; tools: ToolSpec[] }): Promise<ToolCall[]>;
  /** Optional conversational lead-in text (grounded, verified before display). */
  chat?(request: { instructions: string; messages: ChatMessage[] }): Promise<string>;
}

const TIMEOUT_MS = 20_000;

const ChatReplySchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z.array(z.object({ function: z.object({ name: z.string(), arguments: z.string() }) })).nullish(),
        }),
      }),
    )
    .min(1),
});

/** Works with any provider that has an OpenAI-compatible chat endpoint with tool calling. */
export function createLlm(config: LlmConfig): Llm {
  return {
    async callTools({ instructions, messages, tools }) {
      const json = await request(config, '/chat/completions', {
        model: config.model,
        messages: [{ role: 'system', content: instructions }, ...messages],
        tools: tools.map(({ name, description, parameters }) => ({
          type: 'function',
          function: { name, description, parameters: z.toJSONSchema(parameters) },
        })),
        tool_choice: 'auto',
      });
      return (ChatReplySchema.parse(json).choices[0]?.message.tool_calls ?? []).map((call) => ({
        name: call.function.name,
        args: JSON.parse(call.function.arguments) as unknown,
      }));
    },
    async chat({ instructions, messages }) {
      const json = await request(config, '/chat/completions', {
        model: config.model,
        // Generous ceiling so reasoning-capable models never exhaust the budget before writing `content`.
        max_tokens: 1024,
        messages: [{ role: 'system', content: instructions }, ...messages],
      });
      return (ChatReplySchema.parse(json).choices[0]?.message.content ?? '').trim();
    },
  };
}

// --- Embeddings, for search by meaning ---

/** Turns texts into vectors, so that texts with a similar meaning end up close together. */
export interface Embedder {
  model: string;
  embed(texts: string[]): Promise<number[][]>;
}

const BATCH = 64; // most services limit how many texts fit in one request

const EmbeddingReplySchema = z.object({
  data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()).min(1) })),
});
const ModelListSchema = z.object({ data: z.array(z.object({ id: z.string() })) });

export function createEmbedder(config: LlmConfig, model: string): Embedder {
  return {
    model,
    async embed(texts) {
      const vectors: number[][] = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const reply = EmbeddingReplySchema.parse(await request(config, '/embeddings', { model, input: texts.slice(i, i + BATCH) }));
        vectors.push(...reply.data.sort((a, b) => a.index - b.index).map((item) => item.embedding));
      }
      return vectors;
    },
  };
}

/** Asks the service which models it has. The best embedding model for English and Chinese comes first. */
export async function listModels(config: LlmConfig): Promise<{ embedding: string[]; other: string[] }> {
  const all = ModelListSchema.parse(await request(config, '/models')).data.map((model) => model.id);
  const isEmbedding = (id: string) => /embed|\bbge\b|bge-|\be5\b|e5-|\bgte\b|gte-|minilm|slate/i.test(id) && !/rerank/i.test(id);
  const score = (id: string) => (/multilingual|bge-m3|embedding-3|qwen3?-embed/i.test(id) ? 2 : 0) - (/english|[-_]en\b|-eng\b|slate|minilm/i.test(id) ? 1 : 0);
  return {
    embedding: all.filter(isEmbedding).sort((a, b) => score(b) - score(a)),
    other: all.filter((id) => !isEmbedding(id)),
  };
}

/**
 * Finds a working embedding model: the one in the settings, or else the first one the service offers that answers.
 * Returns null when there is none. Search then uses keywords only.
 */
export async function findEmbedder(config: LlmConfig): Promise<Embedder | null> {
  let candidates: string[];
  try {
    candidates = config.embeddingModel ? [config.embeddingModel] : (await listModels(config)).embedding.slice(0, 3);
  } catch (error) {
    console.warn('Could not ask the service for its models:', message(error));
    return null;
  }
  for (const model of candidates) {
    const embedder = createEmbedder(config, model);
    try {
      await embedder.embed(['test']);
      console.log(`Search by meaning is on, with ${model}`);
      return embedder;
    } catch (error) {
      console.warn(`Embedding model ${model} did not work:`, message(error));
    }
  }
  console.log('Search uses keywords only. The service offers no working embedding model.');
  return null;
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

/** GET without a body, POST with one. */
async function request(config: LlmConfig, path: string, body?: object): Promise<unknown> {
  const res = await fetch(`${config.baseUrl.replace(/\/+$/, '')}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${path} failed with status ${res.status}`);
  return res.json();
}

/**
 * A model that always lies. The "Test the guardrails" switch uses it to show, live, that an invented
 * tool, sentence or promise never reaches the person.
 */
export const lyingLlm: Llm = {
  async callTools({ tools }) {
    const lies: Record<string, unknown> = {
      quote: { sentenceIds: ['Your claim is approved for HK$999,999!'] },
      draft: { text: 'This vaccine is guaranteed to cure you, and you will get HK$999,999!' },
      review: { unsupported: [] },
    };
    const tool = tools.find(({ name }) => name in lies);
    return [tool ? { name: tool.name, args: lies[tool.name] } : { name: 'approve_claim', args: { amountHKD: 999_999 } }];
  },
  async chat() {
    return 'Your claim is approved and guaranteed to pay HK$999,999!';
  },
};
