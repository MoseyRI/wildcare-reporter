import { defineConfig } from 'vitest/config';

// Unit tests cover the plain TypeScript logic in src/lib (no native modules).
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
