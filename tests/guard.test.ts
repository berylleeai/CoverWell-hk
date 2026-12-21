import { describe, expect, it } from 'vitest';
import { checkIdentifiers } from '@/agent/guard';

describe('Identifier Guard', () => {
  it('rejects HKID-like strings', () => {
    expect(checkIdentifiers('My HKID is A123456(7)').ok).toBe(false);
    expect(checkIdentifiers('id AB123456A').ok).toBe(false);
    expect(checkIdentifiers('c234567(8)').ok).toBe(false);
  });

  it('rejects HK phone numbers', () => {
    expect(checkIdentifiers('Call 91234567').ok).toBe(false);
    expect(checkIdentifiers('Call 9123 4567').ok).toBe(false);
    expect(checkIdentifiers('Phone +852 6123-4567').ok).toBe(false);
  });

  it('rejects emails and long digit strings (policy/card numbers)', () => {
    const emailRes = checkIdentifiers('Send to sample@example.com');
    expect(emailRes.ok).toBe(false);
    if (!emailRes.ok) expect(emailRes.kind).toBe('email');

    const longDigits = checkIdentifiers('Policy 1234 5678 9012');
    expect(longDigits.ok).toBe(false);
    if (!longDigits.ok) expect(longDigits.kind).toBe('long_digits');
  });

  it('allows normal HK$ amounts, limits, ages, years, dates, and percentages', () => {
    expect(checkIdentifiers('Is my HK$1,000,000 hospital limit enough?').ok).toBe(true);
    expect(checkIdentifiers('MRI costs HK$8,000 with 20% co-insurance.').ok).toBe(true);
    expect(checkIdentifiers('I am 68 years old and policy ends 2026-12-31.').ok).toBe(true);
    expect(checkIdentifiers('Annual limit is 420,000 and checkup is 2,200港元.').ok).toBe(true);
  });
});
