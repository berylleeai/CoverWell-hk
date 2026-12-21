import { useRef, useState } from 'react';
import type { Sentence } from '@/hooks/useCompanion';
import type { Language } from '@/lib/schemas';

/**
 * Reads the sentences of an answer aloud, one at a time.
 * Fallback chain: ElevenLabs (when configured), then the browser's own voice, then silent highlighting.
 */
export function useSpeech(voiceConfigured: boolean) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [source, setSource] = useState<'elevenlabs' | 'browser' | 'silent' | null>(null);
  // Each play() gets a new number. An older one notices that the number changed, and stops.
  const run = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const cancelClip = useRef<(() => void) | null>(null);

  const ensureAudio = (): HTMLAudioElement => {
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.preload = 'auto';
    }
    return audio.current;
  };

  const stop = () => {
    run.current += 1;
    cancelClip.current?.();
    cancelClip.current = null;
    audio.current?.pause();
    window.speechSynthesis?.cancel();
    setActiveId(null);
    setSource(null);
  };

  const play = async (sentences: Sentence[]) => {
    stop();
    const thisRun = run.current;
    const stopped = () => run.current !== thisRun;

    // Create/prime one reusable audio element inside the user gesture so browsers allow playback after async fetch.
    const element = voiceConfigured ? ensureAudio() : null;
    if (element) {
      element.muted = false;
      element.volume = 1;
    }

    let useElevenLabs = voiceConfigured;
    let next = useElevenLabs && sentences[0] ? fetchAudio(sentences[0]) : null;

    for (const [i, sentence] of sentences.entries()) {
      const clip = useElevenLabs ? await next : null;
      if (stopped()) return;
      if (!clip) useElevenLabs = false;
      // Fetch the next sentence while this one plays, so there is no gap.
      const following = sentences[i + 1];
      next = useElevenLabs && following ? fetchAudio(following) : null;

      setActiveId(sentence.speechId);

      if (clip && element) {
        setSource('elevenlabs');
        const played = await playClip(element, clip, (cancel) => {
          cancelClip.current = cancel;
        });
        cancelClip.current = null;
        if (!played && !stopped()) {
          // If autoplay was blocked or decoding failed, fall back so the user isn't stuck in silence.
          const voice = browserVoice(sentence.language);
          setSource(voice ? 'browser' : 'silent');
          await (voice ? speakInBrowser(sentence, voice) : wait(1500));
        }
      } else {
        const voice = browserVoice(sentence.language);
        setSource(voice ? 'browser' : 'silent');
        await (voice ? speakInBrowser(sentence, voice) : wait(1500));
      }
      if (stopped()) return;
    }
    stop();
  };

  return { activeId, source, speaking: source !== null, play, stop };
}

async function fetchAudio(sentence: Sentence): Promise<Blob | null> {
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ speechId: sentence.speechId }),
    });
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

function playClip(
  element: HTMLAudioElement,
  clip: Blob,
  registerCancel: (cancel: () => void) => void,
): Promise<boolean> {
  const url = URL.createObjectURL(clip);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      element.onended = null;
      element.onerror = null;
      URL.revokeObjectURL(url);
      resolve(ok);
    };

    registerCancel(() => finish(true));
    element.onended = () => finish(true);
    element.onerror = () => {
      console.warn('Voice clip failed to decode/play.');
      finish(false);
    };
    element.src = url;
    element.play().catch((err: unknown) => {
      console.warn('Audio playback blocked or failed:', err instanceof Error ? err.name : err);
      finish(false);
    });
  });
}

function browserVoice(language: Language): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  return voices.find(({ lang }) => (language === 'zh-HK' ? /^(zh[-_]HK|yue)/i : /^en/i).test(lang));
}

function speakInBrowser(sentence: Sentence, voice: SpeechSynthesisVoice): Promise<void> {
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(sentence.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
