/// <reference types="vitest/config" />
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    exclude: [...configDefaults.exclude, '**/.claude/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}', 'workers/**/*.ts'],
      exclude: [
        '{src,workers}/**/*.test.{ts,tsx}',
        'src/test/**',
        'src/**/*.d.ts',
        // 型だけのファイルと、起動処理だけのファイル
        'src/**/types.ts',
        'src/main.tsx',
      ],
      // 実測値を少し下回る値。下回ると CI が失敗する（docs/testing.md）
      thresholds: {
        statements: 94,
        branches: 87,
        functions: 93,
        lines: 94,
      },
    },
  },
});
