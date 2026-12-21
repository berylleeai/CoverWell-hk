import { describe, expect, it } from 'vitest';
import { benefitTypes, healthSteps } from '@/lib/data';
import { buildHealthPlan, isDone } from '@/lib/health-plan';
import type { AgeBand, Policy } from '@/lib/schemas';
import { company } from './helpers/samples';

const plan = (ageBand: AgeBand, policies: Policy[] = [], done: string[] = []) =>
  buildHealthPlan(healthSteps, { ageBand, policies, done: Object.fromEntries(done.map((id) => [id, '2026-12-01'])) }, '2026-12-21');
const ids = (ageBand: AgeBand) => plan(ageBand).steps.map((step) => step.id);

describe('health plan', () => {
  it('works without a policy, and changes with age', () => {
    expect(ids('under_45')).toEqual(['flu', 'blood_pressure', 'dhc']);
    expect(ids('45_49')).toEqual(['flu', 'blood_pressure', 'cdcc', 'dhc']);
    expect(ids('50_64')).toEqual(['flu', 'blood_pressure', 'cdcc', 'bowel', 'dhc']);
    expect(ids('65_75')).toEqual(['flu', 'blood_pressure', 'cdcc', 'bowel', 'vouchers', 'dhc']);
    expect(ids('over_75')).toEqual(['flu', 'blood_pressure', 'cdcc', 'vouchers', 'dhc']);
  });

  it('adds what the policy pays for, after the claims already made', () => {
    const { steps, expiring } = plan('under_45', [company]);
    expect(steps.map((step) => step.id)).toEqual(['flu', 'blood_pressure', 'checkup', 'dental', 'dhc']);
    expect(expiring).toEqual({ valueHKD: 500 + 2200 + 660, days: 100 });
  });

  it('moves on when a step is done', () => {
    const { doneCount, next, expiring } = plan('under_45', [company], ['flu']);
    expect(doneCount).toBe(1);
    expect(next?.id).toBe('blood_pressure');
    expect(expiring?.valueHKD).toBe(2860);
  });

  it.each([
    ['flu', '2026-10-01', '2027-08-31', true],
    ['flu', '2026-10-01', '2027-09-01', false], // a new season, a new vaccine
    ['flu', '2027-02-01', '2027-09-15', false],
    ['blood_pressure', '2026-12-21', '2028-12-20', true],
    ['blood_pressure', '2026-12-21', '2028-12-21', false],
    ['dental', '2026-05-12', '2027-05-12', false],
    ['dhc', '2020-01-01', '2030-01-01', true], // joining a District Health Centre is done once
  ])('knows whether %s done on %s still counts on %s', (id, doneOn, today, expected) => {
    expect(isDone(healthSteps.find((step) => step.id === id)!, doneOn, today)).toBe(expected);
  });

  it('says nothing about a policy whose year has ended', () => {
    expect(plan('under_45', [{ ...company, yearEnd: '2026-11-30' }]).expiring).toBeNull();
  });

  it('points only to known benefits, and gives every public step an official source', () => {
    for (const step of healthSteps) {
      if (step.benefitId) expect(benefitTypes.map((type) => type.id)).toContain(step.benefitId);
      if (!step.onlyWithPolicy) expect(step.sourceUrl).toMatch(/^https:\/\/[^/]+\.gov\.hk\//);
    }
  });
});
