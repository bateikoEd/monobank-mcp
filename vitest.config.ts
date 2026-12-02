import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // TEST-01: replaces the global fetch with a rejecting stub in every test file.
    setupFiles: ['./test/setup/no-network.ts'],
    testTimeout: 15_000,
  },
});
