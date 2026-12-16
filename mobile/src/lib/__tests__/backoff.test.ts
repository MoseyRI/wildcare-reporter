import { describe, expect, it } from 'vitest';
import { retryDelayMs } from '../backoff';

describe('retryDelayMs', () => {
  it('doubles from 30 s and caps at 1 hour', () => {
    const mid = () => 0.5; // no jitter
    expect(retryDelayMs(1, mid)).toBe(30_000);
    expect(retryDelayMs(2, mid)).toBe(60_000);
    expect(retryDelayMs(5, mid)).toBe(480_000);
    expect(retryDelayMs(30, mid)).toBe(3_600_000);
  });
  it('adds up to 20% jitter either way', () => {
    expect(retryDelayMs(1, () => 0)).toBe(24_000);
    expect(retryDelayMs(1, () => 1)).toBe(36_000);
  });
});
