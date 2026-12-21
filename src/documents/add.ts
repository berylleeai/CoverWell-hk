// What happens in the browser when somebody adds a document.
import type { PolicyBody } from '@/app/api/policy/route';
import { splitClauses } from '@/documents/clauses';
import { FileError, fileToText } from '@/documents/file-to-text';
import { readClaims } from '@/documents/read-claims';
import { PolicySchema, type Claim, type Policy } from '@/lib/schemas';

/** Reads and masks the file here, then asks the server to find the benefits. Throws an Error whose message is a code. */
export async function policyFromFile(file: File, id: string): Promise<Policy> {
  const { title, clauses } = splitClauses(await fileToText(file), id);
  if (clauses.length === 0) throw new FileError('NO_TEXT');
  const body: PolicyBody = { id, title, clauses };
  const res = await fetch('/api/policy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(res.status === 429 ? 'RATE_LIMITED' : 'UNKNOWN');
  return PolicySchema.parse(await res.json());
}

/** Claims never need a model, so the file is read here and nothing is sent. */
export async function claimsFromFile(file: File): Promise<Claim[]> {
  const claims = readClaims((await fileToText(file)).join('\n'));
  if (claims.length === 0) throw new Error('NO_CLAIMS');
  return claims;
}

export async function sampleFile(name: 'company-policy.pdf' | 'personal-policy.pdf' | 'claims.csv'): Promise<File> {
  const res = await fetch(`/samples/${name}`);
  if (!res.ok) throw new Error('UNKNOWN');
  return new File([await res.blob()], name);
}
