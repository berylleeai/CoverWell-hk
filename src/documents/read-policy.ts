// Reads the numbers and rules out of a policy's clauses. Normal code, so every value can be traced to a clause.
//
// A language model may point to the clause about a benefit that the keywords missed. It never reads a number:
// the same code reads the clause either way. The person checks the result before it is used.
import { COUNT, datesIn, moneyIn, toCount } from '@/documents/numbers';
import { benefitTypes, mentions } from '@/lib/data';
import type { Benefit, BenefitType, Clause, Policy } from '@/lib/schemas';

/** benefit id -> clause id, from the language model. */
export type Pointers = Record<string, string>;

const EXCLUDED = /\bexclu(?:ded|sions?)\b|not covered|not payable|no benefit (?:is|will be) pa(?:id|yable)|不保事項|不受保|不在保障|不予保障|不會賠償|除外/i;
const NO_REFERRAL = /(?:\bno\b|\bnot\b|without)[^.]{0,20}referral|referral[^.]{0,20}(?:not required|not needed)|(?:無須|毋須|不需|無需)[^。，]{0,14}(?:轉介|推薦)/i;
const REFERRAL = /referral|referred by|轉介|推薦信/i;
const NO_PREAUTH = /(?:\bno\b|\bnot\b|without)[^.]{0,20}(?:pre-?authori[sz]ation|prior approval)|(?:無須|毋須|不需|無需)[^。，]{0,14}(?:預先批核|事先批核)/i;
const PREAUTH = /pre-?authori[sz]ation|pre-?approval|prior approval|預先批核|事先批核|預先批准/i;
const PER_VISIT = /per (?:visit|consultation|session|treatment|day)|(?:each|a) (?:visit|consultation|session)|每次|每日/i;
/** A limit for something the app cannot count, such as "per disability". Or a table whose cells were mixed up. */
const OTHER_LIMIT = /^\s*(?:per|for each|each)\s+(?:disability|confinement|illness|injury|admission|condition|surgery|operation|\d)|^\s*(?:每宗|每項|每種|每次住院)/i;
const ASK_INSURER = /depends on|subject to (?:underwriting|endorsement)|confirm with|視乎|向保險公司確認/i;

export function readPolicy(id: string, title: string, clauses: Clause[], pointers: Pointers = {}): Policy {
  return {
    id,
    kind: id === 'company' ? 'company' : 'personal',
    name: null,
    title,
    ...readTerms(clauses),
    benefits: benefitTypes.flatMap((type) => readBenefit(type, clauses, pointers[type.id]) ?? []),
    clauses,
    claims: null,
  };
}

/** Is this a clause worth reading for benefits? Definitions and how-to sections are not. */
export function hasRule({ title, text }: Clause): boolean {
  const all = `${title} ${text.en} ${text['zh-HK']}`;
  return moneyIn(all).length > 0 || EXCLUDED.test(all) || visitsIn(all) !== null;
}

function readBenefit(type: BenefitType, clauses: Clause[], pointer: string | undefined): Benefit | null {
  const found = clauses
    .map((clause) => ({ clause, score: relevance(type, clause) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ clause }) => clause);
  const pointed = clauses.find((clause) => clause.id === pointer && hasRule(clause));
  const main = found[0] ?? pointed;
  if (!main) return null;

  const text = `${main.text.en}\n${main.text['zh-HK']}`;
  const excluded = EXCLUDED.test(`${main.title}\n${text}`);
  const amounts = moneyIn(main.text.en).length > 0 ? moneyIn(main.text.en) : moneyIn(main.text['zh-HK']);
  const perVisit = amounts.find(({ before, after }) => PER_VISIT.test(after.slice(0, 26)) || /每次[^，。]{0,8}$/.test(before));
  const perYear = amounts.find((amount) => amount !== perVisit);
  const visitsPerYear = visitsIn(main.text.en) ?? visitsIn(main.text['zh-HK']);
  const waiting = text.match(new RegExp(`${COUNT}[- ]day waiting|waiting period of ${COUNT} days|${COUNT}\\s*[日天]等候期`, 'i'));

  // Another clause excludes the same thing, such as "dental care" in the limits and "dental implants" in the exclusions.
  const alsoExcluded = excluded ? undefined : found.slice(1).find((clause) => EXCLUDED.test(`${clause.title} ${clause.text.en}`));
  const saysNothing = !perVisit && !perYear && visitsPerYear === null;
  const cannotCount = amounts.some(({ after }) => OTHER_LIMIT.test(after));

  return {
    id: type.id,
    clauseIds: [main, ...(alsoExcluded ? [alsoExcluded] : [])].map((clause) => clause.id),
    perVisitHKD: excluded ? null : (perVisit?.amount ?? null),
    perYearHKD: excluded ? null : (perYear?.amount ?? null),
    visitsPerYear: excluded ? null : visitsPerYear,
    needsReferral: REFERRAL.test(text) && !NO_REFERRAL.test(text),
    needsPreAuth: PREAUTH.test(text) && !NO_PREAUTH.test(text),
    waitingDays: waiting ? toCount((waiting[1] ?? waiting[2] ?? waiting[3])!) : 0,
    excluded,
    unclear: !excluded && (saysNothing || cannotCount || Boolean(alsoExcluded) || (type.cautious && ASK_INSURER.test(text))),
  };
}

/** A clause named after the benefit counts most. A clause that only mentions it needs a rule of its own. */
function relevance(type: BenefitType, clause: Clause): number {
  const title = clause.title.toLowerCase();
  const text = `${clause.text.en} ${clause.text['zh-HK']}`.toLowerCase();
  const inTitle = type.inPolicy.some((word) => mentions(title, word));
  // The first words say what the clause is about: "Physiotherapy is covered up to ..."
  const inOpening = type.inPolicy.some((word) => mentions(text.slice(0, 60), word));
  const inExclusions = EXCLUDED.test(clause.title) && type.inPolicy.some((word) => mentions(text, word));
  if (!inTitle && !inOpening && !inExclusions) return 0;
  if (!hasRule(clause) && !(inTitle && (type.cautious || REFERRAL.test(text)))) return 0;
  return (inTitle ? 4 : 0) + (inOpening ? 2 : 0) + (inExclusions ? 1 : 0) + (moneyIn(text).length > 0 ? 2 : 0);
}

/** How many visits a year: "up to 15 visits per policy year", "once a year", "每保單年度最多十五次" */
export function visitsIn(text: string): number | null {
  const year = '(?:per|a|each|every) (?:policy |benefit )?year';
  const english =
    text.match(new RegExp(`\\b${COUNT} (?:visits?|sessions?|consultations?|treatments?|times)\\b[^.]{0,16}${year}`, 'i')) ??
    text.match(new RegExp(`\\b(one)\\b[^.]{0,50}${year}`, 'i'));
  if (english) return toCount(english[1]!);
  if (new RegExp(`\\bonce ${year}`, 'i').test(text)) return 1;
  const chinese = text.match(new RegExp(`每(?:保單)?(?:年度|年)[^。，；]{0,10}?${COUNT}次`));
  return chinese ? toCount(chinese[1]!) : null;
}

/** The rules for the whole policy. They are read from the clause that states the policy year or the annual limit. */
function readTerms(clauses: Clause[]) {
  const texts = clauses.flatMap(({ text }) => [text.en, ...(text['zh-HK'] === text.en ? [] : [text['zh-HK']])]);
  const first = <T>(read: (text: string) => T | null): T | null => {
    for (const text of texts) {
      const value = read(text);
      if (value !== null) return value;
    }
    return null;
  };
  const amountAfter = (label: RegExp) => (text: string) => {
    const match = text.match(label);
    return match ? (moneyIn(text.slice(match.index! + match[0].length).slice(0, 60))[0]?.amount ?? null) : null;
  };
  const percent = (text: string) => {
    const match =
      text.match(/(?:co-?insurance|co-?payment|共同保險|共保)(?!\s*(?:cap|上限))[^.%。]{0,50}?(\d{1,3})\s*%/i) ??
      text.match(/(\d{1,3})\s*%\s*(?:co-?insurance|co-?payment|共同保險|共保)/i);
    if (match) return Number(match[1]);
    if (/no co-?insurance|co-?insurance:?\s*(?:nil|none)|不設共同保險/i.test(text)) return 0;
    const reimbursed = text.match(/(\d{2,3})\s*%\s*(?:reimbursement|reimbursed)|reimburse\w*[^.%]{0,20}?(\d{2,3})\s*%|賠償率[^%]{0,8}?(\d{2,3})\s*%/i);
    return reimbursed ? 100 - Number(reimbursed[1] ?? reimbursed[2] ?? reimbursed[3]) : null;
  };
  const period = (text: string) => {
    const match = text.match(/policy (?:year|period)|period of (?:cover|insurance)|保單年度|保障期|保單有效期/i);
    const dates = match ? datesIn(text.slice(match.index!, match.index! + 90)) : [];
    return dates.length >= 2 && dates[0]!.date < dates[1]!.date ? { start: dates[0]!.date, end: dates[1]!.date } : null;
  };

  const year = first(period);
  return {
    yearStart: year?.start ?? null,
    yearEnd: year?.end ?? null,
    annualLimitHKD: first(amountAfter(/(?:overall |total )?annual (?:benefit )?limit|maximum benefit per (?:policy )?year|全年(?:總)?(?:賠償|保障)?限額|每年(?:總|最高)(?:賠償|保障)?限?額/i)),
    deductibleHKD: first((text) =>
      /(?:no|zero) deductible|deductible:?\s*(?:nil|none|zero)|(?:不設|沒有|無)墊底費/i.test(text)
        ? 0
        : amountAfter(/(?:annual )?deductible|墊底費|自付額/i)(text),
    ),
    coInsurancePct: first(percent),
    coInsuranceCapHKD: first(amountAfter(/cap on co-?(?:insurance|payment)|co-?(?:pay|payment|insurance) cap|共保上限|自付上限/i)),
  };
}
