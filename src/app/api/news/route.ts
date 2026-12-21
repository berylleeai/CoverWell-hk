import { errorResponse, isRateLimited } from '@/lib/http';
import { LanguageSchema } from '@/lib/schemas';
import { getNews } from '@/news/feeds';

/** Recent official headlines. An empty list when the feed cannot be reached. */
export async function GET(req: Request) {
  if (isRateLimited(req.headers)) return errorResponse(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  const language = LanguageSchema.safeParse(new URL(req.url).searchParams.get('language'));
  if (!language.success) return errorResponse(400, 'INVALID_REQUEST', 'The request is not valid.');
  return Response.json(await getNews(language.data));
}
