import { defineConfig } from '@playwright/test';

/**
 * P4-1 扩展 E2E 配置（E2E-1～E2E-4）。
 *
 * 与 Web E2E 配置分开：不启动 Next / Fastify / 假上游，只加载 `plasmo build` 产物。
 * 扩展只能在 **headed** Chromium 中加载；Linux CI 需要 xvfb（或 `xvfb-run`）。
 */
export default defineConfig({
  testDir: './tests-extension',
  outputDir: './test-results-extension',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? 'github' : 'list',
  globalSetup: './support/buildExtension.ts',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [{ name: 'extension' }]
});
