import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: { '@shared': path.resolve(__dirname, 'src/shared') },
  },
  test: { include: ['tests/**/*.test.ts', 'src/features/animation/__tests__/**/*.test.ts'] },
});
