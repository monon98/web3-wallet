import type { TronTransactionPreview } from '~/types';
import { sha256, type Hex } from '~web3/evm/viem';

import {
  normalizeTronHexAddress,
  TRON_CONTRACT_TYPE_UNDELEGATE,
  tronAddressToHex,
  tronHexToBase58,
  tronWebCheckTransaction,
  tronWebDeserializeTransaction
} from './tronWeb';

/**
 * **TRON 交易签名前的本地校验**（P2-4）。
 *
 * 上游：`utils/bridge/tron/tronBridge.ts`（挂起审批前）与
 * `utils/bridge/tron/resolvePendingTron.ts`（真正签名前二次校验）。
 *
 * 为什么必须校验：TronWeb 的 `utils.crypto.signTransaction` 只对 DApp 提供的
 * `txID` 做签名，**不会**重新计算 `raw_data_hex`，也不会检查 owner / 权限。
 * 若不校验，DApp 可以展示一笔交易、实际签另一笔（或替换接收方）。
 *
 * 因此本模块先做两层一致性校验：
 * 1. `txCheck`：`raw_data` 重新序列化后必须等于 `raw_data_hex` 且哈希等于 `txID`；
 * 2. `deserializeTransaction`：审批预览只使用 `raw_data_hex` 反解出的权威字段。
 *
 * 本模块不接触私钥；只读取公开交易字段并输出审批预览。
 */

/** Stage-1 支持的单合约类型；未知类型一律拒绝，避免审批页无法解释交易内容。 */
export const TRON_SUPPORTED_CONTRACT_TYPES = [
  'TransferContract',
  'TriggerSmartContract',
  'TransferAssetContract',
  'FreezeBalanceV2Contract',
  'UnfreezeBalanceV2Contract',
  'DelegateResourceContract',
  TRON_CONTRACT_TYPE_UNDELEGATE,
  'WithdrawBalanceContract',
  'VoteWitnessContract'
] as const;

const SUPPORTED_CONTRACT_TYPES = new Set<string>(TRON_SUPPORTED_CONTRACT_TYPES);

export type TronTransactionValidation =
  | { ok: true; transaction: Record<string, unknown>; preview: TronTransactionPreview }
  | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function strip0x(v: string): string {
  return v.replace(/^0x/i, '');
}

function asFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v;
  }
  if (typeof v === 'string' && /^\d+$/.test(v)) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asAmountString(v: unknown): string | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return String(v);
  }
  if (typeof v === 'string' && /^\d+$/.test(v)) {
    return v;
  }
  return undefined;
}

function asBase58Address(v: unknown): string | undefined {
  if (typeof v !== 'string') {
    return undefined;
  }
  const hex = tronAddressToHex(v);
  return hex ? (tronHexToBase58(hex) ?? v) : undefined;
}

function contractPermissionId(contract: Record<string, unknown>): number | null {
  const raw = contract.Permission_id ?? contract.permission_id;
  if (raw === undefined || raw === null) {
    return 0;
  }
  const n = asFiniteNumber(raw);
  return n === null ? null : n;
}

function buildPreview(
  contractType: string,
  value: Record<string, unknown>,
  rawData: Record<string, unknown>,
  ownerAddressBase58: string
): TronTransactionPreview {
  const expiration = asFiniteNumber(rawData.expiration);
  const preview: TronTransactionPreview = {
    contractType,
    ownerAddressBase58,
    dataBytes: 0,
    expiration
  };

  const feeLimit = asAmountString(rawData.fee_limit);
  if (feeLimit !== undefined) {
    preview.feeLimitSun = feeLimit;
  }

  switch (contractType) {
    case 'TransferContract':
      preview.toAddressBase58 = asBase58Address(value.to_address);
      preview.amountSun = asAmountString(value.amount);
      preview.amountUnit = 'trx';
      break;
    case 'TransferAssetContract':
      preview.toAddressBase58 = asBase58Address(value.to_address);
      preview.amountSun = asAmountString(value.amount);
      preview.amountUnit = 'token';
      if (typeof value.asset_name === 'string' && value.asset_name.trim() !== '') {
        preview.assetName = value.asset_name;
      }
      break;
    case 'TriggerSmartContract': {
      preview.contractAddressBase58 = asBase58Address(value.contract_address);
      preview.callValueSun = asAmountString(value.call_value);
      const data = typeof value.data === 'string' ? strip0x(value.data) : '';
      if (/^[0-9a-fA-F]*$/.test(data)) {
        preview.dataBytes = Math.floor(data.length / 2);
        if (data.length >= 8) {
          preview.methodId = `0x${data.slice(0, 8).toLowerCase()}`;
        }
      }
      break;
    }
    case 'FreezeBalanceV2Contract':
      preview.amountSun = asAmountString(value.frozen_balance);
      preview.amountUnit = 'trx';
      preview.resource = typeof value.resource === 'string' ? value.resource : undefined;
      break;
    case 'UnfreezeBalanceV2Contract':
      preview.amountSun = asAmountString(value.unfreeze_balance);
      preview.amountUnit = 'trx';
      preview.resource = typeof value.resource === 'string' ? value.resource : undefined;
      break;
    case 'DelegateResourceContract':
      preview.toAddressBase58 = asBase58Address(value.receiver_address);
      preview.amountSun = asAmountString(value.balance);
      preview.amountUnit = 'trx';
      preview.resource = typeof value.resource === 'string' ? value.resource : undefined;
      break;
    case 'UndelegateResourceContract':
    case 'UnDelegateResourceContract':
      preview.toAddressBase58 = asBase58Address(value.receiver_address);
      preview.amountSun = asAmountString(value.balance);
      preview.amountUnit = 'trx';
      preview.resource = typeof value.resource === 'string' ? value.resource : undefined;
      break;
    case 'WithdrawBalanceContract':
      break;
    case 'VoteWitnessContract': {
      const votes = Array.isArray(value.votes) ? value.votes : [];
      preview.votes = votes
        .filter(isRecord)
        .map((vote) => ({
          address: asBase58Address(vote.vote_address) ?? '',
          count: asAmountString(vote.vote_count) ?? '0'
        }))
        .filter((vote) => vote.address !== '');
      break;
    }
    default:
      break;
  }

  return preview;
}

/**
 * 校验 DApp 传入的 TRON 交易并生成审批预览。
 *
 * @param raw DApp 传入的交易对象（TronWeb `transactionBuilder` 形状）
 * @param expectedAddressHex 当前站点会话账户的 `41` 前缀 hex 地址
 * @returns 成功时返回同一交易对象（保持原始字段，签名仍以 `txID` 为准）与预览；
 * 失败时 `error` 为稳定枚举字符串，供日志 / 审批页映射，不含交易原文。
 */
export function validateTronTransactionForSigning(raw: unknown, expectedAddressHex: string): TronTransactionValidation {
  if (!isRecord(raw)) {
    return { ok: false, error: 'invalid_transaction' };
  }
  if (Array.isArray(raw.signature) && raw.signature.length > 0) {
    return { ok: false, error: 'already_signed' };
  }

  const rawDataHexRaw = raw.raw_data_hex;
  if (typeof rawDataHexRaw !== 'string') {
    return { ok: false, error: 'missing_raw_data_hex' };
  }
  const rawDataHex = strip0x(rawDataHexRaw).toLowerCase();
  if (!rawDataHex || rawDataHex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(rawDataHex)) {
    return { ok: false, error: 'invalid_raw_data_hex' };
  }

  const txId = typeof raw.txID === 'string' ? strip0x(raw.txID).toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(txId)) {
    return { ok: false, error: 'invalid_txid' };
  }
  const computedTxId = sha256(`0x${rawDataHex}` as Hex).slice(2);
  if (computedTxId !== txId) {
    return { ok: false, error: 'txid_mismatch' };
  }

  const rawData = raw.raw_data;
  if (!isRecord(rawData)) {
    return { ok: false, error: 'missing_raw_data' };
  }

  const contracts = rawData.contract;
  if (!Array.isArray(contracts) || contracts.length !== 1) {
    return { ok: false, error: 'unsupported_contract_count' };
  }
  const contract = contracts[0];
  if (!isRecord(contract)) {
    return { ok: false, error: 'invalid_contract' };
  }
  const contractType = contract.type;
  if (typeof contractType !== 'string' || !SUPPORTED_CONTRACT_TYPES.has(contractType)) {
    return { ok: false, error: 'unsupported_contract_type' };
  }

  // ① `raw_data` 必须能重新序列化为同一份 `raw_data_hex`（含 contract 数量、Permission_id 等）。
  //    否则审批页看到的字段可能与真正签名的字节不是同一笔交易。
  try {
    if (!tronWebCheckTransaction(raw)) {
      return { ok: false, error: 'raw_data_mismatch' };
    }
  } catch {
    return { ok: false, error: 'raw_data_mismatch' };
  }

  // ② 从已签名的 `raw_data_hex` 反解权威字段；`type` 与 protobuf 枚举不一致时 TronWeb 会抛错。
  let signedRawData: Record<string, unknown>;
  try {
    signedRawData = tronWebDeserializeTransaction(contractType, rawDataHex);
  } catch {
    return { ok: false, error: 'raw_data_type_mismatch' };
  }
  if (Array.isArray(signedRawData.auths) && signedRawData.auths.length > 0) {
    return { ok: false, error: 'unsupported_auths' };
  }

  const signedContracts = signedRawData.contract;
  if (!Array.isArray(signedContracts) || signedContracts.length !== 1 || !isRecord(signedContracts[0])) {
    return { ok: false, error: 'unsupported_contract_count' };
  }
  const signedContract = signedContracts[0];

  const permissionId = contractPermissionId(signedContract);
  if (permissionId === null || permissionId !== 0) {
    return { ok: false, error: 'unsupported_permission' };
  }

  const parameter = signedContract.parameter;
  if (!isRecord(parameter) || !isRecord(parameter.value)) {
    return { ok: false, error: 'missing_contract_value' };
  }
  const value = parameter.value;

  const expectedHex = normalizeTronHexAddress(expectedAddressHex);
  const ownerHex = typeof value.owner_address === 'string' ? tronAddressToHex(value.owner_address) : null;
  if (!expectedHex || !ownerHex) {
    return { ok: false, error: 'invalid_owner_address' };
  }
  if (ownerHex !== expectedHex) {
    return { ok: false, error: 'owner_mismatch' };
  }

  const expiration = asFiniteNumber(signedRawData.expiration);
  if (expiration !== null && expiration <= Date.now()) {
    return { ok: false, error: 'expired' };
  }

  const ownerAddressBase58 = tronHexToBase58(ownerHex);
  if (!ownerAddressBase58) {
    return { ok: false, error: 'invalid_owner_address' };
  }

  return {
    ok: true,
    transaction: raw,
    preview: buildPreview(contractType, value, signedRawData, ownerAddressBase58)
  };
}

/** 审批页 / 错误提示用的中文说明；未知枚举回退为通用文案。 */
export function describeTronTransactionError(code: string): string {
  switch (code) {
    case 'already_signed':
      return '该交易已包含签名，请让 DApp 重新构建交易。';
    case 'txid_mismatch':
      return '交易内容与 txID 不一致，已拒绝签名。';
    case 'raw_data_mismatch':
      return '交易对象与 raw_data_hex 不一致，已拒绝签名。';
    case 'raw_data_type_mismatch':
      return '交易类型与 raw_data_hex 不一致，已拒绝签名。';
    case 'missing_raw_data_hex':
    case 'invalid_raw_data_hex':
      return '交易缺少有效的 raw_data_hex，已拒绝签名。';
    case 'invalid_txid':
      return '交易 txID 无效，已拒绝签名。';
    case 'missing_raw_data':
    case 'invalid_contract':
    case 'missing_contract_value':
      return '交易结构不完整，已拒绝签名。';
    case 'unsupported_auths':
      return '暂不支持多签 / auths 交易。';
    case 'unsupported_contract_count':
      return '仅支持单合约交易。';
    case 'unsupported_contract_type':
      return '暂不支持该合约类型。';
    case 'unsupported_permission':
      return '暂不支持非 0 权限（多签 / 自定义权限）交易。';
    case 'invalid_owner_address':
      return '交易 owner_address 无效。';
    case 'owner_mismatch':
      return '交易发起地址与当前站点账户不一致。';
    case 'expired':
      return '交易已过期，请让 DApp 重新构建。';
    default:
      return '交易校验失败，已拒绝签名。';
  }
}
