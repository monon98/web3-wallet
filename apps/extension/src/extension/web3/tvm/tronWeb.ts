import TronWeb from 'tronweb';

export type TronWebAddressApi = {
  fromPrivateKey: (privateKeyNo0x: string) => string | false;
  fromHex: (addressHex: string) => string;
  toHex: (base58: string) => string;
};

type TronWebCryptoApi = {
  /** 基于 `transaction.txID` 生成签名并写回 `signature` 数组（会修改传入对象） */
  signTransaction: (privateKeyNo0x: string, transaction: Record<string, unknown>) => Record<string, unknown>;
};

type TronWebMessageApi = {
  /** TIP-191：`\x19TRON Signed Message:\n` + 字节长度 + 消息 */
  signMessage: (message: string | Uint8Array | number[], privateKeyNo0x: string) => string;
};

type TronWebTrxApi = {
  /** 旧式消息签名：`\x19TRON Signed Message:\n32` + hex 消息字节 */
  signString: (messageHex: string, privateKeyNo0x: string, useTronHeader?: boolean) => string;
};

type TronWebTransactionApi = {
  /** 用 `raw_data` 重新序列化 protobuf，并同时比对 `raw_data_hex` 与 `txID`；结构不一致返回 false */
  txCheck: (transaction: Record<string, unknown>) => boolean;
};

type TronWebDeserializeTxApi = {
  /** 从**已签名字节** `raw_data_hex` 反解 raw_data；`type` 与 protobuf 枚举不一致时抛错 */
  deserializeTransaction: (type: string, rawDataHex: string) => Record<string, unknown>;
};

type TronWebStaticApi = {
  createAccount?: () => Promise<{
    privateKey: string;
    address: { base58: string; hex: string };
  }>;
  address?: TronWebAddressApi;
  Trx?: TronWebTrxApi;
  utils?: {
    address?: TronWebAddressApi;
    crypto?: TronWebCryptoApi;
    message?: TronWebMessageApi;
    transaction?: TronWebTransactionApi;
    deserializeTx?: TronWebDeserializeTxApi;
  };
};

/**
 * TVM(Tron) 三方库封装：统一收口 `tronweb` 的静态 API（生成账户、地址转换、签名）。
 * 业务代码应仅从 `~web3/tvm/tronWeb` 引用，避免散落的三方库 import。
 *
 * **敏感数据**：签名函数接收明文私钥（无 `0x` 前缀），只在 background 解密后的短生命周期内使用；
 * 本模块不记录日志，调用方也不得把私钥写入 `extLog` / 存储 / 桥接响应。
 */

export function tronWebAddressApi(): TronWebAddressApi {
  const tw = TronWeb as unknown as TronWebStaticApi;
  const addr = tw.address ?? tw.utils?.address;
  if (!addr?.fromPrivateKey || !addr?.toHex) {
    throw new Error('tronweb_address_api_unavailable');
  }
  return addr;
}

export function tronWebCreateAccount(): NonNullable<TronWebStaticApi['createAccount']> {
  const tw = TronWeb as unknown as TronWebStaticApi;
  if (typeof tw.createAccount !== 'function') {
    throw new Error('tronweb_create_account_unavailable');
  }
  return tw.createAccount.bind(tw);
}

/** 校验并规范化 `41` 前缀的 Tron hex 地址；非法时返回 `null`。 */
export function normalizeTronHexAddress(input: string): string | null {
  const hex = input.trim().replace(/^0x/i, '').toUpperCase();
  return /^41[0-9A-F]{40}$/.test(hex) ? hex : null;
}

/**
 * 校验 DApp 提供的 `raw_data` / `raw_data_hex` / `txID` 三者一致（TronWeb 官方 `txCheck`）。
 *
 * 这一步是审批预览可信的前提：签名只覆盖 `raw_data_hex` 的哈希，若 `raw_data`
 * 与字节不一致，用户看到的接收方 / 金额就可能与实际签名内容不同。
 *
 * @returns API 缺失时 `null`（调用方应按失败处理）；否则返回一致性结果
 */
export function tronWebCheckTransaction(transaction: Record<string, unknown>): boolean {
  const tw = TronWeb as unknown as TronWebStaticApi;
  const api = tw.utils?.transaction;
  if (typeof api?.txCheck !== 'function') {
    throw new Error('tronweb_transaction_api_unavailable');
  }
  return api.txCheck(transaction);
}

/**
 * 从 `raw_data_hex` 反解权威 raw_data（地址为 `41` 前缀 hex）。
 * 审批页必须基于该结果生成预览，而不是 DApp 额外提供的 `raw_data`。
 */
export function tronWebDeserializeTransaction(contractType: string, rawDataHexNo0x: string): Record<string, unknown> {
  const tw = TronWeb as unknown as TronWebStaticApi;
  const api = tw.utils?.deserializeTx;
  if (typeof api?.deserializeTransaction !== 'function') {
    throw new Error('tronweb_deserialize_tx_api_unavailable');
  }
  return api.deserializeTransaction(contractType, rawDataHexNo0x);
}

/** 与 TronWeb `deserializeTx.ContractTypeMap` 对齐的 undelegate 合约类型名（注意大写 `D`）。 */
export const TRON_CONTRACT_TYPE_UNDELEGATE = 'UnDelegateResourceContract';

/** hex（`41...`，可带 `0x`）→ Base58Check；非法输入返回 `null`。 */
export function tronHexToBase58(input: string): string | null {
  const hex = normalizeTronHexAddress(input);
  if (!hex) {
    return null;
  }
  try {
    const base58 = tronWebAddressApi().fromHex(hex);
    return typeof base58 === 'string' && base58.startsWith('T') ? base58 : null;
  } catch {
    return null;
  }
}

/** Base58Check（`T...`）或 hex（`41...`）→ 规范化 hex；非法输入返回 `null`。 */
export function tronAddressToHex(input: string): string | null {
  const s = input.trim();
  if (!s) {
    return null;
  }
  const direct = normalizeTronHexAddress(s);
  if (direct) {
    return direct;
  }
  try {
    return normalizeTronHexAddress(tronWebAddressApi().toHex(s));
  } catch {
    return null;
  }
}

/**
 * 使用 TronWeb 官方实现签名交易：只读取 `transaction.txID` 并追加 `signature`。
 * 调用方必须先通过 `validateTronTransactionForSigning` 校验 txID / owner / 权限。
 */
export function tronWebSignTransaction(
  privateKeyNo0x: string,
  transaction: Record<string, unknown>
): Record<string, unknown> {
  const tw = TronWeb as unknown as TronWebStaticApi;
  const cryptoApi = tw.utils?.crypto;
  if (typeof cryptoApi?.signTransaction !== 'function') {
    throw new Error('tronweb_crypto_api_unavailable');
  }
  return cryptoApi.signTransaction(privateKeyNo0x, transaction);
}

/** TIP-191 消息签名（等价 `tronWeb.trx.signMessageV2`）。 */
export function tronWebSignTip191Message(message: Uint8Array | number[], privateKeyNo0x: string): string {
  const tw = TronWeb as unknown as TronWebStaticApi;
  const messageApi = tw.utils?.message;
  if (typeof messageApi?.signMessage !== 'function') {
    throw new Error('tronweb_message_api_unavailable');
  }
  return messageApi.signMessage(message, privateKeyNo0x);
}

/** 旧式 TRON 消息签名（hex 字节，等价 `tronWeb.trx.signMessage`）。 */
export function tronWebSignLegacyMessage(messageHexNo0x: string, privateKeyNo0x: string): string {
  const tw = TronWeb as unknown as TronWebStaticApi;
  if (typeof tw.Trx?.signString !== 'function') {
    throw new Error('tronweb_trx_api_unavailable');
  }
  return tw.Trx.signString(messageHexNo0x, privateKeyNo0x, true);
}
