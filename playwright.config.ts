import { defineConfig } from 'playwright/test'

export default defineConfig({
  testMatch: ['e2e/*.spec.ts', 'games/*/e2e/*.spec.ts'],
  timeout: 60_000,
  fullyParallel: true,
  use: {
    channel: 'chrome',
    baseURL: 'http://localhost:5198',
    viewport: { width: 960, height: 600 },
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: { command: 'npx vite build && npx vite preview --port 5198 --strictPort', url: 'http://localhost:5198', reuseExistingServer: false },
})
