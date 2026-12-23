// The browser seam: Playwright against the locally built app (one process:
// the server serving the built web package), on a fresh temp DATA_DIR.
import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.E2E_PORT ?? 3917)
// Set E2E_BASE_URL to test an app that's already running, such as the built
// image in CI (it must start on an empty data volume). Otherwise Playwright
// builds and serves the app itself.
const BASE_URL = process.env.E2E_BASE_URL?.replace(/\/$/, '')

export default defineConfig({
  testDir: './tests',
  // One server and one shared space of Notes, so tests run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL ?? `http://127.0.0.1:${PORT}`,
    locale: 'en-AU',
    timezoneId: 'UTC',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 375, height: 740 } } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: BASE_URL
    ? undefined
    : {
        // Builds web and server, then starts the built server on a fresh DATA_DIR.
        command: 'npm run build --prefix .. && node start-server.mjs',
        url: `http://127.0.0.1:${PORT}/healthz`,
        env: { PORT: String(PORT) },
        reuseExistingServer: false,
        timeout: 180_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
})
