// Turns the passages that were found into an answer, without letting a language model write any of it.
//
// The model gets a numbered list of sentences and returns the numbers that answer the question.
// The app then shows those sentences, word for word. So the model can choose badly, but it cannot make up a rule.
import { z } from 'zod';
import { quoteInstructions } from '@/agent/instructions';
import { message, type Llm, type ToolSpec } from '@/agent/llm';
import type { Found } from '@/agent/retriever';
import { sentencesOf } from '@/documents/clauses';
import type { Clause, Language } from '@/lib/schemas';

const MAX_SENTENCES = 4;

export interface Quote {
  clause: Clause;
  /** Complete sentences from the clause. Whole sentences only, so that a "not" is never cut off. */
  sentences: string[];
}

export interface Chosen {
  /** Empty when nothing answers the question. */
  quotes: Quote[];
  chosenBy: 'llm' | 'keywords';
  /** Sentence numbers from the model that do not exist. */
  blocked: number;
}

const quoteTool = {
  name: 'quote',
  description: 'Choose the sentences that answer the question.',
  parameters: z.object({
    sentenceIds: z.array(z.string()).describe('Ids such as "S3", best first. Empty when no sentence answers the question.'),
  }),
} satisfies ToolSpec;

export async function chooseSentences(question: string, found: Found, language: Language, llm: Llm | null): Promise<Chosen> {
  const list = found.passages
    .flatMap((clause) => sentencesOf(clause.text[language]).map((text) => ({ clause, text })))
    .map((sentence, i) => ({ id: `S${i + 1}`, ...sentence }));
  let blocked = 0;

  if (llm && list.length > 0) {
    try {
      const [call] = await llm.callTools({
        instructions: quoteInstructions(),
        messages: [
          { role: 'user', content: JSON.stringify({ question, sentences: list.map(({ id, clause, text }) => ({ id, section: clause.title, text })) }) },
        ],
        tools: [quoteTool],
      });
      const { sentenceIds } = quoteTool.parameters.parse(call?.args);
      const real = list.filter(({ id }) => sentenceIds.includes(id));
      blocked = sentenceIds.filter((id) => !list.some((sentence) => sentence.id === id)).length;
      // Everything it chose exists. An empty choice is an answer too: the documents do not say.
      if (blocked === 0) return { quotes: groupByClause(real.slice(0, MAX_SENTENCES)), chosenBy: 'llm', blocked };
    } catch (error) {
      console.warn('Sentences were chosen by keyword:', message(error));
    }
  }

  // Without a model nobody can judge relevance, so show the best section only when it is a clear match.
  const best = found.clearMatch;
  const quotes = best ? [{ clause: best, sentences: sentencesOf(best.text[language]).slice(0, MAX_SENTENCES) }] : [];
  return { quotes, chosenBy: 'keywords', blocked };
}

function groupByClause(chosen: Array<{ clause: Clause; text: string }>): Quote[] {
  const clauses = [...new Set(chosen.map(({ clause }) => clause))];
  return clauses.map((clause) => ({ clause, sentences: chosen.filter((s) => s.clause === clause).map((s) => s.text) }));
}
