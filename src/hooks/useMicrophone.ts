import { useRef, useState } from 'react';
import type { Language } from '@/lib/schemas';

interface Options {
  language: Language;
  onText: (text: string) => void;
  onError: (code: string) => void;
}

/** Records a question and sends it to /api/voice/transcribe. The recording is never stored. */
export function useMicrophone({ language, onText, onError }: Options) {
  const [state, setState] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const recorder = useRef<MediaRecorder | null>(null);

  const transcribe = async (recording: Blob) => {
    setState('transcribing');
    const form = new FormData();
    form.append('file', recording, 'recording.webm');
    form.append('language', language);
    try {
      const res = await fetch('/api/voice/transcribe', { method: 'POST', body: form });
      const body = (await res.json()) as { text?: string; error?: { code: string } };
      if (body.text) onText(body.text);
      else onError(body.error?.code ?? 'MICROPHONE');
    } catch {
      onError('MICROPHONE');
    } finally {
      setState('idle');
    }
  };

  const toggle = async () => {
    if (state === 'listening') return recorder.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const current = new MediaRecorder(stream);
      recorder.current = current;
      current.ondataavailable = (event) => chunks.push(event.data);
      current.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        void transcribe(new Blob(chunks, { type: current.mimeType }));
      };
      current.start();
      setState('listening');
    } catch {
      onError('MICROPHONE');
    }
  };

  return { state, toggle };
}
