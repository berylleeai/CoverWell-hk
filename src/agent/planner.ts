// Turns a message into tool calls. The model chooses when there is one. The rules choose when there is not.
import { plannerInstructions } from '@/agent/instructions';
import { message as reason, type Llm, type ToolCall } from '@/agent/llm';
import { amountsIn, planByRules, urgentHelp } from '@/agent/rules';
import type { ConversationState } from '@/agent/state';
import { CheckBenefitArgs, tools } from '@/agent/tools';
import { findBenefitType } from '@/lib/data';
import type { Policy } from '@/lib/schemas';

const MAX_CALLS = 3;

export interface Plan {
  calls: ToolCall[];
  source: 'llm' | 'rules';
  /** How many calls from the model were dropped. */
  blocked: number;
}

/** `message` must be normalised. Every call in the result has a known tool and valid arguments. */
export async function planTurn(message: string, state: ConversationState, policies: Policy[], llm: Llm | null): Promise<Plan> {
  const text = message.toLowerCase();

  // Safety first. Known danger signs never wait for a model, and no other tool runs with them.
  const urgent = urgentHelp(text);
  if (urgent) return { calls: [urgent], source: 'rules', blocked: 0 };

  const fallback: Plan = { calls: planByRules(text, state).slice(0, MAX_CALLS), source: 'rules', blocked: 0 };
  if (!llm) return fallback;

  try {
    const proposed = (
      await llm.callTools({
        instructions: plannerInstructions(policies, state),
        messages: [...state.history, { role: 'user', content: message }],
        tools,
      })
    ).slice(0, MAX_CALLS);
    const checked = proposed.flatMap((call) => checkCall(call, text, state));
    const blocked = proposed.length - checked.length;
    const unique = checked.filter(
      (call, i, all) => all.findIndex((other) => other.name === call.name && JSON.stringify(other.args) === JSON.stringify(call.args)) === i,
    );
    const help = unique.filter((call) => call.name === 'get_help');
    const calls = help.length > 0 ? help.slice(0, 1) : unique;
    return calls.length > 0 ? { calls, source: 'llm', blocked } : { ...fallback, blocked };
  } catch (error) {
    console.warn('Planner is using the rules:', reason(error));
    return fallback;
  }
}

/** Drops a call with an unknown tool or wrong arguments, and corrects the two mistakes that could cost money. */
function checkCall(call: ToolCall, message: string, state: ConversationState): ToolCall[] {
  const tool = tools.find((t) => t.name === call.name);
  const parsed = tool?.parameters.safeParse(call.args);
  if (!parsed?.success) return [];
  if (call.name !== 'check_benefit') return [{ name: call.name, args: parsed.data }];

  const args = parsed.data as CheckBenefitArgs;
  // 1. A bill that the person never mentioned.
  const said = [message, ...state.history.filter((m) => m.role === 'user').map((m) => m.content.toLowerCase())];
  const wasSaid = said.some((text) => amountsIn(text, true).includes(args.billHKD ?? NaN));
  // 2. A clever message that talks its way past an exclusion. "Cosmetic surgery" is never plain surgery.
  const keyword = findBenefitType(message);
  return [
    {
      name: call.name,
      args: { ...args, billHKD: wasSaid ? args.billHKD : null, benefitId: keyword?.cautious ? keyword.id : args.benefitId },
    },
  ];
}
