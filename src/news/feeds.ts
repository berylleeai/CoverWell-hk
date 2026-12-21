// Official health news from the Centre for Health Protection, Department of Health.
// The feeds are public and need no key. Nothing about the person is sent.
import type { Language } from '@/lib/schemas';

const SITE = 'https://www.chp.gov.hk';
const FEEDS: Record<Language, string> = {
  en: `${SITE}/rss/pressreleases_en_RSS.xml`,
  'zh-HK': `${SITE}/rss/pressreleases_zh_tw_RSS.xml`,
};
const KEEP_MS = 3 * 60 * 60_000; // ask again after three hours
const RETRY_MS = 5 * 60_000;
const TIMEOUT_MS = 6_000;
const MAX_AGE_DAYS = 14; // the feed can hold items that are years old

export interface NewsItem {
  /** The address of the official page. Also used as the id. */
  url: string;
  /** The official headline. It is never changed, translated or summarised. */
  title: string;
  /** YYYY-MM-DD in Hong Kong. */
  date: string;
}

const cache = new Map<Language, { items: NewsItem[]; until: number }>();

/** Recent headlines, newest first. An empty list when the feed cannot be reached: the app works without news. */
export async function getNews(language: Language, now = new Date()): Promise<NewsItem[]> {
  const saved = cache.get(language);
  if (saved && now.getTime() < saved.until) return saved.items;
  try {
    const res = await fetch(FEEDS[language], { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const items = recent(parseFeed(await res.text()), now);
    cache.set(language, { items, until: now.getTime() + KEEP_MS });
    return items;
  } catch (error) {
    console.warn('Health news could not be loaded:', error instanceof Error ? error.message : 'unknown error');
    const items = recent(saved?.items ?? [], now);
    cache.set(language, { items, until: now.getTime() + RETRY_MS });
    return items;
  }
}

export function recent(items: NewsItem[], now: Date): NewsItem[] {
  const oldest = new Date(now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10);
  return items.filter((item) => item.date >= oldest).sort((a, b) => b.date.localeCompare(a.date));
}

/** RSS is simple enough to read without a library. Items with a missing part or another website are skipped. */
export function parseFeed(xml: string): NewsItem[] {
  return [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const field = (name: string) => plainText(item!.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? '');
    const title = field('title').slice(0, 200);
    const published = new Date(field('pubDate'));
    const url = officialUrl(field('link'));
    if (!title || !url || Number.isNaN(published.getTime())) return [];
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(published);
    return [{ url, title, date }];
  });
}

/** The feed uses short links such as /en/media/116.html. */
function officialUrl(link: string): string | null {
  if (!link) return null;
  try {
    const url = new URL(link, SITE);
    url.protocol = 'https:';
    return url.origin === SITE ? url.href : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function plainText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<!--[\s\S]*?-->|<[^>]+>/g, '')
    .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (match, hex?: string, decimal?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? match;
      const code = hex ? parseInt(hex, 16) : Number(decimal);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}
