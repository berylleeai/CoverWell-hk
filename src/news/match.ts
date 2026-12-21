// Decides whether a headline is a reason to do a health step now. Normal code with fixed words.
import type { HealthPlan, PlannedStep } from '@/lib/health-plan';
import type { HealthStep } from '@/lib/schemas';
import type { NewsItem } from '@/news/feeds';

// Avian influenza is a different illness, and the seasonal vaccine is not the answer to it.
// A death is not a reason to put on a calendar page. A reminder should help people, not frighten them.
const NEVER_A_REASON = /avian|禽流感|\bH[579]N?\d?|pass(?:es|ed) away|\bdeaths?\b|\bdie[ds]?\b|fatal|死亡|病逝|離世/i;

/** The newest headline about this step, or null. */
export function newsFor(step: HealthStep, news: NewsItem[]): NewsItem | null {
  return (
    news.find(({ title }) => {
      const text = title.toLowerCase();
      return !NEVER_A_REASON.test(title) && step.newsKeywords.some((word) => text.includes(word));
    }) ?? null
  );
}

export interface TodaysStep {
  step: PlannedStep;
  /** The headline that brought this step forward. */
  because: NewsItem | null;
}

/** Something in the news goes first. Otherwise it is the next step of the year. A finished step never comes back early. */
export function stepForToday(plan: HealthPlan, news: NewsItem[]): TodaysStep | null {
  const inTheNews = plan.steps
    .filter((step) => !step.done)
    .flatMap((step) => {
      const because = newsFor(step, news);
      return because ? [{ step, because }] : [];
    })
    .sort((a, b) => b.because.date.localeCompare(a.because.date));
  return inTheNews[0] ?? (plan.next && { step: plan.next, because: null });
}
