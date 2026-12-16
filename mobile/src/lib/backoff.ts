/** Retry delay after the nth failed upload: 30 s, 1, 2, 4 ... capped at 1 hour, with jitter. */
export function retryDelayMs(attempts: number, random: () => number = Math.random): number {
  const base = 30_000 * 2 ** Math.max(0, attempts - 1);
  const capped = Math.min(base, 60 * 60_000);
  return Math.round(capped * (0.8 + random() * 0.4));
}
