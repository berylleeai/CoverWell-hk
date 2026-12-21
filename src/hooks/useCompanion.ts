import { useEffect, useRef, useState } from 'react';
import type { Trace } from '@/agent/agent';
import { newConversation } from '@/agent/state';
import type { Card } from '@/agent/tools';
import type { ChatBody, ChatStreamEvent } from '@/app/api/chat/route';
import { hongKongDate, paidClaims } from '@/lib/cover';
import type { Claim, HealthStep, Language, Policy, Profile } from '@/lib/schemas';
import { erase, load, onlyWhatIsNeeded, save } from '@/lib/storage';

export interface Sentence {
  text: string;
  language: Language;
  /** Position of the quote in the card, or null for the app's own words. */
  quote: number | null;
  speechId: string;
}

/** One message from the person, and everything received for it so far. */
export interface Turn {
  id: number;
  message: string;
  answers: Array<{ card: Card; sentences: Sentence[] }>;
  errorCode?: string;
  trace?: Trace;
}

/** Everything about the person: their health plan, their policies and the conversation. */
export function useCompanion(healthSteps: HealthStep[]) {
  const [state, setState] = useState(newConversation);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const nextId = useRef(1);
  const loaded = useRef(false);

  // The server does not know what is saved, so load it after the first render.
  useEffect(() => {
    const saved = load();
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- runs once, and only the browser can read it
      setState((current) => ({ ...current, profile: saved.profile }));
      setPolicies(saved.policies);
    }
    loaded.current = true;
  }, []);

  const { profile } = state;
  useEffect(() => {
    if (!loaded.current) return;
    const nothingYet = policies.length === 0 && Object.keys(profile.done).length === 0 && profile.ageBand === 'under_45';
    if (nothingYet) erase();
    else save(profile, policies);
  }, [profile, policies]);

  /** Resolves with the sentences of the answer, ready to be read aloud. */
  const send = async (message: string, language: Language, testGuardrails: boolean): Promise<Sentence[]> => {
    const turn: Turn = { id: nextId.current++, message, answers: [] };
    const show = () => setTurns((all) => [...all.filter((t) => t.id !== turn.id), { ...turn }]);
    show();
    setLoading(true);
    try {
      const body: ChatBody = { message, state, policies, language, testGuardrails };
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok || !res.body) {
        const error = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        turn.errorCode = error?.error?.code ?? 'UNKNOWN';
        return [];
      }
      for await (const event of readEvents(res.body)) {
        if (event.type === 'error') turn.errorCode = event.code;
        else if (event.type === 'card') turn.answers = [...turn.answers, { card: event.card, sentences: [] }];
        else if (event.type === 'sentence') {
          turn.answers = turn.answers.map((answer, i) =>
            i === turn.answers.length - 1 ? { ...answer, sentences: [...answer.sentences, event] } : answer,
          );
        } else {
          turn.trace = event.trace;
          setState(event.state);
          setSuggestions(event.suggestions);
        }
        show();
      }
    } catch {
      turn.errorCode = 'NETWORK';
    } finally {
      show();
      setLoading(false);
    }
    return turn.answers.flatMap((answer) => answer.sentences);
  };

  const setProfile = (change: Partial<Profile>) => setState((s) => ({ ...s, profile: { ...s.profile, ...change } }));

  const tick = (stepId: string, done: boolean) => {
    const others = Object.fromEntries(Object.entries(profile.done).filter(([id]) => id !== stepId));
    setProfile({ done: done ? { ...others, [stepId]: hongKongDate(new Date()) } : others });
  };

  /** Adds a policy, or replaces the one with the same id. A new document says nothing about claims, so keep the record. */
  const savePolicy = (added: Policy) => {
    const checked = { ...added, claims: added.claims ?? policies.find((p) => p.id === added.id)?.claims ?? null };
    // A paid claim for a flu shot or a check-up shows that the step is done, so tick it off with that date.
    const done = { ...profile.done };
    for (const { date, benefitId } of paidClaims(checked)) {
      const step = healthSteps.find((s) => s.benefitId !== null && s.benefitId === benefitId);
      if (step && date > (done[step.id] ?? '')) done[step.id] = date;
    }
    const policy = onlyWhatIsNeeded(checked);
    setPolicies((all) => [...all.filter((p) => p.id !== policy.id), policy].sort((a, b) => a.id.localeCompare(b.id)));
    setState((s) => ({ ...s, profile: { ...s.profile, done: { ...s.profile.done, ...done } } }));
  };

  const saveClaims = (policyId: string, claims: Claim[]) => {
    const policy = policies.find((p) => p.id === policyId);
    if (policy) savePolicy({ ...policy, claims });
  };

  const removePolicy = (policyId: string) => {
    setPolicies((all) => all.filter((policy) => policy.id !== policyId));
    setState((s) => ({ ...s, topic: null }));
  };

  /** Forgets everything in this browser. */
  const deleteEverything = () => {
    setState(newConversation());
    setPolicies([]);
    setTurns([]);
    setSuggestions([]);
  };

  return { state, policies, turns, suggestions, loading, send, setProfile, tick, savePolicy, saveClaims, removePolicy, deleteEverything };
}
export type Companion = ReturnType<typeof useCompanion>;

/** Splits the response into lines and parses each one. A line can arrive in several pieces. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatStreamEvent> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (buffer + value).split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line) yield JSON.parse(line) as ChatStreamEvent;
  }
}
