import { defineConfig, devices } from "@playwright/test";

/**
 * See https://playwright.dev/docs/test-configuration.
 *
 * 支持通过 ADMIN_URL 环境变量指定目标地址，用于针对已部署环境手动跑 e2e：
 *   ADMIN_URL=https://admin.example.com pnpm test:e2e
 */

const baseURL = process.env.ADMIN_URL || "http://localhost:3000";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["html", { open: "never" }]],

  use: {
    baseURL,
    trace: "on-first-retry",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],

  /* 未指定 ADMIN_URL 时自动启动 dev server，已有则复用 */
  webServer: process.env.ADMIN_URL
    ? undefined
    : {
        command: "pnpm dev",
        url: baseURL,
        reuseExistingServer: true,
      },
});
