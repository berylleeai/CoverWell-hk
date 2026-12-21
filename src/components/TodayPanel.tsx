'use client';

import { useEffect, useState } from 'react';
import { Button, Checkbox, Dropdown, Link } from '@carbon/react';
import { Checkmark, Notification } from '@carbon/icons-react';
import type { Reminder } from '@/agent/reminder';
import { policyName } from '@/agent/wording';
import { requestDraft } from '@/hooks/useReminder';
import type { Companion } from '@/hooks/useCompanion';
import type { HealthPlan, PlannedStep } from '@/lib/health-plan';
import { formatDate, hkd, translator } from '@/lib/language';
import { AgeBandSchema, type AgeBand, type Language } from '@/lib/schemas';
import type { NewsItem } from '@/news/feeds';
import type { TodaysStep } from '@/news/match';
import { AiLabel } from './AiLabel';

export const AGE_LABELS: Record<AgeBand, [en: string, zh: string]> = {
  under_45: ['Under 45', '45 歲以下'],
  '45_49': ['45 to 49', '45 至 49 歲'],
  '50_64': ['50 to 64', '50 至 64 歲'],
  '65_75': ['65 to 75', '65 至 75 歲'],
  over_75: ['Over 75', '75 歲以上'],
};

interface Props {
  companion: Companion;
  plan: HealthPlan;
  todaysStep: TodaysStep | null;
  /** null while it loads. */
  news: NewsItem[] | null;
  today: string;
  language: Language;
  onRemind: (stepId: string) => void;
}

/** One good thing for today, and the rest of the year below it. Health comes first, before any insurance. */
export function TodayPanel({ companion, plan, todaysStep, news, today, language, onRemind }: Props) {
  const t = translator(language);
  const { profile } = companion.state;
  return (
    <section className="cw-today" aria-label={t('Today', '今日')}>
      <CalendarPage today={today} todaysStep={todaysStep} language={language} onDone={(id) => companion.tick(id, true)} onRemind={onRemind} />

      <div className="cw-year">
        <h2>{t('This year', '今年')}</h2>
        <p className="cw-muted">{t(`${plan.doneCount} of ${plan.steps.length} done`, `已完成 ${plan.doneCount} / ${plan.steps.length}`)}</p>
      </div>
      <Dropdown
        id="age-band"
        type="inline"
        size="sm"
        titleText={t('For age', '年齡')}
        label={t(...AGE_LABELS[profile.ageBand])}
        items={AgeBandSchema.options}
        selectedItem={profile.ageBand}
        itemToString={(band) => (band ? t(...AGE_LABELS[band]) : '')}
        onChange={({ selectedItem }) => {
          if (selectedItem) companion.setProfile({ ageBand: selectedItem });
        }}
      />
      <StepList steps={plan.steps} language={language} onTick={companion.tick} onRemind={onRemind} />

      <h2>{t('Official health news', '官方健康消息')}</h2>
      {news && news.length === 0 && <p className="cw-muted">{t('The news could not be loaded. Everything else still works.', '暫時未能載入消息，其他功能不受影響。')}</p>}
      <NewsList items={(news ?? []).slice(0, 4)} language={language} />
    </section>
  );
}

/**
 * Made after the tear-off calendar on many Hong Kong walls: green ink on weekdays, red on Sundays, the lunar
 * date, and 宜, which introduces what the day is good for. When a step is done, the page is torn off.
 */
function CalendarPage({ today, todaysStep, language, onDone, onRemind }: { today: string; todaysStep: TodaysStep | null; language: Language; onDone: (id: string) => void; onRemind: (id: string) => void }) {
  const t = translator(language);
  const [tearing, setTearing] = useState<TodaysStep | null>(null);
  const date = new Date(`${today}T00:00:00Z`);
  const format = (locale: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(date);

  const page = (shown: TodaysStep | null, interactive: boolean) => {
    const step = shown?.step ?? null;
    return (
    <div className="cw-page" aria-hidden={!interactive}>
      <div className="cw-page-top">
        <span>{format('en-GB', { month: 'long', year: 'numeric' })}</span>
        <span lang="zh-HK">{format('zh-HK', { month: 'long' })}</span>
      </div>
      <p className="cw-page-day">{date.getUTCDate()}</p>
      <div className="cw-page-week">
        <span>{format('en-GB', { weekday: 'long' })}</span>
        <span lang="zh-HK">{format('zh-HK', { weekday: 'long' })}</span>
        <span lang="zh-HK">農曆{lunarDate(date)}</span>
      </div>
      <div className="cw-page-good">
        <span className="cw-page-seal" aria-hidden lang="zh-HK">宜</span>
        <div>
          <p className="cw-muted">{t('Good for today', '今日宜')}</p>
          <h1>{step ? step.title[language] : t('Rest. You have done everything for this year.', '休息。今年所有事都做好晒。')}</h1>
          {shown?.because && interactive ? <NewsReminder todaysStep={shown} language={language} /> : step && <p>{step.why[language]}</p>}
        </div>
      </div>
      {step && (
        <div className="cw-row">
          <Button
            size="sm"
            renderIcon={Checkmark}
            tabIndex={interactive ? undefined : -1}
            onClick={() => {
              setTearing(shown);
              onDone(step.id);
            }}
          >
            {t('I have done this', '我做咗喇')}
          </Button>
          <Button size="sm" kind="ghost" renderIcon={Notification} tabIndex={interactive ? undefined : -1} onClick={() => onRemind(step.id)}>
            {t('Remind me', '提我')}
          </Button>
          <OfficialLink step={step} language={language} />
        </div>
      )}
    </div>
    );
  };

  return (
    <div className="cw-calendar" data-sunday={date.getUTCDay() === 0 || undefined}>
      {page(todaysStep, true)}
      {tearing && (
        <div className="cw-torn" onAnimationEnd={() => setTearing(null)}>
          {page(tearing, false)}
        </div>
      )}
    </div>
  );
}

/** When the news brings a step forward: a drafted reminder, and always the official headline it came from. */
function NewsReminder({ todaysStep: { step, because }, language }: { todaysStep: TodaysStep; language: Language }) {
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const newsUrl = because?.url ?? null;
  useEffect(() => {
    let current = true;
    void requestDraft({ stepId: step.id, language, newsUrl }).then((draft) => current && setReminder(draft));
    return () => {
      current = false;
    };
  }, [step.id, language, newsUrl]);

  // The official reason fills the space until the draft arrives, or when there is no AI model.
  const drafted = reminder?.draftedBy === 'llm' ? reminder : null;
  return (
    <>
      <p>{drafted ? drafted.text : step.why[language]}</p>
      {drafted && <AiLabel t={translator(language)} reminder={drafted} />}
      {because && <WhyToday because={because} language={language} />}
    </>
  );
}

export function WhyToday({ because, language }: { because: NewsItem; language: Language }) {
  return (
    <p className="cw-why-today">
      {translator(language)('In the news: ', '相關消息：')}
      <Headline item={because} language={language} />
    </p>
  );
}

export function NewsList({ items, language }: { items: NewsItem[]; language: Language }) {
  return (
    <ul className="cw-news">
      {items.map((item) => (
        <li key={item.url}>
          <Headline item={item} language={language} />
        </li>
      ))}
    </ul>
  );
}

/** The official words, with the date and a link. Never changed or summarised. */
function Headline({ item, language }: { item: NewsItem; language: Language }) {
  return (
    <>
      <Link href={item.url} target="_blank" rel="noopener noreferrer">
        {item.title}
      </Link>{' '}
      <span className="cw-muted">
        {translator(language)('Centre for Health Protection, ', '衞生防護中心，')}
        {formatDate(item.date, language)}
      </span>
    </>
  );
}

/** 十一月十三: the browser gives the day as a number, and a calendar writes it in characters. */
function lunarDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('zh-HK-u-ca-chinese', { month: 'long', day: 'numeric', timeZone: 'UTC' }).formatToParts(date);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const ones = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  const text = day <= 10 ? `初${ones[day]}` : day < 20 ? `十${ones[day - 10]}` : day === 20 ? '二十' : day < 30 ? `廿${ones[day - 20]}` : '三十';
  return `${month}${text}`;
}

interface StepListProps {
  steps: PlannedStep[];
  language: Language;
  /** Left out for a family member's plan, which is only for reading. */
  onTick?: (stepId: string, done: boolean) => void;
  onRemind?: (stepId: string) => void;
}

/** Health steps, each with the reason, who pays, and the official source. */
export function StepList({ steps, language, onTick, onRemind }: StepListProps) {
  const t = translator(language);
  return (
    <ul className="cw-steps">
      {steps.map((step) => (
        <li key={step.id}>
          {onTick ? (
            <Checkbox
              id={`step-${step.id}`}
              labelText={step.title[language]}
              checked={step.done}
              onChange={(_event, { checked }) => onTick(step.id, checked)}
            />
          ) : (
            <strong>{step.title[language]}</strong>
          )}
          {!step.done && (
            <details>
              <summary>
                {step.paidBy
                  ? t(
                      `${policyName(step.paidBy.policy, 'en')} pays up to ${hkd(step.paidBy.upToHKD)}`,
                      `${policyName(step.paidBy.policy, 'zh-HK')}最多賠 ${hkd(step.paidBy.upToHKD)}`,
                    )
                  : t('Why, and how', '點解要做，點樣做')}
              </summary>
              <p>{step.why[language]}</p>
              {step.conditions[language].length > 0 && (
                <p className="cw-muted">
                  {t('Check first: ', '請先確認：')}
                  {step.conditions[language].join(language === 'zh-HK' ? '；' : '; ')}
                </p>
              )}
              <div className="cw-row">
                {onRemind && (
                  <Button size="sm" kind="ghost" renderIcon={Notification} onClick={() => onRemind(step.id)}>
                    {t('Remind me', '提我')}
                  </Button>
                )}
                <OfficialLink step={step} language={language} />
              </div>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

function OfficialLink({ step, language }: { step: PlannedStep; language: Language }) {
  if (!step.sourceUrl) return null;
  return (
    <Link size="sm" href={step.sourceUrl} target="_blank" rel="noopener noreferrer">
      {translator(language)('Official information', '官方資料')}
    </Link>
  );
}
