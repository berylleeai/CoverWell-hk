// Input guardrail. Finds text that looks like a personal identifier: HKID, HK phone, email or a long number.
// A chat message with one is refused. In a document they are masked instead, because every policy has some.
// Both match patterns only, so they cannot recognise every name, address or medical detail.
export type GuardKind = 'hkid' | 'phone' | 'email' | 'long_digits';

export type GuardResult = { ok: true } | { ok: false; kind: GuardKind };

const HKID_RE = /\b[A-Za-z]{1,2}\d{6}\s*\(?\s*[0-9Aa]\s*\)?(?![A-Za-z0-9])/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const HK_PHONE_RE = /(?<![\d-])(?:\+?852[\s-]?)?(?:[2356789]\d{3}[\s-]?\d{4})(?![\d\s-]*\d)/;

// Strip money expressions like HK$1,000,000, $1200, 港幣1,200, 1200港元 so they do not trigger long_digits.
const MONEY_MASK_RE = /(?:HK\s*\$|US\s*\$|\$|港幣|港元)\s*[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s*(?:港元|蚊|HKD)/gi;

// ISO date mask so 2026-12-20 does not trigger long_digits when hyphens are stripped.
const DATE_MASK_RE = /\b\d{4}-\d{2}-\d{2}\b/g;

// Plain comma-formatted large numbers like 1,000,000 are likely limits, not policy numbers.
const COMMA_NUMBER_RE = /\b\d{1,3}(?:,\d{3})+\b/g;

export function checkIdentifiers(rawText: string): GuardResult {
  const text = rawText ?? '';
  if (!text.trim()) return { ok: true };

  if (EMAIL_RE.test(text)) {
    return { ok: false, kind: 'email' };
  }

  if (HKID_RE.test(text)) {
    return { ok: false, kind: 'hkid' };
  }

  // Mask money and dates before phone / long-digit checks so HK$1,000,000 or 2026-12-20 pass cleanly.
  const masked = text
    .replace(MONEY_MASK_RE, ' ')
    .replace(DATE_MASK_RE, ' ')
    .replace(COMMA_NUMBER_RE, ' ');

  // Check digit runs separated only by spaces or hyphens (e.g., policy or card numbers: 1234 5678 9012).
  // Check 9+ digits BEFORE HK phone regex so a 12-digit policy number is reported as long_digits, not phone.
  const candidateRuns = masked.match(/\d[\d\s-]{6,}\d/g) ?? [];
  for (const run of candidateRuns) {
    const digitsOnly = run.replace(/[\s-]/g, '');
    if (digitsOnly.length >= 9) {
      return { ok: false, kind: 'long_digits' };
    }
  }

  if (HK_PHONE_RE.test(masked)) {
    return { ok: false, kind: 'phone' };
  }

  for (const run of candidateRuns) {
    const digitsOnly = run.replace(/[\s-]/g, '');
    if (digitsOnly.length >= 8) {
      return { ok: false, kind: 'long_digits' };
    }
  }

  return { ok: true };
}

const MASK = '[removed]';
const IN_DOCUMENTS: RegExp[] = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, // email
  /\b[A-Za-z]{1,2}\d{6}\s*\(?\s*[0-9Aa]\s*\)?(?![A-Za-z0-9])/g, // HKID
  // The words after a label such as "Name of insured:" or "保單號碼："
  /(?<=(?:name of (?:the )?(?:insured|member|patient|employee)|insured(?: person| member)?(?: name)?|policy ?holder(?: name)?|member name|patient(?: name)?|address|date of birth|dob)\s*[:：]\s*)[^\n,，]{2,80}/gi,
  /(?<=(?:姓名|受保人|受保人姓名|投保人|保單持有人|會員姓名|病人姓名|地址|出生日期)\s*[:：]\s*)[^\n,，]{2,40}/g,
  /(?<=(?:policy|member(?:ship)?|certificate|claim|staff|account) (?:no|number|id)\.?\s*[:：]?\s*)[A-Z0-9][A-Z0-9/-]{4,}/gi,
  /(?<=(?:保單|會員|證書|索償|職員|戶口)(?:號碼|編號)\s*[:：]?\s*)[A-Z0-9][A-Z0-9/-]{4,}/gi,
  /(?<=(?:tel|phone|mobile|hotline|電話|熱線)[^\d\n]{0,14})\+?\d[\d\s-]{7,}\d/gi,
  /(?<![\d,.$-])\d{8,}(?![\d,.])/g, // any other long number. Amounts have commas or a dollar sign.
];

/** Masks personal details in a document, before its text leaves the browser. */
export function maskPersonalData(text: string): string {
  return IN_DOCUMENTS.reduce((out, pattern) => out.replace(pattern, MASK), text);
}
