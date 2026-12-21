// Loads the bundled JSON once and validates it with Zod, so a broken data file fails at start-up.
import {
  BenefitTypesFileSchema,
  HealthGuideFileSchema,
  HealthStepsFileSchema,
  type BenefitType,
  type Clause,
} from '@/lib/schemas';
import benefitTypesJson from '../../data/benefit-types.json';
import healthGuideJson from '../../data/health-guide.json';
import healthStepsJson from '../../data/health-steps.json';

export const benefitTypes: BenefitType[] = BenefitTypesFileSchema.parse(benefitTypesJson).types;
export const { steps: healthSteps, asOf: healthStepsAsOf } = HealthStepsFileSchema.parse(healthStepsJson);

/** Health advice from official pages, in the same shape as a policy clause, so the agent can search and quote both. */
export const healthGuide: Clause[] = HealthGuideFileSchema.parse(healthGuideJson).passages.map(({ title, ...passage }) => ({
  ...passage,
  title: `${title.en} / ${title['zh-HK']}`,
  page: null,
}));

export function benefitType(id: string): BenefitType {
  const type = benefitTypes.find((t) => t.id === id);
  if (!type) throw new Error(`Unknown benefit type: ${id}`);
  return type;
}

export function mentions(text: string, keyword: string): boolean {
  const word = keyword.toLowerCase();
  // Whole words only for English, so "ct" does not match inside "acupuncture".
  if (/^[a-z0-9\s-]+$/.test(word)) return new RegExp(`\\b${word}\\b`).test(text);
  return text.includes(word);
}

/** The kind of care a question is about, or null. The question must be normalised and in lower case. */
export function findBenefitType(question: string): BenefitType | null {
  const matches = benefitTypes
    .map((type) => ({
      type,
      score: [...type.inPolicy, ...type.everyday]
        .filter((keyword) => mentions(question, keyword))
        .reduce((sum, keyword) => sum + (keyword.length >= 4 ? 2 : 1), 0),
    }))
    .filter(({ score }) => score > 0);
  // "Cosmetic surgery" matches surgery and cosmetic treatment. The bad news is the one the person needs to hear.
  matches.sort((a, b) => Number(b.type.cautious) - Number(a.type.cautious) || b.score - a.score);
  return matches[0]?.type ?? null;
}
