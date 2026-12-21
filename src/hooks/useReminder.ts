import { useEffect, useState } from 'react';
import type { Reminder } from '@/agent/reminder';
import type { ReminderBody } from '@/app/api/reminder/route';
import type { Language } from '@/lib/schemas';
import type { NewsItem } from '@/news/feeds';

/** Official headlines in the language of the screen. null while they load. */
export function useNews(language: Language): NewsItem[] | null {
  const [news, setNews] = useState<{ language: Language; items: NewsItem[] } | null>(null);
  useEffect(() => {
    let current = true;
    fetch(`/api/news?language=${language}`)
      .then((res) => (res.ok ? res.json() : []))
      .catch(() => [])
      .then((items: NewsItem[]) => current && setNews({ language, items }));
    return () => {
      current = false;
    };
  }, [language]);
  return news?.language === language ? news.items : null;
}

/** Asks the reminder agent for a draft. null when it cannot be reached. */
export async function requestDraft(body: ReminderBody): Promise<Reminder | null> {
  try {
    const res = await fetch('/api/reminder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return res.ok ? ((await res.json()) as Reminder) : null;
  } catch {
    return null;
  }
}
