import {
  E2E_EVM_ADDRESS,
  E2E_EVM_PRIVATE_KEY,
  E2E_VAULT_PASSWORD,
  expect,
  test
} from '../support/extensionWallet';

/**
 * E2E-2：在全新 profile 中用公开 Hardhat 测试私钥导入 EVM 账户。
 *
 * 断言扩展真实 UI、加密存储与刷新后的持久化；不访问真实链。
 * 安全：只使用公开测试私钥；本地存储断言确保明文私钥与口令未落盘。
 */

const ACCOUNTS_BUNDLE_KEY = 'web3_wallet_accounts_bundle_v1';

test('导入公开测试私钥后账户加密持久化', async ({ extension }) => {
  const page = await extension.openPage('tabs/evmAccounts.html');
  await expect(page.getByText('EVM 账户列表（新标签页）')).toBeVisible();

  await page.getByRole('button', { name: '添加 EVM 账户' }).click();
  await expect(page.getByText('添加 EVM 账户（新标签页）')).toBeVisible();

  await page.getByRole('button', { name: '导入一个' }).click();
  await page.getByRole('button', { name: '私钥', exact: true }).click();
  await page.locator('#wallet-pk').fill(E2E_EVM_PRIVATE_KEY);
  await page.locator('#wallet-acc-label').fill('E2E 测试账户');
  await page.locator('#wallet-pw1').fill(E2E_VAULT_PASSWORD);
  await page.locator('#wallet-pw2').fill(E2E_VAULT_PASSWORD);
  await page.getByRole('button', { name: '添加加密账户' }).click();

  await expect(page.getByText('已添加账户（私钥）')).toBeVisible();
  await page.getByRole('button', { name: '返回列表' }).click();
  await expect(page.getByText('已导入 EVM 账户（1）')).toBeVisible();
  await expect(page.getByText(E2E_EVM_ADDRESS, { exact: true })).toBeVisible();
  await expect(page.getByText('E2E 测试账户', { exact: true })).toBeVisible();

  const stored = await page.evaluate(async (key) => {
    const api = (
      globalThis as unknown as {
        chrome: {
          storage: {
            local: {
              get: (storageKey: string) => Promise<Record<string, unknown>>;
            };
          };
        };
      }
    ).chrome;
    return api.storage.local.get(key);
  }, ACCOUNTS_BUNDLE_KEY);

  const bundle = stored[ACCOUNTS_BUNDLE_KEY] as
    | { accounts?: Array<Record<string, unknown>> }
    | undefined;
  expect(bundle?.accounts).toHaveLength(1);
  expect(bundle?.accounts?.[0]).toMatchObject({
    address: E2E_EVM_ADDRESS,
    walletKind: 'privateKey'
  });
  expect(bundle?.accounts?.[0]?.cipherB64).toEqual(expect.any(String));
  expect(bundle?.accounts?.[0]?.saltB64).toEqual(expect.any(String));
  expect(bundle?.accounts?.[0]?.ivB64).toEqual(expect.any(String));

  const serialized = JSON.stringify(stored);
  expect(serialized).not.toContain(E2E_EVM_PRIVATE_KEY.slice(2));
  expect(serialized).not.toContain(E2E_VAULT_PASSWORD);

  await page.reload();
  await expect(page.getByText('已导入 EVM 账户（1）')).toBeVisible();
  await expect(page.getByText(E2E_EVM_ADDRESS, { exact: true })).toBeVisible();
});
