// What the agent can do. Each tool is a name, a description for the model, checked arguments and normal code.
// To add an ability, add a tool here. The agent loop does not change.
import { z } from 'zod';
import type { Embedder, Llm, ToolSpec } from '@/agent/llm';
import { chooseSentences, type Chosen, type Quote } from '@/agent/quotes';
import { retrieve } from '@/agent/retriever';
import type { ConversationState } from '@/agent/state';
import {
  ADD_POLICY_MESSAGE,
  alsoNotFoundMessage,
  CLARIFY_MESSAGE,
  coverSummaryMessage,
  healthNotFoundMessage,
  HELP_MESSAGES,
  INTRODUCTION,
  newsMessage,
  NOT_ON_YOUR_LIST_MESSAGE,
  notFoundMessage,
  offerReminderMessage,
  planMessage,
  quoteMessage,
  remainingMessage,
  verdictMessage,
} from '@/agent/wording';
import { benefitTypes, healthGuide, healthSteps } from '@/lib/data';
import { hasEnded, splitBill, verdictFor, whatIsLeft, type Breakdown, type Remaining } from '@/lib/cover';
import { buildHealthPlan, refOf, type HealthPlan } from '@/lib/health-plan';
import type { NewsItem } from '@/news/feeds';
import { stepForToday } from '@/news/match';
import { AgeBandSchema, type Clause, type Language, type Policy, type PolicyRef, type VerdictId } from '@/lib/schemas';

export interface ToolContext {
  message: string;
  state: ConversationState;
  policies: Policy[];
  language: Language;
  /** YYYY-MM-DD in Hong Kong. */
  today: string;
  llm: Llm | null;
  embedder: Embedder | null;
  /** Loads official headlines, only when a tool needs them. */
  news: () => Promise<NewsItem[]>;
}

/** The structured part of an answer, drawn by the UI. */
export type Card =
  | { kind: 'plan'; plan: HealthPlan; forFamily: boolean }
  | {
      kind: 'verdict';
      /** null when no policy mentions it. */
      policy: PolicyRef | null;
      /** What the agent thinks the question is about, so a misunderstanding is easy to spot. */
      benefitId: string | null;
      verdictId: VerdictId;
      /** The policy's own words. */
      clauses: Clause[];
      breakdown: Breakdown | null;
      left: Remaining | null;
      /** True when a bill would let the app work out who pays what. */
      needsBill: boolean;
    }
  | { kind: 'remaining'; rows: Array<{ policy: PolicyRef; left: Remaining; clauses: Clause[] }> }
  /** `policy` is null for the health guide. */
  | { kind: 'quotes'; policy: PolicyRef | null; quotes: Quote[] }
  | { kind: 'add_policy' }
  | { kind: 'reminder'; stepId: string }
  | { kind: 'news'; items: NewsItem[] }
  /** Words only. */
  | { kind: 'message' };

export interface Answer {
  card: Card;
  /** Fixed wording from wording.ts. Quotes are in the card. */
  say: string;
}

export interface ToolResult {
  answers: Answer[];
  /** What the conversation should remember from now on. */
  state?: Partial<Pick<ConversationState, 'profile' | 'topic'>>;
  /** For the trace. */
  search?: Pick<Chosen, 'chosenBy' | 'blocked'> & { byMeaning: boolean };
}

interface AgentTool<Args = unknown> extends ToolSpec {
  run(args: Args, context: ToolContext): ToolResult | Promise<ToolResult>;
}

/** Lets TypeScript work out the argument types from the Zod schema. */
function defineTool<Schema extends z.ZodType>(
  tool: Omit<AgentTool<z.infer<Schema>>, 'parameters'> & { parameters: Schema },
): AgentTool {
  return { ...tool, run: (args, context) => tool.run(tool.parameters.parse(args), context) };
}

const only = (card: Card, say: string): ToolResult => ({ answers: [{ card, say }] });

const policyArg = z.string().nullable().describe('Id of a policy, only if they named one. Otherwise null.');

export const CheckBenefitArgs = z.object({
  benefitId: z.string().nullable().describe('Id of the benefit, or null when none of them fits.'),
  billHKD: z.number().nonnegative().nullable().describe('The bill, only if the person said it. Otherwise null.'),
  referral: z.boolean().nullable().describe('Whether they have a referral letter. null if they did not say.'),
  preAuth: z.boolean().nullable().describe('Whether they have pre-authorisation. null if they did not say.'),
  policy: policyArg,
});
export type CheckBenefitArgs = z.infer<typeof CheckBenefitArgs>;

export const tools: AgentTool[] = [
  defineTool({
    name: 'make_health_plan',
    description:
      'Show what is worth doing to stay well this year: vaccines, checks, screening and public schemes for an age. Use it for "what should I do next", for unused preventive benefits, for government schemes, and to make a plan for a family member.',
    parameters: z.object({
      forFamily: z.boolean().describe('true when the plan is for someone else, such as a parent.'),
      ageBand: AgeBandSchema.nullable().describe('The age of that person, only if it was said. Otherwise null.'),
    }),
    run({ forFamily, ageBand }, { state, policies, language, today }) {
      const profile = forFamily ? state.profile : { ...state.profile, ageBand: ageBand ?? state.profile.ageBand };
      const person = forFamily
        ? { ageBand: ageBand ?? '65_75', done: {}, policies: [] } // a parent is not on these policies
        : { ...profile, policies };
      const plan = buildHealthPlan(healthSteps, person, today);
      return { ...only({ kind: 'plan', plan, forFamily }, planMessage(plan, language, forFamily)), state: { profile } };
    },
  }),

  defineTool({
    name: 'mark_done',
    description: 'Tick off health steps that the person says they have finished, such as "I had my flu shot".',
    parameters: z.object({ stepIds: z.array(z.string()).min(1).describe('Ids of the finished steps.') }),
    run({ stepIds }, { state, policies, language, today }) {
      const known = stepIds.filter((id) => healthSteps.some((step) => step.id === id));
      const profile = { ...state.profile, done: { ...state.profile.done, ...Object.fromEntries(known.map((id) => [id, today])) } };
      const plan = buildHealthPlan(healthSteps, { ...profile, policies }, today);
      return { ...only({ kind: 'plan', plan, forFamily: false }, planMessage(plan, language, false, known.length > 0)), state: { profile } };
    },
  }),

  defineTool({
    name: 'set_reminder',
    description: 'Offer to draft a reminder for a health step and put it in the calendar. Use it for "remind me to get my flu shot".',
    parameters: z.object({ stepId: z.string().nullable().describe('Id of the health step, or null when they did not say which.') }),
    async run({ stepId }, { state, policies, language, today, news }) {
      const plan = buildHealthPlan(healthSteps, { ...state.profile, policies }, today);
      if (stepId && !plan.steps.some((s) => s.id === stepId)) return only({ kind: 'message' }, NOT_ON_YOUR_LIST_MESSAGE[language]);
      const step = plan.steps.find((s) => s.id === stepId) ?? stepForToday(plan, await news())?.step;
      if (!step) return only({ kind: 'message' }, planMessage(plan, language, false));
      return only({ kind: 'reminder', stepId: step.id }, offerReminderMessage(step, stepId !== null, language));
    },
  }),

  defineTool({
    name: 'show_health_news',
    description: 'Show recent official health headlines in Hong Kong. Use it for news, outbreaks and "what is going around". Never answer a health question with it.',
    parameters: z.object({}),
    async run(_args, { language, news }) {
      const items = (await news()).slice(0, 5);
      return only(items.length > 0 ? { kind: 'news', items } : { kind: 'message' }, newsMessage(items.length, language));
    },
  }),

  defineTool({
    name: 'get_help',
    description:
      'Use it when someone describes a symptom, asks for a diagnosis or treatment, may be in danger, or is in distress. You must never give medical advice yourself.',
    parameters: z.object({
      kind: z
        .enum(['emergency', 'distress', 'symptom'])
        .describe('emergency: life may be at risk. distress: thoughts of suicide or self-harm, or feeling unable to cope. symptom: anything else.'),
    }),
    run: ({ kind }, { language }) => only({ kind: 'message' }, HELP_MESSAGES[kind][language]),
  }),

  defineTool({
    name: 'check_benefit',
    description:
      "Check whether the person's own policies cover one treatment or service, and split the bill. Also use it for follow-ups about the same treatment, and for a treatment that is not in the list of benefits.",
    parameters: CheckBenefitArgs,
    async run(args, context) {
      const { state, language, today } = context;
      const policies = chosenPolicies(args.policy, context.policies);
      if (policies.length === 0) return only({ kind: 'add_policy' }, ADD_POLICY_MESSAGE[language]);

      const profile = {
        ...state.profile,
        hasReferral: args.referral ?? state.profile.hasReferral,
        hasPreAuth: args.preAuth ?? state.profile.hasPreAuth,
      };
      const benefitId = benefitTypes.some((type) => type.id === args.benefitId) ? args.benefitId : null;
      const found = policies.flatMap((policy) => {
        const benefit = policy.benefits.find((b) => b.id === benefitId);
        return benefit ? [{ policy, benefit }] : [];
      });

      if (found.length === 0) {
        // The policy may still mention it, for example in a section with no limit. Quote that, or say we found nothing.
        const { answers, search } = await quotePolicies(policies, context.message, context);
        const notFound = only({ ...NO_VERDICT, benefitId }, notFoundMessage(policies, language));
        return { answers: answers.length > 0 ? answers : notFound.answers, search, state: { profile, topic: null } };
      }

      // An earlier bill still counts while the topic stays the same.
      const billHKD = args.billHKD ?? (state.topic?.benefitId === benefitId ? state.topic.billHKD : null);
      const answers = found.map(({ policy, benefit }): Answer => {
        const verdictId = verdictFor(policy, benefit, profile, today);
        const breakdown = billHKD === null ? null : splitBill(policy, benefit, verdictId, billHKD);
        const canSplit = splitBill(policy, benefit, verdictId, 0) !== null;
        return {
          card: {
            kind: 'verdict',
            policy: refOf(policy),
            benefitId: benefit.id,
            verdictId,
            clauses: clausesOf(policy, benefit.clauseIds),
            breakdown,
            left: benefit.excluded || benefit.unclear ? null : whatIsLeft(policy, benefit),
            needsBill: billHKD === null && canSplit && ['likely_covered', 'preauth_likely_needed'].includes(verdictId),
          },
          say: verdictMessage({ policy, benefitId: benefit.id, verdictId, breakdown, ended: hasEnded(policy, today) }, language),
        };
      });
      const without = policies.filter((policy) => !found.some((f) => f.policy === policy));
      if (without.length > 0) answers.push({ card: { kind: 'message' }, say: alsoNotFoundMessage(without, language) });
      return { answers, state: { profile, topic: { benefitId: benefitId!, billHKD } } };
    },
  }),

  defineTool({
    name: 'check_remaining',
    description:
      'Say how many visits or how much money is left this policy year, from the policy and the claims record. Use it for "how many physio visits do I have left", and with benefitId null for "what does my policy cover" or "what have I got left".',
    parameters: z.object({ benefitId: z.string().nullable().describe('null for everything.'), policy: policyArg }),
    run({ benefitId, policy }, { state, policies: all, language }) {
      const policies = chosenPolicies(policy, all);
      if (policies.length === 0) return only({ kind: 'add_policy' }, ADD_POLICY_MESSAGE[language]);
      const rows = policies.flatMap((p) =>
        p.benefits
          .filter((b) => (benefitId === null || b.id === benefitId) && !b.excluded && !b.unclear)
          .map((b) => ({ policy: refOf(p), left: whatIsLeft(p, b), clauses: clausesOf(p, b.clauseIds) })),
      );
      if (rows.length === 0) return only({ ...NO_VERDICT, benefitId }, notFoundMessage(policies, language));
      const say = benefitId === null ? coverSummaryMessage(policies, language) : rows.map((row) => remainingMessage(row.policy, row.left, language)).join(' ');
      return { ...only({ kind: 'remaining', rows }, say), state: benefitId ? { topic: { benefitId, billHKD: null } } : { topic: state.topic } };
    },
  }),

  defineTool({
    name: 'search_documents',
    description:
      "Find the sentences that answer a question. Search my_policy for how the person's insurance works: how to claim, documents, deadlines, a referral, what a term means. Search health_guide for staying well: exercise, blood pressure, salt, flu, stress. Do not use it to decide whether something is covered.",
    parameters: z.object({
      query: z.string().min(1).describe('The question, complete enough to understand without the conversation.'),
      source: z.enum(['my_policy', 'health_guide']),
      policy: policyArg,
    }),
    async run({ query, source, policy }, context) {
      const { language } = context;
      if (source === 'health_guide') {
        const { quotes, search } = await quoteFrom(healthGuide, query, context);
        if (quotes.length === 0) return { ...only({ kind: 'message' }, healthNotFoundMessage(language)), search };
        return { ...only({ kind: 'quotes', policy: null, quotes }, quoteMessage(quotes, null, language)), search };
      }
      const policies = chosenPolicies(policy, context.policies);
      if (policies.length === 0) return only({ kind: 'add_policy' }, ADD_POLICY_MESSAGE[language]);
      const { answers, search } = await quotePolicies(policies, query, context);
      if (answers.length > 0) return { answers, search };
      return { ...only({ kind: 'message' }, notFoundMessage(policies, language)), search };
    },
  }),

  defineTool({
    name: 'introduce',
    description: 'Say what this companion can do. Use it for greetings, thanks and questions about the app.',
    parameters: z.object({}),
    run: (_args, { language }) => only({ kind: 'message' }, INTRODUCTION[language]),
  }),

  defineTool({
    name: 'ask_to_clarify',
    description: 'Ask the person to say it another way. Use it when you cannot tell what they mean. Never guess.',
    parameters: z.object({}),
    run: (_args, { language }) => only({ kind: 'message' }, CLARIFY_MESSAGE[language]),
  }),
];

const NO_VERDICT = { kind: 'verdict', policy: null, verdictId: 'not_found', clauses: [], breakdown: null, left: null, needsBill: false } as const satisfies Partial<Card>;

/** The policy they named, or all of them. Naming one that was not added falls back to what there is. */
function chosenPolicies(idOrKind: string | null, policies: Policy[]): Policy[] {
  const named = policies.filter((policy) => policy.id === idOrKind || policy.kind === idOrKind);
  return named.length > 0 ? named : policies;
}

function clausesOf(policy: Policy, ids: string[]): Clause[] {
  return ids.flatMap((id) => policy.clauses.find((clause) => clause.id === id) ?? []);
}

async function quoteFrom(passages: Clause[], query: string, { language, llm, embedder }: ToolContext) {
  const found = await retrieve(query, passages, embedder);
  const { quotes, chosenBy, blocked } = await chooseSentences(query, found, language, llm);
  return { quotes, search: { chosenBy, blocked, byMeaning: found.byMeaning } };
}

/**
 * Searches each policy by itself and answers for each one. Two policies can have different deadlines,
 * so showing only the best match could give somebody the wrong one. No answers means that none of them says.
 */
async function quotePolicies(policies: Policy[], query: string, context: ToolContext): Promise<Pick<ToolResult, 'answers' | 'search'>> {
  const results = await Promise.all(policies.map(async (policy) => ({ policy, ...(await quoteFrom(policy.clauses, query, context)) })));
  const search = { ...results[0]!.search, blocked: results.reduce((sum, result) => sum + result.search.blocked, 0) };
  if (results.every(({ quotes }) => quotes.length === 0)) return { answers: [], search };
  const answers = results.map(({ policy, quotes }): Answer =>
    quotes.length > 0
      ? { card: { kind: 'quotes', policy: refOf(policy), quotes }, say: quoteMessage(quotes, policy, context.language) }
      : { card: { kind: 'message' }, say: alsoNotFoundMessage([policy], context.language) },
  );
  return { answers, search };
}
