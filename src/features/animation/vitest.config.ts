import { defineConfig } from 'vitest/config';

// Local config: the app's root vitest.config.ts only includes tests/**.
// Run this module's tests with:
//   npx vitest run --config src/features/animation/vitest.config.ts
export default defineConfig({
  test: { include: ['src/features/animation/__tests__/**/*.test.ts'] },
});
