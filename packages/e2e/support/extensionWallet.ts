import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect as baseExpect, chromium } from '@playwright/test';
import type { BrowserContext, Page, Worker } from '@playwright/test';

/**
 * 扩展 E2E 夹具：加载 `plasmo build` 产物并暴露扩展 ID / service worker / 扩展页。
 *
 * 每个测试使用独立临时用户数据目录，避免 vault、站点授权与安装引导状态互相污染。
 * 扩展只在 **headed** Chromium 中加载；Linux CI 需要 xvfb。
 * 测试只使用公开 Hardhat 测试账号，不含真实资产；日志与截图不得出现助记词 / 私钥。
 */

export const EXTENSION_BUILD_DIR = fileURLToPath(
  new URL('../../../apps/extension/build/chrome-mv3-prod', import.meta.url)
);

/** Hardhat 公开测试账户 #1；仅用于本地 / CI E2E。 */
export const E2E_EVM_PRIVATE_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as const;
export const E2E_EVM_ADDRESS =
  '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
export const E2E_VAULT_PASSWORD = 'e2e-test-password-123';

export type ExtensionHarness = {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
  /** 打开扩展内页面，例如 `tabs/evmAccounts.html`。 */
  openPage: (path: string) => Promise<Page>;
};

/**
 * 通过扩展 UI 导入公开测试私钥；调用方需先打开 `tabs/evmAccounts.html`。
 */
export async function importEvmTestAccount(
  page: Page,
  label = 'E2E 测试账户'
): Promise<void> {
  await page.getByRole('button', { name: '添加 EVM 账户' }).click();
  await page.getByRole('button', { name: '导入一个' }).click();
  await page.getByRole('button', { name: '私钥', exact: true }).click();
  await page.locator('#wallet-pk').fill(E2E_EVM_PRIVATE_KEY);
  await page.locator('#wallet-acc-label').fill(label);
  await page.locator('#wallet-pw1').fill(E2E_VAULT_PASSWORD);
  await page.locator('#wallet-pw2').fill(E2E_VAULT_PASSWORD);
  await page.getByRole('button', { name: '添加加密账户' }).click();
  await baseExpect(page.getByText('已添加账户（私钥）')).toBeVisible();
  await page.getByRole('button', { name: '返回列表' }).click();
  await baseExpect(page.getByText('已导入 EVM 账户（1）')).toBeVisible();
  await baseExpect(
    page.getByText(E2E_EVM_ADDRESS, { exact: true })
  ).toBeVisible();
}

type ExtensionFixtures = {
  extension: ExtensionHarness;
};

export const test = base.extend<ExtensionFixtures>({
  // Playwright 要求 fixture 首参使用对象解构；本夹具不依赖其它 fixture。
  // eslint-disable-next-line no-empty-pattern
  extension: async ({}, use) => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'web3-wallet-ext-e2e-'));
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      viewport: { width: 1280, height: 900 },
      args: [
        `--disable-extensions-except=${EXTENSION_BUILD_DIR}`,
        `--load-extension=${EXTENSION_BUILD_DIR}`
      ]
    });

    try {
      const serviceWorker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker', { timeout: 30_000 }));
      const extensionId = new URL(serviceWorker.url()).host;

      /** 打开扩展页；路径统一去掉前导 `/`，避免拼出双斜杠。 */
      const openPage = async (path: string): Promise<Page> => {
        const page = await context.newPage();
        await page.goto(
          `chrome-extension://${extensionId}/${path.replace(/^\//, '')}`
        );
        return page;
      };

      await use({ context, extensionId, serviceWorker, openPage });
    } finally {
      await context.close();
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
});

export const expect = baseExpect;
