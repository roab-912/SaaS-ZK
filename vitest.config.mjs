import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.{mjs,js,jsx}'],
    exclude: ['tests/offline-distribution.test.mjs'],
    environment: 'node',
    setupFiles: ['./tests/setup.mjs'],
    // bb.js writes shared CRS files in place. Avoid concurrent downloads on cold CI hosts.
    maxWorkers: process.env.CI ? 1 : 2,
    pool: 'forks',
    testTimeout: 15000,
    hookTimeout: 15000,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: [
        'server/**/*.{mjs,js}',
        'shared/**/*.mjs',
        'zk/**/*.mjs',
        'src/**/*.{js,jsx}',
        'offline/**/*.{js,mjs}',
      ],
      exclude: [],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: { statements: 75, branches: 65, functions: 75, lines: 75 },
    },
  },
});
