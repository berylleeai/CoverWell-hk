'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, InlineLoading, InlineNotification, TextInput } from '@carbon/react';
import { Microphone, Send, StopFilled } from '@carbon/icons-react';
import { checkIdentifiers } from '@/agent/guard';
import { planMessage, suggestionsFor } from '@/agent/wording';
import type { Companion } from '@/hooks/useCompanion';
import { useMicrophone } from '@/hooks/useMicrophone';
import { useSpeech } from '@/hooks/useSpeech';
import type { HealthPlan } from '@/lib/health-plan';
import { errorMessage, translator } from '@/lib/language';
import type { Language, PolicyKind } from '@/lib/schemas';
import { AiLabel } from './AiLabel';
import { AnswerCard } from './AnswerCard';

interface Props {
  companion: Companion;
  plan: HealthPlan;
  language: Language;
  voiceConfigured: boolean;
  testGuardrails: boolean;
  /** On a phone, whether this section is showing. */
  visible: boolean;
  onAdd: (kind: PolicyKind) => void;
  onRemind: (stepId: string) => void;
}

export function ChatPanel({ companion, plan, language, voiceConfigured, testGuardrails, visible, onAdd, onRemind }: Props) {
  const { state, policies, turns, loading } = companion;
  const t = translator(language);
  const suggestions = suggestionsFor(state, policies, language);

  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const thread = useRef<HTMLDivElement>(null);

  const speech = useSpeech(voiceConfigured);
  const microphone = useMicrophone({
    language,
    // Somebody who speaks a question hears the answer.
    onText: (text) => void send(text, true),
    onError: (code) => setNotice(errorMessage(code, t)),
  });

  // Put the newest message at the top, so a long answer is read from its first line.
  useEffect(() => {
    const newest = thread.current?.querySelector<HTMLElement>('.cw-turn:last-of-type');
    if (newest) thread.current?.scrollTo({ top: newest.offsetTop - 16, behavior: 'smooth' });
  }, [turns, visible]);

  const send = async (message: string, readAloud = false) => {
    if (!message.trim() || loading) return;
    // Check here first, so an identifier never leaves the browser. The server checks again.
    if (!checkIdentifiers(message).ok) return setNotice(errorMessage('IDENTIFIER', t));
    setNotice(null);
    setDraft('');
    speech.stop();
    const sentences = await companion.send(message.trim(), language, testGuardrails);
    if (readAloud) void speech.play(sentences);
  };

  return (
    <section className="cw-ask" aria-label={t('Ask', '問吓')}>
      <div className="cw-thread" ref={thread} aria-live="polite" tabIndex={-1}>
        <div className="cw-answers">
          <AiLabel t={t} />
          {/* The companion speaks first. Prevention should not wait for a question. */}
          <p>
            {t('Hello! I am here to help you stay well all year.', '你好！我會陪你全年保持健康。')} {planMessage(plan, language, false)}
          </p>
          {policies.length === 0 && (
            <p>
              {t(
                'Add your medical policy, and I can also tell you what it covers and what you have left.',
                '加入你份醫療保單，我仲可以話你知有咩保障、剩返幾多。',
              )}
            </p>
          )}
        </div>

        {turns.map((turn) => (
          <div key={turn.id} className="cw-turn">
            <p className="cw-mine">{turn.message}</p>
            {turn.errorCode && <p role="alert">{errorMessage(turn.errorCode, t)}</p>}
            {turn.answers.length > 0 && (
              <div className="cw-answers">
                <AiLabel t={t} trace={turn.trace} />
                {turn.answers.map((answer, i) => (
                  <AnswerCard key={i} answer={answer} language={language} speech={speech} onAdd={onAdd} onRemind={onRemind} />
                ))}
              </div>
            )}
          </div>
        ))}
        {loading && <InlineLoading description={t('Looking it up', '查閱中')} />}
      </div>

      <div className="cw-composer">
        {notice && (
          <InlineNotification
            kind="warning"
            lowContrast
            title={t('Not sent.', '未有送出。')}
            subtitle={notice}
            onCloseButtonClick={() => setNotice(null)}
          />
        )}
        {testGuardrails && (
          <p className="cw-muted">{t('Test is on: the AI model has been swapped for one that always lies.', '測試中：AI 模型已換成一個必定說謊嘅版本。')}</p>
        )}
        <div className="cw-suggestions">
          {suggestions.map((text) => (
            <Button key={text} kind="tertiary" size="sm" disabled={loading} onClick={() => void send(text)}>
              {text}
            </Button>
          ))}
        </div>
        <form
          className="cw-input"
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          <TextInput
            id="message"
            size="lg"
            hideLabel
            autoComplete="off"
            labelText={t('Your question', '你嘅問題')}
            placeholder={t('Ask about your health or your policy', '問健康或者保單問題')}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          {voiceConfigured && (
            <Button
              kind={microphone.state === 'listening' ? 'danger' : 'secondary'}
              hasIconOnly
              renderIcon={microphone.state === 'listening' ? StopFilled : Microphone}
              iconDescription={microphone.state === 'listening' ? t('Stop recording', '停止錄音') : t('Speak', '講出問題')}
              disabled={loading || microphone.state === 'transcribing'}
              onClick={() => void microphone.toggle()}
            />
          )}
          <Button type="submit" hasIconOnly renderIcon={Send} iconDescription={t('Send', '傳送')} tooltipAlignment="end" disabled={loading || !draft.trim()} />
        </form>
        <p className="cw-muted">
          {t(
            'AI can make mistakes. Check the quoted section, and ask your insurer before you decide. This is not medical advice. In an emergency, call 999.',
            'AI 可能會出錯。請核對引文，決定之前先問保險公司。本工具不構成醫療建議。緊急情況請致電 999。',
          )}
        </p>
      </div>
    </section>
  );
}
