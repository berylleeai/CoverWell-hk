import { describe, expect, it } from 'vitest';
import { normaliseText, containsSimplifiedOnly } from '@/lib/normalise';

describe('Normaliser', () => {
  it('converts Simplified Chinese to Traditional', () => {
    expect(normaliseText('睇专科需唔需要转介信')).toBe('看專科需不需要轉介信');
    expect(containsSimplifiedOnly('需要预先批核')).toBe(true);
    expect(containsSimplifiedOnly('需要預先批核')).toBe(false);
  });

  it('converts colloquial Cantonese characters and full-width digits', () => {
    expect(normaliseText('我嘅MRI費用係８０００蚊')).toBe('我的MRI費用是8000港元');
    expect(normaliseText('洗牙包唔包㗎？')).toBe('洗牙包不包?');
  });
});
