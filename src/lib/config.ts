import { z } from 'zod';

// Every setting is optional. An empty value counts as "not set".
const setting = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const EnvSchema = z
  .object({
    LLM_BASE_URL: setting,
    LLM_MODEL: setting,
    LLM_API_KEY: setting,
    EMBEDDING_MODEL: setting,
    ELEVENLABS_API_KEY: setting,
    ELEVENLABS_VOICE_ID_YUE: setting,
    ELEVENLABS_VOICE_ID_EN: setting,
    ELEVENLABS_TTS_MODEL: setting,
    ELEVENLABS_STT_MODEL: setting,
  })
  .superRefine((env, ctx) => {
    const requireTogether = (group: string, names: Array<keyof typeof env>) => {
      const missing = names.filter((name) => !env[name]);
      if (missing.length === 0 || missing.length === names.length) return;
      ctx.addIssue({
        code: 'custom',
        message: `${group} is half set. Also set ${missing.join(' and ')}, or leave the whole group empty.`,
      });
    };
    requireTogether('LLM', ['LLM_BASE_URL', 'LLM_MODEL']);
    if (env.EMBEDDING_MODEL && !env.LLM_BASE_URL) {
      ctx.addIssue({ code: 'custom', message: 'EMBEDDING_MODEL needs LLM_BASE_URL.' });
    }
    requireTogether('Voice', ['ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID_YUE', 'ELEVENLABS_VOICE_ID_EN']);
  });

export interface LlmConfig {
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Search by meaning. When it is not set, the app asks the service for an embedding model. */
  embeddingModel?: string;
}

export interface VoiceConfig {
  apiKey: string;
  voiceIds: { en: string; 'zh-HK': string };
  ttsModel: string;
  sttModel: string;
}

export interface AppConfig {
  /** null means: choose tools and sentences with keyword rules. */
  llm: LlmConfig | null;
  /** null means: use browser speech, then text only. */
  voice: VoiceConfig | null;
}

export function parseConfig(raw: Record<string, string | undefined>): AppConfig {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid configuration: ${result.error.issues.map((issue) => issue.message).join(' ')}`);
  }
  const env = result.data;
  return {
    llm:
      env.LLM_BASE_URL && env.LLM_MODEL
        ? { baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL, apiKey: env.LLM_API_KEY, embeddingModel: env.EMBEDDING_MODEL }
        : null,
    voice:
      env.ELEVENLABS_API_KEY && env.ELEVENLABS_VOICE_ID_YUE && env.ELEVENLABS_VOICE_ID_EN
        ? {
            apiKey: env.ELEVENLABS_API_KEY,
            voiceIds: { en: env.ELEVENLABS_VOICE_ID_EN, 'zh-HK': env.ELEVENLABS_VOICE_ID_YUE },
            ttsModel: env.ELEVENLABS_TTS_MODEL ?? 'eleven_v4',
            sttModel: env.ELEVENLABS_STT_MODEL ?? 'scribe_v2',
          }
        : null,
  };
}

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
  cached ??= parseConfig(process.env);
  return cached;
}
