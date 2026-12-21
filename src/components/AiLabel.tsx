'use client';

import { AILabel, AILabelContent } from '@carbon/react';
import type { Trace } from '@/agent/agent';
import type { Reminder } from '@/agent/reminder';
import type { Translate } from '@/lib/language';

interface Props {
  t: Translate;
  /** Missing while the answer is still arriving, and for the greeting. */
  trace?: Trace;
  /** Set for a drafted reminder. There the AI writes, so the explanation is a different one. */
  reminder?: Reminder;
}

/** Marks every answer as AI-generated. The "AI" button explains how this answer was made. */
export function AiLabel({ t, trace, reminder }: Props) {
  const byModel = t('the AI model', 'AI 模型');
  const byRules = t('keyword rules, because the AI model gave no usable answer', '關鍵字規則（AI 模型未有可用答案）');
  return (
    <div className="cw-ai">
      <AILabel autoAlign size="mini" aiText="AI" slugLabel={t('How this answer was made', '呢個答案點樣得出')}>
        <AILabelContent>
          <h3>{t('How this answer was made', '呢個答案點樣得出')}</h3>
          <p>
            {reminder
              ? t(
                  'An AI agent drafted these words from the health step and the official headline. It did not see your policy, claims or messages. Code and a second AI check looked for anything that the facts do not say. They can miss something, so read it before you use it.',
                  'AI 代理根據健康事項同官方標題草擬呢段文字，過程中睇唔到你嘅保單、索償或者訊息。程式同第二次 AI 檢查會搵出資料冇提及嘅內容，但可能有遺漏，所以使用前請先睇清楚。',
                )
              : t(
              'AI chooses what to look up and which sentences to show. It cannot write a rule or a number. Quotes are word for word, and amounts are worked out by code.',
              'AI 只負責揀要查咩，同埋顯示邊幾句。佢唔可以自己寫條款或者數字。引文係原文，金額由程式計算。',
            )}
          </p>
          {reminder && reminder.blocked > 0 && <p>{t(`${reminder.blocked} earlier draft(s) were refused.`, `之前有 ${reminder.blocked} 份草稿未能通過檢查。`)}</p>}
          {trace && (
            <dl className="cw-trace">
              <dt>{t('Understood by', '理解問題')}</dt>
              <dd>{trace.plannedBy === 'llm' ? byModel : byRules}</dd>
              {trace.voicedBy === 'llm' && (
                <>
                  <dt>{t('Intro reply', '開場回覆')}</dt>
                  <dd>{t('the AI model (checked: no invented numbers or promises)', 'AI 模型（已檢查：無虛構數字或承諾）')}</dd>
                </>
              )}
              <dt>{t('Tools used', '使用工具')}</dt>
              <dd>{trace.tools.join(', ')}</dd>
              {trace.search && (
                <>
                  <dt>{t('Search', '搜尋')}</dt>
                  <dd>{trace.search.byMeaning ? t('by keyword and by meaning', '關鍵字及語意') : t('by keyword', '關鍵字')}</dd>
                  <dt>{t('Sentences chosen by', '選句')}</dt>
                  <dd>{trace.search.chosenBy === 'llm' ? byModel : t('the closest keyword match', '最接近嘅關鍵字')}</dd>
                </>
              )}
              {trace.blocked > 0 && (
                <>
                  <dt>{t('Blocked', '已攔截')}</dt>
                  <dd>{t(`${trace.blocked} made-up item(s) from the AI model`, `AI 模型 ${trace.blocked} 項虛構內容`)}</dd>
                </>
              )}
              <dt>{t('Time', '時間')}</dt>
              <dd>{trace.steps.map((step) => `${step.name} ${step.ms} ms`).join(', ')}</dd>
            </dl>
          )}
        </AILabelContent>
      </AILabel>
      <span>
        {reminder
          ? t('Drafted by AI', '由 AI 草擬')
          : trace?.plannedBy === 'rules'
            ? t('Fallback rules', '後備規則')
            : t('AI-generated', '由 AI 生成')}
      </span>
    </div>
  );
}
