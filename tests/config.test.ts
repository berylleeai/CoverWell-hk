import { describe, expect, it } from 'vitest';
import { parseConfig } from '@/lib/config';

describe('config', () => {
  it('runs with no settings, and treats empty values as not set', () => {
    expect(parseConfig({})).toEqual({ llm: null, voice: null });
    expect(parseConfig({ LLM_BASE_URL: '', LLM_MODEL: ' ' })).toEqual({ llm: null, voice: null });
  });

  it('refuses a half-set group and names what is missing', () => {
    expect(() => parseConfig({ LLM_BASE_URL: 'http://localhost:11434/v1' })).toThrow('LLM_MODEL');
    expect(() => parseConfig({ ELEVENLABS_API_KEY: 'test', ELEVENLABS_VOICE_ID_EN: 'test' })).toThrow(
      'ELEVENLABS_VOICE_ID_YUE',
    );
  });
});
