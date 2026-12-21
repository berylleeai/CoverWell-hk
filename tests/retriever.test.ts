import { describe, expect, it } from 'vitest';
import type { Embedder } from '@/agent/llm';
import { retrieve, TOP_K } from '@/agent/retriever';
import { healthGuide } from '@/lib/data';
import type { Clause } from '@/lib/schemas';
import { company } from './helpers/samples';

const search = (query: string, passages: Clause[] = company.clauses, embedder: Embedder | null = null) => retrieve(query, passages, embedder);
const ids = (passages: Clause[]) => passages.map((passage) => passage.id);

// Test retrieval on its own. If the right passage is not found, nobody can quote the right answer.
const QUESTIONS: Array<[question: string, expected: string]> = [
  ['How much exercise do I need?', 'HG-ACTIVE-01'],
  ['How often should I check my blood pressure?', 'HG-BP-01'],
  ['Why do I need a flu vaccine every year?', 'HG-FLU-01'],
  ['How much salt can I eat?', 'HG-SALT-01'],
  ['Who can I call when I feel stressed?', 'HG-MIND-01'],
  ['一星期要做幾多運動？', 'HG-ACTIVE-01'],
  ['血壓幾耐要度一次？', 'HG-BP-01'],
  ['壓力好大可以搵邊個？', 'HG-MIND-01'],
  ['How do I make a claim?', 'company:8.1'],
  ['Which documents do I need to send?', 'company:8.2'],
  ['How long until I get paid?', 'company:8.3'],
  ['My claim was refused, what now?', 'company:8.4'],
  ['What is a deductible?', 'company:2.1'],
  ['What does co-insurance mean?', 'company:2.2'],
  ['Does the waiting period start again when I renew?', 'company:2.3'],
  ['How do I get a referral letter?', 'company:8.5'],
  ['How do I request pre-authorisation in an emergency?', 'company:8.6'],
  ['Can I add my new baby or my wife?', 'company:9.1'],
  ['What happens when I leave my job?', 'company:9.2'],
  ['點樣申請索償？', 'company:8.1'],
  ['索償要交咩文件同收據？', 'company:8.2'],
  ['索償被拒點算？', 'company:8.4'],
  ['墊底費係咩？', 'company:2.1'],
  ['咩係等候期？', 'company:2.3'],
  ['点样申请预先批核？', 'company:8.6'],
  ['離職之後仲有冇保障？', 'company:9.2'],
];

describe('retriever', () => {
  it(`finds the right passage in the top ${TOP_K} for every question, and first for most`, async () => {
    const missed: string[] = [];
    let first = 0;
    let clear = 0;
    for (const [question, expected] of QUESTIONS) {
      const { passages, clearMatch } = await search(question, expected.startsWith('HG') ? healthGuide : company.clauses);
      if (!ids(passages).includes(expected)) missed.push(`${question} -> ${ids(passages).join(', ')}`);
      if (passages[0]?.id === expected) first += 1;
      if (clearMatch?.id === expected) clear += 1;
    }
    console.log(`Retrieval: ${first} of ${QUESTIONS.length} right passages came first, ${clear} as a clear match.`);
    expect(missed).toEqual([]);
    expect(first / QUESTIONS.length).toBeGreaterThanOrEqual(0.9);
    expect(clear / QUESTIONS.length).toBeGreaterThanOrEqual(0.85);
  });

  it.each(['zebra crossing', 'How do I get a refund for my gym shoes?', 'Can I bring my dog to the clinic on Sunday?', '我可唔可以帶隻狗去診所？'])(
    'has no clear match for "%s"',
    async (question) => expect((await search(question)).clearMatch).toBeNull(),
  );

  it('adds matches by meaning when there is an embedding model, and embeds each clause once', async () => {
    const query = 'reimburse me';
    expect((await search(query)).passages).toEqual([]);

    const calls: number[] = [];
    // A toy model: the query and the payment clause point one way, everything else points the other way.
    const embedder: Embedder = {
      model: 'toy',
      async embed(texts) {
        calls.push(texts.length);
        return texts.map((text) => (text === query || text.includes('When you get paid') ? [1, 0] : [0, 1]));
      },
    };
    const { passages, byMeaning } = await search(query, company.clauses, embedder);
    expect(ids(passages)).toEqual(['company:8.3']);
    expect(byMeaning).toBe(true);
    await search(query, company.clauses, embedder);
    expect(calls).toEqual([company.clauses.length + 1, 1]);
  });

  it('falls back to keywords when the embedding model fails', async () => {
    const broken: Embedder = { model: 'broken', embed: async () => Promise.reject(new Error('down')) };
    const { passages, byMeaning } = await search('How do I make a claim?', company.clauses, broken);
    expect(passages[0]?.id).toBe('company:8.1');
    expect(byMeaning).toBe(false);
  });
});
