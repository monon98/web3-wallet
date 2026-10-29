import type { TronMessageSignMode } from '~/types';
import { bytesToHex, hexToBytes } from '~web3/evm/viem';
import {
  tronWebAddressApi,
  tronWebSignLegacyMessage,
  tronWebSignTip191Message,
  tronWebSignTransaction
} from '~web3/tvm/tronWeb';

import { decryptUtf8WithPassword } from './crypto';
import { getTvmAccountStoredByAddress } from './tvmRecord';

/**
 * **TVM(Tron) 解密与签名**（P2-4，仅 background 调用）。
 *
 * 上游：`utils/bridge/tron/resolvePendingTron.ts`（用户批准后）与审批页提交的 vault 口令。
 * 安全边界：明文私钥只在单次签名调用内存在，**不落盘、不进 content script / 网页**；
 * 本模块与调用方都不得把私钥、口令或消息原文写入 `extLog`。
 *
 * Stage 1 不做 TVM 解锁缓存：每次审批都要求口令（EVM 的 P2-2 解锁缓存仅覆盖 EVM）。
 */

export type UnlockedTvmAccount = {
  addressBase58: string;
  addressHex: string;
  /** 64 位十六进制，无 `0x` 前缀 */
  privateKeyHex: string;
};

function normalizePrivateKeyHex(raw: string): string | null {
  const hex = raw.trim().replace(/^0x/i, '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

/**
 * 使用 vault 口令解密指定 TVM 账户。
 *
 * @param addressInput Base58（`T...`）或 `41` 前缀 hex
 * @returns 口令错误、地址不在当前档案或密文损坏时返回 `null`（不区分原因，避免口令探测）
 */
export async function unlockTvmAccountForAddress(
  addressInput: string,
  password: string
): Promise<UnlockedTvmAccount | null> {
  if (!password) {
    return null;
  }
  const stored = await getTvmAccountStoredByAddress(addressInput);
  if (!stored) {
    return null;
  }
  let plaintext: string;
  try {
    plaintext = await decryptUtf8WithPassword(stored, password);
  } catch {
    return null;
  }
  let parsed: { k?: string; v?: string };
  try {
    parsed = JSON.parse(plaintext) as { k?: string; v?: string };
  } catch {
    return null;
  }
  if (parsed.k !== 'p' || typeof parsed.v !== 'string') {
    return null;
  }
  const privateKeyHex = normalizePrivateKeyHex(parsed.v);
  if (!privateKeyHex) {
    return null;
  }
  // 校验解密结果确实对应该地址，防止存储被篡改后跨账户签名。
  const derived = tronWebAddressApi().fromPrivateKey(privateKeyHex);
  if (derived === false || derived !== stored.addressBase58) {
    return null;
  }
  return {
    addressBase58: stored.addressBase58,
    addressHex: stored.addressHex,
    privateKeyHex
  };
}

/**
 * 对已编码的消息字节签名。
 *
 * @param mode `tip191` 使用 TIP-191 头；`legacyHex` 使用旧式 `\n32` 头（调用方传入的 hex 字节）
 * @returns `0x` 前缀签名
 */
export function signTronMessage(privateKeyHex: string, messageBytes: Uint8Array, mode: TronMessageSignMode): string {
  if (mode === 'legacyHex') {
    return tronWebSignLegacyMessage(bytesToHex(messageBytes).slice(2), privateKeyHex);
  }
  return tronWebSignTip191Message(messageBytes, privateKeyHex);
}

/**
 * 对已通过 `validateTronTransactionForSigning` 的交易签名。
 * 先复制交易再去掉旧签名，避免修改 `chrome.storage.session` 中的挂起对象。
 */
export function signTronTransaction(
  privateKeyHex: string,
  transaction: Record<string, unknown>
): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(transaction)) as Record<string, unknown>;
  delete clone.signature;
  return tronWebSignTransaction(privateKeyHex, clone);
}

/** 将 DApp 的消息参数规范为待签名字节；非法输入返回 `null`。 */
export function tronMessageToBytes(message: unknown): Uint8Array | null {
  if (typeof message === 'string') {
    return new TextEncoder().encode(message);
  }
  if (Array.isArray(message)) {
    if (!message.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255)) {
      return null;
    }
    return new Uint8Array(message);
  }
  return null;
}

/**
 * 旧式 `tronWeb.trx.signMessage` 的入参：hex 字符串（可带 `0x`）。
 * 非 hex 或长度为奇数时返回 `null`，由调用方按参数错误拒绝。
 */
export function tronLegacyMessageHexToBytes(message: unknown): Uint8Array | null {
  if (typeof message !== 'string') {
    return null;
  }
  const hex = message.trim().replace(/^0x/i, '');
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  try {
    return hexToBytes(`0x${hex}`);
  } catch {
    return null;
  }
}
