// Reads a claims record: a CSV file, or a statement with one claim on each line.
import { datesIn } from '@/documents/numbers';
import { benefitTypes, findBenefitType, mentions } from '@/lib/data';
import { normaliseText } from '@/lib/normalise';
import type { Claim } from '@/lib/schemas';

const COLUMNS = {
  date: /date|日期/i,
  label: /treatment|service|benefit|description|type|項目|服務|治療|類別/i,
  billed: /billed|claimed|charge|submitted|bill|費用|申請金額|收費/i,
  paid: /paid|reimburs|settled|approved amount|賠付|賠償|已付/i,
};
const REFUSED = /reject|declin|refus|denied|not paid|不獲|拒絕|被拒/i;

/** Lines without a date and an amount are skipped. A refused claim is kept with nothing paid, so it uses up nothing. */
export function readClaims(text: string): Claim[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = lines.findIndex((line) => line.includes(',') && COLUMNS.date.test(line) && COLUMNS.paid.test(line));
  const claims = header >= 0 ? fromTable(lines.slice(header)) : lines.flatMap((line) => fromLine(line) ?? []);
  return claims.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 500);
}

function fromTable([header, ...rows]: string[]): Claim[] {
  const names = cells(header!);
  const column = (pattern: RegExp) => names.findIndex((name) => pattern.test(name));
  const at = { date: column(COLUMNS.date), label: column(COLUMNS.label), billed: column(COLUMNS.billed), paid: column(COLUMNS.paid) };
  return rows.flatMap((row) => {
    const values = cells(row);
    const date = datesIn(values[at.date] ?? '')[0]?.date;
    const paid = toAmount(values[at.paid]);
    if (!date || paid === null) return [];
    const label = (values[at.label] ?? '').slice(0, 80);
    return [{ date, label, benefitId: benefitOf(label), billedHKD: toAmount(values[at.billed]), paidHKD: REFUSED.test(row) ? 0 : paid }];
  });
}

/** "12 May 2026  Dental scaling  600.00  540.00". The last amount is what was paid. */
function fromLine(line: string): Claim | null {
  const found = datesIn(line)[0];
  if (!found) return null;
  // Take every date out first, so that a year is not read as an amount.
  const rest = datesIn(line).reduce((text, { raw }) => text.replace(raw, ' '), line);
  const amounts = [...rest.matchAll(/(?<![\w-])(?:HK\s*)?\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?(?![\w-])/g)].map((m) => Number(m[1]!.replace(/,/g, '')));
  const paid = amounts.at(-1);
  if (paid === undefined) return null;
  const label = rest.replace(/(?:HK\s*)?\$?\s*\d[\d,]*(?:\.\d{2})?/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return { date: found.date, label, benefitId: benefitOf(label), billedHKD: amounts.length > 1 ? amounts[0]! : null, paidHKD: REFUSED.test(line) ? 0 : paid };
}

function benefitOf(label: string): string | null {
  const text = normaliseText(label).toLowerCase();
  // The wording of a statement is formal, so prefer the words that policies use.
  const formal = benefitTypes.find((type) => type.inPolicy.some((word) => mentions(text, word)));
  return findBenefitType(text)?.cautious ? findBenefitType(text)!.id : (formal ?? findBenefitType(text))?.id ?? null;
}

function toAmount(value: string | undefined): number | null {
  const digits = (value ?? '').replace(/[^\d.]/g, '');
  return digits === '' ? null : Math.round(Number(digits));
}

/** The cells of one CSV line. A cell in quotes may contain a comma: "1,400" */
function cells(line: string): string[] {
  return [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2] ?? '').trim());
}
