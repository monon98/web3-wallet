import { WALLET_PROFILE_ACCOUNT_MAX } from '~/constants';
import type { BtcAccountsBundleV1, BtcAccountStored, BtcAccountSummary } from '~/types';
import { extLogWarn } from '~lib/extensionLog';
import {
  btcP2wpkhAddressFromPrivateKey,
  decodeBtcWif,
  generateBtcP2wpkhAccount,
  isBtcP2wpkhAddress,
  normalizeBtcPrivateKeyHex
} from '~web3/btc/btcWallet';

import { encryptUtf8WithPassword } from './crypto';
import { DEFAULT_PROFILE_ID, getActiveProfileId } from './profiles';

/**
 * **BTC 加密账户包**（`chrome.storage.local`，P2-5 Stage 1）：主网 P2WPKH 账户，私钥经 AES 加密后的 payload。
 *
 * 上游：`tabs/btcAccounts.tsx`（导入 / 生成 / 列表）与 `utils/vault/btcSigning.ts`（解密签名）。
 * 仅暴露摘要列表给 UI；明文私钥只在加密或单次签名调用内存在，**不落盘、不写日志、不进入桥接响应**。
 *
 * **多钱包档案**：记录带可选 `profileId`，旧记录缺省归入 `DEFAULT_PROFILE_ID`；
 * 除 `deleteBtcAccountsByProfile` 外，本模块导出 API 均只读写**当前活动档案**。
 */

export const BTC_ACCOUNTS_BUNDLE_STORAGE_KEY = 'web3_wallet_btc_accounts_bundle_v1' as const;
const ACCOUNTS_BUNDLE_KEY = BTC_ACCOUNTS_BUNDLE_STORAGE_KEY;

function isBundle(raw: unknown): raw is BtcAccountsBundleV1 {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const o = raw as Record<string, unknown>;
  if (o.version !== 1 || !Array.isArray(o.accounts)) {
    return false;
  }
  return o.accounts.every((a) => {
    if (!a || typeof a !== 'object') {
      return false;
    }
    const x = a as Record<string, unknown>;
    return (
      typeof x.id === 'string' &&
      typeof x.label === 'string' &&
      x.walletKind === 'privateKey' &&
      typeof x.saltB64 === 'string' &&
      typeof x.ivB64 === 'string' &&
      typeof x.cipherB64 === 'string' &&
      typeof x.address === 'string' &&
      x.scriptKind === 'p2wpkh' &&
      x.network === 'mainnet' &&
      (x.profileId === undefined || typeof x.profileId === 'string')
    );
  });
}

function accountProfileId(account: BtcAccountStored): string {
  return account.profileId ?? DEFAULT_PROFILE_ID;
}

/** 读取完整 BTC 账户包（保留全部档案）；非法地址记录丢弃并记录数量（不含地址 / 密文）。 */
async function loadBundle(): Promise<BtcAccountsBundleV1> {
  const bag = await chrome.storage.local.get(ACCOUNTS_BUNDLE_KEY);
  const raw = bag[ACCOUNTS_BUNDLE_KEY];
  if (!isBundle(raw)) {
    return { version: 1, accounts: [] };
  }
  const accounts: BtcAccountStored[] = [];
  let skippedInvalidAddress = 0;
  for (const a of raw.accounts) {
    if (!isBtcP2wpkhAddress(a.address)) {
      skippedInvalidAddress += 1;
      continue;
    }
    accounts.push({ ...a, profileId: a.profileId ?? DEFAULT_PROFILE_ID });
  }
  if (skippedInvalidAddress > 0) {
    extLogWarn('btc_vault_bundle_coerce', { reason: 'invalid_address_record', skippedCount: skippedInvalidAddress });
  }
  return { version: 1, accounts };
}

async function saveBundle(bundle: BtcAccountsBundleV1): Promise<void> {
  await chrome.storage.local.set({ [ACCOUNTS_BUNDLE_KEY]: bundle });
}

async function loadActiveAccounts(): Promise<BtcAccountStored[]> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  return bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId);
}

function toSummary(account: BtcAccountStored): BtcAccountSummary {
  return {
    id: account.id,
    label: account.label,
    walletKind: account.walletKind,
    address: account.address,
    scriptKind: account.scriptKind,
    network: account.network
  };
}

export async function listBtcAccountSummaries(): Promise<BtcAccountSummary[]> {
  return (await loadActiveAccounts()).map(toSummary);
}

export async function hasBtcAccounts(): Promise<boolean> {
  return (await loadActiveAccounts()).length > 0;
}

/** 当前档案列表首条摘要；无账户时 `null`。 */
export async function getFirstBtcAccountSummary(): Promise<BtcAccountSummary | null> {
  const first = (await loadActiveAccounts())[0];
  return first ? toSummary(first) : null;
}

/** 按主网 P2WPKH 地址查找**当前档案**的本地加密账户。 */
export async function getBtcAccountStoredByAddress(addressInput: string): Promise<BtcAccountStored | null> {
  const address = addressInput.trim();
  if (!address) {
    return null;
  }
  const accounts = await loadActiveAccounts();
  return accounts.find((a) => a.address === address) ?? null;
}

/** 当前档案账户数达到上限时抛 `profile_account_limit`。 */
function assertActiveAccountLimit(activeCount: number): void {
  if (activeCount >= WALLET_PROFILE_ACCOUNT_MAX) {
    throw new Error('profile_account_limit');
  }
}

/** 接受 WIF（压缩主网）或 64 位十六进制私钥；非法输入返回 `null`。 */
function privateKeyFromInput(input: string): string | null {
  const hex = normalizeBtcPrivateKeyHex(input);
  if (hex) {
    return hex;
  }
  return decodeBtcWif(input);
}

async function storeEncryptedAccount(
  privateKeyHex: string,
  address: string,
  password: string,
  label: string | undefined
): Promise<BtcAccountStored> {
  const plaintext = JSON.stringify({ k: 'p', v: privateKeyHex });
  const { saltB64, ivB64, cipherB64 } = await encryptUtf8WithPassword(plaintext, password);
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  const activeCount = bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId).length;
  assertActiveAccountLimit(activeCount);
  if (bundle.accounts.some((a) => accountProfileId(a) === activeProfileId && a.address === address)) {
    throw new Error('duplicate_btc_address');
  }
  const acc: BtcAccountStored = {
    id: crypto.randomUUID(),
    label: (label?.trim() || `Bitcoin 账户 ${activeCount + 1}`).slice(0, 48),
    walletKind: 'privateKey',
    saltB64,
    ivB64,
    cipherB64,
    address,
    scriptKind: 'p2wpkh',
    network: 'mainnet',
    profileId: activeProfileId
  };
  await saveBundle({ version: 1, accounts: [...bundle.accounts, acc] });
  return acc;
}

/**
 * 通过 WIF 或 64 位私钥导入 BTC 账户（写入当前活动档案）。
 *
 * @throws `invalid_private_key` / `duplicate_btc_address` / `profile_account_limit`
 */
export async function addBtcAccountFromPrivateKey(
  privateKeyInput: string,
  password: string,
  label?: string
): Promise<BtcAccountStored> {
  const privateKeyHex = privateKeyFromInput(privateKeyInput);
  if (!privateKeyHex) {
    throw new Error('invalid_private_key');
  }
  const derived = btcP2wpkhAddressFromPrivateKey(privateKeyHex);
  if (!derived) {
    throw new Error('invalid_private_key');
  }
  return storeEncryptedAccount(privateKeyHex, derived.address, password, label);
}

/**
 * 生成一条新 BTC 账户并直接加密入库（写入当前活动档案）。
 *
 * @returns `wif` **仅用于本次一次性备份展示**；调用方不得写入日志或持久化明文。
 * @throws `btc_generate_failed` / `profile_account_limit`
 */
export async function generateAndAddBtcAccount(
  password: string,
  label?: string
): Promise<{ account: BtcAccountStored; wif: string }> {
  const created = generateBtcP2wpkhAccount();
  if (!created) {
    throw new Error('btc_generate_failed');
  }
  const account = await storeEncryptedAccount(created.privateKeyHex, created.address, password, label);
  return { account, wif: created.wif };
}

/** 删除当前档案中的指定 BTC 账户。 */
export async function removeBtcAccount(id: string): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.filter((a) => !(a.id === id && accountProfileId(a) === activeProfileId))
  });
}

export async function renameBtcAccount(id: string, label: string): Promise<void> {
  const nextLabel = label.trim().slice(0, 48) || '未命名';
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.map((a) =>
      a.id === id && accountProfileId(a) === activeProfileId ? { ...a, label: nextLabel } : a
    )
  });
}

/** 在当前档案内移动一位；其它档案记录的位置保持不变。 */
async function moveBtcAccount(id: string, delta: -1 | 1): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  const activeAccounts = bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId);
  const idx = activeAccounts.findIndex((a) => a.id === id);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= activeAccounts.length) {
    return;
  }
  [activeAccounts[idx], activeAccounts[target]] = [activeAccounts[target], activeAccounts[idx]];
  let cursor = 0;
  const next = bundle.accounts.map((a) => (accountProfileId(a) === activeProfileId ? activeAccounts[cursor++] : a));
  await saveBundle({ version: 1, accounts: next });
}

/** 在列表中上移一位（更靠前）。 */
export async function moveBtcAccountUp(id: string): Promise<void> {
  await moveBtcAccount(id, -1);
}

/** 在列表中下移一位。 */
export async function moveBtcAccountDown(id: string): Promise<void> {
  await moveBtcAccount(id, 1);
}

/** 清空当前档案的 BTC 账户；其它档案保留。 */
export async function clearAllBtcAccounts(): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.filter((a) => accountProfileId(a) !== activeProfileId)
  });
}

/**
 * 删除指定档案的全部 BTC 账户（供档案删除编排使用，可跨活动档案）。
 *
 * @returns 被删除的账户数量
 */
export async function deleteBtcAccountsByProfile(profileId: string): Promise<number> {
  const bundle = await loadBundle();
  const next = bundle.accounts.filter((a) => accountProfileId(a) !== profileId);
  const removed = bundle.accounts.length - next.length;
  if (removed > 0) {
    await saveBundle({ version: 1, accounts: next });
  }
  return removed;
}
