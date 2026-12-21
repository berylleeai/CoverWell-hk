import { describe, expect, it } from 'vitest';
import { maskPersonalData } from '@/agent/guard';
import { pointToClauses } from '@/agent/point-to-clauses';
import type { Llm } from '@/agent/llm';
import { splitClauses } from '@/documents/clauses';
import { plainCharacters } from '@/documents/file-to-text';
import { datesIn, moneyIn, toCount } from '@/documents/numbers';
import { readClaims } from '@/documents/read-claims';
import { readPolicy, visitsIn, type Pointers } from '@/documents/read-policy';
import { claims, company, personal } from './helpers/samples';

function read(text: string, pointers?: Pointers) {
  const { title, clauses } = splitClauses([text], 'company');
  return readPolicy('company', title, clauses, pointers);
}
const benefit = (policy: ReturnType<typeof read>, id: string) => policy.benefits.find((b) => b.id === id);

describe('numbers', () => {
  it('reads counts, amounts and dates in both languages', () => {
    expect(['15', 'ten', '兩', '十', '十五', '三十', '二十五'].map(toCount)).toEqual([15, 10, 2, 10, 15, 30, 25]);
    expect(moneyIn('HK$1,500 per visit, 每次 800 元, HKD 60,000').map((m) => m.amount)).toEqual([1500, 800, 60000]);
    expect(datesIn('1 April 2026, 2026年4月2日, 03/04/2026 and 2026-04-04').map((d) => d.date)).toEqual([
      '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ]);
    expect(datesIn('31/02/2026')).toEqual([]);
  });

  it.each([
    ['up to 15 visits per policy year', 15],
    ['one health check per policy year', 1],
    ['Once a year', 1],
    ['每保單年度最多十五次', 15],
    ['每年30次', 30],
    ['up to HK$800 per visit', null],
  ])('reads visits in "%s"', (text, expected) => expect(visitsIn(text)).toBe(expected));
});

describe('reading a policy', () => {
  it('reads the sample PDFs', () => {
    expect(company).toMatchObject({
      yearStart: '2026-04-01', yearEnd: '2027-03-31', annualLimitHKD: 100_000, deductibleHKD: 0, coInsurancePct: 10, coInsuranceCapHKD: 2000,
    });
    expect(company.benefits.map((b) => b.id)).toEqual([
      'flu_vaccine', 'health_check', 'dental', 'imaging', 'specialist', 'physio', 'hospital', 'cosmetic', 'pre_existing',
    ]);
    expect(benefit(company, 'physio')).toMatchObject({ clauseIds: ['company:4.3'], perVisitHKD: 800, visitsPerYear: 15, needsReferral: true, needsPreAuth: false });
    expect(benefit(company, 'dental')).toMatchObject({ perYearHKD: 1200, visitsPerYear: 2, needsReferral: false });
    expect(benefit(company, 'cosmetic')).toMatchObject({ excluded: true, perYearHKD: null });
    expect(benefit(company, 'pre_existing')).toMatchObject({ unclear: true });
    expect(benefit(personal, 'imaging')).toMatchObject({ clauseIds: ['personal:2.1'], perYearHKD: 6000, waitingDays: 30, needsPreAuth: false });
    expect(personal.coInsuranceCapHKD).toBeNull();
  });

  it('keeps both languages of a clause, and the page', () => {
    const clause = company.clauses.find((c) => c.id === 'company:8.1')!;
    expect(clause.text.en).toContain('within 90 days');
    expect(clause.text['zh-HK']).toContain('90 日內');
    expect(clause.page).toBeGreaterThan(0);
  });

  it('reads a table with one benefit on each line, in one language', () => {
    const policy = read(
      [
        'Sunrise Group Medical',
        'Period of Insurance: 01/01/2026 to 31/12/2026',
        'Schedule of Benefits',
        'General practitioner consultation   HK$300 per visit   30 visits per year',
        'Specialist consultation   HK$700 per visit   10 visits per year   GP referral required',
        'Chinese medicine   HK$250 per visit   10 visits per year',
        'Hospitalisation   HK$45,000 per year',
        'Reimbursement 80%',
        'Exclusions',
        'Dental treatment and cosmetic surgery are not covered.',
      ].join('\n'),
    );
    expect(policy).toMatchObject({ yearStart: '2026-01-01', yearEnd: '2026-12-31', coInsurancePct: 20, deductibleHKD: null });
    expect(benefit(policy, 'gp')).toMatchObject({ perVisitHKD: 300, visitsPerYear: 30, needsReferral: false });
    expect(benefit(policy, 'specialist')).toMatchObject({ perVisitHKD: 700, visitsPerYear: 10, needsReferral: true });
    expect(benefit(policy, 'chinese_medicine')).toMatchObject({ perVisitHKD: 250, visitsPerYear: 10 });
    expect(benefit(policy, 'hospital')).toMatchObject({ perYearHKD: 45_000, excluded: false });
    expect(benefit(policy, 'dental')).toMatchObject({ excluded: true });
    expect(benefit(policy, 'cosmetic')).toMatchObject({ excluded: true });
  });

  it('reads a table whose cells break a row into many lines', () => {
    const policy = read(
      [
        'Harbour Star Medical Plan', 'Schedule of Benefits', 'Benefit Maximum Visits Conditions',
        'General practitioner', 'consultation', '普通科門診', 'HK$350 per', 'visit', '30 visits', 'per year', 'No referral required',
        'Specialist consultation', '專科門診', 'HK$900 per', 'visit', '12 visits', 'per year', 'GP referral required',
        'Diagnostic imaging', '(MRI, CT scan)', 'HK$10,000 per', 'year', '- Pre-authorisation and', 'referral required',
        'Hospitalisation and', 'surgery', 'HK$120,000 per', 'year', 'Pre-authorisation', 'required',
        'Exclusions', 'Cosmetic treatment, maternity and childbirth are not covered.', 'Eyeglasses and contact lenses are not covered.',
      ].join('\n'),
    );
    expect(benefit(policy, 'gp')).toMatchObject({ perVisitHKD: 350, visitsPerYear: 30, needsReferral: false });
    expect(benefit(policy, 'specialist')).toMatchObject({ perVisitHKD: 900, visitsPerYear: 12, needsReferral: true });
    expect(benefit(policy, 'imaging')).toMatchObject({ perYearHKD: 10_000, needsReferral: true, needsPreAuth: true });
    expect(benefit(policy, 'hospital')).toMatchObject({ perYearHKD: 120_000, needsPreAuth: true, excluded: false });
    // Only the name is in Chinese, so the Chinese quote must still show the limit.
    expect(policy.clauses.find((c) => c.title.includes('普通科'))?.text['zh-HK']).toContain('HK$350 per visit');
    // The last one is far from the start of the section.
    for (const id of ['cosmetic', 'maternity', 'eye']) expect(benefit(policy, id)).toMatchObject({ excluded: true });
  });

  it('does not count a limit "per disability" as a yearly limit', () => {
    const policy = read('My plan\nHospitalisation HK$50,000 per disability\nDental care HK$900 per year');
    expect(benefit(policy, 'hospital')).toMatchObject({ unclear: true });
    expect(benefit(policy, 'dental')).toMatchObject({ unclear: false, perYearHKD: 900 });
  });

  it('says "unclear" when one clause gives a limit and another excludes it', () => {
    const policy = read('My plan\n1.1 Dental care\nDental care is covered up to HK$900 per year.\n5.1 Exclusions: dental implants\nDental implants are excluded.');
    expect(benefit(policy, 'dental')).toMatchObject({ unclear: true, clauseIds: ['company:1.1', 'company:5.1'] });
  });

  it('leaves out what the policy does not say', () => {
    const policy = read('My plan\n1.1 Physiotherapy\nPhysiotherapy is covered up to HK$500 per visit.');
    expect(policy).toMatchObject({ yearStart: null, annualLimitHKD: null, deductibleHKD: null, coInsurancePct: null });
    expect(benefit(policy, 'physio')).toMatchObject({ perVisitHKD: 500, perYearHKD: null, visitsPerYear: null });
    expect(benefit(policy, 'dental')).toBeUndefined();
  });

  it('turns look-alike characters from PDFs into normal ones', () => {
    expect(plainCharacters('⽉⽇⽛科')).toBe('月日牙科');
  });
});

describe('help from a language model', () => {
  const text = 'My plan\n1.1 Restorative movement sessions\nCovered up to HK$450 per session, 12 sessions per year.\n2.1 Contact us\nWe are open every day.';
  const pointAt = (clauseId: string): Llm => ({
    callTools: async () => [{ name: 'point', args: { matches: [{ benefitId: 'physio', clauseId }] } }],
  });
  const { clauses } = splitClauses([text], 'company');

  it('may point to a clause that the keywords missed, and code reads the numbers', async () => {
    expect(benefit(read(text), 'physio')).toBeUndefined();
    const policy = read(text, await pointToClauses(clauses, [], pointAt('company:1.1')));
    expect(benefit(policy, 'physio')).toMatchObject({ perVisitHKD: 450, visitsPerYear: 12, clauseIds: ['company:1.1'] });
  });

  it.each(['company:9.9', 'company:2.1'])('cannot invent a benefit from %s', async (clauseId) => {
    expect(benefit(read(text, await pointToClauses(clauses, [], pointAt(clauseId))), 'physio')).toBeUndefined();
  });
});

describe('reading claims', () => {
  it('reads the sample file, and counts a refused claim as nothing paid', () => {
    expect(claims).toHaveLength(8);
    expect(claims.filter((c) => c.benefitId === 'physio')).toHaveLength(5);
    expect(claims.at(-1)).toMatchObject({ label: 'Teeth whitening', benefitId: 'cosmetic', paidHKD: 0 });
  });

  it('reads a CSV with amounts in quotes, and Chinese headings', () => {
    expect(readClaims('Date,Description,Claimed,Settled\n12/05/2026,Specialist visit,"1,400.00","1,260.00"')).toEqual([
      { date: '2026-05-12', label: 'Specialist visit', benefitId: 'specialist', billedHKD: 1400, paidHKD: 1260 },
    ]);
    expect(readClaims('日期,項目,費用,賠付金額\n2026年5月12日,物理治療,800,720')).toMatchObject([{ benefitId: 'physio', paidHKD: 720 }]);
  });

  it('reads a statement with one claim on each line, and skips other lines', () => {
    const text = 'Statement 2026\n12 May 2026  Physiotherapy  800.00  720.00\n20 May 2026  Dental scaling  HK$600  declined\nTotal 720.00';
    expect(readClaims(text)).toMatchObject([
      { date: '2026-05-12', benefitId: 'physio', billedHKD: 800, paidHKD: 720 },
      { date: '2026-05-20', benefitId: 'dental', paidHKD: 0 },
    ]);
  });
});

describe('masking', () => {
  it('removes personal details and keeps amounts, dates and counts', () => {
    const text = [
      'Name of insured: CHAN Tai Man',
      'HKID A123456(7), email me@example.com, Tel: 9123 4567',
      'Policy No. GM-2026-0099881',
      '受保人姓名：陳大文',
      'Annual limit HK$1,000,000 from 2026-04-01, 15 visits, HK$800',
    ].join('\n');
    const masked = maskPersonalData(text);
    for (const secret of ['CHAN', 'A123456', 'me@example', '9123', '0099881', '陳大文']) expect(masked).not.toContain(secret);
    expect(masked).toContain('Annual limit HK$1,000,000 from 2026-04-01, 15 visits, HK$800');
  });
});
