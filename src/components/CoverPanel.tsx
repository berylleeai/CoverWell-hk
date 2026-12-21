'use client';

import { Button, InlineLoading } from '@carbon/react';
import { Add, TrashCan, Upload } from '@carbon/icons-react';
import { MAX_POLICIES } from '@/agent/state';
import { policyName } from '@/agent/wording';
import type { Companion } from '@/hooks/useCompanion';
import { benefitType } from '@/lib/data';
import { hasEnded, paidClaims, whatIsLeft, type Remaining } from '@/lib/cover';
import { formatDate, hkd, translator } from '@/lib/language';
import type { Clause, Language, Policy, PolicyKind, PolicyRef } from '@/lib/schemas';
import { Quoted } from './AnswerCard';
import type { DocumentRequest } from './CoverWellApp';

interface Props {
  companion: Companion;
  today: string;
  language: Language;
  loadingSamples: boolean;
  onAdd: (request: DocumentRequest) => void;
  onSamples: () => void;
}

/** The person's own policies, and what is left of each benefit. */
export function CoverPanel({ companion, today, language, loadingSamples, onAdd, onSamples }: Props) {
  const t = translator(language);
  const { policies } = companion;
  return (
    <section className="cw-cover" aria-label={t('My cover', '我嘅保障')}>
      <h2>{t('My cover', '我嘅保障')}</h2>
      {policies.length === 0 && (
        <p>
          {t(
            'Add your policy and claims record to see what is covered and what you have left this year.',
            '加入保單同索償紀錄，就睇到有咩保障，同埋今年剩返幾多。',
          )}
        </p>
      )}
      {policies.map((policy) => (
        <PolicyBlock key={policy.id} policy={policy} today={today} language={language} onAdd={onAdd} onRemove={() => companion.removePolicy(policy.id)} />
      ))}
      {!policies.some((policy) => policy.kind === 'company') && (
        <Button kind={policies.length === 0 ? 'primary' : 'tertiary'} size="md" className="cw-wide" renderIcon={Upload} onClick={() => onAdd(newPolicy('company', policies))}>
          {t('Add company policy', '加入公司保單')}
        </Button>
      )}
      {policies.length < MAX_POLICIES && (
        <Button kind="tertiary" size="md" className="cw-wide" renderIcon={Upload} onClick={() => onAdd(newPolicy('personal', policies))}>
          {policies.some((policy) => policy.kind === 'personal') ? t('Add another policy', '加入另一份保單') : t('Add personal policy', '加入個人保單')}
        </Button>
      )}
      {policies.length === 0 &&
        (loadingSamples ? (
          <InlineLoading description={t('Reading the sample documents', '讀取樣本文件中')} />
        ) : (
          <Button kind="ghost" size="sm" onClick={onSamples}>
            {t('Try it with sample documents', '用樣本文件試吓')}
          </Button>
        ))}
    </section>
  );
}

/** The first free id: personal, personal-2, personal-3 ... There is one company policy, so adding it again replaces it. */
export function newPolicy(kind: PolicyKind, policies: Policy[]): DocumentRequest {
  if (kind === 'company') return { what: 'policy', policyId: 'company' };
  const ids = ['personal', ...Array.from({ length: MAX_POLICIES - 1 }, (_, i) => `personal-${i + 2}`)];
  return { what: 'policy', policyId: ids.find((id) => !policies.some((policy) => policy.id === id)) ?? 'personal' };
}

interface BlockProps {
  policy: Policy;
  today: string;
  language: Language;
  onAdd: (request: DocumentRequest) => void;
  onRemove: () => void;
}

function PolicyBlock({ policy, today, language, onAdd, onRemove }: BlockProps) {
  const t = translator(language);
  const { id, claims } = policy;
  const name = policyName(policy, language);
  const clausesOf = (ids: string[]) => policy.clauses.filter((clause) => ids.includes(clause.id));
  const usable = policy.benefits.filter((b) => !b.excluded && !b.unclear);
  const nameList = (benefits: Policy['benefits']) => benefits.map((b) => benefitType(b.id).name[language]).join(t(', ', '、'));
  const excluded = policy.benefits.filter((b) => b.excluded);
  const unclear = policy.benefits.filter((b) => b.unclear);
  const unmatched = (claims ?? []).filter((claim) => claim.benefitId === null).length;

  return (
    <div className="cw-policy">
      <h3>{name}</h3>
      <p className="cw-muted">
        {policy.title}
        {policy.yearEnd && <br />}
        {policy.yearEnd &&
          (hasEnded(policy, today) ? (
            <strong className="cw-bad">{t(`Ended on ${formatDate(policy.yearEnd, language)}. Add the new policy.`, `已於${formatDate(policy.yearEnd, language)}完結，請加入新保單。`)}</strong>
          ) : (
            t(`Valid until ${formatDate(policy.yearEnd, language)}`, `有效至${formatDate(policy.yearEnd, language)}`)
          ))}
      </p>

      <ul className="cw-benefits">
        {usable.map((benefit) => (
          <RemainingRow key={benefit.id} left={whatIsLeft(policy, benefit)} clauses={clausesOf(benefit.clauseIds)} policy={policy} language={language} />
        ))}
      </ul>
      {excluded.length > 0 && <p>{t('Not covered: ', '不受保：')}{nameList(excluded)}</p>}
      {unclear.length > 0 && <p>{t('Ask your insurer about: ', '請向保險公司查詢：')}{nameList(unclear)}</p>}

      <p className="cw-muted">
        {claims
          ? t(
              `Counts ${paidClaims(policy).length} paid claims in this policy year.${unmatched > 0 ? ` ${unmatched} could not be matched to a benefit.` : ''}`,
              `已計入今個保單年度 ${paidClaims(policy).length} 項已賠付索償。${unmatched > 0 ? `有 ${unmatched} 項未能配對。` : ''}`,
            )
          : t('These are the limits. Add your claims record to see what is left.', '以上係限額。加入索償紀錄先睇到剩返幾多。')}
      </p>
      <div className="cw-row">
        <Button size="sm" kind={claims ? 'tertiary' : 'primary'} renderIcon={Add} onClick={() => onAdd({ what: 'claims', policyId: id })}>
          {claims ? t('Update claims record', '更新索償紀錄') : t('Add claims record', '加入索償紀錄')}
        </Button>
        <Button size="sm" kind="ghost" onClick={() => onAdd({ what: 'policy', policyId: id })}>
          {t('Replace', '更換')}
        </Button>
        <Button
          size="sm"
          kind="ghost"
          hasIconOnly
          renderIcon={TrashCan}
          iconDescription={t(`Remove: ${name}`, `移除：${name}`)}
          onClick={onRemove}
        />
      </div>
    </div>
  );
}

interface RowProps {
  left: Remaining;
  clauses: Clause[];
  language: Language;
  policy: PolicyRef;
  /** For a list that mixes policies. */
  showPolicy?: boolean;
}

const MAX_SQUARES = 20;

/** One benefit: visits as squares to use up, money as a bar, and the policy's own words underneath. */
export function RemainingRow({ left, clauses, language, policy, showPolicy }: RowProps) {
  const t = translator(language);
  const name = benefitType(left.benefitId).name[language];
  const { claimsKnown, visitsPerYear, visitsLeft, visitsUsed, perVisitHKD, perYearHKD, yearLeftHKD } = left;

  const main =
    visitsPerYear !== null && visitsLeft !== null
      ? claimsKnown
        ? t(`${visitsLeft} of ${visitsPerYear} left`, `剩 ${visitsLeft} / ${visitsPerYear} 次`)
        : t(visitsPerYear === 1 ? 'Once a year' : `${visitsPerYear} visits a year`, `每年 ${visitsPerYear} 次`)
      : perYearHKD !== null
        ? claimsKnown
          ? t(`${hkd(yearLeftHKD ?? 0)} left`, `剩 ${hkd(yearLeftHKD ?? 0)}`)
          : t(`${hkd(perYearHKD)} a year`, `每年 ${hkd(perYearHKD)}`)
        : t(`${hkd(perVisitHKD ?? 0)} a visit`, `每次 ${hkd(perVisitHKD ?? 0)}`);
  const detail = [
    visitsPerYear !== null && perVisitHKD !== null && t(`up to ${hkd(perVisitHKD)} a visit`, `每次最多 ${hkd(perVisitHKD)}`),
    visitsPerYear !== null &&
      perYearHKD !== null &&
      (claimsKnown ? t(`${hkd(yearLeftHKD ?? 0)} of ${hkd(perYearHKD)} left`, `剩 ${hkd(yearLeftHKD ?? 0)} / ${hkd(perYearHKD)}`) : t(`up to ${hkd(perYearHKD)} a year`, `每年最多 ${hkd(perYearHKD)}`)),
    visitsPerYear === null && perYearHKD !== null && claimsKnown && t(`of ${hkd(perYearHKD)} a year`, `全年 ${hkd(perYearHKD)}`),
  ].filter(Boolean);

  return (
    <li>
      <details>
        <summary>
          <span className="cw-benefit-name">
            {name}
            {showPolicy && <small>{policyName(policy, language)}</small>}
          </span>
          <strong>{main}</strong>
          {claimsKnown && visitsPerYear !== null && visitsPerYear > 1 && visitsPerYear <= MAX_SQUARES && (
            <span className="cw-squares" aria-hidden>
              {Array.from({ length: visitsPerYear }, (_, i) => (
                <i key={i} data-used={i < visitsUsed || undefined} />
              ))}
            </span>
          )}
          {claimsKnown && visitsPerYear === null && perYearHKD !== null && perYearHKD > 0 && (
            <span className="cw-bar" aria-hidden>
              <i style={{ inlineSize: `${Math.min(100, ((yearLeftHKD ?? 0) / perYearHKD) * 100)}%` }} />
            </span>
          )}
          {detail.length > 0 && <span className="cw-muted">{detail.join(t(', ', '，'))}</span>}
        </summary>
        {clauses.map((clause) => (
          <Quoted key={clause.id} clause={clause} policy={policy} language={language} />
        ))}
      </details>
    </li>
  );
}
