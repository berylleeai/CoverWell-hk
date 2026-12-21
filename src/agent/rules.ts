// Chooses a tool with keyword rules instead of a language model.
// It keeps the app working with no key, and takes over when the model fails.
import type { ToolCall } from '@/agent/llm';
import type { ConversationState } from '@/agent/state';
import type { CheckBenefitArgs } from '@/agent/tools';
import { findBenefitType, healthSteps, mentions } from '@/lib/data';
import type { AgeBand, PolicyKind } from '@/lib/schemas';

/** Someone may be in danger. The planner checks this first, whether or not there is a language model. */
export function urgentHelp(message: string): ToolCall | null {
  if (/kill myself|suicid|end my life|want to die|self-?harm|hurt myself|不想活|不想生存|想死|自殺|輕生|傷害自己/.test(message)) {
    return { name: 'get_help', args: { kind: 'distress' } };
  }
  if (
    /chest pain|can'?t breathe|(trouble|difficulty) breathing|unconscious|passed out|having a (stroke|heart attack)|overdose|bleeding (a lot|badly)|胸口?痛|透不到氣|呼吸困難|昏迷|暈倒|中風了|大量出血/.test(
      message,
    )
  ) {
    return { name: 'get_help', args: { kind: 'emergency' } };
  }
  return null;
}

const REMIND = /\bremind(er)?\b|提我|提醒/;
const NEWS = /\bnews\b|headlines?|outbreak|going around|新聞|消息|疫情|爆發/;
const FAMILY = /\b(mum|mom|mother|dad|father|parents?|grand(ma|pa|mother|father)|husband|wife)\b|媽|爸|父母|屋企人|家人|老人家|公公|婆婆|爺爺|嫲嫲/;

// How the insurance works, or what a term means. The answer is in the policy, even if a treatment is mentioned.
const HOW_TO =
  /\bhow (do|can|should|long|often)\b|\bhow to\b|\badd (my|a)\b|what (is|are|does) (a|an|the)?\s*(claim|deductible|co-?insurance|co-?pay|waiting|annual limit|benefit limit)|\bmeans?\b|document|receipt|refused|rejected|get paid|money back|reimburse me|(leave|left) my job|(點樣|怎樣|如何|點)(申請|索償|加|交|攞|取得)|(什麼|咩)是|是(什麼|咩)|咩叫|文件|收據|被拒|離職|幾時(收|賠)|幾耐/;
const WELLBEING = /exercise|physical activity|blood pressure|\bsalt|stress|mental health|運動|血壓|食鹽|幾多鹽|壓力|情緒|精神健康/;
const WHY = /^why\b|\bwhy (do|should)\b|為何/;
const REMAINING =
  /how (many|much)\b.*\b(left|remain\w*|more|used)\b|\b(have|got|visits?|anything) left\b|remaining|used so far|run out|剩|(仲|還)有(幾多|多少)|尚餘|餘額|用了(幾多|多少)/;
const MY_COVER = /(plan|policy|policies|insurance) covers?\b|what('s| is| am i) covered|what do i have|(包|保障?)些?(什麼|咩)|有(什麼|咩)保障/;
const INTRODUCE = /^(hi|hello|hey|help|thanks?|thank you)\b|what can (you|i)|who are you|你好|多謝|幫到|可以問|你是(誰|邊個)/;
const HEALTH_PLAN =
  /what should i do|next step|health plan|make a plan|stay (healthy|well)|screening|prevent|before renewal|unused|not used|haven'?t (i )?used|public scheme|government|voucher|district health|健康計劃|做個計劃|保持健康|預防|篩查|續保前|未使用|沒用|未用|公共計劃|政府|醫療券|地區康健|(咩|什麼)檢查|今年.*做/;
const SYMPTOM = /\bi('m| am| feel| have been feeling)\b.*\b(sick|ill|unwell|dizzy|tired|weak)|headache|fever|\bpain\b|\brash\b|cough|vomit|diagnos|頭痛|發燒|頭暈|肚痛|咳|不舒服|出疹|嘔|診斷/;

/**
 * Chooses the tools for a whole message. `message` must be normalised and in lower case.
 *
 * "I had my flu shot. How much exercise do I need?" is two requests, so each sentence gets its own tool.
 * "I have a referral. Is my MRI covered?" is one, because the first sentence means nothing alone.
 * So the message is split only when every sentence makes sense by itself and needs a different tool.
 */
export function planByRules(message: string, state: ConversationState): ToolCall[] {
  const sentences = message.split(/(?<=[.!?])\s+|(?<=[。！？])|\n+/).filter((sentence) => sentence.trim());
  const calls = sentences.map((sentence) => chooseTool(sentence, state));
  const names = new Set(calls.map((call) => call.name));
  if (calls.length < 2 || names.size < calls.length || !calls.every(standsAlone)) {
    return [chooseTool(message, state)];
  }
  // After "Hello!", answer the question and skip the introduction.
  return calls.filter((call) => call.name !== 'introduce');
}

function standsAlone({ name, args }: ToolCall): boolean {
  if (name === 'ask_to_clarify') return false;
  return name !== 'check_benefit' || (args as CheckBenefitArgs).benefitId !== null;
}

function chooseTool(message: string, state: ConversationState): ToolCall {
  const finished = finishedSteps(message);
  if (finished.length > 0) return { name: 'mark_done', args: { stepIds: finished } };

  if (REMIND.test(message)) {
    const step = healthSteps.find((s) => s.keywords.some((keyword) => mentions(message, keyword)));
    return { name: 'set_reminder', args: { stepId: step?.id ?? null } };
  }
  if (NEWS.test(message)) return { name: 'show_health_news', args: {} };

  const search = (source: 'my_policy' | 'health_guide'): ToolCall => ({ name: 'search_documents', args: { query: message, source, policy: policyIn(message) } });
  const mentioned = findBenefitType(message)?.id ?? null;
  if (HOW_TO.test(message)) return search(WELLBEING.test(message) ? 'health_guide' : 'my_policy');
  if (WHY.test(message) && !/claim|索償/.test(message)) return search('health_guide');

  const policy = policyIn(message);
  if (REMAINING.test(message)) {
    const everything = /everything|benefits|all of|my (cover|policy|policies)|所有|全部/.test(message);
    return { name: 'check_remaining', args: { benefitId: mentioned ?? (everything ? null : (state.topic?.benefitId ?? null)), policy } };
  }

  const followUp = state.topic !== null && isFollowUp(message);
  const benefitId = mentioned ?? (followUp ? state.topic!.benefitId : null);

  if (!benefitId) {
    const ageBand = ageBandIn(message);
    const forFamily = FAMILY.test(message);
    if (MY_COVER.test(message)) return { name: 'check_remaining', args: { benefitId: null, policy } };
    if (INTRODUCE.test(message)) return { name: 'introduce', args: {} };
    if (SYMPTOM.test(message)) return { name: 'get_help', args: { kind: 'symptom' } };
    if (ageBand || forFamily || HEALTH_PLAN.test(message)) return { name: 'make_health_plan', args: { forFamily, ageBand } };
    if (WELLBEING.test(message)) return search('health_guide');
  }

  const args: CheckBenefitArgs = {
    benefitId,
    billHKD: amountsIn(message, followUp)[0] ?? null,
    referral: has(message, /referral|gp (letter|note)|轉介|醫生紙/),
    preAuth: has(message, /pre-?auth\w*|預先批核/),
    policy,
  };

  // "And if I don't?" names no treatment and tells us nothing new. Repeating the last answer would mislead.
  const nothingNew = args.billHKD === null && args.referral === null && args.preAuth === null && policy === null;
  const asksForAmount = /how much|cost|pay|幾多|多少|幾錢|費用|自付/.test(message);
  if (followUp && !mentioned && nothingNew && !asksForAmount) return { name: 'ask_to_clarify', args: {} };
  return { name: 'check_benefit', args };
}

function policyIn(message: string): PolicyKind | null {
  if (/\b(company|corporate|employer|work|group)('s)? (plan|policy|insurance)|公司(份)?(保單|單|保險|醫保)?/.test(message)) return 'company';
  if (/\b(personal|own|individual|vhis) (plan|policy|insurance)|\bvhis\b|個人(份)?(保單|單|保險)|自願醫保/.test(message)) return 'personal';
  return null;
}

/** Health steps the person says they have finished. A question or a "not yet" is not a finished step. */
function finishedSteps(message: string): string[] {
  if (/[?？嗎]|n't|\bnot\b|\bnever\b|\bif\b|未|沒|如果|想/.test(message)) return [];
  if (!/\b(had|got|did|done|finished|went|took|joined)\b|(打|做|洗|驗|量|參加|登記|用)了|已經|完成/.test(message)) return [];
  const words = message.replaceAll('了', ''); // 洗了牙 is 洗牙 with "done" in the middle
  return healthSteps.filter((step) => step.keywords.some((keyword) => mentions(words, keyword))).map((step) => step.id);
}

/** Does the person say they have this thing (true), do not have it (false), or neither (null)? */
function has(message: string, thing: RegExp): boolean | null {
  const near = `[^,.?!，。？！]{0,16}(?:${thing.source})`;
  if (new RegExp(`有沒有${near}`).test(message)) return null; // "Do I have one?" is a question, not a fact.
  if (new RegExp(`(?:\\bno\\b|\\bnot\\b|n't|\\bwithout\\b|冇|沒|未)${near}`).test(message)) return false;
  if (new RegExp(`(?:\\bhave\\b|\\bhas\\b|\\bgot\\b|\\bwith\\b|\\bafter\\b|有)${near}`).test(message)) return true;
  return null;
}

/** Amounts of money. With `anyNumber`, a bare number counts too, as in the follow-up "it is about 8000". */
export function amountsIn(message: string, anyNumber = false): number[] {
  const patterns = [/(?:hk\s*\$|\$|港幣)\s*([\d,.]+)\s*(k\b)?/g, /([\d,.]+)\s*(k)?\s*(?:港元|元|hkd|dollars)/g];
  if (anyNumber) patterns.push(/([\d,.]+)\s*(k\b)?/g);
  return patterns
    .flatMap((pattern) => [...message.matchAll(pattern)])
    .map(([, digits = '', k]) => Math.round(parseFloat(digits.replace(/,/g, '')) * (k ? 1000 : 1)))
    .filter(Number.isFinite);
}

function ageBandIn(message: string): AgeBand | null {
  const match = message.match(/(\d{2,3})\s*(?:歲|years? old|yo\b)|\b(?:is|am|i'm|he's|she's|aged?|turned)\s+(\d{2,3})\b/);
  const age = Number(match?.[1] ?? match?.[2] ?? NaN);
  if (Number.isNaN(age)) return null;
  if (age < 45) return 'under_45';
  if (age < 50) return '45_49';
  if (age < 65) return '50_64';
  return age <= 75 ? '65_75' : 'over_75';
}

// A message is a follow-up only when it has nothing in it but these words. "What about a gym membership?"
// has a word we do not know, so it is a new topic and not a question about the last one.
const FOLLOW_UP_WORDS = new Set(
  `what if i have has had got get no not don't haven't without with a an the my it it's its is was do does did will would
  how much cost costs pay bill about around roughly and but then so ok hk hkd dollars k gp doctor referral letter note
  pre auth pre-auth preauth pre-authorisation pre-authorization still already now that this for actually yes personal company policy`.split(/\s+/),
);
const FOLLOW_UP_CHINESE =
  /如果|有沒有|沒有|普通科|醫生紙|醫生|轉介信|轉介|預先批核|幾多|多少|幾錢|費用|自付|港元|大約|大概|左右|點計|點算|已經|咁|那|冇|有|要|我|的|是|呢|這|了|元|錢|會|就|仲|還|封|張|單|先|得|到/g;

function isFollowUp(message: string): boolean {
  return message
    .replace(FOLLOW_UP_CHINESE, ' ')
    .replace(/[\d,.$?!，。？！]+/g, ' ')
    .split(/\s+/)
    .every((word) => word === '' || FOLLOW_UP_WORDS.has(word));
}
