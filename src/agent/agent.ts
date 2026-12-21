// The agent. One message goes in with the conversation state. Events and a new state come out.
//
//   message -> guard -> plan (choose tools) -> run each tool -> answer
//
// The language model only ever chooses from a list: which tool, which benefit, and which sentence of a document
// to quote. It never writes a word of an answer. (The reminder agent in reminder.ts drafts text, and only there.)
// Read runTurn() from top to bottom.
import crypto from 'node:crypto';
import { checkIdentifiers } from '@/agent/guard';
import type { Embedder, Llm } from '@/agent/llm';
import { planTurn } from '@/agent/planner';
import { remember, type ConversationState } from '@/agent/state';
import { tools, type Card, type ToolContext, type ToolResult } from '@/agent/tools';
import { suggestionsFor } from '@/agent/wording';
import { sentencesOf } from '@/documents/clauses';
import { COVER_VERSION, hongKongDate } from '@/lib/cover';
import { healthStepsAsOf } from '@/lib/data';
import { detectLanguage, normaliseText } from '@/lib/normalise';
import type { Language, Policy } from '@/lib/schemas';

export interface TurnContext {
  /** The person's own policies and claims. An answer about cover comes from these or not at all. */
  policies: Policy[];
  /** null runs the agent without a language model. */
  llm: Llm | null;
  /** null searches by keyword only. */
  embedder?: Embedder | null;
  /** Official headlines. Left out in most tests. */
  news?: ToolContext['news'];
  /** The language of the UI. A message in Chinese is always answered in Chinese. */
  language: Language;
  now: Date;
}

export type AgentEvent =
  | { type: 'error'; code: string }
  /** The structured part of an answer. The sentences that follow belong to it. */
  | { type: 'card'; card: Card }
  /** `quote` is the position in card.quotes, or null for the app's own words. */
  | { type: 'sentence'; text: string; language: Language; quote: number | null }
  | { type: 'done'; state: ConversationState; suggestions: string[]; trace: Trace };

/** How the answer was made. Shown in the UI and logged, so it never contains anything the person wrote. */
export interface Trace {
  requestId: string;
  plannedBy: 'llm' | 'rules';
  tools: string[];
  search: NonNullable<ToolResult['search']> | null;
  /** Whether the conversational opener was written by the live AI model. */
  voicedBy?: 'llm' | null;
  /** How often the model asked for a tool or a sentence that does not exist. */
  blocked: number;
  steps: Array<{ name: string; ms: number }>;
  versions: { cover: string; healthSteps: string };
}

const BANNED_CHAT_RE = /\b(approved|guaranteed|certainly covered|definitely pay|100%\s*covered|diagnos(e|is|ed))\b|一定批核|保證賠付|必定獲批|保證受保|肯定賠足|診斷你/i;
const CHAT_DIGIT_RE = /(?:\$|HK\$|港幣|港元)\s*\d|\d+\s*(?:港元|蚊|%)/i;

function isSafeIntro(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 260) return false;
  if (BANNED_CHAT_RE.test(clean)) return false;
  // Never let the conversational opener invent HK$ amounts or percentages (verified cards carry all numbers).
  if (CHAT_DIGIT_RE.test(clean)) return false;
  return true;
}

export async function* runTurn(
  message: string,
  state: ConversationState,
  { policies, llm, embedder = null, news = async () => [], language: uiLanguage, now }: TurnContext,
): AsyncGenerator<AgentEvent> {
  // 1. Input guardrail. Text that looks like an identifier goes no further.
  //    The history comes from the browser, so it is checked as well.
  for (const text of [message, ...state.history.filter((m) => m.role === 'user').map((m) => m.content)]) {
    const guard = checkIdentifiers(text);
    if (!guard.ok) return yield { type: 'error', code: `IDENTIFIER_${guard.kind.toUpperCase()}` };
  }

  const trace: Trace = {
    requestId: crypto.randomUUID(),
    plannedBy: 'rules',
    tools: [],
    search: null,
    voicedBy: null,
    blocked: 0,
    steps: [],
    versions: { cover: COVER_VERSION, healthSteps: healthStepsAsOf },
  };
  const step = stopwatch(trace);

  // 2. Plan. The model or the rules choose the tools. The planner checks every call.
  const text = normaliseText(message);
  const language = detectLanguage(text, uiLanguage);
  const plan = await planTurn(text, state, policies, llm);
  trace.plannedBy = plan.source;
  trace.blocked += plan.blocked;
  step('plan');

  let next = remember(state, { role: 'user', content: text });
  const said: string[] = [];
  const toolAnswers: Array<{ card: Card; say: string }> = [];

  for (const call of plan.calls) {
    // 3. Run the tool. This is normal code, and it decides every verdict and number.
    const tool = tools.find((t) => t.name === call.name)!;
    const result = await tool.run(call.args, { message: text, state: next, policies, language, today: hongKongDate(now), llm, embedder, news });
    next = { ...next, ...result.state };
    trace.tools.push(tool.name);
    if (result.search) {
      trace.search = result.search;
      trace.blocked += result.search.blocked;
    }
    step(tool.name);
    toolAnswers.push(...result.answers);
  }

  // Optional warm conversational AI lead-in (never for emergency/get_help turns).
  const isEmergency = trace.tools.includes('get_help');
  let intro: string | null = null;
  if (llm?.chat && !isEmergency && toolAnswers.length > 0 && plan.source === 'llm') {
    try {
      const factSummary = toolAnswers.map((a) => `${a.card.kind}: ${a.say}`).join('\n');
      const rawIntro = await llm.chat({
        instructions: [
          'You are CoverWell HK, a warm, concise Hong Kong preventive health & medical-policy companion.',
          `Reply in ${language === 'zh-HK' ? 'natural Hong Kong Cantonese (Traditional Chinese)' : 'friendly, clear English'}.`,
          'Write 1 very short conversational reaction (max 18 words) to the user message — warm and human, like a real assistant.',
          'Do NOT repeat, paraphrase, or announce the verified details shown directly below (avoid phrases like "shown below", "details are below", "here is what I found", or "下面係"). The verified card right underneath already says that.',
          'If this is a follow-up asking "what if I have no referral" and assumes hasReferral=false, briefly note that the same no-referral assumption already applied.',
          'STRICT RULES:',
          '- Do NOT write ANY HK$ amounts, numbers, percentages, or visit counts.',
          '- Do NOT say "approved", "guaranteed", "covered", or give medical diagnosis/advice.',
          '- Do NOT use emojis.',
          '',
          `Internal context (do NOT repeat or paraphrase):\nAssumptions: hasReferral=${next.profile.hasReferral}, hasPreAuth=${next.profile.hasPreAuth}\n${factSummary}`,
        ].join('\n'),
        messages: [
          ...state.history.slice(-4),
          { role: 'user', content: text },
        ],
      });
      if (isSafeIntro(rawIntro)) {
        intro = rawIntro;
        trace.voicedBy = 'llm';
      } else if (rawIntro) {
        trace.blocked += 1;
      }
      step('reply');
    } catch (error) {
      console.warn('Conversational intro skipped:', error instanceof Error ? error.message : 'unknown error');
    }
  }

  // 4. Answer: optional safe AI reaction, then fixed wording and verbatim quotes.
  for (const [idx, { card, say }] of toolAnswers.entries()) {
    yield { type: 'card', card };
    if (idx === 0 && intro) {
      yield { type: 'sentence', text: intro, language, quote: null };
      said.push(intro);
    }
    // Skip boilerplate news intro when the AI opener already introduces the headlines.
    if (idx === 0 && intro && card.kind === 'news') continue;
    for (const sentence of sentencesOf(say)) yield { type: 'sentence', text: sentence, language, quote: null };
    said.push(say);
    if (card.kind !== 'quotes') continue;
    for (const [quote, { sentences }] of card.quotes.entries()) {
      for (const sentence of sentences) yield { type: 'sentence', text: sentence, language: detectLanguage(sentence, 'en'), quote };
      said.push(...sentences);
    }
  }

  // 5. Return the new state. The browser sends it back with the next message.
  next = remember(next, { role: 'assistant', content: said.join('\n') });
  yield { type: 'done', state: next, suggestions: suggestionsFor(next, policies, language), trace };
}

/** Records how long it has been since the previous step finished. */
function stopwatch(trace: Trace) {
  let last = Date.now();
  return (name: string) => {
    const now = Date.now();
    trace.steps.push({ name, ms: now - last });
    last = now;
  };
}
