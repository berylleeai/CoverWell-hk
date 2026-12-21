// The source of truth for every verdict, every HK$ figure and every "how many are left".
// Pure functions: no I/O, no clock and no language model. null always means "the policy does not say".
import type { Benefit, Policy, Profile, VerdictId } from '@/lib/schemas';

/** Bump this when the logic changes. It is shown with every answer. */
export const COVER_VERSION = '2026.12.3';

export interface Remaining {
  benefitId: string;
  /** false until a claims record is added. Then the limits are known, but not what is left of them. */
  claimsKnown: boolean;
  visitsPerYear: number | null;
  visitsUsed: number;
  visitsLeft: number | null;
  perVisitHKD: number | null;
  perYearHKD: number | null;
  /** What is left for this benefit, or of the annual limit when that is lower. */
  yearLeftHKD: number | null;
  yearEnd: string | null;
}

/** What is left of one benefit in this policy year. Only claims that were paid use anything up. */
export function whatIsLeft(policy: Policy, benefit: Benefit): Remaining {
  const paid = paidClaims(policy);
  const own = paid.filter((claim) => claim.benefitId === benefit.id);
  const minus = (limit: number | null, used: number) => (limit === null ? null : Math.max(0, limit - used));
  return {
    benefitId: benefit.id,
    claimsKnown: policy.claims !== null,
    visitsPerYear: benefit.visitsPerYear,
    visitsUsed: own.length,
    visitsLeft: minus(benefit.visitsPerYear, own.length),
    perVisitHKD: benefit.perVisitHKD,
    perYearHKD: benefit.perYearHKD,
    yearLeftHKD: lowest(minus(benefit.perYearHKD, total(own)), minus(policy.annualLimitHKD, total(paid))),
    yearEnd: policy.yearEnd,
  };
}

/** Claims paid in this policy year. A claim from last year uses up nothing now. */
export function paidClaims({ claims, yearStart, yearEnd }: Policy) {
  return (claims ?? []).filter(
    ({ date, paidHKD }) => paidHKD > 0 && (!yearStart || date >= yearStart) && (!yearEnd || date <= yearEnd),
  );
}

function total(claims: Array<{ paidHKD: number }>): number {
  return claims.reduce((sum, claim) => sum + claim.paidHKD, 0);
}

function lowest(...values: Array<number | null>): number | null {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? Math.min(...known) : null;
}

/** Is today outside the policy year? The document may have been replaced by a newer one. */
export function hasEnded(policy: Policy, today: string): boolean {
  return policy.yearEnd !== null && today > policy.yearEnd;
}

/** Decides the verdict. The first rule that matches wins, and doubt always goes to the insurer. */
export function verdictFor(policy: Policy, benefit: Benefit, profile: Profile, today: string): VerdictId {
  if (benefit.excluded) return 'likely_excluded';
  if (benefit.unclear || hasEnded(policy, today)) return 'ask_insurer';
  if (policy.yearStart && today < addDays(policy.yearStart, benefit.waitingDays)) return 'ask_insurer';
  const left = whatIsLeft(policy, benefit);
  if (left.visitsLeft === 0 || left.yearLeftHKD === 0) return 'used_up';
  if (benefit.needsReferral && !profile.hasReferral) return 'referral_likely_needed';
  if (benefit.needsPreAuth && !profile.hasPreAuth) return 'preauth_likely_needed';
  return 'likely_covered';
}

export interface Breakdown {
  billHKD: number;
  deductibleHKD: number;
  coInsurancePct: number;
  coInsuranceHKD: number;
  overLimitHKD: number;
  insurerPaysHKD: number;
  youPayHKD: number;
}

/**
 * Splits a bill between the insurer and the person: deductible, then co-insurance and its cap, then the limits.
 * Always true: insurerPaysHKD + youPayHKD === billHKD.
 * null when the policy does not state its deductible or co-insurance. A guess could cost someone money.
 */
export function splitBill(policy: Policy, benefit: Benefit, verdictId: VerdictId, bill: number): Breakdown | null {
  const { deductibleHKD, coInsurancePct, coInsuranceCapHKD } = policy;
  if (verdictId === 'ask_insurer' || verdictId === 'not_found' || deductibleHKD === null || coInsurancePct === null) return null;

  const billHKD = Math.max(0, Math.round(bill));
  if (verdictId !== 'likely_covered' && verdictId !== 'preauth_likely_needed') {
    return { billHKD, deductibleHKD: 0, coInsurancePct, coInsuranceHKD: 0, overLimitHKD: 0, insurerPaysHKD: 0, youPayHKD: billHKD };
  }

  // The insurer pays nothing until the deductible is used up, so any paid claim shows that it is.
  const deductible = paidClaims(policy).length > 0 ? 0 : Math.min(billHKD, deductibleHKD);
  const afterDeductible = billHKD - deductible;
  const coInsuranceHKD = Math.min(Math.round((afterDeductible * coInsurancePct) / 100), coInsuranceCapHKD ?? Infinity);
  const claimable = afterDeductible - coInsuranceHKD;
  const limit = lowest(benefit.perVisitHKD, whatIsLeft(policy, benefit).yearLeftHKD);
  const insurerPaysHKD = Math.min(claimable, limit ?? Infinity);
  return {
    billHKD,
    deductibleHKD: deductible,
    coInsurancePct,
    coInsuranceHKD,
    overLimitHKD: claimable - insurerPaysHKD,
    insurerPaysHKD,
    youPayHKD: billHKD - insurerPaysHKD,
  };
}

/** Today in Hong Kong as YYYY-MM-DD. Dates in this format sort and compare as text. */
export function hongKongDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(now);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}
