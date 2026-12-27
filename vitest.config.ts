import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    env: {
      STAGE: 'local',
      DYNAMODB_ENDPOINT: process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000',
      PUBLIC_API_URL: 'http://api.test',
    },
    fileParallelism: false,
    setupFiles: ['test/setup.ts'],
    include: ['test/**/*.test.ts'],
    testTimeout: 20000,
  },
})
