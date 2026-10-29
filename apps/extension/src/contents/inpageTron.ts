import type { PlasmoCSConfig } from 'plasmo';

import { TRON_MAINNET_CHAIN_ID_HEX } from '~/constants';
import type { ContentBridgePending, ContentBridgeResponse } from '~/types/contentsPostMessage';
import {
  BRIDGE_POSTMESSAGE_KIND_PENDING,
  WEB3_WALLET_POSTMESSAGE_CONTENT_SOURCE,
  WEB3_WALLET_POSTMESSAGE_INPAGE_SOURCE
} from '~lib/bridge/constants';
import { extLogDebug, extLogInfo, extLogWarn } from '~lib/extensionLog';

/**
 * 页面 **MAIN** 世界 TRON 注入（Plasmo `world: "MAIN"`，P2-4）。
 *
 * 暴露 TIP-1193 `window.tron`（`request` / `on` / `removeListener` / `tronWeb`），
 * 以及 TronLink 兼容入口 `window.tronLink` 与只做签名的 `window.tronWeb` 门面。
 * 所有请求经 `window.postMessage` → 隔离脚本 `allUrls.ts` → `tron_request` → background；
 * 真正解密与签名只在扩展 background 内发生，本文件不持有任何密钥材料。
 *
 * **约束**：勿 import 会拖入 Node / 过重依赖的模块；`extensionLog` 仅封装 `console` + `NODE_ENV`。
 * 注入范围与 `inpageEvm.ts` 保持一致（manifest 白名单见 `~lib/extension/contentScriptWhitelist`）。
 *
 * @see https://github.com/tronprotocol/tips/blob/master/tip-1193.md
 */
export const config: PlasmoCSConfig = {
  matches: ['http://localhost/*', 'http://127.0.0.1/*', 'https://localhost/*', 'https://127.0.0.1/*'],
  run_at: 'document_start',
  all_frames: true,
  world: 'MAIN'
};

/** 与 @plugin/shared EIP1193_ERROR_CODES.CHAIN_DISCONNECTED 对齐 */
const EIP1193_CHAIN_DISCONNECTED = 4901;
/** TronLink 旧式并发连接请求冲突码 */
const TRONLINK_DUPLICATE_REQUEST_CODE = 4000;
/** TronLink 旧式用户拒绝 / 未授权码 */
const TRONLINK_REJECTED_CODE = 4001;

const INPAGE_SOURCE = WEB3_WALLET_POSTMESSAGE_INPAGE_SOURCE;
const CONTENT_SOURCE = WEB3_WALLET_POSTMESSAGE_CONTENT_SOURCE;

const BRIDGE_CALL_TIMEOUT_MS = 12_000;
const USER_APPROVAL_BRIDGE_TIMEOUT_MS = 300_000;

type TronRequestArgs = { method: string; params?: unknown };
type TronListener = (...args: unknown[]) => void;

type TronWebTransaction = Record<string, unknown>;

/** 与隔离脚本 `postMessage` 的 `targetOrigin` 对齐；沙箱/不透明 origin 时为 `*`。 */
function bridgePostMessageTargetOrigin(): string {
  try {
    const o = window.location.origin;
    if (typeof o === 'string' && o.length > 0 && o !== 'null') {
      return o;
    }
  } catch {
    /* location 不可读 */
  }
  return '*';
}

function newBridgeRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* 非安全上下文等 */
  }
  return `rid_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function rpcError(code: number, message: string): Error {
  const err = new Error(message);
  Object.assign(err, { code });
  return err;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isBridgeResponse(data: unknown, expectId: string): data is ContentBridgeResponse {
  if (!isRecord(data)) {
    return false;
  }
  return data.source === CONTENT_SOURCE && data.kind === 'bridge-response' && data.id === expectId;
}

function isBridgePending(data: unknown, expectId: string): data is ContentBridgePending {
  if (!isRecord(data)) {
    return false;
  }
  return data.source === CONTENT_SOURCE && data.kind === BRIDGE_POSTMESSAGE_KIND_PENDING && data.id === expectId;
}

/**
 * `chrome.runtime.sendMessage` 会 JSON 序列化参数，TypedArray 会变成普通对象；
 * 这里统一转成普通数组（TronWeb 的消息签名支持 `number[]`）。
 */
function normalizeTronParams(params: unknown): unknown {
  if (typeof Uint8Array !== 'undefined' && params instanceof Uint8Array) {
    return Array.from(params);
  }
  if (Array.isArray(params)) {
    return params.map((v) => normalizeTronParams(v));
  }
  if (isRecord(params)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params)) {
      out[k] = normalizeTronParams(v);
    }
    return out;
  }
  return params;
}

/**
 * 向隔离世界发 `bridge-request`，等待 `bridge-response`；若先收到 **pending**，则拉长超时等待用户弹窗。
 * 错误以带 `code` 的 `Error` reject（对齐 TIP-1193 习惯）。
 */
function callBackgroundViaTronBridge(method: string, params: unknown): Promise<unknown> {
  const id = newBridgeRequestId();
  const payload = {
    id,
    method: 'tron_request' as const,
    params: {
      method,
      params
    }
  };

  return new Promise((resolve, reject) => {
    const root = globalThis as unknown as Window;
    if (typeof root.postMessage !== 'function') {
      extLogWarn('inpage_tron_bridge', { phase: 'no_postMessage', requestId: id, method });
      reject(rpcError(EIP1193_CHAIN_DISCONNECTED, 'window.postMessage is not available in this context.'));
      return;
    }

    const targetOrigin = bridgePostMessageTargetOrigin();
    extLogDebug('inpage_tron_bridge_start', {
      requestId: id,
      method,
      targetOrigin: targetOrigin === '*' ? 'opaque' : 'same_page'
    });

    let timer = root.setTimeout(() => {
      root.removeEventListener('message', onResponse);
      extLogWarn('inpage_tron_bridge_timeout', { requestId: id, method, phase: 'rpc' });
      reject(rpcError(EIP1193_CHAIN_DISCONNECTED, 'Extension bridge timeout.'));
    }, BRIDGE_CALL_TIMEOUT_MS);

    function onResponse(event: MessageEvent): void {
      if (event.source !== root) {
        return;
      }
      if (isBridgePending(event.data, id)) {
        root.clearTimeout(timer);
        extLogInfo('inpage_tron_bridge_pending', { requestId: id, method });
        timer = root.setTimeout(() => {
          root.removeEventListener('message', onResponse);
          extLogWarn('inpage_tron_bridge_timeout', { requestId: id, method, phase: 'approval' });
          reject(rpcError(EIP1193_CHAIN_DISCONNECTED, 'User approval timed out.'));
        }, USER_APPROVAL_BRIDGE_TIMEOUT_MS);
        return;
      }
      if (!isBridgeResponse(event.data, id)) {
        return;
      }
      root.clearTimeout(timer);
      root.removeEventListener('message', onResponse);
      const d = event.data;
      if (d.error) {
        const raw = d.error.code;
        const code =
          typeof raw === 'number'
            ? raw
            : typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))
              ? Number(raw)
              : EIP1193_CHAIN_DISCONNECTED;
        extLogDebug('inpage_tron_bridge_error', { requestId: id, method, code });
        reject(rpcError(code, String(d.error.message)));
      } else {
        extLogDebug('inpage_tron_bridge_ok', { requestId: id, method });
        resolve(d.result);
      }
    }

    try {
      root.addEventListener('message', onResponse, false);
      root.postMessage(
        {
          source: INPAGE_SOURCE,
          kind: 'bridge-request',
          payload
        },
        targetOrigin
      );
    } catch (e) {
      root.removeEventListener('message', onResponse);
      root.clearTimeout(timer);
      const msg = e instanceof Error ? e.message : String(e);
      extLogWarn('inpage_tron_bridge_postMessage_throw', { requestId: id, method, message: msg });
      reject(rpcError(EIP1193_CHAIN_DISCONNECTED, `Bridge postMessage failed: ${msg}`));
    }
  });
}

// ---------------------------------------------------------------------------
// Provider 状态与事件
// ---------------------------------------------------------------------------

const eventListeners = new Map<string, Set<TronListener>>();

const defaultAddress = { base58: null as string | null, hex: null as string | null };

/** DApp 的 handler 抛错不应影响其它监听者或 provider 本身。 */
function emitTronEvent(event: string, payload?: unknown): void {
  const set = eventListeners.get(event);
  if (!set) {
    return;
  }
  for (const handler of [...set]) {
    try {
      handler(payload);
    } catch {
      /* 忽略 DApp handler 异常 */
    }
  }
}

function updateDefaultAddress(base58: string | null): void {
  defaultAddress.base58 = base58;
  // 不在此处计算 hex：MAIN world 不引入 tronweb，避免拖入重依赖。
  defaultAddress.hex = null;
}

function addEventListener(event: string, handler: TronListener): void {
  let set = eventListeners.get(event);
  if (!set) {
    set = new Set();
    eventListeners.set(event, set);
  }
  set.add(handler);
}

function removeEventListener(event: string, handler: TronListener): void {
  eventListeners.get(event)?.delete(handler);
}

function firstAddress(result: unknown): string | null {
  if (!Array.isArray(result)) {
    return null;
  }
  return result.find((v): v is string => typeof v === 'string' && v.length > 0) ?? null;
}

/**
 * 统一 request 入口：转发到 background，并在连接 / 断开时同步 `defaultAddress` 与事件。
 * 事件 payload 按 TIP-1193：`accountsChanged` 为 Base58 `string[]`，空数组表示断开。
 */
async function requestTron(args: TronRequestArgs): Promise<unknown> {
  const method = typeof args?.method === 'string' ? args.method : '';
  if (!method) {
    throw rpcError(-32602, 'Missing TRON method.');
  }
  const result = await callBackgroundViaTronBridge(method, normalizeTronParams(args.params));

  if (method === 'eth_requestAccounts' || method === 'tron_requestAccounts') {
    let addr = firstAddress(result);
    // 旧式 `tron_requestAccounts` 只返回 `{ code: 200 }`；补一次 `eth_accounts` 以同步默认地址与事件。
    if (!addr && method === 'tron_requestAccounts') {
      try {
        addr = firstAddress(await callBackgroundViaTronBridge('eth_accounts', undefined));
      } catch {
        /* 已连接但读取失败时保持默认地址不变 */
      }
    }
    updateDefaultAddress(addr);
    emitTronEvent('connect', { chainId: TRON_MAINNET_CHAIN_ID_HEX });
    emitTronEvent('accountsChanged', addr ? [addr] : []);
  } else if (method === 'eth_accounts') {
    updateDefaultAddress(firstAddress(result));
  } else if (method === 'tron_disconnect') {
    updateDefaultAddress(null);
    emitTronEvent('accountsChanged', []);
    emitTronEvent('disconnect', { code: EIP1193_CHAIN_DISCONNECTED, message: 'Disconnected from TRON site.' });
  }

  return result;
}

/** `tronWeb.trx.signMessage*` 返回纯签名串；桥接返回 `{ signature }`。 */
function signatureFromResult(result: unknown): string {
  if (isRecord(result) && typeof result.signature === 'string') {
    return result.signature;
  }
  throw rpcError(-32603, 'Invalid signature response.');
}

/**
 * 只做签名的 `window.tronWeb` 门面：覆盖 DApp 最常用的 `trx.sign` / `trx.signMessageV2` /
 * `trx.signMessage`；不提供节点查询（避免把 RPC 能力伪装成钱包能力）。
 */
const tronWebFacade = {
  ready: true,
  defaultAddress,
  trx: {
    sign: (transaction: TronWebTransaction): Promise<unknown> =>
      requestTron({ method: 'tron_signTransaction', params: { transaction } }),
    signMessageV2: async (message: unknown): Promise<string> =>
      signatureFromResult(await requestTron({ method: 'tron_signMessage', params: { message } })),
    signMessage: async (message: unknown): Promise<string> =>
      signatureFromResult(await requestTron({ method: 'tron_signMessageV1', params: { message } }))
  }
};

/** TIP-1193 provider（`window.tron`）。 */
const tronProvider = {
  isTronLink: true as const,
  ready: true,
  tronWeb: tronWebFacade,
  request: (args: TronRequestArgs): Promise<unknown> => requestTron(args),
  on(event: string, handler: TronListener) {
    addEventListener(event, handler);
    return tronProvider;
  },
  removeListener(event: string, handler: TronListener) {
    removeEventListener(event, handler);
    return tronProvider;
  }
};

/**
 * TronLink 兼容入口（`window.tronLink`）：旧式 `tron_requestAccounts` 以 `{ code }` resolve，
 * 签名 / 交易结果补 `{ code: 200 }`。非旧式方法仍按 TIP-1193 语义返回 / 抛错。
 */
const tronLinkProvider = {
  isTronLink: true as const,
  ready: true,
  tronWeb: tronWebFacade,
  async request(args: TronRequestArgs): Promise<unknown> {
    const method = typeof args?.method === 'string' ? args.method : '';
    try {
      const result = await requestTron(args);
      if (method === 'tron_requestAccounts') {
        return isRecord(result) && typeof result.code === 'number'
          ? result
          : { code: 200, message: 'User authorized the request.' };
      }
      if (method === 'tron_signMessage' || method === 'tron_signMessageV1' || method === 'tron_signTransaction') {
        return isRecord(result) ? { code: 200, ...result } : { code: 200, result };
      }
      return result;
    } catch (e) {
      if (method === 'tron_requestAccounts') {
        const code = isRecord(e) && e.code === -32002 ? TRONLINK_DUPLICATE_REQUEST_CODE : TRONLINK_REJECTED_CODE;
        return { code, message: e instanceof Error ? e.message : 'User rejected the request.' };
      }
      throw e;
    }
  },
  on(event: string, handler: TronListener) {
    addEventListener(event, handler);
    return tronLinkProvider;
  },
  removeListener(event: string, handler: TronListener) {
    removeEventListener(event, handler);
    return tronLinkProvider;
  }
};

/** 未占用时挂上 `window.tron` / `window.tronLink` / `window.tronWeb`，避免覆盖其它钱包。 */
function installTronProviders(): void {
  const root = globalThis as unknown as Record<string, unknown>;
  if (root.tron === undefined) {
    root.tron = tronProvider;
  }
  if (root.tronLink === undefined) {
    root.tronLink = tronLinkProvider;
  }
  if (root.tronWeb === undefined) {
    root.tronWeb = tronWebFacade;
  }
}

installTronProviders();
