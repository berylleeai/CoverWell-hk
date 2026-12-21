import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerSentence, speak } from '@/lib/voice';

const config = { apiKey: 'test', voiceIds: { en: 'voice-en', 'zh-HK': 'voice-yue' }, ttsModel: 'tts', sttModel: 'stt' };
afterEach(() => vi.unstubAllGlobals());

describe('voice', () => {
  it('speaks only registered sentences, and calls the service once per sentence', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('audio'));
    vi.stubGlobal('fetch', fetchMock);

    expect(await speak('made-up-id', config)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const id = registerSentence('呢項服務可能受保。', 'zh-HK');
    await speak(id, config);
    await speak(id, config);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain('voice-yue');
  });
});
