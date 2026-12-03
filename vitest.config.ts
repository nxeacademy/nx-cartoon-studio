import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/**/*.test.ts', 'src/features/animation/__tests__/**/*.test.ts'] } });
