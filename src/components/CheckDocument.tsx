'use client';

import { InlineNotification, Select, SelectItem, TextInput } from '@carbon/react';
import { policyName } from '@/agent/wording';
import { benefitType, benefitTypes } from '@/lib/data';
import { translator, type Translate } from '@/lib/language';
import type { Benefit, Claim, Language, Policy } from '@/lib/schemas';
import { Quoted } from './AnswerCard';

/** An amount or count that may be missing. An empty field means that the policy does not say. */
function NumberField({ id, label, value, t, max, onChange }: { id: string; label: string; value: number | null; t: Translate; max?: number; onChange: (value: number | null) => void }) {
  return (
    <TextInput
      id={id}
      size="sm"
      inputMode="numeric"
      labelText={label}
      placeholder={t('Not found', '搵唔到')}
      value={value?.toString() ?? ''}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, '').slice(0, 9);
        onChange(digits === '' ? null : Math.min(Number(digits), max ?? Infinity));
      }}
    />
  );
}

/** What was read from a policy, next to the words it was read from. Every number can be corrected. */
export function CheckPolicy({ policy, language, onChange }: { policy: Policy; language: Language; onChange: (policy: Policy) => void }) {
  const t = translator(language);
  const set = (change: Partial<Policy>) => onChange({ ...policy, ...change });
  const setBenefit = (id: string, change: Partial<Benefit>) =>
    set({ benefits: policy.benefits.map((b) => (b.id === id ? { ...b, ...change } : b)) });
  const missing = policy.yearStart === null || policy.yearEnd === null;

  return (
    <div className="cw-check">
      <p>
        <strong>{policy.title}</strong>
        <br />
        {t(
          `I read ${policy.clauses.length} sections and found ${policy.benefits.length} benefits. Compare the numbers with your policy, and correct any that are wrong.`,
          `我讀咗 ${policy.clauses.length} 段，搵到 ${policy.benefits.length} 項保障。請同你份保單核對，有錯就改正。`,
        )}
      </p>
      {missing && (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title={t('Policy year not found.', '搵唔到保單年度。')}
          subtitle={t('Fill in both dates, so that only this year’s claims are counted.', '請填寫兩個日期，先可以只計今年嘅索償。')}
        />
      )}
      <TextInput
        id="policy-name"
        size="sm"
        maxLength={40}
        labelText={t('Name for this policy', '保單名稱')}
        placeholder={policyName({ ...policy, name: null }, language)}
        value={policy.name ?? ''}
        onChange={(event) => set({ name: event.target.value || null })}
      />
      <div className="cw-fields">
        <TextInput id="year-start" type="date" size="sm" labelText={t('Policy year starts', '保單年度開始')} value={policy.yearStart ?? ''} onChange={(e) => set({ yearStart: e.target.value || null })} />
        <TextInput id="year-end" type="date" size="sm" labelText={t('Policy year ends', '保單年度完結')} value={policy.yearEnd ?? ''} onChange={(e) => set({ yearEnd: e.target.value || null })} />
        <NumberField id="annual" t={t} label={t('Annual limit, HK$', '全年限額 HK$')} value={policy.annualLimitHKD} onChange={(annualLimitHKD) => set({ annualLimitHKD })} />
        <NumberField id="deductible" t={t} label={t('Deductible, HK$', '墊底費 HK$')} value={policy.deductibleHKD} onChange={(deductibleHKD) => set({ deductibleHKD })} />
        <NumberField id="coinsurance" t={t} max={100} label={t('You share, %', '你分擔 %')} value={policy.coInsurancePct} onChange={(coInsurancePct) => set({ coInsurancePct })} />
        <NumberField id="cap" t={t} label={t('Cap on your share, HK$', '分擔上限 HK$')} value={policy.coInsuranceCapHKD} onChange={(coInsuranceCapHKD) => set({ coInsuranceCapHKD })} />
      </div>
      {policy.benefits.length === 0 && <p>{t('I found no benefits in this file. You can still ask questions about its text.', '檔案入面搵唔到保障項目，但你仍然可以問內容。')}</p>}
      {policy.benefits.map((benefit) => (
        <div key={benefit.id} className="cw-check-benefit">
          <h4>{benefitType(benefit.id).name[language]}</h4>
          {benefit.excluded ? (
            <p>{t('Not covered', '不受保')}</p>
          ) : benefit.unclear ? (
            <p>{t('The policy does not settle this. I will tell you to ask your insurer.', '保單未能確定，我會請你向保險公司查詢。')}</p>
          ) : (
            <>
              <div className="cw-fields">
                <NumberField id={`${benefit.id}-visits`} t={t} label={t('Visits a year', '每年次數')} value={benefit.visitsPerYear} onChange={(visitsPerYear) => setBenefit(benefit.id, { visitsPerYear })} />
                <NumberField id={`${benefit.id}-visit`} t={t} label={t('HK$ a visit', '每次 HK$')} value={benefit.perVisitHKD} onChange={(perVisitHKD) => setBenefit(benefit.id, { perVisitHKD })} />
                <NumberField id={`${benefit.id}-year`} t={t} label={t('HK$ a year', '每年 HK$')} value={benefit.perYearHKD} onChange={(perYearHKD) => setBenefit(benefit.id, { perYearHKD })} />
              </div>
              <p className="cw-muted">
                {[
                  benefit.needsReferral ? t('needs a referral', '須要轉介信') : t('no referral mentioned as needed', '未提及須要轉介信'),
                  benefit.needsPreAuth && t('needs pre-authorisation', '須要預先批核'),
                  benefit.waitingDays > 0 && t(`${benefit.waitingDays}-day waiting period`, `${benefit.waitingDays} 日等候期`),
                ].filter(Boolean).join(t(', ', '，'))}
              </p>
            </>
          )}
          {policy.clauses.filter((clause) => benefit.clauseIds.includes(clause.id)).map((clause) => (
            <Quoted key={clause.id} clause={clause} policy={policy} language={language} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The claims that were read. The person can match a claim that the app could not place. */
export function CheckClaims({ claims, policy, language, onChange }: { claims: Claim[]; policy: Policy | undefined; language: Language; onChange: (claims: Claim[]) => void }) {
  const t = translator(language);
  const options = benefitTypes.filter((type) => policy?.benefits.some((b) => b.id === type.id) || claims.some((c) => c.benefitId === type.id));
  const outside = claims.filter(({ date }) => policy?.yearStart && policy.yearEnd && (date < policy.yearStart || date > policy.yearEnd)).length;
  return (
    <div className="cw-check">
      <p>
        {t(
          `I read ${claims.length} claims. Only paid claims in this policy year use up a visit.`,
          `我讀到 ${claims.length} 項索償。只有今個保單年度已賠付嘅索償先會用去次數。`,
        )}{' '}
        {outside > 0 && t(`${outside} from another year will not be counted.`, `有 ${outside} 項屬於其他年度，唔會計算。`)}
      </p>
      <div className="cw-scroll">
        <table className="cw-claims">
          <thead>
            <tr>
              <th>{t('Date', '日期')}</th>
              <th>{t('Treatment', '項目')}</th>
              <th>{t('Counts towards', '計入')}</th>
              <th>{t('Paid, HK$', '賠付 HK$')}</th>
            </tr>
          </thead>
          <tbody>
            {claims.map((claim, i) => (
              <tr key={i}>
                <td>{claim.date}</td>
                <td>{claim.label}</td>
                <td>
                  <Select
                    id={`claim-${i}`}
                    size="sm"
                    hideLabel
                    labelText={t('Counts towards', '計入')}
                    value={claim.benefitId ?? ''}
                    onChange={(event) => onChange(claims.map((c, n) => (n === i ? { ...c, benefitId: event.target.value || null } : c)))}
                  >
                    <SelectItem value="" text={t('Not matched', '未配對')} />
                    {options.map((type) => (
                      <SelectItem key={type.id} value={type.id} text={type.name[language]} />
                    ))}
                  </Select>
                </td>
                <td>{claim.paidHKD === 0 ? t('Not paid', '未賠付') : claim.paidHKD.toLocaleString('en-HK')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
