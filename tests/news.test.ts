import { describe, expect, it } from 'vitest';
import { checkDraft, draftReminder, type ReminderFacts } from '@/agent/reminder';
import { lyingLlm, type Llm, type ToolCall } from '@/agent/llm';
import { calendarFile } from '@/lib/calendar';
import { healthSteps } from '@/lib/data';
import { buildHealthPlan } from '@/lib/health-plan';
import { parseFeed, recent } from '@/news/feeds';
import { newsFor, stepForToday } from '@/news/match';

const now = new Date('2026-12-21T04:00:00Z');
const item = (title: string, link: string, date: string) =>
  `<item><title>${title}</title><description><![CDATA[<!---->]]></description><link>${link}</link><pubDate>${date} 00:00:00 +0800</pubDate></item>`;
// The same shape as the real feed: an old item first, short links, empty descriptions and coded characters.
const FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>CHP</title>${[
  item('An alert from long ago about influenza', '/en/media/1.html', 'Wed, 18 Dec 2024'),
  item('Child with severe &#105;nfluenza in hospital &amp; recovering', '/en/media/4.html', 'Sun, 20 Dec 2026'),
  item('<![CDATA[Take care in cold weather]]>', '/en/media/3.html', 'Sat, 19 Dec 2026'),
  item('A link to somewhere else', 'https://evil.example/x', 'Sat, 19 Dec 2026'),
].join('')}</channel></rss>`;
const news = recent(parseFeed(FEED), now);
const step = (id: string) => healthSteps.find((s) => s.id === id)!;
const headline = (title: string) => [{ url: 'https://www.chp.gov.hk/x', title, date: '2026-12-20' }];

describe('official news', () => {
  it('reads recent items, newest first, with their full official address', () => {
    expect(news).toEqual([
      { url: 'https://www.chp.gov.hk/en/media/4.html', title: 'Child with severe influenza in hospital & recovering', date: '2026-12-20' },
      { url: 'https://www.chp.gov.hk/en/media/3.html', title: 'Take care in cold weather', date: '2026-12-19' },
    ]);
  });

  it.each([
    ['CHP records case of severe paediatric influenza infection', true],
    ['兒童感染流感嚴重個案', true],
    ['Human case of avian influenza A(H9N2) reported', false],
    ['密切監測人類感染禽流感個案', false],
    ['Patient with influenza passes away', false],
    ['流感嚴重個案患者病逝', false],
    ['CHP investigates confirmed Mpox case', false],
  ])('decides whether "%s" is a reason for a flu vaccine', (title, expected) => {
    expect(newsFor(step('flu'), headline(title)) !== null).toBe(expected);
  });

  it('brings a step forward, but never one that is done', () => {
    const plan = (done: Record<string, string>) => buildHealthPlan(healthSteps, { ageBand: '50_64', done, policies: [] }, '2026-12-21');
    const bowel = headline('Colorectal cancer screening month begins');
    expect(stepForToday(plan({}), bowel)).toMatchObject({ step: { id: 'bowel' }, because: bowel[0] });
    expect(stepForToday(plan({ bowel: '2026-01-01' }), bowel)).toMatchObject({ step: { id: 'flu' }, because: null });
  });
});

describe('the reminder agent', () => {
  const facts: ReminderFacts = { step: step('flu'), news: news[0]!, language: 'en' };
  const good = "Flu is in the news this week. It is a good time to get this season's vaccine.";

  /** Answers the draft and review calls in turn, and keeps what it was sent. */
  function fakeAgent(...replies: Array<string | string[]>) {
    const requests: string[] = [];
    const llm: Llm = {
      async callTools(request) {
        const reply = replies[requests.length]!;
        requests.push(JSON.stringify(request));
        const call: ToolCall = typeof reply === 'string' ? { name: 'draft', args: { text: reply } } : { name: 'review', args: { unsupported: reply } };
        return [call];
      },
    };
    return { llm, requests };
  }

  it('uses a draft that passes both checks', async () => {
    const { llm, requests } = fakeAgent(good, []);
    expect(await draftReminder(facts, llm)).toEqual({ text: good, draftedBy: 'llm', blocked: 0 });
    expect(requests[0]).toContain('severe influenza');
  });

  it('tries again when the second look finds something the facts do not say', async () => {
    const { llm, requests } = fakeAgent('Flu shots work for ever.', ['Flu shots work for ever.'], good, []);
    expect(await draftReminder(facts, llm)).toEqual({ text: good, draftedBy: 'llm', blocked: 1 });
    expect(requests[2]).toContain('The facts do not say');
  });

  it('uses fixed text when there is no model, when it keeps lying, and when it fails', async () => {
    const broken: Llm = { callTools: async () => Promise.reject(new Error('down')) };
    for (const [llm, blocked] of [[null, 0], [lyingLlm, 2], [broken, 0]] as const) {
      const reminder = await draftReminder(facts, llm);
      expect(reminder).toMatchObject({ draftedBy: 'fixed text', blocked });
      expect(reminder.text).toContain("Remember to get this season's flu vaccine.");
    }
  });

  it.each([
    ['You have 3 days left.', 'number'],
    ['The vaccine is free and your insurance pays.', 'free'],
    ['A shot is guaranteed to protect you.', 'guarantee'],
    ['See www.example.com for details.', 'link'],
    ['記得去打流感針。', 'language'],
    ['Please go. '.repeat(40), 'long'],
  ])('refuses "%s"', (text, reason) => expect(checkDraft(text, facts)).toContain(reason));

  it('accepts Traditional Chinese and refuses Simplified Chinese', () => {
    const chinese: ReminderFacts = { ...facts, language: 'zh-HK' };
    expect(checkDraft('最近有流感消息，記得抽時間接種今季疫苗。', chinese)).toBeNull();
    expect(checkDraft('最近有流感消息，记得抽时间接种今季疫苗。', chinese)).toContain('language');
  });
});

describe('calendar file', () => {
  it('has the right time, an alert, safe text and short lines', () => {
    const file = calendarFile({ id: 'flu', title: '接種今季流感疫苗', text: '記得預約；帶身份證, 謝謝\nhttps://www.chp.gov.hk/a-very-long-address/that-does-not-fit/on-one-line.html', date: '2026-12-22', time: '10:00' }, now);
    expect(file).toContain('DTSTART:20261222T020000Z'); // 10:00 in Hong Kong
    expect(file).toContain('BEGIN:VALARM');
    expect(file).toContain('\\, 謝謝\\n');
    expect(file.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });
});
