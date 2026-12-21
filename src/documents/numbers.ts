// Finds amounts, counts and dates in the text of a document, in English and Chinese. Pure functions.

const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const CHINESE_DIGITS = '零一二三四五六七八九';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A pattern for a count: 15, two or 十五. */
export const COUNT = `(\\d{1,3}|${COUNT_WORDS.join('|')}|[零一二兩三四五六七八九十]{1,3})`;

export function toCount(text: string): number {
  const word = text.toLowerCase().replace(/兩/g, '二');
  if (/^\d+$/.test(word)) return Number(word);
  if (COUNT_WORDS.includes(word)) return COUNT_WORDS.indexOf(word);
  if (!word.includes('十')) return CHINESE_DIGITS.indexOf(word);
  const [tens = '', ones = ''] = word.split('十'); // 十五 is 15, 三十 is 30, 二十五 is 25
  return (tens ? CHINESE_DIGITS.indexOf(tens) : 1) * 10 + (ones ? CHINESE_DIGITS.indexOf(ones) : 0);
}

const MONEY = /(?:HK\s*\$|HKD|\$|港幣|港元)\s*(\d[\d,]*)(?:\.\d+)?|(\d[\d,]*)(?:\.\d+)?\s*(?:港元|HKD|元)/gi;

/** Every amount of money, with the words after it, because "per visit" usually follows the amount. */
export function moneyIn(text: string): Array<{ amount: number; before: string; after: string }> {
  return [...text.matchAll(MONEY)].map((match) => ({
    amount: Number((match[1] ?? match[2])!.replace(/,/g, '')),
    before: text.slice(Math.max(0, match.index - 40), match.index),
    after: text.slice(match.index + match[0].length, match.index + match[0].length + 40),
  }));
}

const DATE_PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => [year: number, month: number, day: number]]> = [
  [/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/g, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
  [/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
  // Hong Kong writes the day first.
  [/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/g, (m) => [Number(m[3]), Number(m[2]), Number(m[1])]],
  [/(?<!\d)(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*\.?,?[\s-]+(\d{4})/g, (m) => [Number(m[3]), MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1])]],
];

/** Every date as YYYY-MM-DD, in the order it appears. */
export function datesIn(text: string): Array<{ date: string; raw: string }> {
  return DATE_PATTERNS.flatMap(([pattern, read]) =>
    [...text.matchAll(pattern)].flatMap((match) => {
      const [year, month, day] = read(match);
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      // 31 February becomes a different day, and is dropped.
      const real = month > 0 && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
      return real ? [{ date, raw: match[0], index: match.index }] : [];
    }),
  )
    .sort((a, b) => a.index - b.index)
    .map(({ date, raw }) => ({ date, raw }));
}
