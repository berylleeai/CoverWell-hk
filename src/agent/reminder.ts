// The reminder agent. It drafts a short, friendly reminder for one health step.
//
//   facts -> draft -> check with code -> a second model call looks for anything the facts do not say -> draft
//
// This is the only place where a model writes words that a person reads, so it gets very little to work with:
// a health step, its official reason and an official headline. It never sees a policy, a claim or a message.
// The two checks catch most mistakes, not all. So the person sees the draft, marked as AI, next to the
// headline, and can change it before it goes into a calendar.
import { z } from 'zod';
import { draftInstructions, reviewInstructions } from '@/agent/instructions';
import { message, type Llm, type ToolSpec } from '@/agent/llm';
import { fixedReminder } from '@/agent/wording';
import { containsSimplifiedOnly } from '@/lib/normalise';
import type { HealthStep, Language } from '@/lib/schemas';
import type { NewsItem } from '@/news/feeds';

const MAX_TRIES = 2;
const MAX_LENGTH: Record<Language, number> = { en: 240, 'zh-HK': 90 };

export interface Reminder {
  text: string;
  draftedBy: 'llm' | 'fixed text';
  /** Drafts that a check refused. */
  blocked: number;
}

export interface ReminderFacts {
  step: HealthStep;
  news: NewsItem | null;
  language: Language;
}

const draftTool = {
  name: 'draft',
  description: 'Give the finished reminder.',
  parameters: z.object({ text: z.string().min(1) }),
} satisfies ToolSpec;

const reviewTool = {
  name: 'review',
  description: 'Say whether every statement is in the facts.',
  parameters: z.object({
    unsupported: z.array(z.string()).describe('Every statement in the reminder that the facts do not say. Empty when there is none.'),
  }),
} satisfies ToolSpec;

export async function draftReminder(facts: ReminderFacts, llm: Llm | null): Promise<Reminder> {
  const problems: string[] = [];
  for (let attempt = 0; llm && attempt < MAX_TRIES; attempt++) {
    try {
      const content = JSON.stringify(whatTheAgentSees(facts));
      const [call] = await llm.callTools({
        instructions: draftInstructions(facts.language, MAX_LENGTH[facts.language], problems),
        messages: [{ role: 'user', content }],
        tools: [draftTool],
      });
      const text = draftTool.parameters.parse(call?.args).text.replace(/\s+/g, ' ').trim();
      const problem = checkDraft(text, facts) ?? (await review(text, content, llm));
      if (!problem) return { text, draftedBy: 'llm', blocked: problems.length };
      problems.push(problem);
    } catch (error) {
      console.warn('The reminder uses fixed text:', message(error));
      break;
    }
  }
  return { text: fixedReminder(facts.step, facts.language), draftedBy: 'fixed text', blocked: problems.length };
}

function whatTheAgentSees({ step, news, language }: ReminderFacts) {
  return { healthStep: step.title[language], reason: step.why[language], ...(news ? { headline: news.title, headlineDate: news.date } : {}) };
}

/** Rules that code can check for certain. Returns what is wrong, or null. */
export function checkDraft(text: string, facts: ReminderFacts): string | null {
  const { language } = facts;
  const source = Object.values(whatTheAgentSees(facts)).join(' ').toLowerCase();
  const chinese = (text.match(/[\u4E00-\u9FFF]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;

  if (text.length > MAX_LENGTH[language]) return 'It is too long.';
  if (language === 'en' ? chinese > 0 : chinese <= latin || containsSimplifiedOnly(text)) return 'It is in the wrong language.';
  if ((text.match(/\d+/g) ?? []).some((number) => !source.includes(number))) return 'It has a number that is not in the facts.';
  if (/https?:|www\.|\{|\}|<|>/i.test(text)) return 'It has a link or code in it.';
  const claim = text.toLowerCase().match(NOT_ITS_JOB)?.find((word) => !source.includes(word));
  return claim ? `It must not say "${claim}".` : null;
}

/** Promises, diagnosis, money and fear. A reminder may use such a word only if the facts do. */
const NOT_ITS_JOB =
  /guarantee\w*|100%|cures?\b|\bfree\b|insur\w*|covered|claims?\b|policy|diagnos\w*|you have (?:the )?flu|deadly|\bdie\b|death|dangerous|approved|hk\$|保證|根治|免費|保險|保單|受保|索償|賠|診斷|你患|致命|死|危險|獲批/g;

async function review(text: string, facts: string, llm: Llm): Promise<string | null> {
  const [call] = await llm.callTools({
    instructions: reviewInstructions(),
    messages: [{ role: 'user', content: JSON.stringify({ facts: JSON.parse(facts) as unknown, reminder: text }) }],
    tools: [reviewTool],
  });
  const { unsupported } = reviewTool.parameters.parse(call?.args);
  return unsupported.length > 0 ? `The facts do not say: ${unsupported.join('; ').slice(0, 200)}` : null;
}
