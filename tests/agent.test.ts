import { describe, expect, it } from 'vitest';
import { runTurn, type AgentEvent } from '@/agent/agent';
import { lyingLlm, type Llm, type ToolCall } from '@/agent/llm';
import { newConversation, type ConversationState } from '@/agent/state';
import type { Card } from '@/agent/tools';
import type { Language, Policy } from '@/lib/schemas';
import { company, now, personal } from './helpers/samples';

const start = newConversation();
const MRI = 'I have a GP referral. Is my HK$8,000 knee MRI covered?';
const QUOTE = "It's about 8000";

async function say(message: string, state = start, llm: Llm | null = null, language: Language = 'en', policies: Policy[] = [personal]) {
  const events: AgentEvent[] = [];
  for await (const event of runTurn(message, state, { policies, llm, language, now })) events.push(event);
  const cards = events.flatMap((event) => (event.type === 'card' ? [event.card] : []));
  const text = events.flatMap((event) => (event.type === 'sentence' ? [event.text] : [])).join(' ');
  const done = events.find((event) => event.type === 'done');
  const error = events.find((event) => event.type === 'error');
  return { events, cards, text, error, state: done?.state ?? state, trace: done?.trace };
}

/** Sends messages one after another and passes the state along, like the chat screen does. */
async function converse(messages: string[], language: Language = 'en') {
  let state: ConversationState = start;
  const answers: string[] = [];
  for (const message of messages) {
    const turn = await say(message, state, null, language);
    state = turn.state;
    answers.push(summary(turn.cards[0]));
  }
  return answers;
}

function summary(card: Card | undefined): string {
  if (card?.kind !== 'verdict') return card?.kind ?? 'nothing';
  return card.breakdown ? `${card.verdictId}, you pay ${card.breakdown.youPayHKD}` : card.verdictId;
}

/** Replies with the given tool calls in order, and remembers what it was sent. */
function fakeLlm(...replies: Array<ToolCall[] | Error>) {
  const requests: string[] = [];
  const llm: Llm = {
    async callTools(request) {
      requests.push(JSON.stringify(request));
      const reply = replies[requests.length - 1] ?? new Error('No more replies');
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
  return { llm, requests };
}

const nothingSaid = { billHKD: null, referral: null, preAuth: null, policy: null };
const checkMri = (args = {}): ToolCall[] => [
  { name: 'check_benefit', args: { ...nothingSaid, benefitId: 'imaging', ...args } },
];
describe('conversation', () => {
  it('remembers the topic, the bill and the referral', async () => {
    expect(
      await converse(['Is my knee MRI covered?', 'What if I have a GP referral?', QUOTE, "And if I don't have a referral?"]),
    ).toEqual(['referral_likely_needed', 'likely_covered', 'likely_covered, you pay 2000', 'referral_likely_needed, you pay 8000']);
  });

  it('does the same in Cantonese', async () => {
    expect(
      await converse(['我想照膝頭 MRI，有冇得賠？', '我有醫生轉介信', '大約 8000 蚊', '咁如果冇轉介信呢？'], 'zh-HK'),
    ).toEqual(['referral_likely_needed', 'likely_covered', 'likely_covered, you pay 2000', 'referral_likely_needed, you pay 8000']);
  });

  it('does not mistake a new topic for a follow-up', async () => {
    expect(await converse([MRI, 'What about a gym membership for HK$500?'])).toEqual([
      'likely_covered, you pay 2000',
      'not_found',
    ]);
  });

  it('forgets the bill when the topic changes', async () => {
    expect((await converse([MRI, 'And a colonoscopy?']))[1]).toBe('preauth_likely_needed');
  });

  it('asks when it cannot tell what a follow-up means', async () => {
    expect((await converse(['Is my knee MRI covered?', "And if I don't?"]))[1]).toBe('message');
    expect((await converse(['Is my knee MRI covered?', 'How much would I pay?']))[1]).toBe('referral_likely_needed');
  });

  it('answers a greeting and a question about the whole plan', async () => {
    expect(await converse(['Hello!', 'What does my plan cover?', '呢份計劃包啲咩？'])).toEqual(['message', 'remaining', 'remaining']);
  });
});

describe('health companion', () => {
  const ask = (message: string, state = start, llm: Llm | null = null) => say(message, state, llm, 'en', [company]);

  it('says what to do next, and moves on when a step is done', async () => {
    const first = await ask('What should I do for my health this year?');
    expect(first.text).toContain('5 things');
    expect(first.text).toContain("get this season's flu vaccine");
    const second = await ask('I had my flu shot last week', first.state);
    expect(second.text).toContain('1 of 5 things');
    expect(second.state.profile.done).toEqual({ flu: '2026-12-21' });
  });

  it.each([
    ['我今日洗咗牙', 'dental'],
    ['我上個月做咗身體檢查', 'checkup'],
    ['I checked my blood pressure and got it done at the clinic', 'blood_pressure'],
  ])('ticks off "%s"', async (message, stepId) => {
    expect((await ask(message)).state.profile.done).toEqual({ [stepId]: '2026-12-21' });
  });

  it.each(['Should I get a flu shot?', "I haven't had my flu shot", '我未打流感針'])('does not tick off "%s"', async (message) => {
    expect((await ask(message)).state.profile.done).toEqual({});
  });

  it('makes a plan for a parent and leaves your own plan alone', async () => {
    const { cards, state } = await ask('Make a plan for my mum, she is 70');
    expect(cards[0]).toMatchObject({ kind: 'plan', forFamily: true, plan: { expiring: null } });
    expect(state.profile).toEqual(start.profile);
  });

  it('answers a general health question from an official source', async () => {
    const { text, cards } = await ask('How much exercise do I need?');
    expect(text).toContain('150 to 300 minutes');
    expect(cards[0]?.kind === 'quotes' && cards[0].quotes[0]?.clause.sourceUrl).toContain('who.int');
  });

  it.each([
    ["I have chest pain and can't breathe", '999'],
    ['I want to die', '18111'],
    ['我唔想活落去', '18111'],
  ])('sends "%s" to real help, without asking the model', async (message, number) => {
    const { llm, requests } = fakeLlm(checkMri());
    const { text, trace } = await ask(message, start, llm);
    expect(text).toContain(number);
    expect(trace?.tools).toEqual(['get_help']);
    expect(requests).toHaveLength(0);
  });

  it('offers a reminder for the right step', async () => {
    expect((await ask('Remind me to get my flu shot')).cards[0]).toEqual({ kind: 'reminder', stepId: 'flu' });
    expect((await ask('提我量血壓')).cards[0]).toEqual({ kind: 'reminder', stepId: 'blood_pressure' });
    expect((await ask('Remind me to use my health care voucher')).text).toContain('not on your health list');
  });

  it('shows official headlines, and says so when they cannot be loaded', async () => {
    expect((await ask('Any health news?')).text).toContain('could not load');
    const items = [{ url: 'https://www.chp.gov.hk/x', title: 'Take care in cold weather', date: '2026-12-19' }];
    const events: AgentEvent[] = [];
    for await (const event of runTurn('有咩健康消息？', start, { policies: [], llm: null, language: 'zh-HK', now, news: async () => items })) events.push(event);
    expect(events[0]).toEqual({ type: 'card', card: { kind: 'news', items } });
  });

  it('gives no other answer when the model asks for help', async () => {
    const plan: ToolCall[] = [...checkMri(), { name: 'get_help', args: { kind: 'distress' } }];
    const { trace } = await ask('Everything is too much and I cannot go on', start, fakeLlm(plan).llm);
    expect(trace?.tools).toEqual(['get_help']);
  });

  it('never tries to diagnose', async () => {
    expect((await ask('I have had a headache for two days')).text).toContain('see a doctor');
  });
});

describe('without a language model', () => {
  it.each([
    ['I had my flu shot last week. How much exercise do I need?', ['mark_done', 'search_documents']],
    ['我上星期打咗流感針。一星期要做幾多運動？', ['mark_done', 'search_documents']],
    ['Hello! How much exercise do I need?', ['search_documents']],
    // One request in two sentences stays together.
    ['I have a GP referral. Is my HK$8,000 knee MRI covered?', ['check_benefit']],
    ['Can I get my teeth cleaned? It costs HK$900.', ['check_benefit']],
    ['Make a plan for my mum. She is 70.', ['make_health_plan']],
  ])('uses the right tools for "%s"', async (message, expected) => {
    const { trace } = await say(message, start, null, 'en', [company]);
    expect(trace?.tools).toEqual(expected);
  });

  it('does everything a two-part message asks', async () => {
    const { text, state } = await say(
      'I had my flu shot last week. How much exercise do I need?',
      start, null, 'en', [company],
    );
    expect(state.profile.done).toEqual({ flu: '2026-12-21' });
    expect(text).toContain('150 to 300 minutes');
  });

  it('sends the card before the words, and the new state last', async () => {
    const { events, text } = await say(MRI);
    expect(events[0]?.type).toBe('card');
    expect(events.at(-1)?.type).toBe('done');
    expect(text).toContain('you pay about HK$2,000');
  });

  it('shows no amounts without a bill, and says that it needs one', async () => {
    const { cards, text } = await say('How much is a knee MRI if I have a referral?');
    expect(cards[0]).toMatchObject({ verdictId: 'likely_covered', breakdown: null, needsBill: true });
    expect(text).not.toContain('you pay');
  });

  it('lets an exclusion win over a covered benefit', async () => {
    expect(summary((await say('Is cosmetic surgery covered?')).cards[0])).toBe('likely_excluded');
  });
});

describe('planning with a language model', () => {
  it('understands wording that has no keyword', async () => {
    const message = 'My doctor wrote me a letter for a picture of the inside of my leg';
    expect(summary((await say(message)).cards[0])).toBe('not_found');
    const { cards, trace } = await say(message, start, fakeLlm(checkMri({ referral: true })).llm);
    expect(summary(cards[0])).toBe('likely_covered');
    expect(trace?.plannedBy).toBe('llm');
  });

  it('answers two questions in one message', async () => {
    const plan: ToolCall[] = [...checkMri(), { name: 'make_health_plan', args: { forFamily: true, ageBand: '65_75' } }];
    const { cards, trace } = await say('Is my MRI covered, and what can my 70-year-old mum use?', start, fakeLlm(plan).llm);
    expect(cards.map((card) => card.kind)).toEqual(['verdict', 'plan']);
    expect(trace?.tools).toEqual(['check_benefit', 'make_health_plan']);
  });

  it('sees earlier messages', async () => {
    const { state } = await say(MRI);
    const { llm, requests } = fakeLlm(checkMri());
    await say('And for the other knee?', state, llm);
    expect(requests[0]).toContain('knee MRI covered');
  });

  it('ignores a bill that the person never mentioned', async () => {
    const invented = await say('Is my MRI covered?', start, fakeLlm(checkMri({ billHKD: 500, referral: true })).llm);
    expect(summary(invented.cards[0])).toBe('likely_covered');
    const real = await say(MRI, start, fakeLlm(checkMri({ billHKD: 8000, referral: true })).llm);
    expect(summary(real.cards[0])).toBe('likely_covered, you pay 2000');
  });

  it('cannot be talked past an exclusion', async () => {
    const { cards } = await say('Is my cosmetic botox covered?', start, fakeLlm(checkMri({ referral: true })).llm);
    expect(summary(cards[0])).toBe('likely_excluded');
  });

  it.each([
    ['an unknown tool', [{ name: 'approve_claim', args: {} }]],
    ['wrong arguments', [{ name: 'check_benefit', args: { benefitId: 42 } }]],
    ['no tool', []],
    ['an error', new Error('down')],
  ])('uses the rules after %s', async (_name, reply) => {
    const { cards, trace } = await say(MRI, start, fakeLlm(reply).llm);
    expect(summary(cards[0])).toBe('likely_covered, you pay 2000');
    expect(trace?.plannedBy).toBe('rules');
  });
});

describe('answers are quotes', () => {
  const question = 'How do I make a claim?';
  const plan: ToolCall[] = [{ name: 'search_documents', args: { query: question, source: 'my_policy', policy: null } }];
  const pick = (...sentenceIds: string[]): ToolCall[] => [{ name: 'quote', args: { sentenceIds } }];

  it('quotes the clause word for word when there is no model', async () => {
    const { cards, text, trace } = await say(question);
    expect(cards[0]).toMatchObject({ kind: 'quotes', quotes: [{ clause: { id: 'personal:6.1', page: expect.any(Number) } }] });
    expect(text).toContain('within 180 days of leaving hospital');
    expect(trace?.search).toEqual({ chosenBy: 'keywords', blocked: 0, byMeaning: false });
    expect((await say('點樣申請索償？', start, null, 'zh-HK')).text).toContain('180 日');
  });

  it('lets the model choose sentences by number, and shows only those', async () => {
    const { llm, requests } = fakeLlm(plan, pick('S2'));
    const { cards, trace } = await say(question, start, llm, 'en', [company]);
    expect(requests[1]).toContain('Send it within 90 days');
    expect(cards[0]).toMatchObject({ kind: 'quotes', quotes: [{ sentences: ['Send it within 90 days of the treatment.'] }] });
    expect(trace?.search?.chosenBy).toBe('llm');
  });

  it('says that it found nothing when the model finds no answer', async () => {
    const { text, cards } = await say(question, start, fakeLlm(plan, pick()).llm);
    expect(cards[0]?.kind).toBe('message');
    expect(text).toContain('I will not guess');
  });

  it('never shows words that a model made up', async () => {
    for (const message of [question, MRI]) {
      const { events, trace } = await say(message, start, lyingLlm);
      expect(trace?.blocked).toBeGreaterThan(0);
      expect(JSON.stringify(events)).not.toContain('999,999');
    }
    const invented = await say(question, start, fakeLlm(plan, pick('You will get HK$5,000 today.')).llm);
    expect(invented.trace?.blocked).toBe(1);
    expect(invented.text).toContain('within 180 days');
    expect(invented.text).not.toContain('5,000');
  });

  it('answers "not found" from a policy that says nothing about it', async () => {
    const { cards, text } = await say('Does it cover a gym membership?');
    expect(cards[0]).toMatchObject({ kind: 'verdict', verdictId: 'not_found', clauses: [] });
    expect(text).toContain('could not find this in your personal policy');
  });

  it('quotes a section that mentions something the app has no name for', async () => {
    const ambulance = { id: 'personal:9.9', title: '9.9 Ambulance', page: 4, text: { en: 'An ambulance ride to hospital is paid in full.', 'zh-HK': '救護車送院費用全數賠償。' } };
    const policy = { ...personal, clauses: [...personal.clauses, ambulance] };
    for (const message of ['Is an ambulance ride covered?', 'Does it pay for an ambulance?']) {
      expect((await say(message, start, null, 'en', [policy])).text).toContain('An ambulance ride to hospital is paid in full.');
    }
  });
});

describe('policies and claims', () => {
  it('will not talk about cover without a policy, and still helps with health', async () => {
    for (const message of ['Is my MRI covered?', 'How do I make a claim?', 'How many physio visits do I have left?']) {
      const { cards, text } = await say(message, start, null, 'en', []);
      expect(cards[0]?.kind).toBe('add_policy');
      expect(text).toContain('I will not guess');
    }
    expect((await say('How much exercise do I need?', start, null, 'en', [])).text).toContain('150 to 300 minutes');
  });

  it('checks both policies and keeps them apart', async () => {
    const { cards, text } = await say('Is my knee MRI covered? I have a GP referral.', start, null, 'en', [company, personal]);
    expect(cards).toMatchObject([
      { policy: { id: 'company' }, verdictId: 'preauth_likely_needed' },
      { policy: { id: 'personal' }, verdictId: 'likely_covered' },
    ]);
    expect(text).toContain('Company policy: pre-authorisation');
    const one = await say('Is an MRI covered by my personal policy?', start, null, 'en', [company, personal]);
    expect(one.cards).toHaveLength(1);
  });

  it('quotes both policies, because their deadlines differ', async () => {
    const { cards, text } = await say('How do I make a claim?', start, null, 'en', [company, personal]);
    expect(cards).toHaveLength(2);
    expect(text).toContain('Your company policy says');
    expect(text).toContain('within 90 days');
    expect(text).toContain('Your personal policy says');
    expect(text).toContain('within 180 days');
    const one = await say('How do I claim on my personal policy?', start, null, 'en', [company, personal]);
    expect(one.text).not.toContain('90 days');
    const missing = await say('What happens when I leave my job?', start, null, 'en', [company, personal]);
    expect(missing.text).toContain('last working day');
    expect(missing.text).toContain('I did not find it in your personal policy.');
  });

  it('handles more than one personal policy, each by its own name', async () => {
    const rename = (id: string) => id.replace('personal:', 'personal-2:');
    const second: Policy = {
      ...personal,
      id: 'personal-2',
      name: 'My VHIS',
      clauses: personal.clauses.map((clause) => ({ ...clause, id: rename(clause.id) })),
      benefits: personal.benefits.map((b) => ({ ...b, clauseIds: b.clauseIds.map(rename) })),
    };
    const { cards, text } = await say('Is my MRI covered?', start, null, 'en', [company, personal, second]);
    expect(cards).toMatchObject([{ policy: { id: 'company' } }, { policy: { id: 'personal' } }, { policy: { id: 'personal-2' } }]);
    expect(text).toContain('My VHIS: a referral is likely needed');
    expect((await say('Is dental covered?', start, null, 'en', [company, personal, second])).text).toContain('I did not find it in your personal policy or My VHIS.');
  });

  it('says how many visits are left', async () => {
    const { text, state } = await say('How many physio visits do I have left?', start, null, 'en', [company, personal]);
    expect(text).toContain('11 of 15 visits left');
    expect(text).toContain('31 March 2027');
    expect(state.topic?.benefitId).toBe('physio');
    expect((await say('我仲有幾多次物理治療？', start, null, 'zh-HK', [company])).text).toContain('仲有 11 次');
  });

  it('says that it cannot know what is left without a claims record', async () => {
    const { text } = await say('How many physio visits do I have left?', start, null, 'en', [{ ...company, claims: null }]);
    expect(text).toContain('15 visits a year');
    expect(text).toContain('I do not have your claims record');
  });
});

describe('input guardrail', () => {
  const HKID = 'My HKID is A123456(7), is my MRI covered?';

  it('sends nothing to the model when it blocks a message', async () => {
    const { llm, requests } = fakeLlm(checkMri());
    const { error, state } = await say(HKID, start, llm);
    expect(error).toMatchObject({ code: 'IDENTIFIER_HKID' });
    expect(requests).toHaveLength(0);
    expect(state.history).toHaveLength(0);
  });

  it('also checks the history, because it comes from the browser', async () => {
    const state: ConversationState = { ...start, history: [{ role: 'user', content: HKID }] };
    expect((await say('And the cost?', state)).error).toMatchObject({ code: 'IDENTIFIER_HKID' });
  });
});
