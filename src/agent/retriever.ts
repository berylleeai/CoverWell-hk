// Retrieval, the R in RAG: finds the passages that best match a question.
//
//   keyword search (BM25)  always on. Good at exact words. Needs no key.
//   vector search          on when the service has an embedding model. Good at meaning: "reimburse me" finds "claim".
//
// With both, the two rankings are merged, so a passage that does well in either one comes near the top.
import { message, type Embedder } from '@/agent/llm';
import { normaliseText } from '@/lib/normalise';
import type { Clause } from '@/lib/schemas';

export const TOP_K = 4;

export interface Found {
  passages: Clause[];
  /** The best keyword match, when it is a clear one. Safe to show without a language model to judge it. */
  clearMatch: Clause | null;
  byMeaning: boolean;
}

export async function retrieve(query: string, passages: Clause[], embedder: Embedder | null): Promise<Found> {
  const keywords = keywordRanking(query, passages);
  const rankings = [keywords.map((match) => match.passage)];
  let byMeaning = false;
  if (embedder) {
    try {
      rankings.push(await vectorRanking(query, passages, embedder));
      byMeaning = true;
    } catch (error) {
      console.warn('Search is using keywords only:', message(error));
    }
  }
  const best = keywords[0];
  return {
    passages: mergeRankings(rankings).slice(0, TOP_K),
    clearMatch: best && best.coverage >= CLEAR_MATCH ? best.passage : null,
    byMeaning,
  };
}

/** Reciprocal rank fusion. It uses positions, not scores, because the two kinds of score cannot be compared. */
function mergeRankings(rankings: Clause[][]): Clause[] {
  const scores = new Map<Clause, number>();
  for (const ranking of rankings) {
    ranking.forEach((passage, position) => scores.set(passage, (scores.get(passage) ?? 0) + 1 / (60 + position)));
  }
  return [...scores].sort((a, b) => b[1] - a[1]).map(([passage]) => passage);
}

// --- Keyword search ---

const K1 = 1.2; // how quickly repeating a word stops helping
const B = 0.75; // how much long passages are held back

/** How much of the question, by weight of its rare words, a passage must contain to count as a clear match. */
const CLEAR_MATCH = 0.36;

/** BM25: a rare word that appears in a short passage counts most. Passages with no matching word are left out. */
function keywordRanking(query: string, passages: Clause[]) {
  const documents = passages.map((passage) => words(textOf(passage)));
  const averageLength = documents.reduce((sum, doc) => sum + doc.length, 0) / documents.length;
  const asked = [...new Set(words(query))].map((word) => {
    const containing = documents.filter((doc) => doc.includes(word)).length;
    return { word, known: containing > 0, rarity: Math.log(1 + (documents.length - containing + 0.5) / (containing + 0.5)) };
  });
  // An unknown English word is a real sign that the documents do not answer. An unknown Chinese pair is often
  // just two words that happen to touch, such as 後仲 in 之後仲有, so it counts for less.
  const weightOf = ({ word, rarity, known }: (typeof asked)[number]) => (known || /[a-z]/.test(word) ? rarity : rarity / 4);
  const all = asked.reduce((sum, term) => sum + weightOf(term), 0) || 1;

  return passages
    .map((passage, i) => {
      const doc = documents[i]!;
      let score = 0;
      let covered = 0;
      for (const { word, rarity } of asked) {
        const count = doc.filter((w) => w === word).length;
        if (count === 0) continue;
        covered += rarity;
        score += (rarity * count * (K1 + 1)) / (count + K1 * (1 - B + (B * doc.length) / averageLength));
      }
      return { passage, score, coverage: covered / all };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** Both languages go into one index, so a mixed question works. The title counts twice. */
function textOf({ title, text }: Clause): string {
  return `${title} ${title} ${text.en} ${text['zh-HK']}`;
}

const COMMON_WORDS = new Set(
  `a an and are at be by can do does for from get have how i if in is it me mean means my of on or that the there this
  to was what when which who why will with you your long until much many often need feel happen happens now pay cover 什麼 怎樣 可以 是什 之後 仲有 還有 有沒 沒有`.split(/\s+/),
);

/** English words without a plural s, -ed or -ing. Chinese has no spaces, so it is split into overlapping pairs: 等候期 gives 等候, 候期. */
function words(text: string): string[] {
  const clean = normaliseText(text).toLowerCase();
  const english = (clean.match(/[a-z]+(?:-[a-z]+)*/g) ?? []).map((word) => word.replace(/(?<=[^s]{3})s$/, '').replace(/(?<=[a-z]{4})(?:ed|ing)$/, ''));
  const chinese = (clean.match(/[\u4E00-\u9FFF]+/g) ?? []).flatMap((run) =>
    [...run].slice(1).map((ch, i) => run[i]! + ch),
  );
  return [...english, ...chinese].filter((word) => !COMMON_WORDS.has(word));
}

// --- Vector search ---

const MIN_SIMILARITY = 0.3; // below this, a passage is probably about something else
const MAX_REMEMBERED = 3000;

// A policy arrives with every question, so remember its vectors and embed each clause only once.
// In memory only, and the key is the clause's text, so two people with the same policy share the work.
const vectors = new Map<string, number[]>();

async function vectorRanking(query: string, passages: Clause[], { model, embed }: Embedder): Promise<Clause[]> {
  const keyOf = (passage: Clause) => `${model}\n${textOf(passage)}`;
  const missing = passages.filter((passage) => !vectors.has(keyOf(passage)));
  const [queryVector, ...newVectors] = await embed([query, ...missing.map(textOf)]);
  if (vectors.size + missing.length > MAX_REMEMBERED) vectors.clear();
  const known = new Map(passages.map((passage) => [passage, vectors.get(keyOf(passage))]));
  missing.forEach((passage, i) => {
    known.set(passage, newVectors[i]);
    vectors.set(keyOf(passage), newVectors[i]!);
  });

  return passages
    .map((passage) => ({ passage, similarity: cosine(queryVector!, known.get(passage) ?? []) }))
    .filter((match) => match.similarity >= MIN_SIMILARITY)
    .sort((a, b) => b.similarity - a.similarity)
    .map((match) => match.passage);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let lengthA = 0;
  let lengthB = 0;
  a.forEach((x, i) => {
    const y = b[i] ?? 0;
    dot += x * y;
    lengthA += x * x;
    lengthB += y * y;
  });
  return dot / (Math.sqrt(lengthA * lengthB) || 1);
}
