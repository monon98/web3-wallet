import type { BtcPsbtSignResult } from '~/types';
import { signBtcPsbt } from '~web3/btc/btcPsbt';
import { btcP2wpkhAddressFromPrivateKey, normalizeBtcPrivateKeyHex } from '~web3/btc/btcWallet';

import { getBtcAccountStoredByAddress } from './btcRecord';
import { decryptUtf8WithPassword } from './crypto';

/**
 * **BTC 解密与 PSBT 签名**（P2-5 Stage 1，仅 background 调用）。
 *
 * 上游：`utils/btc/btcPsbtSigning.ts`（`RUNTIME_MSG_BTC_SIGN_PSBT`）。
 * 安全边界：明文私钥只在单次签名调用内存在，**不落盘、不进 content script / 网页**；
 * 本模块与调用方都不得把私钥、WIF、口令或 PSBT 原文写入 `extLog`。
 *
 * 与 TVM 一致，Stage 1 不做 BTC 解锁缓存：每次签名都要求 vault 口令。
 */

export type UnlockedBtcAccount = {
  address: string;
  /** 64 位十六进制，无 `0x` 前缀 */
  privateKeyHex: string;
};

/**
 * 使用 vault 口令解密指定 BTC 账户。
 *
 * @returns 口令错误、地址不在当前档案或密文损坏时返回 `null`（不区分原因，避免口令探测）
 */
export async function unlockBtcAccountForAddress(
  addressInput: string,
  password: string
): Promise<UnlockedBtcAccount | null> {
  if (!password) {
    return null;
  }
  const stored = await getBtcAccountStoredByAddress(addressInput);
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
  const privateKeyHex = normalizeBtcPrivateKeyHex(parsed.v);
  if (!privateKeyHex) {
    return null;
  }
  // 校验解密结果确实对应该地址，防止存储被篡改后跨账户签名。
  const derived = btcP2wpkhAddressFromPrivateKey(privateKeyHex);
  if (!derived || derived.address !== stored.address) {
    return null;
  }
  return { address: stored.address, privateKeyHex };
}

/**
 * 解密并签名 PSBT，返回已 finalize 的 PSBT 与 raw tx（不广播）。
 *
 * @returns 失败时返回 `{ ok: false, error }`，错误码由 UI 映射；成功结果含手续费与输入 / 输出数量
 */
export async function signBtcPsbtWithPassword(
  address: string,
  psbtBase64: string,
  password: string
): Promise<BtcPsbtSignResult> {
  const unlocked = await unlockBtcAccountForAddress(address, password);
  if (!unlocked) {
    return { ok: false, error: 'unlock_failed' };
  }
  try {
    const outcome = signBtcPsbt(psbtBase64, unlocked.privateKeyHex, unlocked.address);
    return {
      ok: true,
      signedPsbtBase64: outcome.signedPsbtBase64,
      txHex: outcome.txHex,
      txid: outcome.txid,
      feeSats: outcome.preview.feeSats,
      inputCount: outcome.preview.inputCount,
      outputCount: outcome.preview.outputCount
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'psbt_sign_failed' };
  }
}
