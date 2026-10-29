import { EIP1193_ERROR_CODES } from '@plugin/shared';

import type { TronMessageSignMode, TronSiteAuthSession } from '~/types';
import { getPendingPersonalSign } from '~lib/bridge/personalSign/pendingPersonalSign';
import { getPendingSiteConnect } from '~lib/bridge/siteConnect/pendingSiteConnect';
import { getPendingSendTransaction } from '~lib/bridge/transaction/pendingSendTransaction';
import { openTronApprovalPopup } from '~lib/bridge/tron/openTronApprovalPopup';
import { getPendingTron, setPendingTron } from '~lib/bridge/tron/pendingTron';
import { getPendingTypedDataSign } from '~lib/bridge/typedData/pendingTypedDataSign';
import { extLogInfo, extLogWarn } from '~lib/extensionLog';
import { getTvmAccountStoredByAddress, listTvmAccountSummaries } from '~lib/vault/tvmRecord';
import { tronLegacyMessageHexToBytes, tronMessageToBytes } from '~lib/vault/tvmSigning';
import { getTronSiteSessionForOrigin, isTronSiteOriginAuthorized } from '~lib/walletUi/tronSiteSessions';
import { bytesToHex } from '~web3/evm/viem';
import { describeTronTransactionError, validateTronTransactionForSigning } from '~web3/tvm/tronTransaction';
import { tronAddressToHex } from '~web3/tvm/tronWeb';

/**
 * **TRON 挂起入口**（P2-4，由 `handleBridgeRequest` 的 `tron_request` 分支调用）。
 *
 * 上游：`contents/inpageTron.ts` → 隔离脚本 → `handleBridgeMessage` → 本模块。
 * 职责：校验站点授权 / 账户归属 / 与 EVM 挂起的互斥，写入 `chrome.storage.session`
 * 并打开 `tabs/tronApproval.html`；真正解密签名在 `resolvePendingTron.ts`（background）。
 *
 * 安全：DApp 传来的交易必须先在 {@link validateTronTransactionForSigning} 通过
 * `raw_data_hex` → `txID` 一致性、owner、权限与合约类型校验；本模块不接触私钥。
 */

/** 与 EVM 挂起冲突时使用 JSON-RPC `-32002`（DApp 可提示用户先处理弹窗）。 */
const PENDING_RPC_CODE = -32002;

export type BeginTronOutcome =
  | { kind: 'authorized'; session: TronSiteAuthSession }
  | { kind: 'deferred'; requestId: string }
  | { kind: 'error'; error: { code: number | string; message: string } };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function denied(origin: string, requestId: string, reason: string, message: string): BeginTronOutcome {
  extLogWarn('tron_request_blocked', { requestId, origin, reason });
  return { kind: 'error', error: { code: EIP1193_ERROR_CODES.UNAUTHORIZED, message } };
}

/** 同一时间只允许一个审批弹窗；EVM 挂起（连接 / 签名 / 交易）都算冲突。 */
async function findConflictingPending(): Promise<string | null> {
  if (await getPendingTron()) {
    return 'pending_tron';
  }
  if (await getPendingSiteConnect()) {
    return 'pending_site_connect';
  }
  if (await getPendingPersonalSign()) {
    return 'pending_personal_sign';
  }
  if (await getPendingTypedDataSign()) {
    return 'pending_typed_data_sign';
  }
  if (await getPendingSendTransaction()) {
    return 'pending_send_transaction';
  }
  return null;
}

async function conflictOutcome(origin: string, requestId: string): Promise<BeginTronOutcome> {
  const reason = await findConflictingPending();
  if (!reason) {
    return { kind: 'deferred', requestId };
  }
  extLogWarn('tron_request_blocked', { requestId, origin, reason });
  return {
    kind: 'error',
    error: {
      code: PENDING_RPC_CODE,
      message: 'Another wallet approval is pending. Finish or dismiss the extension window first.'
    }
  };
}

function requireTab(
  origin: string,
  requestId: string,
  sender: chrome.runtime.MessageSender
): { tabId: number; windowId: number } | BeginTronOutcome {
  const tabId = sender.tab?.id ?? -1;
  const windowId = sender.tab?.windowId;
  if (tabId < 0 || windowId === undefined) {
    extLogWarn('tron_request_blocked', { requestId, origin, reason: 'missing_tab' });
    return {
      kind: 'error',
      error: {
        code: EIP1193_ERROR_CODES.CHAIN_DISCONNECTED,
        message: 'Cannot sign from this context (missing tab).'
      }
    };
  }
  return { tabId, windowId };
}

function isOutcome(v: { tabId: number; windowId: number } | BeginTronOutcome): v is BeginTronOutcome {
  return 'kind' in v;
}

/**
 * 连接审批：已授权直接返回会话；否则校验 TVM 账户存在后挂起。
 * @param connectMethod 决定 DApp 收到 Base58 数组还是 TronLink `{ code }`
 */
export async function beginTronConnectDeferred(
  bridgeRequestId: string,
  connectMethod: 'eth_requestAccounts' | 'tron_requestAccounts',
  origin: string,
  sender: chrome.runtime.MessageSender
): Promise<BeginTronOutcome> {
  const tab = requireTab(origin, bridgeRequestId, sender);
  if (isOutcome(tab)) {
    return tab;
  }

  if (await isTronSiteOriginAuthorized(origin, tab.tabId)) {
    const session = await getTronSiteSessionForOrigin(origin, tab.tabId);
    if (session) {
      return { kind: 'authorized', session };
    }
  }

  const accounts = await listTvmAccountSummaries();
  if (accounts.length === 0) {
    extLogWarn('tron_request_blocked', { requestId: bridgeRequestId, origin, reason: 'no_tvm_account' });
    return {
      kind: 'error',
      error: {
        code: EIP1193_ERROR_CODES.UNSUPPORTED_METHOD,
        message: 'No local TVM(Tron) account. Import or generate one in the extension first.'
      }
    };
  }

  const conflict = await conflictOutcome(origin, bridgeRequestId);
  if (conflict.kind === 'error') {
    return conflict;
  }

  const account = accounts[0];
  const pending = {
    bridgeRequestId,
    kind: 'connect' as const,
    connectMethod,
    origin,
    tabId: tab.tabId,
    windowId: tab.windowId,
    ts: Date.now(),
    addressBase58: account.addressBase58,
    addressHex: account.addressHex
  };
  await setPendingTron(pending);
  void openTronApprovalPopup(pending);
  extLogInfo('tron_connect_deferred', { requestId: bridgeRequestId, origin, connectMethod });
  return { kind: 'deferred', requestId: bridgeRequestId };
}

function paramsObject(params: unknown): Record<string, unknown> | null {
  if (Array.isArray(params) && params.length === 1 && isRecord(params[0])) {
    return params[0];
  }
  return isRecord(params) ? params : null;
}

function dappAddressMatchesSession(raw: unknown, session: TronSiteAuthSession): boolean {
  if (raw === undefined || raw === null) {
    return true;
  }
  if (typeof raw !== 'string') {
    return false;
  }
  return tronAddressToHex(raw) === session.addressHex;
}

/**
 * 消息签名挂起：要求站点已连接，按 `mode` 编码消息，写 pending 并打开审批页。
 * @param mode `tip191`（signMessageV2）或 `legacyHex`（signMessage 旧式头）
 */
export async function beginTronSignMessageDeferred(
  bridgeRequestId: string,
  params: unknown,
  mode: TronMessageSignMode,
  origin: string,
  sender: chrome.runtime.MessageSender
): Promise<BeginTronOutcome> {
  const tab = requireTab(origin, bridgeRequestId, sender);
  if (isOutcome(tab)) {
    return tab;
  }

  const session = await getTronSiteSessionForOrigin(origin, tab.tabId);
  if (!session) {
    return denied(origin, bridgeRequestId, 'site_not_authorized', 'Connect the site before signing.');
  }

  const obj = paramsObject(params);
  if (!obj) {
    extLogWarn('tron_request_blocked', { requestId: bridgeRequestId, origin, reason: 'invalid_params_shape' });
    return { kind: 'error', error: { code: -32602, message: 'Invalid tron_signMessage params' } };
  }
  if (!dappAddressMatchesSession(obj.address, session)) {
    return denied(
      origin,
      bridgeRequestId,
      'signer_mismatch',
      'Signer address does not match the active TRON account for this site.'
    );
  }

  const bytes = mode === 'legacyHex' ? tronLegacyMessageHexToBytes(obj.message) : tronMessageToBytes(obj.message);
  if (!bytes) {
    extLogWarn('tron_request_blocked', { requestId: bridgeRequestId, origin, reason: 'invalid_message' });
    return {
      kind: 'error',
      error: {
        code: -32602,
        message:
          mode === 'legacyHex'
            ? 'Invalid message: expected a hex string for tronWeb.trx.signMessage.'
            : 'Invalid message: expected a string or byte array.'
      }
    };
  }

  if (!(await getTvmAccountStoredByAddress(session.addressBase58))) {
    extLogWarn('tron_request_blocked', { requestId: bridgeRequestId, origin, reason: 'no_encrypted_account' });
    return {
      kind: 'error',
      error: {
        code: EIP1193_ERROR_CODES.UNSUPPORTED_METHOD,
        message: 'No encrypted local TVM account for this address.'
      }
    };
  }

  const conflict = await conflictOutcome(origin, bridgeRequestId);
  if (conflict.kind === 'error') {
    return conflict;
  }

  const pending = {
    bridgeRequestId,
    kind: 'signMessage' as const,
    messageMode: mode,
    messageHex: bytesToHex(bytes),
    origin,
    tabId: tab.tabId,
    windowId: tab.windowId,
    ts: Date.now(),
    addressBase58: session.addressBase58,
    addressHex: session.addressHex
  };
  await setPendingTron(pending);
  void openTronApprovalPopup(pending);
  extLogInfo('tron_sign_message_deferred', { requestId: bridgeRequestId, origin, mode });
  return { kind: 'deferred', requestId: bridgeRequestId };
}

/**
 * 交易签名挂起：先本地校验，再写 pending（含审批预览）并打开审批页。
 * 支持 WalletConnect 旧式 `{ transaction: { transaction } }` 嵌套。
 */
export async function beginTronSignTransactionDeferred(
  bridgeRequestId: string,
  params: unknown,
  origin: string,
  sender: chrome.runtime.MessageSender
): Promise<BeginTronOutcome> {
  const tab = requireTab(origin, bridgeRequestId, sender);
  if (isOutcome(tab)) {
    return tab;
  }

  const session = await getTronSiteSessionForOrigin(origin, tab.tabId);
  if (!session) {
    return denied(origin, bridgeRequestId, 'site_not_authorized', 'Connect the site before signing.');
  }

  const obj = paramsObject(params);
  if (!obj) {
    extLogWarn('tron_request_blocked', { requestId: bridgeRequestId, origin, reason: 'invalid_params_shape' });
    return { kind: 'error', error: { code: -32602, message: 'Invalid tron_signTransaction params' } };
  }
  if (!dappAddressMatchesSession(obj.address, session)) {
    return denied(
      origin,
      bridgeRequestId,
      'signer_mismatch',
      'Signer address does not match the active TRON account for this site.'
    );
  }

  const rawTx =
    isRecord(obj.transaction) && isRecord(obj.transaction.transaction) ? obj.transaction.transaction : obj.transaction;
  const validation = validateTronTransactionForSigning(rawTx, session.addressHex);
  if (validation.ok === false) {
    extLogWarn('tron_request_blocked', {
      requestId: bridgeRequestId,
      origin,
      reason: validation.error
    });
    return {
      kind: 'error',
      error: {
        code: -32602,
        message: `Transaction rejected: ${describeTronTransactionError(validation.error)}`
      }
    };
  }

  if (!(await getTvmAccountStoredByAddress(session.addressBase58))) {
    extLogWarn('tron_request_blocked', { requestId: bridgeRequestId, origin, reason: 'no_encrypted_account' });
    return {
      kind: 'error',
      error: {
        code: EIP1193_ERROR_CODES.UNSUPPORTED_METHOD,
        message: 'No encrypted local TVM account for this address.'
      }
    };
  }

  const conflict = await conflictOutcome(origin, bridgeRequestId);
  if (conflict.kind === 'error') {
    return conflict;
  }

  const pending = {
    bridgeRequestId,
    kind: 'signTransaction' as const,
    transaction: validation.transaction,
    preview: validation.preview,
    origin,
    tabId: tab.tabId,
    windowId: tab.windowId,
    ts: Date.now(),
    addressBase58: session.addressBase58,
    addressHex: session.addressHex
  };
  await setPendingTron(pending);
  void openTronApprovalPopup(pending);
  extLogInfo('tron_sign_transaction_deferred', {
    requestId: bridgeRequestId,
    origin,
    contractType: validation.preview.contractType
  });
  return { kind: 'deferred', requestId: bridgeRequestId };
}
