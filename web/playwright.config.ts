import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
// The test server itself, under a path that doesn't exist: database calls get an instant 404.
// Supabase retries reads that fail to connect (1 s + 2 s + 4 s), so an unreachable address made
// the first server render of a page take ~7 s, longer than the tests wait. A 404 isn't retried.
const DEAD_DATABASE_URL = `http://localhost:${PORT}/no-database`;

// End-to-end smoke tests for the core journeys, at desktop and phone width.
// They run against a production build and mock all data requests (see e2e/mocks.ts),
// so they need no live database, cost no AI credits and never touch real data.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Two browsers on CI; one locally, where a 2-core laptop times out the axe scans with two
  workers: process.env.CI ? 2 : 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 740 } } },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    // Never let tests reach the real database: pages that load data on the server
    // (e.g. /sermons/[id]) then fail over to the browser fetch, which the tests mock.
    // Real environment variables override .env.local, so this also applies locally.
    // See DEAD_DATABASE_URL. The browser mocks match any host (`**/rest/v1/**`).
    env: {
      NEXT_PUBLIC_SUPABASE_URL: DEAD_DATABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key",
      SUPABASE_URL: DEAD_DATABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: "placeholder-service-role-key",
      GROQ_API_KEY: "placeholder-groq-key",
    },
  },
});
