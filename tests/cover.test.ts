import { describe, expect, it } from 'vitest';
import { hongKongDate, splitBill, verdictFor, whatIsLeft } from '@/lib/cover';
import { ProfileSchema, type Policy, type Profile } from '@/lib/schemas';
import { company, personal } from './helpers/samples';

const today = '2026-12-21';
const ready = ProfileSchema.parse({ hasReferral: true });
const find = (policy: Policy, id: string) => policy.benefits.find((b) => b.id === id)!;

function check(policy: Policy, id: string, bill: number, profile: Partial<Profile> = {}, date = today) {
  const benefit = find(policy, id);
  const verdictId = verdictFor(policy, benefit, { ...ready, ...profile }, date);
  return { verdictId, ...splitBill(policy, benefit, verdictId, bill) };
}

describe('what is left', () => {
  it('counts the paid claims of this policy year', () => {
    // Five physio claims are in the record. One is from before 1 April.
    expect(whatIsLeft(company, find(company, 'physio'))).toMatchObject({ claimsKnown: true, visitsUsed: 4, visitsLeft: 11, perVisitHKD: 800 });
    // One visit and HK$540 of dental care.
    expect(whatIsLeft(company, find(company, 'dental'))).toMatchObject({ visitsLeft: 1, yearLeftHKD: 660 });
  });

  it('does not claim to know what is left without a claims record', () => {
    expect(whatIsLeft({ ...company, claims: null }, find(company, 'physio')).claimsKnown).toBe(false);
  });

  it('takes the annual limit into account', () => {
    const big = { date: '2026-06-01', label: 'Surgery', benefitId: 'hospital', billedHKD: null, paidHKD: 99_800 };
    expect(whatIsLeft({ ...company, claims: [big] }, find(company, 'dental')).yearLeftHKD).toBe(200);
  });
});

describe('verdict', () => {
  it('says when a benefit is used up', () => {
    const visit = { date: '2026-06-01', label: 'Dental', benefitId: 'dental', billedHKD: 100, paidHKD: 90 };
    expect(check({ ...company, claims: [visit, visit] }, 'dental', 500)).toMatchObject({ verdictId: 'used_up', insurerPaysHKD: 0, youPayHKD: 500 });
  });

  it('sends you to the insurer after the policy year has ended, and in the first days of a waiting period', () => {
    expect(check(company, 'dental', 500, {}, '2027-04-01').verdictId).toBe('ask_insurer');
    expect(check(personal, 'imaging', 500, {}, '2026-07-10').verdictId).toBe('ask_insurer');
  });

  it('knows the date in Hong Kong', () => {
    expect(hongKongDate(new Date('2026-12-20T17:00:00Z'))).toBe('2026-12-21');
  });
});

describe('splitting a bill', () => {
  it('README example: knee MRI for HK$8,000 with a GP referral', () => {
    // 20% of 8,000 is 1,600, which leaves 6,400. The limit is 6,000.
    expect(check(personal, 'imaging', 8000)).toMatchObject({ verdictId: 'likely_covered', coInsuranceHKD: 1600, overLimitHKD: 400, insurerPaysHKD: 6000, youPayHKD: 2000 });
  });

  it('README edge case: the same MRI without a GP referral', () => {
    expect(check(personal, 'imaging', 8000, { hasReferral: false })).toMatchObject({ verdictId: 'referral_likely_needed', insurerPaysHKD: 0, youPayHKD: 8000 });
  });

  it('takes the deductible first, until a claim shows that it is used up', () => {
    const policy = { ...company, deductibleHKD: 500, claims: [] };
    expect(check(policy, 'health_check', 1500)).toMatchObject({ deductibleHKD: 500, coInsuranceHKD: 100, insurerPaysHKD: 900 });
    expect(check({ ...policy, claims: company.claims }, 'health_check', 1500).deductibleHKD).toBe(0);
  });

  it('caps co-insurance', () => {
    expect(check({ ...company, coInsurancePct: 50, coInsuranceCapHKD: 200 }, 'health_check', 1000)).toMatchObject({ coInsuranceHKD: 200, insurerPaysHKD: 800 });
  });

  it('gives no amounts when the policy does not state its deductible or co-insurance', () => {
    const benefit = find(company, 'dental');
    expect(splitBill({ ...company, coInsurancePct: null }, benefit, 'likely_covered', 500)).toBeNull();
    expect(splitBill({ ...company, deductibleHKD: null }, benefit, 'likely_covered', 500)).toBeNull();
  });

  it('always splits the whole bill, for every benefit', () => {
    for (const policy of [company, personal]) {
      for (const benefit of policy.benefits.filter((b) => !b.unclear)) {
        for (const bill of [0, 1, 999, 8000, 250_000]) {
          const { insurerPaysHKD, youPayHKD } = check(policy, benefit.id, bill, { hasPreAuth: true });
          expect(insurerPaysHKD! + youPayHKD!).toBe(bill);
          expect(insurerPaysHKD).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});
