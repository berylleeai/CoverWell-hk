// What the app keeps in this browser. As little as possible: what is not saved cannot leak.
//
//   saved      finished steps and their dates, age group, the text and limits of each policy,
//              and for each paid claim of this policy year only its date, benefit and amount
//   not saved  the files, treatment descriptions, billed amounts, refused and old claims, messages, news, drafts
import { z } from 'zod';
import { PoliciesSchema } from '@/agent/state';
import { paidClaims } from '@/lib/cover';
import { ProfileSchema, type Policy, type Profile } from '@/lib/schemas';

const STORAGE_KEY = 'coverwell-v3';
const OLD_KEYS = ['coverwell-v2', 'coverwell-health-plan'];

/** The parts of a policy that the app still needs after the person has checked it. */
export function onlyWhatIsNeeded(policy: Policy): Policy {
  const claims = policy.claims && paidClaims(policy).map((claim) => ({ ...claim, label: '', billedHKD: null }));
  return { ...policy, claims };
}

// A document in one language has the same words twice. Save them once.
const pack = (policy: Policy) => ({
  ...policy,
  clauses: policy.clauses.map(({ text, ...rest }) => ({ ...rest, text: text.en === text['zh-HK'] ? { en: text.en } : text })),
});
const StoredSchema = z.object({
  profile: ProfileSchema,
  policies: z.preprocess((policies) => (Array.isArray(policies) ? policies.map(unpack) : policies), PoliciesSchema),
});
function unpack(policy: { clauses?: Array<{ text: { en: string } }> }) {
  return { ...policy, clauses: policy.clauses?.map((clause) => ({ ...clause, text: { 'zh-HK': clause.text.en, ...clause.text } })) };
}

export function save(profile: Profile, policies: Policy[]): void {
  try {
    // hasReferral and hasPreAuth belong to one conversation about one treatment, so they are not kept.
    const { ageBand, done } = profile;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ profile: { ageBand, done }, policies: policies.map(pack) }));
  } catch {
    // Storage can be full or blocked. The app still works, but it will not remember.
  }
}

export function load(): z.infer<typeof StoredSchema> | null {
  try {
    for (const key of OLD_KEYS) localStorage.removeItem(key); // earlier versions saved more than this one
    const saved = StoredSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
    return saved.success ? saved.data : null;
  } catch {
    return null;
  }
}

/** Removes the saved data itself, not only what is on the screen. */
export function erase(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was saved.
  }
}

/** For the "About" window, in kilobytes. */
export function savedSize(): number {
  try {
    return Math.ceil((localStorage.getItem(STORAGE_KEY)?.length ?? 0) / 1024);
  } catch {
    return 0;
  }
}
