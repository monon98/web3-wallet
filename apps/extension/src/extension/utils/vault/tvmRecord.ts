import { WALLET_PROFILE_ACCOUNT_MAX } from '~/constants';
import type { TvmAccountsBundleV1, TvmAccountStored, TvmAccountSummary } from '~/types/vault';
import { extLogWarn } from '~lib/extensionLog';
import { tronWebAddressApi, tronWebCreateAccount } from '~web3/tvm/tronWeb';

import { encryptUtf8WithPassword } from './crypto';
import { DEFAULT_PROFILE_ID, getActiveProfileId } from './profiles';

/**
 * **TVM(Tron) 加密账户包**（`chrome.storage.local`）：多条 `TvmAccountStored`（私钥经 AES 加密后的 payload）。
 * 仅暴露摘要列表给 UI；解密与签名能力后续可在独立模块中接入。
 *
 * **多钱包档案（P2-1）**：记录带可选 `profileId`，旧记录缺省归入 `DEFAULT_PROFILE_ID`；
 * 除 `deleteTvmAccountsByProfile` 外，本模块导出 API 均只读写**当前活动档案**。
 *
 * 加载时若某条地址无法通过 TronWeb 地址校验则丢弃该条，并打 `tvm_vault_bundle_coerce`
 * （不记录私钥/密文）。
 */

export const TVM_ACCOUNTS_BUNDLE_STORAGE_KEY = 'web3_wallet_tvm_accounts_bundle_v1' as const;
const ACCOUNTS_BUNDLE_KEY = TVM_ACCOUNTS_BUNDLE_STORAGE_KEY;

function isBundle(raw: unknown): raw is TvmAccountsBundleV1 {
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
      typeof x.addressBase58 === 'string' &&
      typeof x.addressHex === 'string' &&
      (x.profileId === undefined || typeof x.profileId === 'string')
    );
  });
}

/** 与入库明文 `{ k:'p', v }` 一致：64 位十六进制私钥（无 `0x`）。 */
function normalizePrivateKeyHexInput(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  const hex = s.startsWith('0x') ? s.slice(2) : s;
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    return null;
  }
  return hex;
}

function normalizeAddressPair(input: { base58: string; hex: string } | { base58: unknown; hex: unknown } | null): {
  base58: string;
  hex: string;
} | null {
  if (!input) {
    return null;
  }
  const base58 = typeof (input as { base58?: unknown }).base58 === 'string' ? (input as { base58: string }).base58 : '';
  const hex = typeof (input as { hex?: unknown }).hex === 'string' ? (input as { hex: string }).hex : '';
  try {
    const expectedHex = tronWebAddressApi().toHex(base58);
    if (typeof expectedHex !== 'string' || !/^41[0-9a-fA-F]{40}$/.test(expectedHex)) {
      return null;
    }
  } catch {
    return null;
  }
  if (!/^41[0-9a-fA-F]{40}$/.test(hex)) {
    return null;
  }
  return { base58, hex: hex.toUpperCase() };
}

function accountProfileId(account: TvmAccountStored): string {
  return account.profileId ?? DEFAULT_PROFILE_ID;
}

/** 读取完整 TVM 账户包（保留全部档案）；地址校验失败时丢弃该条。 */
async function loadBundle(): Promise<TvmAccountsBundleV1> {
  const bag = await chrome.storage.local.get(ACCOUNTS_BUNDLE_KEY);
  const raw = bag[ACCOUNTS_BUNDLE_KEY];
  if (!isBundle(raw)) {
    return { version: 1, accounts: [] };
  }
  const accounts: TvmAccountStored[] = [];
  let skippedInvalidAddress = 0;
  for (const a of raw.accounts) {
    try {
      const hex = tronWebAddressApi().toHex(a.addressBase58);
      if (!/^41[0-9a-fA-F]{40}$/.test(hex) || !/^41[0-9a-fA-F]{40}$/.test(a.addressHex)) {
        skippedInvalidAddress += 1;
        continue;
      }
    } catch {
      skippedInvalidAddress += 1;
      continue;
    }
    accounts.push({
      ...a,
      profileId: a.profileId ?? DEFAULT_PROFILE_ID,
      addressHex: a.addressHex.toUpperCase()
    });
  }
  if (skippedInvalidAddress > 0) {
    extLogWarn('tvm_vault_bundle_coerce', { reason: 'invalid_address_record', skippedCount: skippedInvalidAddress });
  }
  return { version: 1, accounts };
}

async function saveBundle(bundle: TvmAccountsBundleV1): Promise<void> {
  await chrome.storage.local.set({ [ACCOUNTS_BUNDLE_KEY]: bundle });
}

async function loadActiveAccounts(): Promise<TvmAccountStored[]> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  return bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId);
}

function toSummary(account: TvmAccountStored): TvmAccountSummary {
  return {
    id: account.id,
    label: account.label,
    walletKind: account.walletKind,
    addressBase58: account.addressBase58,
    addressHex: account.addressHex
  };
}

export async function listTvmAccountSummaries(): Promise<TvmAccountSummary[]> {
  return (await loadActiveAccounts()).map(toSummary);
}

export async function hasTvmAccounts(): Promise<boolean> {
  return (await loadActiveAccounts()).length > 0;
}

/** 当前档案列表首条摘要；无账户时 `null`（与 `record.getFirstWalletAccountAddress` 对齐用途）。 */
export async function getFirstTvmAccountSummary(): Promise<TvmAccountSummary | null> {
  const first = (await loadActiveAccounts())[0];
  return first ? toSummary(first) : null;
}

/**
 * 按 Base58（`T...`）或 hex（`41...` / 可选 `0x` 前缀）查找**当前档案**的本地加密账户；
 * 供后续 TVM 签名解密等路径使用。
 */
export async function getTvmAccountStoredByAddress(addressInput: string): Promise<TvmAccountStored | null> {
  const accounts = await loadActiveAccounts();
  const trimmed = addressInput.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith('T')) {
    const hit = accounts.find((a) => a.addressBase58 === trimmed);
    return hit ?? null;
  }
  const hexNorm = trimmed.replace(/^0x/i, '').toUpperCase();
  if (/^41[0-9A-F]{40}$/.test(hexNorm)) {
    const hit = accounts.find((a) => a.addressHex.toUpperCase() === hexNorm);
    return hit ?? null;
  }
  try {
    const converted = tronWebAddressApi().toHex(trimmed).toUpperCase();
    if (/^41[0-9A-F]{40}$/.test(converted)) {
      return accounts.find((a) => a.addressHex.toUpperCase() === converted) ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

/** 当前档案账户数达到上限时抛 `profile_account_limit`。 */
function assertActiveAccountLimit(activeCount: number): void {
  if (activeCount >= WALLET_PROFILE_ACCOUNT_MAX) {
    throw new Error('profile_account_limit');
  }
}

export async function addTvmAccountFromPrivateKey(
  privateKeyInput: string,
  password: string,
  label?: string
): Promise<TvmAccountStored> {
  const pk = normalizePrivateKeyHexInput(privateKeyInput);
  if (!pk) {
    throw new Error('invalid_private_key');
  }

  const addrApi = tronWebAddressApi();
  const base58 = addrApi.fromPrivateKey(pk);
  if (base58 === false) {
    throw new Error('invalid_private_key');
  }
  const hex = addrApi.toHex(base58);
  const pair = normalizeAddressPair({ base58, hex });
  if (!pair) {
    throw new Error('invalid_address_derived');
  }

  const plaintext = JSON.stringify({ k: 'p', v: pk });
  const { saltB64, ivB64, cipherB64 } = await encryptUtf8WithPassword(plaintext, password);
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  const activeCount = bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId).length;
  assertActiveAccountLimit(activeCount);
  const id = crypto.randomUUID();
  const acc: TvmAccountStored = {
    id,
    label: (label?.trim() || `Tron 账户 ${activeCount + 1}`).slice(0, 48),
    walletKind: 'privateKey',
    saltB64,
    ivB64,
    cipherB64,
    addressBase58: pair.base58,
    addressHex: pair.hex,
    profileId: activeProfileId
  };
  await saveBundle({ version: 1, accounts: [...bundle.accounts, acc] });
  return acc;
}

/**
 * 生成一条新 Tron 账户并直接加密入库（写入当前活动档案）。
 * 注意：该 API 会在内存中产生明文私钥；调用方应避免日志/上报，并尽快结束生命周期。
 */
export async function generateAndAddTvmAccount(password: string, label?: string): Promise<TvmAccountStored> {
  const created = await tronWebCreateAccount()();
  const pair = normalizeAddressPair(created?.address ?? null);
  const rawPk = created?.privateKey;
  if (typeof rawPk !== 'string' || !pair) {
    throw new Error('create_account_failed');
  }
  const pk = normalizePrivateKeyHexInput(rawPk);
  if (!pk) {
    throw new Error('create_account_failed');
  }
  const plaintext = JSON.stringify({ k: 'p', v: pk });
  const { saltB64, ivB64, cipherB64 } = await encryptUtf8WithPassword(plaintext, password);
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  const activeCount = bundle.accounts.filter((a) => accountProfileId(a) === activeProfileId).length;
  assertActiveAccountLimit(activeCount);
  const id = crypto.randomUUID();
  const acc: TvmAccountStored = {
    id,
    label: (label?.trim() || `Tron 账户 ${activeCount + 1}`).slice(0, 48),
    walletKind: 'privateKey',
    saltB64,
    ivB64,
    cipherB64,
    addressBase58: pair.base58,
    addressHex: pair.hex,
    profileId: activeProfileId
  };
  await saveBundle({ version: 1, accounts: [...bundle.accounts, acc] });
  return acc;
}

/** 删除当前档案中的指定 TVM 账户。 */
export async function removeTvmAccount(id: string): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.filter((a) => !(a.id === id && accountProfileId(a) === activeProfileId))
  });
}

export async function renameTvmAccount(id: string, label: string): Promise<void> {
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
async function moveTvmAccount(id: string, delta: -1 | 1): Promise<void> {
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
export async function moveTvmAccountUp(id: string): Promise<void> {
  await moveTvmAccount(id, -1);
}

/** 在列表中下移一位。 */
export async function moveTvmAccountDown(id: string): Promise<void> {
  await moveTvmAccount(id, 1);
}

/** 清空当前档案的 TVM 账户；其它档案保留。 */
export async function clearAllTvmAccounts(): Promise<void> {
  const [activeProfileId, bundle] = await Promise.all([getActiveProfileId(), loadBundle()]);
  await saveBundle({
    version: 1,
    accounts: bundle.accounts.filter((a) => accountProfileId(a) !== activeProfileId)
  });
}

/**
 * 删除指定档案的全部 TVM 账户（供档案删除编排使用，可跨活动档案）。
 *
 * @returns 被删除的账户数量
 */
export async function deleteTvmAccountsByProfile(profileId: string): Promise<number> {
  const bundle = await loadBundle();
  const next = bundle.accounts.filter((a) => accountProfileId(a) !== profileId);
  const removed = bundle.accounts.length - next.length;
  if (removed > 0) {
    await saveBundle({ version: 1, accounts: next });
  }
  return removed;
}
