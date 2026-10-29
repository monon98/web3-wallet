import { WALLET_PROFILE_ACCOUNT_MAX } from '~/constants';
import type { AccountsBundleV1, WalletAccountStored, WalletAccountSummary } from '~/types/vault';
import { extLogWarn } from '~lib/extensionLog';
import { getAddress } from '~web3/evm/viem';

import { encryptUtf8WithPassword } from './crypto';
import { DEFAULT_PROFILE_ID, getActiveProfileId } from './profiles';

/**
 * **加密账户包**（`chrome.storage.local`）：多条 `WalletAccountStored`（助记词或私钥经 AES 加密后的 payload）。
 * 仅暴露摘要列表给 UI；解密仅在 `signing.unlockLocalAccountForAddress` / `unlockSession` 等用户口令路径。
 *
 * **多钱包档案（P2-1）**：每条记录带可选 `profileId`，旧记录缺省归入 `DEFAULT_PROFILE_ID`。
 * 除 `deleteWalletAccountsByProfile` 外，本模块导出 API 均只读写**当前活动档案**；列表顺序、
 * 默认账户与上限也按档案独立计算。
 *
 * 加载时若某条 `address` 无法 `getAddress` 规范化则**丢弃该条**并打 `vault_bundle_coerce`
 * （不记录地址或密文）。
 */

export const WALLET_ACCOUNTS_BUNDLE_STORAGE_KEY = 'web3_wallet_accounts_bundle_v1' as const;
const ACCOUNTS_BUNDLE_KEY = WALLET_ACCOUNTS_BUNDLE_STORAGE_KEY;

function isAccountsBundle(raw: unknown): raw is AccountsBundleV1 {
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
      (x.walletKind === 'mnemonic' || x.walletKind === 'privateKey') &&
      typeof x.saltB64 === 'string' &&
      typeof x.ivB64 === 'string' &&
      typeof x.cipherB64 === 'string' &&
      typeof x.address === 'string' &&
      (x.profileId === undefined || typeof x.profileId === 'string')
    );
  });
}

function accountProfileId(account: WalletAccountStored): string {
  return account.profileId ?? DEFAULT_PROFILE_ID;
}

/** 读取完整账户包（保留全部档案）；地址规范化失败时丢弃该条。 */
async function loadBundle(): Promise<AccountsBundleV1> {
  const bag = await chrome.storage.local.get(ACCOUNTS_BUNDLE_KEY);
  const raw = bag[ACCOUNTS_BUNDLE_KEY];
  if (!isAccountsBundle(raw)) {
    return { version: 1, accounts: [] };
  }
  const accounts: WalletAccountStored[] = [];
  let skippedInvalidAddress = 0;
  for (const a of raw.accounts) {
    try {
      accounts.push({
        ...a,
        profileId: a.profileId ?? DEFAULT_PROFILE_ID,
        address: getAddress(a.address as `0x${string}`)
      });
    } catch {
      skippedInvalidAddress += 1;
    }
  }
  if (skippedInvalidAddress > 0) {
    extLogWarn('vault_bundle_coerce', {
      reason: 'invalid_address_record',
      skippedCount: skippedInvalidAddress
    });
  }
  return { version: 1, accounts };
}

async function saveBundle(bundle: AccountsBundleV1): Promise<void> {
  await chrome.storage.local.set({ [ACCOUNTS_BUNDLE_KEY]: bundle });
}

async function loadActiveAccounts(): Promise<WalletAccountStored[]> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  return bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId);
}

export async function listWalletAccountSummaries(): Promise<WalletAccountSummary[]> {
  const accounts = await loadActiveAccounts();
  return accounts.map(({ id, label, walletKind, address }) => ({
    id,
    label,
    walletKind,
    address
  }));
}

export async function hasWalletAccounts(): Promise<boolean> {
  return (await loadActiveAccounts()).length > 0;
}

/** 当前档案列表顺序第一个账户地址；无账户时 null */
export async function getFirstWalletAccountAddress(): Promise<`0x${string}` | null> {
  return (await loadActiveAccounts())[0]?.address ?? null;
}

/**
 * 将助记词加密为 `{ k:'m', v: mnemonic }` 后入库；`address` 须与派生地址一致（由 UI 预先校验）。
 *
 * 写入当前活动档案；单档案账户数量达到 `WALLET_PROFILE_ACCOUNT_MAX` 时抛 `profile_account_limit`。
 */
export async function addWalletAccountFromMnemonic(
  mnemonic: string,
  password: string,
  address: `0x${string}`,
  hdPath: string,
  label?: string
): Promise<WalletAccountStored> {
  const normalized = mnemonic.trim().replace(/\s+/g, ' ');
  const plaintext = JSON.stringify({ k: 'm', v: normalized, p: hdPath.trim() });
  const { saltB64, ivB64, cipherB64 } = await encryptUtf8WithPassword(plaintext, password);
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  const activeCount = bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId).length;
  if (activeCount >= WALLET_PROFILE_ACCOUNT_MAX) {
    throw new Error('profile_account_limit');
  }
  const id = crypto.randomUUID();
  const acc: WalletAccountStored = {
    id,
    label: (label?.trim() || `账户 ${activeCount + 1}`).slice(0, 48),
    walletKind: 'mnemonic',
    saltB64,
    ivB64,
    cipherB64,
    address: getAddress(address),
    profileId: activeProfileId
  };
  await saveBundle({ version: 1, accounts: [...bundle.accounts, acc] });
  return acc;
}

/**
 * 私钥明文仅出现在加密调用栈中，持久化仅为 `{ k:'p', v: privateKey }` 的密文。
 * 写入当前活动档案；账户数量上限同助记词导入。
 */
export async function addWalletAccountFromPrivateKey(
  privateKey: `0x${string}`,
  password: string,
  address: `0x${string}`,
  label?: string
): Promise<WalletAccountStored> {
  const plaintext = JSON.stringify({ k: 'p', v: privateKey });
  const { saltB64, ivB64, cipherB64 } = await encryptUtf8WithPassword(plaintext, password);
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  const activeCount = bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId).length;
  if (activeCount >= WALLET_PROFILE_ACCOUNT_MAX) {
    throw new Error('profile_account_limit');
  }
  const id = crypto.randomUUID();
  const acc: WalletAccountStored = {
    id,
    label: (label?.trim() || `账户 ${activeCount + 1}`).slice(0, 48),
    walletKind: 'privateKey',
    saltB64,
    ivB64,
    cipherB64,
    address: getAddress(address),
    profileId: activeProfileId
  };
  await saveBundle({ version: 1, accounts: [...bundle.accounts, acc] });
  return acc;
}

/** 删除当前档案中的指定账户；其它档案的同 ID 记录不受影响（ID 全局唯一，仅作防御）。 */
export async function removeWalletAccount(id: string): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.filter((a) => !(a.id === id && accountProfileId(a) === activeProfileId))
  });
}

export async function renameWalletAccount(id: string, label: string): Promise<void> {
  const nextLabel = label.trim().slice(0, 48) || '未命名';
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.map((a) =>
      a.id === id && accountProfileId(a) === activeProfileId ? { ...a, label: nextLabel } : a
    )
  });
}

/**
 * 在当前档案内移动账户一位；只重排本档案账户，其它档案记录的位置保持不变。
 * 首条为「默认」展示与连接审批优先项。
 */
async function moveWalletAccount(id: string, delta: -1 | 1): Promise<void> {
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
export async function moveWalletAccountUp(id: string): Promise<void> {
  await moveWalletAccount(id, -1);
}

/** 在列表中下移一位。 */
export async function moveWalletAccountDown(id: string): Promise<void> {
  await moveWalletAccount(id, 1);
}

/** 清空当前档案的账户；其它档案保留。 */
export async function clearAllWalletAccounts(): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.filter((a) => accountProfileId(a) !== activeProfileId)
  });
}

/** 按地址查找当前档案的本地加密账户（用于签名前解密）。 */
export async function getWalletAccountStoredByAddress(address: `0x${string}`): Promise<WalletAccountStored | null> {
  const accounts = await loadActiveAccounts();
  const want = getAddress(address).toLowerCase();
  const hit = accounts.find((a) => a.address.toLowerCase() === want);
  return hit ?? null;
}

/**
 * 删除指定档案的全部 EVM 账户（供档案删除编排使用，可跨活动档案）。
 *
 * @returns 被删除的账户数量
 */
export async function deleteWalletAccountsByProfile(profileId: string): Promise<number> {
  const bundle = await loadBundle();
  const next = bundle.accounts.filter((a) => accountProfileId(a) !== profileId);
  const removed = bundle.accounts.length - next.length;
  if (removed > 0) {
    await saveBundle({ version: 1, accounts: next });
  }
  return removed;
}
