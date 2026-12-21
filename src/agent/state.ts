// Everything the agent remembers.
//
// The browser keeps it and sends it with every message, and the server returns the parts that changed.
// So the server stores nothing, any server can answer the next message, and a test can start
// from any point in a conversation. It comes from the browser, so it is checked like any input.
import { z } from 'zod';
import { PolicySchema, ProfileSchema } from '@/lib/schemas';

const MAX_HISTORY = 10;

export const StateSchema = z.object({
  profile: ProfileSchema,
  /** What the last answer was about, so "what if I have no referral?" makes sense. */
  topic: z.object({ benefitId: z.string(), billHKD: z.number().int().nonnegative().nullable() }).nullable(),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(6000) })).max(MAX_HISTORY),
});
export type ConversationState = z.infer<typeof StateSchema>;
export type ChatMessage = ConversationState['history'][number];

export const MAX_POLICIES = 6;
/** The policies the person added: one from their company, and any others of their own. */
export const PoliciesSchema = z.array(PolicySchema).max(MAX_POLICIES);

export function newConversation(): ConversationState {
  return { profile: ProfileSchema.parse({}), topic: null, history: [] };
}

export function remember(state: ConversationState, ...messages: ChatMessage[]): ConversationState {
  const short = messages.map(({ role, content }) => ({ role, content: content.slice(0, 6000) }));
  return { ...state, history: [...state.history, ...short].slice(-MAX_HISTORY) };
}
