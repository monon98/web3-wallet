import * as bitcoin from 'bitcoinjs-lib';

import type { BtcPsbtInputPreview, BtcPsbtOutputPreview, BtcPsbtPreview } from '~/types';
import { bytesToHex } from '~web3/evm/viem';

import {
  btcAddressToOutputScript,
  btcOutputScriptToAddress,
  btcP2wpkhAddressFromPrivateKey,
  btcSignerFromPrivateKey
} from './btcWallet';

/**
 * **PSBT 解析、校验与本地签名**（P2-5 Stage 1）。
 *
 * 上游：`tabs/btcAccounts.tsx` 的预览（无密钥）与 `utils/btc/btcPsbtSigning.ts`（background，解密后签名）。
 * 安全前提：审批预览与真正签名必须来自同一份 PSBT 字节；签名前再次校验所有输入都属于当前账户，
 * 拒绝已带签名、非 P2WPKH、缺少 `witnessUtxo`、非 SIGHASH_ALL 或手续费非正的 PSBT。
 *
 * 本模块不读取 / 记录私钥以外的敏感材料；签名器仅在调用栈内存在。
 */

const BTC_PSBT_MAX_INPUTS = 100;
const BTC_PSBT_MAX_OUTPUTS = 100;
/** 手续费占输入总额超过 10% 时提示复核（不阻断）。 */
const BTC_PSBT_HIGH_FEE_RATIO_BPS = 1000;
/** 或绝对值超过 0.01 BTC（1,000,000 sat）时提示复核。 */
const BTC_PSBT_HIGH_FEE_SATS = 1_000_000n;

function scriptEquals(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function toBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  return null;
}

function parsePsbt(psbtBase64: string): bitcoin.Psbt {
  const trimmed = psbtBase64.trim();
  if (!trimmed) {
    throw new Error('psbt_empty');
  }
  try {
    return bitcoin.Psbt.fromBase64(trimmed, { network: bitcoin.networks.bitcoin });
  } catch {
    throw new Error('psbt_parse_failed');
  }
}

/**
 * 解析并校验 PSBT，生成审批预览。
 *
 * @param psbtBase64 标准 base64 PSBT
 * @param ownAddress 当前账户的 P2WPKH 地址；所有输入必须由该地址的脚本提供
 * @throws `psbt_*` 稳定错误码（由 UI 映射为中文提示）
 */
export function inspectBtcPsbt(psbtBase64: string, ownAddress: string): BtcPsbtPreview {
  const psbt = parsePsbt(psbtBase64);
  const ownScript = btcAddressToOutputScript(ownAddress);
  if (!ownScript) {
    throw new Error('psbt_invalid_own_address');
  }

  const inputs = psbt.txInputs;
  const outputs = psbt.txOutputs;
  if (inputs.length === 0) {
    throw new Error('psbt_no_inputs');
  }
  if (outputs.length === 0) {
    throw new Error('psbt_no_outputs');
  }
  if (inputs.length > BTC_PSBT_MAX_INPUTS || outputs.length > BTC_PSBT_MAX_OUTPUTS) {
    throw new Error('psbt_too_large');
  }

  const inputPreviews: BtcPsbtInputPreview[] = [];
  let inputSum = 0n;

  for (let i = 0; i < inputs.length; i += 1) {
    const input = psbt.data.inputs[i];
    if (!input) {
      throw new Error('psbt_parse_failed');
    }
    if (input.redeemScript || input.witnessScript) {
      throw new Error('psbt_unsupported_script');
    }
    if (
      input.partialSig?.length ||
      input.finalScriptSig ||
      input.finalScriptWitness ||
      input.tapKeySig ||
      input.tapScriptSig?.length ||
      input.tapLeafScript?.length
    ) {
      throw new Error('psbt_already_signed');
    }
    if (input.sighashType !== undefined && input.sighashType !== bitcoin.Transaction.SIGHASH_ALL) {
      throw new Error('psbt_unsupported_sighash');
    }
    const witnessUtxo = input.witnessUtxo;
    if (!witnessUtxo) {
      // 仅支持 SegWit（P2WPKH）输入；nonWitnessUtxo 需要额外下载前序交易，Stage 1 不处理。
      throw new Error('psbt_missing_witness_utxo');
    }
    if (!scriptEquals(witnessUtxo.script, ownScript)) {
      throw new Error('psbt_input_not_owned');
    }
    const value = toBigInt(witnessUtxo.value);
    if (value === null) {
      throw new Error('psbt_invalid_input_value');
    }
    const txInput = inputs[i];
    inputSum += value;
    inputPreviews.push({
      txid: bytesToHex(new Uint8Array(txInput.hash).reverse()).slice(2),
      vout: txInput.index,
      valueSats: value.toString(),
      address: btcOutputScriptToAddress(witnessUtxo.script)
    });
  }

  let outputSum = 0n;
  const outputPreviews: BtcPsbtOutputPreview[] = outputs.map((output) => {
    const value = toBigInt(output.value);
    if (value === null) {
      throw new Error('psbt_invalid_output_value');
    }
    outputSum += value;
    const address = output.address ?? btcOutputScriptToAddress(output.script);
    return {
      address: address ?? null,
      valueSats: value.toString(),
      isOwn: address === ownAddress
    };
  });

  const fee = inputSum - outputSum;
  if (fee <= 0n) {
    throw new Error('psbt_invalid_fee');
  }
  const feeRatioBps = inputSum > 0n ? Number((fee * 10_000n) / inputSum) : null;
  const highFee = (feeRatioBps !== null && feeRatioBps > BTC_PSBT_HIGH_FEE_RATIO_BPS) || fee > BTC_PSBT_HIGH_FEE_SATS;

  return {
    inputs: inputPreviews,
    outputs: outputPreviews,
    inputCount: inputs.length,
    outputCount: outputs.length,
    feeSats: fee.toString(),
    feeRatioBps,
    highFee
  };
}

export type BtcPsbtSignOutcome = {
  signedPsbtBase64: string;
  txHex: string;
  txid: string;
  preview: BtcPsbtPreview;
};

/**
 * 对已通过 {@link inspectBtcPsbt} 校验的 PSBT 签名并 finalize。
 *
 * @param privateKeyHex 解密后的 32 字节私钥（无 `0x`）
 * @throws `psbt_*` 校验错误或 `invalid_btc_private_key`
 */
export function signBtcPsbt(psbtBase64: string, privateKeyHex: string, ownAddress: string): BtcPsbtSignOutcome {
  const preview = inspectBtcPsbt(psbtBase64, ownAddress);
  const derived = btcP2wpkhAddressFromPrivateKey(privateKeyHex);
  if (!derived || derived.address !== ownAddress) {
    throw new Error('psbt_key_address_mismatch');
  }

  const psbt = parsePsbt(psbtBase64);
  const signer = btcSignerFromPrivateKey(privateKeyHex);
  try {
    psbt.signAllInputs(signer);
    psbt.finalizeAllInputs();
  } catch {
    throw new Error('psbt_sign_failed');
  }
  const tx = psbt.extractTransaction();
  return {
    signedPsbtBase64: psbt.toBase64(),
    txHex: tx.toHex(),
    txid: tx.getId(),
    preview
  };
}
