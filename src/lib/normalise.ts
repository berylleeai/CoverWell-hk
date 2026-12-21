// Rewrites a question into one consistent form, so the keyword rules only need one spelling of each word.
import type { Language } from '@/lib/schemas';

// Common characters in this domain, not a full converter. Position N in one string maps to position N in the other.
const SIMPLIFIED = '专转诊检验医疗体计划术预认双扫脑电肠镜筛岁长药针银钱费额赔单条证书齿系话给号码护选择项间门开关问题说请帮个这进来后没过会对发实际结应该当经历记录级标准总数万亿两几处确须获参与为从无风险压脏伤复';
const TRADITIONAL = '專轉診檢驗醫療體計劃術預認雙掃腦電腸鏡篩歲長藥針銀錢費額賠單條證書齒係話給號碼護選擇項間門開關問題說請幫個這進來後沒過會對發實際結應該當經歷記錄級標準總數萬億兩幾處確須獲參與為從無風險壓臟傷復';

// Also used in Traditional Chinese (系統, 批准), so they do not prove that a text is Simplified.
const AMBIGUOUS = '系准';

// Spoken Cantonese to written form. Phrases first, then single characters.
const COLLOQUIAL: Array<[RegExp, string]> = [
  [/點解/g, '為何'],
  [/系咪/g, '是否'],
  [/係咪/g, '是否'],
  [/有冇/g, '有沒有'],
  [/包唔包/g, '包不包'],
  [/得唔得/g, '可不可以'],
  [/需唔需要/g, '需不需要'],
  [/可唔可以/g, '可不可以'],
  [/佢哋/g, '他們'],
  [/我哋/g, '我們'],
  [/你哋/g, '你們'],
  [/睇/g, '看'],
  [/咗/g, '了'],
  [/唔/g, '不'],
  [/嘅/g, '的'],
  [/係/g, '是'],
  [/啲/g, '些'],
  [/邊/g, '哪'],
  [/嘢/g, '東西'],
  [/喺/g, '在'],
  [/佢/g, '他'],
  [/㗎|架/g, ''],
  [/呀/g, ''],
  [/蚊/g, '港元'],
];

export function normaliseText(raw: string): string {
  let text = raw
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)) // full width to half width
    .replace(/\u3000/g, ' ');
  text = [...text].map((ch) => TRADITIONAL[SIMPLIFIED.indexOf(ch)] ?? ch).join('');
  for (const [pattern, replacement] of COLLOQUIAL) text = text.replace(pattern, replacement);
  return text.replace(/\s+/g, ' ').trim();
}

/** Two or more Chinese characters are enough to answer in Chinese. */
export function detectLanguage(text: string, fallback: Language): Language {
  return (text.match(/[\u4E00-\u9FFF]/g) ?? []).length >= 2 ? 'zh-HK' : fallback;
}

export function containsSimplifiedOnly(text: string): boolean {
  return [...text].some((ch) => SIMPLIFIED.includes(ch) && !AMBIGUOUS.includes(ch));
}
