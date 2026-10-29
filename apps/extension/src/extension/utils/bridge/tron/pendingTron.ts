import type { PendingTron } from '~/types/bridge';

/**
 * **TRON 挂起审批单例**：`chrome.storage.session`（进程级，扩展重启即清空）。
 *
 * 连接 / 消息签名 / 交易签名共用一个键，保证同一时间最多一个审批弹窗；
 * 与 EVM `pending*` 的互斥由调用方（`tronBridge` 与 `handleBridgeMessage`）保证。
 *
 * 读写本身不打开发日志；排障见 `resolvePendingTron.ts` 与 background `runtime_*`。
 */

const SESSION_KEY = 'web3_wallet_pending_tron_v1' as const;

function isBase(raw: Record<string, unknown>): boolean {
  return (
    typeof raw.bridgeRequestId === 'string' &&
    typeof raw.origin === 'string' &&
    typeof raw.tabId === 'number' &&
    typeof raw.windowId === 'number' &&
    typeof raw.ts === 'number' &&
    typeof raw.addressBase58 === 'string' &&
    typeof raw.addressHex === 'string'
  );
}

function isPendingTron(raw: unknown): raw is PendingTron {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const o = raw as Record<string, unknown>;
  if (!isBase(o)) {
    return false;
  }
  if (o.kind === 'connect') {
    return o.connectMethod === 'eth_requestAccounts' || o.connectMethod === 'tron_requestAccounts';
  }
  if (o.kind === 'signMessage') {
    return (
      (o.messageMode === 'tip191' || o.messageMode === 'legacyHex') &&
      typeof o.messageHex === 'string' &&
      o.messageHex.startsWith('0x')
    );
  }
  if (o.kind === 'signTransaction') {
    return (
      typeof o.transaction === 'object' && o.transaction !== null && typeof o.preview === 'object' && o.preview !== null
    );
  }
  return false;
}

/** 覆盖写入；通常仅在 begin 流程中调用。 */
export async function setPendingTron(pending: PendingTron): Promise<void> {
  await chrome.storage.session.set({ [SESSION_KEY]: pending });
}

export async function getPendingTron(): Promise<PendingTron | null> {
  const bag = await chrome.storage.session.get(SESSION_KEY);
  const raw = bag[SESSION_KEY];
  return isPendingTron(raw) ? raw : null;
}

export async function clearPendingTron(): Promise<void> {
  await chrome.storage.session.remove(SESSION_KEY);
}
