import { z } from 'zod';
import { pointToClauses } from '@/agent/point-to-clauses';
import { readPolicy } from '@/documents/read-policy';
import { errorResponse, isRateLimited, logRequest, MAX_DOCUMENT_BYTES, readJson } from '@/lib/http';
import { ClauseSchema, PolicySchema } from '@/lib/schemas';
import { getLlm } from '@/lib/services';

const ROUTE = '/api/policy';

const PolicyBodySchema = z.object({
  id: PolicySchema.shape.id,
  title: z.string().max(200),
  /** The masked text of the document, already split into clauses by the browser. */
  clauses: z.array(ClauseSchema).min(1).max(400),
});
export type PolicyBody = z.infer<typeof PolicyBodySchema>;

/** Reads the benefits and limits of a policy. Nothing is stored: the result goes back to the browser. */
export async function POST(req: Request) {
  const startedAt = Date.now();
  if (isRateLimited(req.headers)) return errorResponse(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');

  const body = PolicyBodySchema.safeParse(await readJson(req, MAX_DOCUMENT_BYTES));
  if (!body.success) {
    logRequest({ route: ROUTE, status: 400, startedAt });
    return errorResponse(400, 'INVALID_REQUEST', 'The request is not valid.');
  }
  const { id, title, clauses } = body.data;
  const byKeyword = readPolicy(id, title, clauses);
  const pointers = await pointToClauses(clauses, byKeyword.benefits.map((benefit) => benefit.id), getLlm());
  const policy = readPolicy(id, title, clauses, pointers);
  logRequest({ route: ROUTE, status: 200, startedAt });
  return Response.json(policy, { headers: { 'Cache-Control': 'no-store' } });
}
