// Splits the text of a policy into clauses: the pieces that the agent can search and quote.
// This is the "chunking" step of RAG. A policy has numbered sections, so we split there and not every N characters.
import { benefitTypes, mentions } from '@/lib/data';
import { moneyIn } from '@/documents/numbers';
import type { BenefitType, Clause } from '@/lib/schemas';

const MAX_CLAUSES = 400;
const MAX_LENGTH = 1200;

// "4.3 Physiotherapy", "Section 4", "第四章". A number needs a dot, so "15 visits per year" is not a heading.
const PLAIN_HEADING = /^(?:(?:general |policy )?exclusions?|what is not covered|definitions?|(?:一般)?不保事項|釋義|定義)\s*[:：]?$/i;
const HEADING = /^(?:(?:section|part|article|clause|schedule)\s+(\d{1,3}[a-z]?|[ivx]{1,4}|[a-z])\b|第\s*([\d一二三四五六七八九十]{1,3})\s*[章條部節]|(\d{1,2}\.(?:\d{1,2})?(?:\.\d{1,2})?)\s*(?=[A-Za-z\u4E00-\u9FFF]))/i;

interface Section {
  number: string | null;
  title: string;
  page: number;
  lines: string[];
  /** A table row is complete. Only a line that clearly continues it may follow. */
  isRow?: boolean;
}

export function splitClauses(pages: string[], policyId: string): { title: string; clauses: Clause[] } {
  const sections: Section[] = [];
  let title = '';

  pages.forEach((text, index) => {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      title ||= line.slice(0, 200);
      const row = tableRowAt(lines, i, sections.at(-1));
      if (row) {
        sections.push({ number: null, title: row.title, page: index + 1, lines: row.lines, isRow: true });
        i += row.lines.length - 1;
        continue;
      }
      const heading = line.match(HEADING);
      if (heading) {
        const number = (heading[1] ?? heading[2] ?? heading[3])!.replace(/\.$/, '');
        sections.push({ number, title: line, page: index + 1, lines: [] });
      } else if (PLAIN_HEADING.test(line)) {
        sections.push({ number: null, title: line, page: index + 1, lines: [] });
      } else {
        const current = sections.at(-1);
        if (current && (!current.isRow || /^[a-z0-9(（]/.test(line))) current.lines.push(line);
        else sections.push({ number: null, title: line, page: index + 1, lines: [line] });
      }
    }
  });

  const used = new Map<string, number>();
  const clauses = sections
    .filter((section) => section.lines.length > 0)
    .flatMap((section): Clause[] => {
      const base = `${policyId}:${section.number ?? `p${section.page}`}`;
      const text = bothLanguages(section.lines);
      const parts = Math.max(split(text.en).length, split(text['zh-HK']).length);
      return Array.from({ length: parts }, (_, i) => {
        const count = (used.get(base) ?? 0) + 1;
        used.set(base, count);
        const en = split(text.en)[i] ?? split(text.en).at(-1)!;
        const zh = split(text['zh-HK'])[i] ?? split(text['zh-HK']).at(-1)!;
        return {
          id: count === 1 ? base : `${base}-${count}`,
          title: section.title.slice(0, 300),
          page: section.page,
          text: { en, 'zh-HK': zh },
        };
      });
    })
    .slice(0, MAX_CLAUSES);
  return { title, clauses };
}

const MAX_ROW_LINES = 14;
const SENTENCE = /[.。]$|\b(?:is|are|will|may|must)\b|[。，].*[。，]/;

/**
 * Finds a row of a benefits table. It starts with the name of a benefit and goes on until the next one.
 * Narrow table cells break a row into many short lines: "Physiotherapy", "HK$600 per", "visit", "20 visits", "per year".
 */
function tableRowAt(lines: string[], start: number, current: Section | undefined): { title: string; lines: string[] } | null {
  const type = benefitAtStart(lines, start);
  if (!type) return null;
  // Inside "4.3 Physiotherapy", a line that starts with the same word is only text.
  if (current?.number && !current.isRow && startsWithBenefit(current.title.replace(HEADING, ''), type)) return null;

  let end = start + 1;
  while (end < lines.length && end - start < MAX_ROW_LINES && isCell(lines[end]!)) {
    const next = benefitAtStart(lines, end);
    if (next && next !== type) break;
    end++;
  }
  const row = lines.slice(start, end);
  const firstAmount = row.findIndex((line) => /\d/.test(line));
  if (moneyIn(row.join(' ')).length === 0) return null;
  return { title: row.slice(0, Math.max(1, firstAmount)).join(' '), lines: row };
}

function isCell(line: string): boolean {
  return line.length < 70 && !SENTENCE.test(line) && !HEADING.test(line) && !/exclusion|not covered|不保事項|不受保/i.test(line);
}

/** The name can be broken over two lines: "General practitioner" and "consultation". */
function benefitAtStart(lines: string[], i: number): BenefitType | undefined {
  const line = lines[i]!;
  if (line.length > 160 || SENTENCE.test(line)) return undefined;
  const name = lines[i + 1] && line.length < 40 ? `${line} ${lines[i + 1]}` : line;
  return benefitTypes.find((type) => startsWithBenefit(name, type));
}

function startsWithBenefit(text: string, type: BenefitType): boolean {
  const start = text.trim().toLowerCase();
  return type.inPolicy.some((word) => start.startsWith(word) && mentions(start, word));
}

/** Hong Kong policies often print both languages. Put each line with its own language, and join broken lines. */
function bothLanguages(lines: string[]): { en: string; 'zh-HK': string } {
  const english: string[] = [];
  const chinese: string[] = [];
  let current = english;
  for (const line of lines) {
    const cjk = (line.match(/[\u4E00-\u9FFF]/g) ?? []).length;
    const latin = (line.match(/[A-Za-z]/g) ?? []).length;
    // A line of numbers belongs to whatever came before it.
    if (cjk + latin > 0) current = cjk >= Math.max(1, latin / 3) ? chinese : english;
    current.push(line);
  }
  // A line that ends in "30-" continues with "day" on the next one.
  const en = english.join(' ').replace(/(?<=\w)- (?=[a-z])/g, '-');
  const zh = chinese.join('').trim();
  // Only the name is translated, and the limit is not. Then both languages need the whole text.
  if (/\d/.test(en) !== /\d/.test(zh)) return { en: lines.join(' '), 'zh-HK': lines.join(' ') };
  return { en: en || zh, 'zh-HK': zh || en };
}

/** Cuts a very long section between sentences. */
function split(text: string): string[] {
  const parts: string[] = [];
  for (const sentence of sentencesOf(text)) {
    const last = parts.at(-1);
    if (last && last.length + sentence.length < MAX_LENGTH) parts[parts.length - 1] = last + (/[。！？]$/.test(last) ? '' : ' ') + sentence;
    else parts.push(sentence.slice(0, MAX_LENGTH));
  }
  return parts;
}

/** Sentences of a text, in order. A dot inside "HK$1.5" or "e.g. a scan" does not end one. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[。！？])|(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}
