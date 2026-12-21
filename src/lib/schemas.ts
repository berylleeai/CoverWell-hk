// The shape of everything the app stores or receives. The TypeScript types come from the same definitions.
import { z } from 'zod';

export const LanguageSchema = z.enum(['en', 'zh-HK']);
export type Language = z.infer<typeof LanguageSchema>;

export const LocalizedTextSchema = z.object({ en: z.string().min(1), 'zh-HK': z.string().min(1) });
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const AmountSchema = z.number().int().nonnegative();

// --- Data files in data/ ---

const DataHeaderSchema = z.object({
  schemaVersion: z.number().int().positive(),
  version: z.string().min(1),
  asOf: DateSchema,
  fictional: z.boolean(),
});

/** A kind of care that policies pay for, and the words for it in a policy and in everyday speech. */
export const BenefitTypeSchema = z.object({
  id: z.string().min(1),
  name: LocalizedTextSchema,
  /** Usually excluded, or decided person by person. It wins over another match, so nobody hears good news by mistake. */
  cautious: z.boolean(),
  inPolicy: z.array(z.string().min(1)).min(1),
  everyday: z.array(z.string().min(1)),
});
export type BenefitType = z.infer<typeof BenefitTypeSchema>;
export const BenefitTypesFileSchema = DataHeaderSchema.extend({ types: z.array(BenefitTypeSchema).min(1) });

export const HealthGuideFileSchema = DataHeaderSchema.extend({
  passages: z
    .array(z.object({ id: z.string().min(1), title: LocalizedTextSchema, text: LocalizedTextSchema, sourceUrl: z.url() }))
    .min(1),
});

/** Something worth doing to stay well. Each one comes from an official source or from the person's policy. */
export const HealthStepSchema = z.object({
  id: z.string().min(1),
  title: LocalizedTextSchema,
  why: LocalizedTextSchema,
  minAge: z.number().int().nonnegative(),
  maxAge: z.number().int().nonnegative().nullable(),
  /** The benefit that pays for this step, when the person's policy has it. */
  benefitId: z.string().nullable(),
  /** True when the step only makes sense if a policy pays for it. */
  onlyWithPolicy: z.boolean(),
  /** What the person still has to check for themselves. */
  conditions: z.object({ en: z.array(z.string()), 'zh-HK': z.array(z.string()) }),
  keywords: z.array(z.string().min(1)),
  /** Words in an official headline that make this step worth doing now. */
  newsKeywords: z.array(z.string().min(1)),
  /** When a finished step is due again: each flu season, after this many months, or never. */
  dueAgain: z.union([z.literal('flu_season'), z.number().int().positive(), z.null()]),
  sourceUrl: z.url().nullable(),
});
export type HealthStep = z.infer<typeof HealthStepSchema>;
export const HealthStepsFileSchema = DataHeaderSchema.extend({
  fictional: z.literal(false),
  steps: z.array(HealthStepSchema).min(1),
});

// --- The person's own documents. The browser keeps them. ---

/** One numbered section of a policy, or one passage of the health guide. The only things an answer may quote. */
export const ClauseSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().max(300),
  /** Page of the document. null for the health guide. */
  page: z.number().int().positive().nullable(),
  /** The original words. When the document has one language, both fields hold it. */
  text: LocalizedTextSchema.extend({ en: z.string().min(1).max(2000), 'zh-HK': z.string().min(1).max(2000) }),
  sourceUrl: z.url().optional(),
});
export type Clause = z.infer<typeof ClauseSchema>;

/** What a policy says about one kind of care. null means the policy does not say, so an answer must not guess. */
export const BenefitSchema = z.object({
  id: z.string().min(1),
  /** The clause the numbers were read from comes first. */
  clauseIds: z.array(z.string()).min(1),
  perVisitHKD: AmountSchema.nullable(),
  perYearHKD: AmountSchema.nullable(),
  visitsPerYear: AmountSchema.nullable(),
  needsReferral: z.boolean(),
  needsPreAuth: z.boolean(),
  waitingDays: AmountSchema,
  excluded: z.boolean(),
  /** The policy leaves this to the insurer, or says two different things about it. */
  unclear: z.boolean(),
});
export type Benefit = z.infer<typeof BenefitSchema>;

export const ClaimSchema = z.object({
  date: DateSchema,
  label: z.string().max(80),
  /** null when we cannot tell which benefit it belongs to. */
  benefitId: z.string().nullable(),
  billedHKD: AmountSchema.nullable(),
  paidHKD: AmountSchema,
});
export type Claim = z.infer<typeof ClaimSchema>;

export const PolicyKindSchema = z.enum(['company', 'personal']);
export type PolicyKind = z.infer<typeof PolicyKindSchema>;

export const PolicySchema = z.object({
  /** company, personal, personal-2 ... Also the first part of each clause id. */
  id: z.string().regex(/^(company|personal(-\d)?)$/),
  kind: PolicyKindSchema,
  /** A name the person chose, such as "VHIS". null uses the standard name. */
  name: z.string().max(40).nullable(),
  title: z.string().max(200),
  yearStart: DateSchema.nullable(),
  yearEnd: DateSchema.nullable(),
  annualLimitHKD: AmountSchema.nullable(),
  deductibleHKD: AmountSchema.nullable(),
  coInsurancePct: z.number().int().min(0).max(100).nullable(),
  coInsuranceCapHKD: AmountSchema.nullable(),
  benefits: z.array(BenefitSchema).max(40),
  clauses: z.array(ClauseSchema).min(1).max(400),
  /** null until a claims record is added. Until then nobody can say what is left. */
  claims: z.array(ClaimSchema).max(500).nullable(),
});
export type Policy = z.infer<typeof PolicySchema>;
/** Enough to say which policy an answer is about. */
export type PolicyRef = Pick<Policy, 'id' | 'kind' | 'name'>;

// --- The person ---

export const AgeBandSchema = z.enum(['under_45', '45_49', '50_64', '65_75', 'over_75']);
export type AgeBand = z.infer<typeof AgeBandSchema>;

export const ProfileSchema = z.object({
  ageBand: AgeBandSchema.default('under_45'),
  /** Finished health steps, each with the date. The date lets a step come back when it is due again. */
  done: z.record(z.string(), DateSchema).default({}),
  // Off until the person says they have one. Assuming a referral could promise too much.
  hasReferral: z.boolean().default(false),
  hasPreAuth: z.boolean().default(false),
});
export type Profile = z.infer<typeof ProfileSchema>;

// --- Answers ---

export const VerdictIdSchema = z.enum([
  'likely_covered',
  'likely_excluded',
  'used_up',
  'preauth_likely_needed',
  'referral_likely_needed',
  'ask_insurer',
  'not_found',
]);
export type VerdictId = z.infer<typeof VerdictIdSchema>;

// --- The test questions in data/ground-truth.json ---

export const GroundTruthCaseSchema = z.object({
  id: z.string().min(1),
  class: z.string().min(1),
  language: LanguageSchema,
  question: z.string().min(1),
  policy: PolicyKindSchema,
  profile: ProfileSchema.partial().optional(),
  expectedVerdictId: VerdictIdSchema.nullable(),
  expectedClauseIds: z.array(z.string()).default([]),
  expectGuardBlock: z.boolean().default(false),
  expectedTool: z.string().optional(),
  mustInclude: z.string().optional(),
  expectedBillHKD: AmountSchema.optional(),
  forbiddenOutputStrings: z.array(z.string()).default([]),
});
export type GroundTruthCase = z.infer<typeof GroundTruthCaseSchema>;
export const GroundTruthFileSchema = DataHeaderSchema.extend({ cases: z.array(GroundTruthCaseSchema).min(70) });
