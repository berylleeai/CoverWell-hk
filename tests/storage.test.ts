import { beforeEach, describe, expect, it } from 'vitest';
import { ProfileSchema } from '@/lib/schemas';
import { erase, load, onlyWhatIsNeeded, save } from '@/lib/storage';
import { company, personal } from './helpers/samples';

const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
  });
});
const everything = () => [...saved.values()].join();
const profile = ProfileSchema.parse({ done: { flu: '2026-12-01' }, hasReferral: true });

describe('what the browser keeps', () => {
  it('keeps only paid claims of this year, without the treatment description or the bill', () => {
    const policy = onlyWhatIsNeeded(company);
    expect(policy.claims).toHaveLength(6); // one is from last year, and one was refused
    save(profile, [policy]);
    for (const secret of ['orthopaedic', 'Teeth whitening', '2026-03-19', '1400']) expect(everything()).not.toContain(secret);
    expect(everything()).toContain('1260');
  });

  it('comes back the same, and forgets the referral', () => {
    const policies = [company, { ...personal, id: 'personal-2', name: 'VHIS' }].map(onlyWhatIsNeeded);
    save(profile, policies);
    expect(load()).toEqual({ profile: { ...profile, hasReferral: false }, policies });
  });

  it('saves the text of a document in one language only once', () => {
    const text = 'Only in English.';
    const policy = { ...personal, clauses: [{ ...personal.clauses[0]!, text: { en: text, 'zh-HK': text } }] };
    save(profile, [policy]);
    expect(everything().split(text)).toHaveLength(2);
    expect(load()?.policies[0]?.clauses[0]?.text['zh-HK']).toBe(text);
  });

  it('removes everything, and what older versions saved', () => {
    saved.set('coverwell-v2', 'old');
    save(profile, [personal]);
    load();
    erase();
    expect(saved.size).toBe(0);
  });
});
