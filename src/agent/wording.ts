// Every sentence the app says in its own words, in both languages. People wrote them. No model changes them.
// Everything else in an answer is a quote from the person's policy or the health guide.
import type { ConversationState } from '@/agent/state';
import type { Quote } from '@/agent/quotes';
import { benefitType } from '@/lib/data';
import type { Breakdown, Remaining } from '@/lib/cover';
import type { HealthPlan } from '@/lib/health-plan';
import { formatDate, hkd, translator } from '@/lib/language';
import type { HealthStep, Language, LocalizedText, Policy, PolicyKind, PolicyRef, VerdictId } from '@/lib/schemas';

export const VERDICT_LABELS: Record<VerdictId, LocalizedText> = {
  likely_covered: { en: 'Likely covered', 'zh-HK': '可能受保' },
  likely_excluded: { en: 'Likely excluded', 'zh-HK': '可能不受保' },
  used_up: { en: 'Used up this year', 'zh-HK': '今年已經用完' },
  preauth_likely_needed: { en: 'Pre-authorisation likely needed', 'zh-HK': '好可能須要預先批核' },
  referral_likely_needed: { en: 'Referral likely needed', 'zh-HK': '好可能須要醫生轉介信' },
  ask_insurer: { en: 'Ask your insurer', 'zh-HK': '請向保險公司查詢' },
  not_found: { en: 'Not found in your policy', 'zh-HK': '喺你份保單搵唔到' },
};

const POLICY_NAMES: Record<PolicyKind, LocalizedText> = {
  company: { en: 'Company policy', 'zh-HK': '公司保單' },
  personal: { en: 'Personal policy', 'zh-HK': '個人保單' },
};

/** The name the person chose, or "Personal policy 2". */
export function policyName({ id, kind, name }: PolicyRef, language: Language): string {
  const number = id.split('-')[1];
  return name ?? POLICY_NAMES[kind][language] + (number ? ` ${number}` : '');
}

/** The same name in the middle of an English sentence. */
function inSentence(policy: PolicyRef, language: Language): string {
  const name = policyName(policy, language);
  return policy.name || language === 'zh-HK' ? name : lowerFirst(name);
}

function namesOf(policies: PolicyRef[], language: Language): string {
  return policies.map((policy) => inSentence(policy, language)).join(language === 'en' ? ' or ' : '或');
}

function join(language: Language, ...parts: Array<string | false | null>): string {
  return parts.filter(Boolean).join(language === 'en' ? ' ' : '');
}

/**
 * Opens the conversation, and answers "what should I do next?". The companion speaks first,
 * so that prevention does not depend on somebody thinking of a question.
 */
export function planMessage(plan: HealthPlan, language: Language, forFamily: boolean, justDone = false): string {
  const t = translator(language);
  const done = justDone && t('Well done, I have ticked that off.', '做得好，已經幫你記低。');
  if (forFamily) {
    return t(
      'Here is a health plan for them, from public programmes for that age. It is good to go through it together.',
      '以下係按年齡同公共計劃為佢準備嘅健康計劃，不如一齊睇吓。',
    );
  }
  const { next, doneCount, steps, expiring } = plan;
  if (!next) return join(language, done, t('You have finished every step this year.', '你已經完成今年所有步驟。'));
  return join(
    language,
    done,
    doneCount === 0
      ? t(`There are ${steps.length} things worth doing for your health this year.`, `今年有 ${steps.length} 件事值得為健康做。`)
      : t(`You have done ${doneCount} of ${steps.length} things for your health this year.`, `今年 ${steps.length} 件健康事，你已完成 ${doneCount} 件。`),
    t(`${doneCount === 0 ? 'Start with this' : 'Next'}: ${lowerFirst(next.title.en)}.`, `${doneCount === 0 ? '由呢件開始' : '下一件'}：${next.title['zh-HK']}。`),
    next.why[language],
    expiring &&
      t(
        `Your policy can still pay up to ${hkd(expiring.valueHKD)} towards these, and that runs out in ${expiring.days} days.`,
        `你份保單仲可以為呢啲項目賠最多 ${hkd(expiring.valueHKD)}，${expiring.days} 日後到期。`,
      ),
  );
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Check the numbers on the official pages before you reuse them. */
export const HELP_MESSAGES: Record<'emergency' | 'distress' | 'symptom', LocalizedText> = {
  emergency: {
    en: 'This could be an emergency. Call 999 now, or go to the nearest Accident and Emergency department. Do not wait for an answer from me.',
    'zh-HK': '呢個情況可能好緊急。請即刻致電 999，或者去最近嘅急症室，唔好等我回覆。',
  },
  distress: {
    en: 'I am really sorry that things are this hard. You do not have to face it alone. Please call 18111, the Mental Health Support Hotline, at any time of day or night. If you are in danger now, call 999 or go to the nearest Accident and Emergency department.',
    'zh-HK': '聽到你咁辛苦，我好難過。你唔需要一個人面對。無論日夜，都可以致電 18111 精神健康支援熱線。如果你而家有危險，請致電 999，或者去最近嘅急症室。',
  },
  symptom: {
    en: 'I am sorry you are not feeling well. I cannot tell what is causing it, so please see a doctor, and go sooner if it gets worse. If it feels like an emergency, call 999. I can check what your policy says about the visit.',
    'zh-HK': '聽到你唔舒服，希望你快啲好返。我無法判斷原因，請你去睇醫生，如果情況轉差就要盡快去。如果覺得緊急，請致電 999。我可以幫你睇吓份保單點講睇醫生嘅保障。',
  },
};

export const INTRODUCTION: LocalizedText = {
  en: 'Hello! I am an AI companion that helps you to stay well all year. I can plan your next health step, tick off what you have done, draft a reminder, show official health news, make a plan for a parent, and answer general health questions from official sources. When you add your policy and claims record, I can also tell you what is covered and what you have left.',
  'zh-HK': '你好！我係陪你全年保持健康嘅 AI 夥伴。我可以計劃下一步、記低你做咗啲咩、草擬提醒、顯示官方健康消息、為父母準備計劃，同埋根據官方資料解答健康問題。加入保單同索償紀錄之後，我仲可以話你知有咩保障、剩返幾多。',
};

export const CLARIFY_MESSAGE: LocalizedText = {
  en: 'I am not sure what you mean. Could you say it another way? For example: "What if I have no referral?" or "The bill is $8,000."',
  'zh-HK': '我唔係好肯定你嘅意思，可唔可以講多次？例如：「如果冇轉介信呢？」或者「費用係 $8,000」。',
};

export const ADD_POLICY_MESSAGE: LocalizedText = {
  en: 'I do not have your policy yet, and I will not guess what it says. Add it, and I will answer from its own words.',
  'zh-HK': '我未有你份保單，亦唔會估佢點寫。加入之後，我會根據保單原文回答你。',
};

export function verdictMessage(
  { policy, benefitId, verdictId, breakdown, ended }: { policy: PolicyRef; benefitId: string; verdictId: VerdictId; breakdown: Breakdown | null; ended: boolean },
  language: Language,
): string {
  const t = translator(language);
  const name = benefitType(benefitId).name;
  const who = policyName(policy, language);
  const split =
    breakdown &&
    t(
      `${verdictId === 'preauth_likely_needed' ? 'If they agree, for' : 'For'} this bill the insurer would pay about ${hkd(breakdown.insurerPaysHKD)}, and you pay about ${hkd(breakdown.youPayHKD)}.`,
      `${verdictId === 'preauth_likely_needed' ? '如果獲批，' : ''}按呢張單計，保險公司大約賠 ${hkd(breakdown.insurerPaysHKD)}，你大約自付 ${hkd(breakdown.youPayHKD)}。`,
    );
  const wording: Record<Exclude<VerdictId, 'not_found'>, string> = {
    likely_covered: t(`${who}: it likely covers ${lowerFirstUnlessAcronym(name.en)}.`, `${who}：${name['zh-HK']}可能受保。`),
    likely_excluded: t(`${who}: it likely excludes ${lowerFirstUnlessAcronym(name.en)}.`, `${who}：${name['zh-HK']}可能不受保。`),
    used_up: t(`${who}: you have likely used up ${lowerFirstUnlessAcronym(name.en)} for this policy year.`, `${who}：今個保單年度嘅${name['zh-HK']}保障可能已經用完。`),
    preauth_likely_needed: t(
      `${who}: pre-authorisation is likely needed for ${lowerFirstUnlessAcronym(name.en)}. Ask for it before you book.`,
      `${who}：${name['zh-HK']}好可能須要預先批核。請先申請，再預約。`,
    ),
    referral_likely_needed: t(
      `${who}: a referral is likely needed for ${lowerFirstUnlessAcronym(name.en)}. Get the letter before you book.`,
      `${who}：${name['zh-HK']}好可能須要醫生轉介信。請先攞信，再預約。`,
    ),
    ask_insurer: ended
      ? t(`${who}: this policy year has ended. Add your new policy, or ask your insurer.`, `${who}：呢個保單年度已經完結。請加入新保單，或者向保險公司查詢。`)
      : t(`${who}: ask your insurer about ${lowerFirstUnlessAcronym(name.en)}. The policy alone does not settle it.`, `${who}：請向保險公司查詢${name['zh-HK']}，單憑保單未能確定。`),
  };
  return join(language, wording[verdictId as Exclude<VerdictId, 'not_found'>], split, t('Your insurer makes the final decision.', '最終決定以保險公司為準。'));
}

function lowerFirstUnlessAcronym(text: string): string {
  return /^(?:[A-Z]{2}|Chinese)/.test(text) ? text : lowerFirst(text);
}

export function notFoundMessage(policies: PolicyRef[], language: Language): string {
  const where = namesOf(policies, language);
  return translator(language)(
    `I could not find this in your ${where}. I will not guess, so please ask your insurer.`,
    `我喺你份${where}搵唔到呢項內容。我唔會估，請向保險公司查詢。`,
  );
}

export function alsoNotFoundMessage(policies: PolicyRef[], language: Language): string {
  const where = namesOf(policies, language);
  return translator(language)(`I did not find it in your ${where}.`, `我喺你份${where}搵唔到呢項。`);
}

export function remainingMessage(policy: PolicyRef, left: Remaining, language: Language): string {
  const t = translator(language);
  const who = policyName(policy, language);
  const name = benefitType(left.benefitId).name;
  const until = left.yearEnd ? t(` until ${formatDate(left.yearEnd, language)}`, `，有效至${formatDate(left.yearEnd, language)}`) : '';

  if (!left.claimsKnown) {
    const limits = [
      left.visitsPerYear !== null && t(`${left.visitsPerYear} visits a year`, `每年 ${left.visitsPerYear} 次`),
      left.perVisitHKD !== null && t(`up to ${hkd(left.perVisitHKD)} a visit`, `每次最多 ${hkd(left.perVisitHKD)}`),
      left.perYearHKD !== null && t(`up to ${hkd(left.perYearHKD)} a year`, `每年最多 ${hkd(left.perYearHKD)}`),
    ].filter(Boolean);
    return join(
      language,
      t(`${who}: ${lowerFirstUnlessAcronym(name.en)}, ${limits.join(', ')}.`, `${who}：${name['zh-HK']}，${limits.join('，')}。`),
      t('I do not have your claims record, so I cannot tell what is left.', '我未有你嘅索償紀錄，所以未能計到剩返幾多。'),
    );
  }
  return join(
    language,
    left.visitsLeft !== null
      ? t(
          `${who}: you have ${left.visitsLeft} of ${left.visitsPerYear} visits left for ${lowerFirstUnlessAcronym(name.en)}${until}.`,
          `${who}：${name['zh-HK']}仲有 ${left.visitsLeft} 次，全年共 ${left.visitsPerYear} 次${until}。`,
        )
      : t(
          `${who}: you have ${hkd(left.yearLeftHKD ?? 0)} left for ${lowerFirstUnlessAcronym(name.en)}${until}.`,
          `${who}：${name['zh-HK']}仲有 ${hkd(left.yearLeftHKD ?? 0)}${until}。`,
        ),
    left.visitsLeft !== null && left.perVisitHKD !== null && t(`Each visit is covered up to ${hkd(left.perVisitHKD)}.`, `每次最多賠 ${hkd(left.perVisitHKD)}。`),
    left.visitsLeft !== null && left.perYearHKD !== null && t(`${hkd(left.yearLeftHKD ?? 0)} of the yearly amount is left.`, `全年金額仲有 ${hkd(left.yearLeftHKD ?? 0)}。`),
    t('This counts only the paid claims in the record you added.', '以上只計你加入嘅紀錄之中已賠付嘅索償。'),
  );
}

export function coverSummaryMessage(policies: Policy[], language: Language): string {
  const t = translator(language);
  const missing = policies.filter((policy) => policy.claims === null);
  return join(
    language,
    t('Here is what I read in your policy, and what is left.', '以下係我喺你份保單讀到嘅保障，同埋剩餘數目。'),
    missing.length > 0 &&
      t(
        `I do not have a claims record for your ${namesOf(missing, language).replaceAll(' or ', ' and ')}, so I can only show its limits.`,
        `我未有${namesOf(missing, language).replaceAll('或', '同')}嘅索償紀錄，所以只可以顯示限額。`,
      ),
  );
}

/** Introduces a quote. The quote itself is never changed or translated. `policy` is null for the health guide. */
export function quoteMessage(quotes: Quote[], policy: PolicyRef | null, language: Language): string {
  const t = translator(language);
  if (!policy) return t('The health guide says:', '健康指南咁講：');
  const who = inSentence(policy, language);
  const onlyEnglish = quotes.every(({ sentences }) => !/[\u4E00-\u9FFF]/.test(sentences.join('')));
  return t(
    `Your ${who} says, word for word:`,
    onlyEnglish ? `你份${who}只有英文，原文如下：` : `你份${who}原文係咁寫：`,
  );
}

export function healthNotFoundMessage(language: Language): string {
  return translator(language)(
    'The health guide does not answer this, and I will not guess. A doctor or pharmacist can help you.',
    '健康指南未有答案，我亦唔會估。你可以問醫生或藥劑師。',
  );
}

/** The reminder without a model: the step and its official reason. */
export function fixedReminder(step: HealthStep, language: Language): string {
  return translator(language)(`Remember to ${lowerFirst(step.title.en)}. ${step.why.en}`, `記得${step.title['zh-HK']}。${step.why['zh-HK']}`);
}

export function offerReminderMessage(step: HealthStep, wasNamed: boolean, language: Language): string {
  const t = translator(language);
  return join(
    language,
    !wasNamed && t('I can only remind you about the things on your health list.', '我只可以提醒你健康清單上面嘅事項。'),
    t(`I can draft a reminder to ${lowerFirst(step.title.en)}.`, `我可以幫你草擬「${step.title['zh-HK']}」嘅提醒。`),
    t('Choose the day and check the words, and your calendar will alert you.', '揀好日子同核對內容之後，你嘅日曆會提你。'),
  );
}

export const NOT_ON_YOUR_LIST_MESSAGE: LocalizedText = {
  en: 'That is not on your health list. It may be for another age group, or only appear when a policy pays for it. Check your age under "This year".',
  'zh-HK': '呢項唔喺你嘅健康清單。可能係其他年齡組別嘅項目，或者要有保單支付先會顯示。請喺「今年」核對你嘅年齡。',
};

export function newsMessage(count: number, language: Language): string {
  const t = translator(language);
  return count > 0
    ? t('These are the latest headlines from the Centre for Health Protection.', '以下係衞生防護中心最新嘅標題。')
    : t('I could not load the official health news just now. Try again later.', '暫時未能載入官方健康消息，請稍後再試。');
}

/** What the person might want to say next. They are ordinary messages, not special cases. */
export function suggestionsFor(state: ConversationState, policies: Policy[], language: Language): string[] {
  const t = translator(language);
  const benefit = policies.flatMap((policy) => policy.benefits).find((b) => b.id === state.topic?.benefitId);
  const hasPolicy = policies.length > 0;
  return [
    ...(benefit?.needsReferral
      ? [state.profile.hasReferral ? t('What if I have no GP referral?', '如果冇醫生轉介信呢？') : t('I have a GP referral', '我有醫生轉介信')]
      : []),
    ...(hasPolicy && benefit?.id !== 'physio' ? [t('How many physio visits do I have left?', '我仲有幾多次物理治療？')] : []),
    ...(hasPolicy && !benefit ? [t('Is a knee MRI covered?', '照膝頭 MRI 有冇得賠？')] : []),
    ...(hasPolicy ? [t('How do I make a claim?', '點樣申請索償？')] : []),
    ...(state.profile.done.flu ? [] : [t('I had my flu shot', '我打咗流感針')]),
    t('Any health news?', '有咩健康消息？'),
    t('How much exercise do I need?', '我要做幾多運動先夠？'),
    t('Make a plan for my mum, she is 70', '幫我媽咪做個計劃，佢 70 歲'),
  ].slice(0, 4);
}
