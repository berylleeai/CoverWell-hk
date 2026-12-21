// Turns a file into plain text, inside the browser. The file itself is never uploaded.
import { maskPersonalData } from '@/agent/guard';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 120;

export type FileProblem = 'TOO_LARGE' | 'WRONG_TYPE' | 'NO_TEXT' | 'UNREADABLE';
export class FileError extends Error {
  constructor(readonly problem: FileProblem) {
    super(problem);
  }
}

/** The text of each page, with names, HKID numbers, phone numbers and policy numbers masked. */
export async function fileToText(file: File): Promise<string[]> {
  if (file.size > MAX_BYTES) throw new FileError('TOO_LARGE');
  const isPdf = /\.pdf$/i.test(file.name);
  if (!isPdf && !/\.(txt|csv)$/i.test(file.name)) throw new FileError('WRONG_TYPE');

  let pages: string[];
  try {
    pages = isPdf ? await pdfPages(new Uint8Array(await file.arrayBuffer())) : [await file.text()];
  } catch {
    throw new FileError('UNREADABLE'); // damaged, or locked with a password
  }
  const clean = pages.map((page) => maskPersonalData(plainCharacters(page)));
  // A scan or a photo has pages but no text.
  if (clean.join('').trim().length < 20) throw new FileError('NO_TEXT');
  return clean;
}

export async function pdfPages(data: Uint8Array): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import('unpdf'); // large, so load it only when it is needed
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  return text.slice(0, MAX_PAGES);
}

/** PDFs often store 月 as the look-alike symbol ⽉ (a Kangxi radical). Without this, no keyword would match. */
export function plainCharacters(text: string): string {
  return text.replace(/[\u2E80-\u2FDF\uF900-\uFAFF]/g, (ch) => ch.normalize('NFKC')).replace(/\u00A0/g, ' ');
}
