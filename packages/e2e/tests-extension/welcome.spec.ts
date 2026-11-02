import { expect, test } from '../support/extensionWallet';

/**
 * E2E-1：验证 Playwright 能加载 `plasmo build` 产物，且安装引导页自动打开。
 *
 * 只访问扩展自身页面，不访问真实链、DApp 或第三方 API。
 */

test('加载扩展产物并自动打开安装引导', async ({ extension }) => {
  expect(extension.extensionId).toMatch(/^[a-p]{32}$/);
  expect(extension.serviceWorker.url()).toContain(
    `chrome-extension://${extension.extensionId}/`
  );

  const welcomeUrl = () =>
    extension.context
      .pages()
      .find((page) => page.url().includes('/tabs/welcome.html'));
  await expect
    .poll(() => welcomeUrl()?.url() ?? '', { timeout: 20_000 })
    .toContain('/tabs/welcome.html');

  const welcome = welcomeUrl();
  if (!welcome) {
    throw new Error('welcome_page_missing');
  }

  await expect(
    welcome.getByRole('heading', { level: 1, name: '欢迎使用本地 Web3 钱包' })
  ).toBeVisible();
  await expect(welcome.getByText('四条安全底线')).toBeVisible();
});
