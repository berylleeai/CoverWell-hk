import crypto from 'node:crypto';
import type { VoiceConfig } from '@/lib/config';
import type { Language } from '@/lib/schemas';

const API = 'https://api.elevenlabs.io/v1';
const TIMEOUT_MS = 20_000;
const MAX_SENTENCES = 200;

interface SpokenSentence {
  text: string;
  language: Language;
  audio?: ArrayBuffer;
}

// Sentences from answers that may be spoken, keyed by a random id. The browser sends back the id and
// never text, so the voice route only says what the agent has already answered.
// Kept on globalThis because Next.js may load this module once per route.
const store = globalThis as typeof globalThis & { spokenSentences?: Map<string, SpokenSentence> };
const sentences: Map<string, SpokenSentence> = (store.spokenSentences ??= new Map());

export function registerSentence(text: string, language: Language): string {
  const oldest = sentences.keys().next().value;
  if (sentences.size >= MAX_SENTENCES && oldest) sentences.delete(oldest);
  const id = crypto.randomUUID();
  sentences.set(id, { text, language });
  return id;
}

/** Text to speech for a registered sentence. Returns null when the id is unknown or has expired. */
export async function speak(id: string, config: VoiceConfig): Promise<ArrayBuffer | null> {
  const sentence = sentences.get(id);
  if (!sentence) return null;
  if (sentence.audio) return sentence.audio;

  const voiceId = encodeURIComponent(config.voiceIds[sentence.language]);
  const res = await fetch(`${API}/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: sentence.text,
      model_id: config.ttsModel,
      language_code: elevenLabsLanguage(sentence.language),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`ElevenLabs text to speech failed with status ${res.status}`);
  sentence.audio = await res.arrayBuffer();
  return sentence.audio;
}

export async function transcribe(audio: File, language: Language, config: VoiceConfig): Promise<string> {
  const form = new FormData();
  form.append('file', audio, 'recording.webm');
  form.append('model_id', config.sttModel);
  form.append('language_code', elevenLabsLanguage(language));

  const res = await fetch(`${API}/speech-to-text`, {
    method: 'POST',
    headers: { 'xi-api-key': config.apiKey },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`ElevenLabs speech to text failed with status ${res.status}`);
  const json = (await res.json()) as { text?: string };
  return (json.text ?? '').trim();
}

function elevenLabsLanguage(language: Language): string {
  return language === 'zh-HK' ? 'yue' : 'en';
}
