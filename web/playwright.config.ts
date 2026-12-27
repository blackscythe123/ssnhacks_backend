import { defineConfig, devices } from '@playwright/test'

// Starts its own API (fresh DynamoDB Local table, files in a temp folder) and dashboard
// on separate ports, so it never touches your dev data. Needs `pnpm db:up` first.
const run = Date.now()
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5174', trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    {
      command: 'npx tsx ../src/local.ts',
      port: 3001,
      reuseExistingServer: false,
      env: {
        STAGE: 'local', DEV_AUTH: '1', PORT: '3001', DYNAMODB_ENDPOINT: 'http://localhost:8000',
        TABLE_NAME: `ssnhacks-e2e-${run}`, LOCAL_FILES_DIR: `../.local-files-test/e2e-${run}`,
        PUBLIC_API_URL: 'http://localhost:3001', ALLOWED_ORIGINS: 'http://localhost:5174',
      },
    },
    { command: 'npx vite --port 5174 --strictPort --bypass-lock', port: 5174, reuseExistingServer: false, env: { VITE_API_URL: 'http://localhost:3001', VITE_DEV_LOGIN: '1' } },
    // Same dashboard with the real email and password sign-in, for login.spec.ts (Cognito is faked there).
    { command: 'npx vite --port 5175 --strictPort --bypass-lock', port: 5175, reuseExistingServer: false, env: { VITE_API_URL: 'http://localhost:3001', VITE_DEV_LOGIN: '0', VITE_COGNITO_CLIENT_ID: 'test-client', VITE_COGNITO_REGION: 'ap-south-1' } },
  ],
})
