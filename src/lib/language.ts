import type { Language } from '@/lib/schemas';

/** Keeps both languages side by side where they are used: t('Ask', '查詢') */
export type Translate = (en: string, zh: string) => string;

export function translator(language: Language): Translate {
  return (en, zh) => (language === 'zh-HK' ? zh : en);
}

export function hkd(amount: number): string {
  return `HK$${amount.toLocaleString('en-HK')}`;
}

/** 2027-03-31 becomes 31 March 2027 or 2027年3月31日. */
export function formatDate(date: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'zh-HK', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
}

/** Errors carry a code. This turns it into a message in the person's language, with what to do next. */
export function errorMessage(code: string, t: Translate): string {
  if (code.startsWith('IDENTIFIER')) {
    return t(
      'That looks like personal data (HKID, phone, email or a long number). Remove it and send again.',
      '內容似乎包含個人資料（身份證、電話、電郵或長數字）。請移除後再傳送。',
    );
  }
  if (code === 'AI_NOT_CONFIGURED') {
    return t(
      'AI chat needs a model configured. Set LLM_BASE_URL, LLM_MODEL, and LLM_API_KEY in .env.local (the calendar and policy reader still work offline).',
      'AI 對話需要設定模型。請喺 .env.local 加入 LLM_BASE_URL、LLM_MODEL 同 LLM_API_KEY（日曆同保單閱讀仍可離線使用）。',
    );
  }
  if (code === 'RATE_LIMITED') return t('Too many messages. Try again in a minute.', '訊息太多，請一分鐘後再試。');
  if (code === 'MICROPHONE' || code.startsWith('VOICE') || code === 'AUDIO_TOO_LARGE') {
    return t('Voice input did not work. Type your question instead.', '語音輸入失敗，請改為輸入文字。');
  }
  if (code === 'WRONG_TYPE') return t('Choose a PDF, CSV or text file.', '請選擇 PDF、CSV 或文字檔。');
  if (code === 'TOO_LARGE') return t('This file is over 10 MB. Choose a smaller one.', '檔案超過 10 MB，請選擇較細嘅檔案。');
  if (code === 'NO_TEXT') {
    return t(
      'There is no text in this file, so it is probably a scan or a photo. Download the original PDF from your insurer and add that.',
      '檔案入面冇文字，可能係掃描或者相片。請向保險公司下載原裝 PDF 再加入。',
    );
  }
  if (code === 'UNREADABLE') return t('This file could not be opened. If it has a password, save a copy without one.', '未能打開檔案。如果有密碼，請另存一份冇密碼嘅版本。');
  if (code === 'NO_CLAIMS') {
    return t('No claims were found. Each claim needs a date and an amount on the same line.', '搵唔到索償紀錄。每項索償需要喺同一行有日期同金額。');
  }
  return t('Something went wrong. Try again.', '出現問題，請再試一次。');
}
