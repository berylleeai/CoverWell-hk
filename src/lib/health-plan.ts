// Builds a person's health plan for the year: what is worth doing at their age, what is done, and who pays.
// Pure code over data/health-steps.json. A language model never adds or changes a step.
import { daysBetween, hasEnded, whatIsLeft } from '@/lib/cover';
import type { AgeBand, HealthStep, Policy, PolicyRef } from '@/lib/schemas';

export interface PlannedStep extends HealthStep {
  done: boolean;
  /** The policy that pays for this step, if one does and something is left. */
  paidBy: { policy: PolicyRef; upToHKD: number; until: string | null } | null;
}

export interface HealthPlan {
  steps: PlannedStep[];
  doneCount: number;
  /** The first step that is not done yet. */
  next: PlannedStep | null;
  /** Unused preventive benefits run out when the policy year ends. */
  expiring: { valueHKD: number; days: number } | null;
}

const AGES: Record<AgeBand, [min: number, max: number]> = {
  under_45: [0, 44],
  '45_49': [45, 49],
  '50_64': [50, 64],
  '65_75': [65, 75],
  over_75: [76, 120],
};

interface Person {
  ageBand: AgeBand;
  /** step id -> the date it was done */
  done: Record<string, string>;
  /** Empty for a family member who is not on the policies. */
  policies: Policy[];
}

export function buildHealthPlan(allSteps: HealthStep[], person: Person, today: string): HealthPlan {
  const [min, max] = AGES[person.ageBand];
  const steps = allSteps
    .filter((step) => max >= step.minAge && min <= (step.maxAge ?? Infinity))
    .map((step) => ({ ...step, done: isDone(step, person.done[step.id], today), paidBy: whoPays(step, person.policies, today) }))
    .filter((step) => step.paidBy || step.done || !step.onlyWithPolicy);

  const unused = steps.filter((step) => step.paidBy && !step.done);
  const firstEnd = unused.flatMap((step) => step.paidBy!.until ?? []).sort()[0];
  return {
    steps,
    doneCount: steps.filter((step) => step.done).length,
    next: steps.find((step) => !step.done) ?? null,
    expiring: firstEnd
      ? { valueHKD: unused.reduce((sum, step) => sum + step.paidBy!.upToHKD, 0), days: daysBetween(today, firstEnd) }
      : null,
  };
}

/** A finished step counts until it is due again. Prevention is not done once and forgotten. */
export function isDone({ dueAgain }: HealthStep, doneOn: string | undefined, today: string): boolean {
  if (!doneOn) return false;
  if (dueAgain === null) return true;
  if (dueAgain === 'flu_season') return doneOn >= startOfFluSeason(today);
  const due = new Date(doneOn);
  due.setUTCMonth(due.getUTCMonth() + dueAgain);
  return today < due.toISOString().slice(0, 10);
}

/** The Government starts each season's flu vaccination in September. */
function startOfFluSeason(today: string): string {
  const year = Number(today.slice(0, 4));
  return today >= `${year}-09-01` ? `${year}-09-01` : `${year - 1}-09-01`;
}

export function refOf({ id, kind, name }: Policy): PolicyRef {
  return { id, kind, name };
}

function whoPays(step: HealthStep, policies: Policy[], today: string): PlannedStep['paidBy'] {
  for (const policy of policies) {
    const benefit = policy.benefits.find((b) => b.id === step.benefitId && !b.excluded && !b.unclear);
    if (!benefit || hasEnded(policy, today)) continue;
    const left = whatIsLeft(policy, benefit);
    const upToHKD = Math.min(left.perVisitHKD ?? Infinity, left.yearLeftHKD ?? Infinity);
    if (left.visitsLeft !== 0 && upToHKD > 0 && upToHKD < Infinity) return { policy: refOf(policy), upToHKD, until: policy.yearEnd };
  }
  return null;
}
