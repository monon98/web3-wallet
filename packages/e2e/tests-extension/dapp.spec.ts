import {
  getAddress,
  parseTransaction,
  recoverTransactionAddress,
  verifyMessage
} from 'viem';
import type {
  TransactionSerializableLegacy,
  TransactionSerialized
} from 'viem';

import { startDappServer } from '../support/dappServer';
import {
  E2E_EVM_ADDRESS,
  E2E_VAULT_PASSWORD,
  expect,
  importEvmTestAccount,
  test
} from '../support/extensionWallet';

/**
 * E2E-3 / E2E-4（签名部分）：连接本地 DApp → personal_sign / eth_signTransaction 审批 →
 * 结果回传页面。
 *
 * 页面由本地 HTTP server 提供，命中扩展内容脚本白名单；审批在扩展弹窗完成。
 * personal_sign 用 viem 验证签名；eth_signTransaction 只签名不广播，用 viem 解析 RLP 并恢复签名地址。
 * 全程不访问真实链、不广播交易。
 */

const SIGN_MESSAGE = 'E2E personal sign message';

/** 交易接收方（Hardhat 公开测试账户 #2）；仅用于本地签名校验。 */
const RECIPIENT = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' as const;
const TX_VALUE = 10_000_000_000_000_000n; // 0.01 ETH
const TX_GAS = 21_000n;
const TX_GAS_PRICE = 1_000_000_000n; // 1 gwei
const TX_NONCE = 0;

/** 显式给出 nonce / gas / gasPrice，避免测试依赖真实 RPC 的默认值。 */
const SIGN_TRANSACTION = {
  from: E2E_EVM_ADDRESS,
  to: RECIPIENT,
  value: '0x2386f26fc10000',
  gas: '0x5208',
  gasPrice: '0x3b9aca00',
  nonce: '0x0',
  chainId: '0x1'
} as const;

type DappOutput =
  | { ok: true; method: 'connect'; accounts: string[] }
  | { ok: true; method: 'sign'; signature: `0x${string}` }
  | {
      ok: true;
      method: 'signTransaction';
      signedTransaction: `0x${string}`;
    }
  | { ok: false; method: string; error: { code: unknown; message: string } };

function parseOutput(raw: string | null): DappOutput | null {
  if (!raw || raw === 'idle') {
    return null;
  }
  try {
    return JSON.parse(raw) as DappOutput;
  } catch {
    return null;
  }
}

test('连接本地 DApp 并完成 personal_sign / eth_signTransaction', async ({
  extension
}) => {
  const accountsPage = await extension.openPage('tabs/evmAccounts.html');
  await importEvmTestAccount(accountsPage);

  const server = await startDappServer({
    message: SIGN_MESSAGE,
    transaction: SIGN_TRANSACTION
  });
  try {
    const dapp = await extension.context.newPage();
    await dapp.goto(server.origin);
    await dapp.waitForFunction(() =>
      Boolean((globalThis as unknown as { ethereum?: unknown }).ethereum)
    );

    const connectApprovalPromise = extension.context.waitForEvent('page', {
      predicate: (page) => page.url().includes('/tabs/siteConnect.html'),
      timeout: 30_000
    });
    await dapp.getByRole('button', { name: 'connect' }).click();

    const connectApproval = await connectApprovalPromise;
    await expect(
      connectApproval.getByRole('heading', { name: '站点连接请求' })
    ).toBeVisible();
    await expect(connectApproval.getByText(server.origin)).toBeVisible();
    await connectApproval.getByRole('button', { name: '批准连接' }).click();

    await expect
      .poll(
        async () =>
          parseOutput(await dapp.locator('#output').textContent())?.method ?? ''
      )
      .toBe('connect');

    const connectOutput = parseOutput(
      await dapp.locator('#output').textContent()
    );
    expect(connectOutput).toMatchObject({
      ok: true,
      method: 'connect',
      accounts: [E2E_EVM_ADDRESS]
    });

    const signApprovalPromise = extension.context.waitForEvent('page', {
      predicate: (page) => page.url().includes('/tabs/signPersonal.html'),
      timeout: 30_000
    });
    await dapp.getByRole('button', { name: 'sign', exact: true }).click();

    const signApproval = await signApprovalPromise;
    await expect(
      signApproval.getByRole('heading', { name: '签名请求（personal_sign）' })
    ).toBeVisible();
    await expect(signApproval.getByText(SIGN_MESSAGE)).toBeVisible();
    await signApproval
      .getByPlaceholder('导入账户时设置的口令')
      .fill(E2E_VAULT_PASSWORD);
    await signApproval.getByRole('button', { name: '确认签名' }).click();

    await expect
      .poll(
        async () =>
          parseOutput(await dapp.locator('#output').textContent())?.method ?? ''
      )
      .toBe('sign');

    const signOutput = parseOutput(await dapp.locator('#output').textContent());
    if (!signOutput || signOutput.method !== 'sign' || !signOutput.ok) {
      throw new Error(`unexpected_sign_output:${JSON.stringify(signOutput)}`);
    }
    expect(signOutput.signature).toMatch(/^0x[0-9a-f]+$/i);
    const valid = await verifyMessage({
      address: E2E_EVM_ADDRESS,
      message: SIGN_MESSAGE,
      signature: signOutput.signature
    });
    expect(valid).toBe(true);

    const txApprovalPromise = extension.context.waitForEvent('page', {
      predicate: (page) =>
        page.url().includes('/tabs/signSendTransaction.html'),
      timeout: 30_000
    });
    await dapp.getByRole('button', { name: 'signTransaction' }).click();

    const txApproval = await txApprovalPromise;
    await expect(
      txApproval.getByRole('heading', {
        name: '签名交易（eth_signTransaction）'
      })
    ).toBeVisible();
    await expect(txApproval.getByText(server.origin)).toBeVisible();
    await expect(
      txApproval.getByText(E2E_EVM_ADDRESS, { exact: true })
    ).toBeVisible();
    await expect(txApproval.getByText(`to: ${RECIPIENT}`)).toBeVisible();

    // personal_sign 已解锁账户（TTL 内），通常无需再输口令；锁定状态下仍需输入。
    const passwordInput = txApproval.getByPlaceholder('导入账户时设置的口令');
    if ((await passwordInput.count()) > 0) {
      await passwordInput.fill(E2E_VAULT_PASSWORD);
    }
    await txApproval.getByRole('button', { name: '确认签名' }).click();

    await expect
      .poll(
        async () =>
          parseOutput(await dapp.locator('#output').textContent())?.method ?? ''
      )
      .toBe('signTransaction');

    const txOutput = parseOutput(await dapp.locator('#output').textContent());
    if (!txOutput || txOutput.method !== 'signTransaction' || !txOutput.ok) {
      throw new Error(
        `unexpected_sign_transaction_output:${JSON.stringify(txOutput)}`
      );
    }
    expect(txOutput.signedTransaction).toMatch(/^0x[0-9a-f]+$/i);

    const parsed = parseTransaction(
      txOutput.signedTransaction
    ) as TransactionSerializableLegacy;
    expect(parsed.chainId).toBe(1);
    expect(parsed.nonce).toBe(TX_NONCE);
    if (!parsed.to) {
      throw new Error('signed_transaction_missing_to');
    }
    expect(getAddress(parsed.to)).toBe(RECIPIENT);
    expect(parsed.value).toBe(TX_VALUE);
    expect(parsed.gas).toBe(TX_GAS);
    expect(parsed.gasPrice).toBe(TX_GAS_PRICE);

    const recovered = await recoverTransactionAddress({
      serializedTransaction: txOutput.signedTransaction as TransactionSerialized
    });
    expect(recovered).toBe(E2E_EVM_ADDRESS);
  } finally {
    await server.close();
  }
});
