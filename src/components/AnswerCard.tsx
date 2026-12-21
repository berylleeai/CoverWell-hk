'use client';

import { Button, Link, Tag } from '@carbon/react';
import { CheckmarkFilled, CloseFilled, HelpFilled, StopFilled, VolumeUp, WarningFilled } from '@carbon/icons-react';
import { policyName, VERDICT_LABELS } from '@/agent/wording';
import type { Sentence, Turn } from '@/hooks/useCompanion';
import type { useSpeech } from '@/hooks/useSpeech';
import type { Breakdown } from '@/lib/cover';
import { hkd, translator, type Translate } from '@/lib/language';
import type { Clause, Language, PolicyKind, PolicyRef, VerdictId } from '@/lib/schemas';
import { RemainingRow } from './CoverPanel';
import { NewsList, StepList } from './TodayPanel';

const VERDICT_ICONS: Record<VerdictId, [icon: typeof CheckmarkFilled, tone: 'good' | 'bad' | 'wait']> = {
  likely_covered: [CheckmarkFilled, 'good'],
  likely_excluded: [CloseFilled, 'bad'],
  used_up: [CloseFilled, 'bad'],
  preauth_likely_needed: [WarningFilled, 'wait'],
  referral_likely_needed: [WarningFilled, 'wait'],
  ask_insurer: [HelpFilled, 'wait'],
  not_found: [HelpFilled, 'wait'],
};

interface Props {
  answer: Turn['answers'][number];
  language: Language;
  speech: ReturnType<typeof useSpeech>;
  onAdd: (kind: PolicyKind) => void;
  onRemind: (stepId: string) => void;
}

/** One answer: the app's words, and the policy's own words behind them. */
export function AnswerCard({ answer: { card, sentences }, language, speech, onAdd, onRemind }: Props) {
  const t = translator(language);
  const isPlaying = sentences.some((sentence) => sentence.speechId === speech.activeId);
  const [Icon, tone] = card.kind === 'verdict' ? VERDICT_ICONS[card.verdictId] : [null, 'wait'];
  const policy = 'policy' in card ? card.policy : null;
  const policyKindLabel = policy ? (policy.kind === 'company' ? t('Company policy', '公司保單') : t('Personal policy', '個人保單')) : '';
  const policyLabel = policy ? (policy.name ? `${policy.name}${t(` (${policyKindLabel})`, `（${policyKindLabel}）`)}` : policyName(policy, language)) : null;

  return (
    <article className="cw-answer">
      {(card.kind === 'verdict' || policyLabel) && (
        <div className="cw-answer-head">
          {policy && policyLabel && (
            <Tag size="sm" type={policy.kind === 'company' ? 'teal' : 'blue'}>
              {policyLabel}
            </Tag>
          )}
          {card.kind === 'verdict' && Icon && (
            <h3 className="cw-verdict" data-tone={tone}>
              <Icon size={20} /> {VERDICT_LABELS[card.verdictId][language]}
            </h3>
          )}
        </div>
      )}
      <Spoken sentences={sentences.filter((s) => s.quote === null)} activeId={speech.activeId} />

      {card.kind === 'plan' && card.forFamily && <StepList steps={card.plan.steps} language={language} />}

      {card.kind === 'quotes' &&
        card.quotes.map(({ clause }, i) => (
          <Quoted key={clause.id} clause={clause} policy={card.policy} language={language}>
            <Spoken sentences={sentences.filter((s) => s.quote === i)} activeId={speech.activeId} />
          </Quoted>
        ))}

      {card.kind === 'remaining' && (
        <ul className="cw-benefits">
          {card.rows.map(({ policy, left, clauses }) => (
            <RemainingRow key={`${policy.id}-${left.benefitId}`} left={left} clauses={clauses} policy={policy} showPolicy language={language} />
          ))}
        </ul>
      )}

      {card.kind === 'verdict' && (
        <>
          {card.breakdown && <BreakdownTable breakdown={card.breakdown} t={t} />}
          {card.needsBill && <p>{t('Tell me the bill, and I can work out what you would pay.', '話我知費用幾多，我可以幫你計自付金額。')}</p>}
          {card.clauses.map((clause) => (
            <Quoted key={clause.id} clause={clause} policy={card.policy} language={language} />
          ))}
        </>
      )}

      {card.kind === 'news' && <NewsList items={card.items} language={language} />}

      {card.kind === 'reminder' && (
        <Button size="sm" onClick={() => onRemind(card.stepId)}>{t('Draft my reminder', '草擬提醒')}</Button>
      )}

      {card.kind === 'add_policy' && (
        <div className="cw-row">
          <Button size="sm" onClick={() => onAdd('company')}>{t('Add company policy', '加入公司保單')}</Button>
          <Button size="sm" kind="tertiary" onClick={() => onAdd('personal')}>{t('Add personal policy', '加入個人保單')}</Button>
        </div>
      )}

      {sentences.length > 0 && (
        <Button
          kind="ghost"
          size="sm"
          className="cw-read-aloud"
          renderIcon={isPlaying ? StopFilled : VolumeUp}
          onClick={() => (isPlaying ? speech.stop() : void speech.play(sentences))}
        >
          {isPlaying ? t('Stop', '停止') : t('Read aloud', '朗讀')}
        </Button>
      )}
      {isPlaying && speech.source === 'silent' && (
        <p className="cw-muted">{t('No voice is available, so sentences are highlighted.', '未有可用語音，改為逐句標示。')}</p>
      )}
    </article>
  );
}

function Spoken({ sentences, activeId }: { sentences: Sentence[]; activeId: string | null }) {
  if (sentences.length === 0) return null;
  return (
    <p>
      {sentences.map((sentence) => (
        <span key={sentence.speechId} lang={sentence.language} className={sentence.speechId === activeId ? 'cw-speaking' : undefined}>
          {sentence.text}
          {sentence.language === 'en' && ' '}
        </span>
      ))}
    </p>
  );
}

/** A passage marked as with a highlighter, with where to find it in the document. */
export function Quoted({ clause, policy, language, children }: { clause: Clause; policy: PolicyRef | null; language: Language; children?: React.ReactNode }) {
  const t = translator(language);
  return (
    <figure className="cw-quote">
      <blockquote>{children ?? <p><span>{clause.text[language]}</span></p>}</blockquote>
      <figcaption>
        {policy
          ? `${policyName(policy, language)}${t(', ', '，')}${clause.title.slice(0, 60)}${clause.page ? t(`, page ${clause.page}`, `，第 ${clause.page} 頁`) : ''}`
          : t('Health guide, a summary of this page: ', '健康指南，內容摘要自：')}
        {clause.sourceUrl && (
          <Link size="sm" href={clause.sourceUrl} target="_blank" rel="noopener noreferrer">
            {t('official page', '官方網頁')}
          </Link>
        )}
      </figcaption>
    </figure>
  );
}

function BreakdownTable({ breakdown: b, t }: { breakdown: Breakdown; t: Translate }) {
  const all: Array<[string, number]> = [
    [t('Bill', '費用'), b.billHKD],
    [t('Deductible', '墊底費'), b.deductibleHKD],
    [t(`Co-insurance, ${b.coInsurancePct}%`, `共保 ${b.coInsurancePct}%`), b.coInsuranceHKD],
    [t('Over the limit', '超出限額'), b.overLimitHKD],
    [t('Insurer pays, estimate', '保險公司預計賠付'), b.insurerPaysHKD],
    [t('You pay, estimate', '你預計自付'), b.youPayHKD],
  ];
  // A line of HK$0 in the middle tells nobody anything.
  const rows = all.filter(([, amount], i) => amount > 0 || i === 0 || i >= all.length - 2);
  return (
    <table className="cw-breakdown">
      <caption className="cds--visually-hidden">{t('How the bill is split', '費用分擔')}</caption>
      <tbody>
        {rows.map(([label, amount], i) => (
          <tr key={label} className={i >= rows.length - 2 ? 'cw-total' : undefined}>
            <th scope="row">{label}</th>
            <td>{hkd(amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
