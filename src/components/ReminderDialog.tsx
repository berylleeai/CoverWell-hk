'use client';

import { useEffect, useState } from 'react';
import { Button, InlineLoading, Modal, TextArea, TextInput } from '@carbon/react';
import { Renew } from '@carbon/icons-react';
import type { Reminder } from '@/agent/reminder';
import { policyName } from '@/agent/wording';
import { requestDraft } from '@/hooks/useReminder';
import { calendarFile } from '@/lib/calendar';
import { addDays } from '@/lib/cover';
import type { PlannedStep } from '@/lib/health-plan';
import { hkd, translator } from '@/lib/language';
import type { Language } from '@/lib/schemas';
import type { NewsItem } from '@/news/feeds';
import { AiLabel } from './AiLabel';
import { WhyToday } from './TodayPanel';

interface Props {
  step: PlannedStep;
  because: NewsItem | null;
  today: string;
  language: Language;
  testGuardrails: boolean;
  onClose: () => void;
}

/** The agent drafts, the person decides. Nothing goes into a calendar before they have seen the words. */
export function ReminderDialog({ step, because, today, language, testGuardrails, onClose }: Props) {
  const t = translator(language);
  const [draft, setDraft] = useState<Reminder | null>(null);
  const [text, setText] = useState('');
  const [date, setDate] = useState(addDays(today, 1));
  const [time, setTime] = useState('10:00');
  const [saved, setSaved] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let current = true;
    void requestDraft({ stepId: step.id, language, newsUrl: because?.url ?? null, again: round > 0, testGuardrails }).then((reminder) => {
      if (!current) return;
      const shown = reminder ?? { text: step.why[language], draftedBy: 'fixed text' as const, blocked: 0 };
      setDraft(shown);
      setText(shown.text);
    });
    return () => {
      current = false;
    };
  }, [step, language, because, round, testGuardrails]);

  const addToCalendar = () => {
    // Facts are added by code, under the drafted words.
    const facts = [
      step.paidBy && t(`${policyName(step.paidBy.policy, 'en')} pays up to ${hkd(step.paidBy.upToHKD)}.`, `${policyName(step.paidBy.policy, 'zh-HK')}最多賠 ${hkd(step.paidBy.upToHKD)}。`),
      step.sourceUrl,
    ].filter(Boolean);
    const file = calendarFile({ id: `${step.id}-${date}`, title: step.title[language], text: [text, ...facts].join('\n'), date, time }, new Date());
    const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${step.id}-reminder.ics` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSaved(true);
  };

  return (
    <Modal
      open
      size="sm"
      modalHeading={step.title[language]}
      primaryButtonText={t('Add to calendar', '加入日曆')}
      secondaryButtonText={t('Close', '關閉')}
      primaryButtonDisabled={!draft || !text.trim() || !date || !time}
      closeButtonLabel={t('Close', '關閉')}
      onRequestSubmit={addToCalendar}
      onRequestClose={onClose}
    >
      <div className="cw-modal">
        {!draft ? (
          <InlineLoading description={t('The AI agent is drafting your reminder', 'AI 代理正在草擬提醒')} />
        ) : (
          <>
            {draft.draftedBy === 'llm' ? (
              <AiLabel t={t} reminder={draft} />
            ) : (
              <p className="cw-muted">
                {draft.blocked > 0
                  ? t(`${draft.blocked} AI draft(s) did not pass the checks, so this is standard wording.`, `有 ${draft.blocked} 份 AI 草稿未能通過檢查，所以改用標準文字。`)
                  : t('Standard wording, because the AI model is not available.', '標準文字，因為暫時未能使用 AI 模型。')}
              </p>
            )}
            <TextArea
              id="reminder-text"
              rows={4}
              maxLength={400}
              labelText={t('Reminder. Change anything you like.', '提醒內容，可以隨意更改。')}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            {because && <WhyToday because={because} language={language} />}
            <Button
              kind="ghost"
              size="sm"
              renderIcon={Renew}
              onClick={() => {
                setDraft(null);
                setRound(round + 1);
              }}
            >
              {t('Draft it again', '重新草擬')}
            </Button>
            <div className="cw-fields">
              <TextInput id="reminder-date" type="date" size="sm" min={today} labelText={t('Day', '日期')} value={date} onChange={(event) => setDate(event.target.value)} />
              <TextInput id="reminder-time" type="time" size="sm" labelText={t('Time, Hong Kong', '香港時間')} value={time} onChange={(event) => setTime(event.target.value)} />
            </div>
          </>
        )}
        <p className="cw-muted" role="status">
          {saved
            ? t('The calendar file is ready. Open it and confirm, and your calendar will alert you.', '日曆檔案已準備好。打開並確認之後，你嘅日曆就會提你。')
            : t('This makes a calendar file. Your phone or computer gives the alert, and this app does not keep a copy.', '呢度會製作一個日曆檔案，由你嘅電話或者電腦發出提示，本應用程式唔會保留副本。')}
        </p>
      </div>
    </Modal>
  );
}
