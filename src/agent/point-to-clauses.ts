// Helps to read a policy. The keywords find most benefits. The model may point to clauses for the rest.
import { z } from 'zod';
import { pointerInstructions } from '@/agent/instructions';
import { message, type Llm, type ToolSpec } from '@/agent/llm';
import { hasRule, type Pointers } from '@/documents/read-policy';
import { benefitTypes } from '@/lib/data';
import type { Clause } from '@/lib/schemas';

const MAX_CLAUSES = 80;

const pointTool = {
  name: 'point',
  description: 'Say which clause is about which benefit.',
  parameters: z.object({ matches: z.array(z.object({ benefitId: z.string(), clauseId: z.string() })) }),
} satisfies ToolSpec;

/** The answer is only a list of ids. readPolicy() checks each clause, and reads the numbers itself. */
export async function pointToClauses(clauses: Clause[], alreadyFound: string[], llm: Llm | null): Promise<Pointers> {
  const missing = benefitTypes.filter((type) => !alreadyFound.includes(type.id)).map(({ id, name }) => ({ id, name: name.en }));
  const worthReading = clauses.filter(hasRule).slice(0, MAX_CLAUSES);
  if (!llm || missing.length === 0 || worthReading.length === 0) return {};
  try {
    const [call] = await llm.callTools({
      instructions: pointerInstructions(missing),
      messages: [{ role: 'user', content: JSON.stringify(worthReading.map(({ id, title, text }) => ({ id, title, text: text.en.slice(0, 400) }))) }],
      tools: [pointTool],
    });
    if (!call) return {};
    const { matches } = pointTool.parameters.parse(call.args);
    const known = matches.filter(({ benefitId }) => missing.some((type) => type.id === benefitId));
    return Object.fromEntries(known.map(({ benefitId, clauseId }) => [benefitId, clauseId]));
  } catch (error) {
    console.warn('The policy was read with keywords only:', message(error));
    return {};
  }
}
