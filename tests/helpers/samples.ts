// The sample documents, read exactly as the app reads a real one: PDF -> text -> mask -> clauses -> policy.
import { readFileSync } from 'node:fs';
import { maskPersonalData } from '@/agent/guard';
import { splitClauses } from '@/documents/clauses';
import { pdfPages, plainCharacters } from '@/documents/file-to-text';
import { readClaims } from '@/documents/read-claims';
import { readPolicy } from '@/documents/read-policy';
import type { Policy } from '@/lib/schemas';

async function sample(kind: 'company' | 'personal'): Promise<Policy> {
  const pages = await pdfPages(new Uint8Array(readFileSync(`public/samples/${kind}-policy.pdf`)));
  const { title, clauses } = splitClauses(pages.map((page) => maskPersonalData(plainCharacters(page))), kind);
  return readPolicy(kind, title, clauses);
}

export const claims = readClaims(readFileSync('public/samples/claims.csv', 'utf8'));
export const company: Policy = { ...(await sample('company')), claims };
export const personal: Policy = await sample('personal');
/** 21 December 2026 in Hong Kong. Both sample policies are in force. */
export const now = new Date('2026-12-21T04:00:00Z');
