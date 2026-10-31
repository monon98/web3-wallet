import * as ecc from '@bitcoinerlab/secp256k1';
import * as bitcoin from 'bitcoinjs-lib';

import { bytesToHex, hexToBytes } from '~web3/evm/viem';

/**
 * **Bitcoin 本地账户与密钥工具**（P2-5 Stage 1，纯函数、无 I/O）。
 *
 * 上游：`utils/vault/btcRecord`（导入 / 生成账户）与 `utils/vault/btcSigning`（解密后签名）。
 * Stage 1 固定 **主网 P2WPKH（BIP84，`bc1q...`）**，只接受压缩公钥对应的 WIF / 32 字节私钥；
 * 本模块不记录日志，调用方不得把私钥或 WIF 写入 `extLog`、存储明文或桥接响应。
 */

bitcoin.initEccLib(ecc);

const BTC_MAINNET = bitcoin.networks.bitcoin;
/** WIF 主网版本字节（压缩私钥） */
const WIF_VERSION = 0x80;
/** P2WPKH 地址固定以 `bc1q` 开头（主网、v0、20 字节程序） */
const P2WPKH_PREFIX = 'bc1q';

export type BtcSigner = {
  publicKey: Uint8Array;
  sign: (hash: Uint8Array, lowR?: boolean) => Uint8Array;
};

/** 规范化 32 字节私钥（可带 `0x`）；非 64 位十六进制返回 `null`。 */
export function normalizeBtcPrivateKeyHex(input: string): string | null {
  const hex = input.trim().replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    return null;
  }
  return hex;
}

/**
 * 解码主网**压缩** WIF。
 *
 * 仅接受版本字节 `0x80` 且载荷为 32 字节私钥 + `0x01` 压缩标志；
 * 非压缩 WIF、测试网 WIF 或校验和错误一律返回 `null`。
 */
export function decodeBtcWif(wifInput: string): string | null {
  const wif = wifInput.trim();
  if (!wif) {
    return null;
  }
  let decoded: { version: number; hash: Uint8Array };
  try {
    decoded = bitcoin.address.fromBase58Check(wif);
  } catch {
    return null;
  }
  if (decoded.version !== WIF_VERSION || decoded.hash.length !== 33 || decoded.hash[32] !== 1) {
    return null;
  }
  const privateKey = decoded.hash.slice(0, 32);
  if (!ecc.isPrivate(privateKey)) {
    return null;
  }
  return bytesToHex(privateKey).slice(2);
}

/** 将 32 字节私钥编码为压缩主网 WIF；非法输入返回 `null`。 */
export function encodeBtcWif(privateKeyHex: string): string | null {
  const hex = normalizeBtcPrivateKeyHex(privateKeyHex);
  if (!hex) {
    return null;
  }
  const payload = new Uint8Array(33);
  payload.set(hexToBytes(`0x${hex}`), 0);
  payload[32] = 1;
  return bitcoin.address.toBase58Check(payload, WIF_VERSION);
}

/** 私钥 → 压缩公钥（33 字节）；非法私钥返回 `null`。 */
export function btcPublicKeyFromPrivateKey(privateKeyHex: string): Uint8Array | null {
  const hex = normalizeBtcPrivateKeyHex(privateKeyHex);
  if (!hex) {
    return null;
  }
  const pub = ecc.pointFromScalar(hexToBytes(`0x${hex}`), true);
  return pub ? new Uint8Array(pub) : null;
}

/**
 * 私钥 → 主网 P2WPKH 地址。
 * 返回 `null` 表示私钥非法或地址派生失败（调用方按参数错误处理）。
 */
export function btcP2wpkhAddressFromPrivateKey(
  privateKeyHex: string
): { address: string; publicKey: Uint8Array } | null {
  const publicKey = btcPublicKeyFromPrivateKey(privateKeyHex);
  if (!publicKey) {
    return null;
  }
  try {
    const { address } = bitcoin.payments.p2wpkh({ pubkey: publicKey, network: BTC_MAINNET });
    if (!address || !address.startsWith(P2WPKH_PREFIX)) {
      return null;
    }
    return { address, publicKey };
  } catch {
    return null;
  }
}

/** 校验地址是否为当前支持的主网 P2WPKH；不依赖账户列表。 */
export function isBtcP2wpkhAddress(address: string): boolean {
  const trimmed = address.trim();
  if (!trimmed.startsWith(P2WPKH_PREFIX)) {
    return false;
  }
  try {
    const script = bitcoin.address.toOutputScript(trimmed, BTC_MAINNET);
    // P2WPKH 输出脚本固定为 OP_0 <20 字节>
    return script.length === 22 && script[0] === 0x00 && script[1] === 0x14;
  } catch {
    return false;
  }
}

/** 地址 → 输出脚本；非法地址返回 `null`。 */
export function btcAddressToOutputScript(address: string): Uint8Array | null {
  try {
    return new Uint8Array(bitcoin.address.toOutputScript(address.trim(), BTC_MAINNET));
  } catch {
    return null;
  }
}

/** 输出脚本 → 地址；未知脚本返回 `null`（不阻断 PSBT 预览）。 */
export function btcOutputScriptToAddress(script: Uint8Array): string | null {
  try {
    return bitcoin.address.fromOutputScript(script, BTC_MAINNET);
  } catch {
    return null;
  }
}

/**
 * 生成随机主网 P2WPKH 账户（明文私钥仅用于本次加密入库 / 一次性展示）。
 *
 * 使用 Web Crypto 生成 32 字节并交由 secp256k1 校验，避免低概率非法标量。
 */
export function generateBtcP2wpkhAccount(): { privateKeyHex: string; address: string; wif: string } | null {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const privateKey = crypto.getRandomValues(new Uint8Array(32));
    if (!ecc.isPrivate(privateKey)) {
      continue;
    }
    const privateKeyHex = bytesToHex(privateKey).slice(2);
    const derived = btcP2wpkhAddressFromPrivateKey(privateKeyHex);
    const wif = encodeBtcWif(privateKeyHex);
    if (derived && wif) {
      return { privateKeyHex, address: derived.address, wif };
    }
  }
  return null;
}

/**
 * 构造 bitcoinjs-lib PSBT 所需的同步签名器。
 *
 * 返回结构满足 `Psbt.signAllInputs` 的 `Signer` 约束：`publicKey` + 64 字节紧凑签名；
 * 私钥仅闭包内可见，不写入任何日志或持久化。
 */
export function btcSignerFromPrivateKey(privateKeyHex: string): BtcSigner {
  const hex = normalizeBtcPrivateKeyHex(privateKeyHex);
  if (!hex) {
    throw new Error('invalid_btc_private_key');
  }
  const privateKey = hexToBytes(`0x${hex}`);
  const publicKey = btcPublicKeyFromPrivateKey(hex);
  if (!publicKey) {
    throw new Error('invalid_btc_private_key');
  }
  return {
    publicKey,
    // bitcoinjs-lib 的 `lowR` 参数用于要求低 R 签名；@bitcoinerlab/secp256k1 的第三参是额外熵，此处不传。
    sign: (hash: Uint8Array) => new Uint8Array(ecc.sign(hash, privateKey))
  };
}
