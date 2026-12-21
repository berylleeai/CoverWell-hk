'use client';

import { useEffect, useState } from 'react';
import { Button, Modal, Toggle } from '@carbon/react';
import { TrashCan } from '@carbon/icons-react';
import { translator } from '@/lib/language';
import type { Language } from '@/lib/schemas';
import { savedSize } from '@/lib/storage';

interface Props {
  open: boolean;
  language: Language;
  testGuardrails: boolean;
  onTestGuardrails: (on: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
}

interface Services {
  llm: string | null;
  embedding: string | null;
  voice: boolean;
}

/** What the app does with data, which services are on, and a switch to test the guardrails. */
export function AboutDialog({ open, language, testGuardrails, onTestGuardrails, onDelete, onClose }: Props) {
  const t = translator(language);
  const [services, setServices] = useState<Services | null>(null);
  const [deleted, setDeleted] = useState(false);

  const displayedSizeKb = !open || deleted ? 0 : savedSize();

  useEffect(() => {
    if (!open || services) return;
    fetch('/api/health?services=1')
      .then((res) => res.json())
      .then((json: Services) => setServices(json))
      .catch(() => undefined);
  }, [open, services]);

  const off = t('off', '未啟用');
  return (
    <Modal
      open={open}
      passiveModal
      size="sm"
      modalHeading={t('About CoverWell', '關於 CoverWell')}
      closeButtonLabel={t('Close', '關閉')}
      onRequestClose={() => {
        setDeleted(false);
        onClose();
      }}
    >
      <div className="cw-about">
        <h4>{t('Answers come from AI', '答案由 AI 生成')}</h4>
        <p>
          {t(
            'For questions, AI chooses which sentences of your policy to show you. It never writes a rule or a number itself. For reminders, an AI agent drafts the words from official facts, and you can change them. It can still be wrong, so check the source, and ask your insurer before you decide. This is a prototype, not an insurer or a doctor.',
            '回答問題時，AI 會揀選你份保單入面嘅句子顯示俾你睇，唔會自己寫條款或者數字。提醒就由 AI 代理根據官方資料草擬，你可以更改。AI 仍然可能出錯，所以請核對來源，決定之前先問保險公司。呢個係原型，唔係保險公司或者醫生。',
          )}
        </p>
        <h4>{t('Your documents', '你嘅文件')}</h4>
        <p>
          {t(
            `This browser keeps ${displayedSizeKb} KB: the text and limits of your policies, the date, benefit and amount of each paid claim this year, and your health steps. It does not keep your files, treatment descriptions or messages. The server stores nothing. When you ask a question, the text of your policy goes to the AI service to find the answer. If you use the ElevenLabs voice, the spoken sentences go there too.`,
            `呢個瀏覽器儲存咗 ${displayedSizeKb} KB：保單文字同限額、今年每項已賠付索償嘅日期、保障同金額，以及你嘅健康事項。唔會儲存檔案、治療描述或者訊息，伺服器亦唔會儲存任何資料。你發問嗰陣，保單文字會傳送到 AI 服務搵答案。如果用 ElevenLabs 語音，朗讀嘅句子亦會傳送過去。`,
          )}
        </p>
        <Button
          kind="danger--tertiary"
          size="sm"
          renderIcon={TrashCan}
          onClick={() => {
            onDelete();
            setDeleted(true);
          }}
        >
          {t('Delete everything in this browser', '刪除呢個瀏覽器嘅所有資料')}
        </Button>
        {deleted && <p role="status">{t('Everything has been deleted.', '已刪除所有資料。')}</p>}

        <h4>{t('For builders', '俾開發者')}</h4>
        <dl className="cw-trace">
          <dt>{t('AI model', 'AI 模型')}</dt>
          <dd>{services ? (services.llm ?? off) : '…'}</dd>
          <dt>{t('Search by meaning', '語意搜尋')}</dt>
          <dd>{services ? (services.embedding ?? t('off, keywords only', '未啟用，只用關鍵字')) : '…'}</dd>
          <dt>{t('Voice', '語音')}</dt>
          <dd>{services ? (services.voice ? 'ElevenLabs' : t('your browser', '瀏覽器')) : '…'}</dd>
        </dl>
        <Toggle
          id="test-guardrails"
          size="sm"
          labelText={t('Test the guardrails: swap in an AI model that always lies', '測試防護：改用一個必定說謊嘅 AI 模型')}
          labelA={t('Off', '關')}
          labelB={t('On', '開')}
          toggled={testGuardrails}
          onToggle={onTestGuardrails}
        />
      </div>
    </Modal>
  );
}
