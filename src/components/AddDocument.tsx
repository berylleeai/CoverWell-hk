'use client';

import { useState } from 'react';
import { Button, ComposedModal, FileUploaderDropContainer, InlineLoading, InlineNotification, ModalBody, ModalFooter, ModalHeader } from '@carbon/react';
import { policyName } from '@/agent/wording';
import { claimsFromFile, policyFromFile, sampleFile } from '@/documents/add';
import type { Companion } from '@/hooks/useCompanion';
import { errorMessage, translator } from '@/lib/language';
import type { Claim, Language, Policy } from '@/lib/schemas';
import { CheckClaims, CheckPolicy } from './CheckDocument';
import type { DocumentRequest } from './CoverWellApp';

interface Props {
  request: DocumentRequest;
  companion: Companion;
  language: Language;
  onClose: () => void;
}

/** Choose a file, then check what was read. Nothing is used until the person has seen it. */
export function AddDocument({ request: { what, policyId }, companion, language, onClose }: Props) {
  const t = translator(language);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const company = policyId === 'company';
  const current = companion.policies.find((p) => p.id === policyId);
  const read = policy ?? claims;

  const open = async (getFile: () => File | undefined | Promise<File>) => {
    setProblem(null);
    setReading(true);
    try {
      const file = await getFile();
      if (!file) return;
      if (what === 'policy') setPolicy({ ...(await policyFromFile(file, policyId)), name: current?.name ?? null });
      else setClaims(await claimsFromFile(file));
    } catch (error) {
      setProblem(errorMessage(error instanceof Error ? error.message : 'UNKNOWN', t));
    } finally {
      setReading(false);
    }
  };

  const save = () => {
    if (policy) companion.savePolicy(policy);
    if (claims) companion.saveClaims(policyId, claims);
    onClose();
  };

  const title =
    what === 'policy'
      ? company ? t('Add company policy', '加入公司保單') : t('Add personal policy', '加入個人保單')
      : t('Add claims record', '加入索償紀錄') + (current ? `${t(': ', '：')}${policyName(current, language)}` : '');

  return (
    <ComposedModal open size={read ? 'md' : 'sm'} onClose={onClose} preventCloseOnClickOutside selectorPrimaryFocus=".cds--file-browse-btn">
      <ModalHeader title={read ? t('Check what I read', '請核對我讀到嘅內容') : title} closeModal={onClose} iconDescription={t('Close', '關閉')} />
      <ModalBody className="cw-modal" hasScrollingContent={Boolean(read)} aria-label={title}>
        {policy && <CheckPolicy policy={policy} language={language} onChange={setPolicy} />}
        {claims && <CheckClaims claims={claims} policy={current} language={language} onChange={setClaims} />}
        {!read && (
          <>
            <p>
              {what === 'policy'
                ? t('Use the PDF from your insurer or HR team, such as the policy or the schedule of benefits.', '請用保險公司或者人事部提供嘅 PDF，例如保單或者保障表。')
                : t('Use a CSV file, or a PDF statement with one claim on each line: the date, the treatment and the amount paid.', '請用 CSV 檔，或者每行一項索償嘅 PDF 結單：日期、項目同賠付金額。')}
            </p>
            <FileUploaderDropContainer
              accept={what === 'policy' ? ['.pdf', '.txt'] : ['.csv', '.pdf', '.txt']}
              labelText={what === 'policy' ? t('Drop a PDF here, or choose a file', '將 PDF 拖到呢度，或者揀檔案') : t('Drop a file here, or choose one', '將檔案拖到呢度，或者揀檔案')}
              disabled={reading}
              onAddFiles={(_event, { addedFiles }) => void open(() => addedFiles[0])}
            />
            {reading && <InlineLoading description={t('Reading the file', '讀取檔案中')} />}
            {problem && <InlineNotification kind="error" lowContrast hideCloseButton title={t('Not added.', '未能加入。')} subtitle={problem} />}
            <Button kind="ghost" size="sm" disabled={reading} onClick={() => void open(() => sampleFile(what === 'claims' ? 'claims.csv' : `${company ? 'company' : 'personal'}-policy.pdf`))}>
              {t('Use the sample file', '使用樣本檔案')}
            </Button>
            <p className="cw-muted">
              {what === 'policy'
                ? t(
                    'The file stays on your device. Names, HKID, phone and policy numbers are masked as far as the app can recognise them. The remaining text is saved in this browser, and goes to the AI service to answer you.',
                    '檔案會留喺你部機。姓名、身份證、電話同保單號碼會盡量遮蓋。其餘文字會儲存喺呢個瀏覽器，並傳送到 AI 服務嚟回答你。',
                  )
                : t('The file is read on your device. The app saves only the date, benefit and amount of each paid claim. Nothing goes to the AI service.', '檔案只會喺你部機讀取。應用程式只會儲存每項已賠付索償嘅日期、保障同金額，唔會傳送到 AI 服務。')}
            </p>
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" onClick={read ? () => { setPolicy(null); setClaims(null); } : onClose}>
          {read ? t('Choose another file', '揀另一個檔案') : t('Cancel', '取消')}
        </Button>
        <Button disabled={!read} onClick={save}>
          {what === 'policy' ? t('Save policy', '儲存保單') : t('Save claims record', '儲存索償紀錄')}
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}
