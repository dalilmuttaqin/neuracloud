import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { globalSetup: './tests/setup.js', fileParallelism: false, testTimeout: 20_000, hookTimeout: 30_000, env: { ENV_FILE: process.env.TEST_ENV_FILE ?? '.env.test' } } });
