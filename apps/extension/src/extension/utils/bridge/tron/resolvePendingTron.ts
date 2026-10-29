import { EIP1193_ERROR_CODES } from '@plugin/shared';

import type { PendingTron, SignApprovalResult, TronApprovalInput, TronSiteAuthSession } from '~/types';
import { RUNTIME_MSG_DEFERRED_BRIDGE_RESULT } from '~lib/bridge/constants';
import { clearPendingTron, getPendingTron } from '~lib/bridge/tron/pendingTron';
import { extLogInfo, extLogWarn } from '~lib/extensionLog';
import { listTvmAccountSummaries } from '~lib/vault/tvmRecord';
import { signTronMessage, signTronTransaction, unlockTvmAccountForAddress } from '~lib/vault/tvmSigning';
import { authorizeTronSiteSession } from '~lib/walletUi/tronSiteSessions';
import { hexToBytes } from '~web3/evm/viem';
import { validateTronTransactionForSigning } from '~web3/tvm/tronTransaction';
import { tronAddressToHex } from '~web3/tvm/tronWeb';

/**
 * **TRON 审批完成态**（P2-4，仅 background）。
 *
 * 上游：`background/serviceWorker.ts` 收到 `RUNTIME_MSG_APPROVE_TRON` / `RUNTIME_MSG_REJECT_TRON`。
 * 流程：读取挂起态 → 口令解密 TVM 账户 → 签名（消息 / 交易）或写入站点会话（连接）
 * → `chrome.tabs.sendMessage(RUNTIME_MSG_DEFERRED_BRIDGE_RESULT)` 回 DApp tab → 清理 session 与弹窗。
 *
 * 交易在真正签名前会**再次**执行 `validateTronTransactionForSigning`，防止挂起期间
 * session storage 被改写；失败时不产生部分签名结果。
 *
 * 安全：不记录口令 / 私钥 / 消息原文；日志只含 requestId、origin 与结果枚举。
 */

async function closeApprovalWindowIfAny(windowId: number | undefined): Promise<void> {
  if (windowId === undefined) {
    return;
  }
  try {
    await chrome.windows.remove(windowId);
  } catch {
    /* 已关闭 */
  }
}

type TronNotifyPayload = { result: unknown } | { error: { code: number | string; message: string } };

/** 向 DApp tab 投递最终结果并清理挂起态 / 弹窗；返回是否成功送达。 */
async function finishPendingTron(pending: PendingTron, payload: TronNotifyPayload): Promise<boolean> {
  let tabNotified = false;
  try {
    await chrome.tabs.sendMessage(pending.tabId, {
      type: RUNTIME_MSG_DEFERRED_BRIDGE_RESULT,
      requestId: pending.bridgeRequestId,
      ...payload
    });
    tabNotified = true;
  } catch {
    extLogWarn('resolve_tron', {
      requestId: pending.bridgeRequestId,
      kind: pending.kind,
      result: 'tab_send_failed'
    });
  }
  await clearPendingTron();
  await closeApprovalWindowIfAny(pending.approvalWindowId);
  return tabNotified;
}

function findSelectedTvmAccount(
  selected: string,
  accounts: Awaited<ReturnType<typeof listTvmAccountSummaries>>
): (typeof accounts)[number] | null {
  const hex = tronAddressToHex(selected);
  if (!hex) {
    return null;
  }
  return accounts.find((a) => a.addressBase58 === selected || a.addressHex === hex) ?? null;
}

async function approveConnect(
  pending: Extract<PendingTron, { kind: 'connect' }>,
  selectedRaw: string | undefined
): Promise<SignApprovalResult> {
  const accounts = await listTvmAccountSummaries();
  const selected = (selectedRaw ?? pending.addressBase58).trim();
  const account = findSelectedTvmAccount(selected, accounts);
  if (!account) {
    extLogWarn('resolve_tron', { requestId: pending.bridgeRequestId, kind: 'connect', result: 'address_not_in_vault' });
    return { ok: false, error: '所选地址不在当前档案的 TVM 账户中。' };
  }

  let session: TronSiteAuthSession;
  try {
    session = await authorizeTronSiteSession(pending.origin, pending.tabId, undefined, account);
  } catch {
    extLogWarn('resolve_tron', { requestId: pending.bridgeRequestId, kind: 'connect', result: 'authorize_failed' });
    return { ok: false, error: '写入 TRON 站点授权失败。' };
  }

  const result =
    pending.connectMethod === 'tron_requestAccounts'
      ? { code: 200, message: 'User authorized the request.' }
      : [session.addressBase58];
  const tabNotified = await finishPendingTron(pending, { result });
  extLogInfo('resolve_tron', {
    requestId: pending.bridgeRequestId,
    origin: pending.origin,
    kind: 'connect',
    result: 'ok',
    tabNotified
  });
  return { ok: true };
}

async function approveSignMessage(
  pending: Extract<PendingTron, { kind: 'signMessage' }>,
  password: string
): Promise<SignApprovalResult> {
  if (!password) {
    return { ok: false, error: '请输入账户加密口令。', code: 'unlock_required' };
  }
  const unlocked = await unlockTvmAccountForAddress(pending.addressBase58, password);
  if (!unlocked) {
    extLogWarn('resolve_tron', { requestId: pending.bridgeRequestId, kind: 'signMessage', result: 'unlock_failed' });
    return { ok: false, error: '口令错误或本地无该地址的加密账户。' };
  }

  let signature: string;
  try {
    const bytes = hexToBytes(pending.messageHex);
    signature = signTronMessage(unlocked.privateKeyHex, bytes, pending.messageMode);
  } catch {
    extLogWarn('resolve_tron', { requestId: pending.bridgeRequestId, kind: 'signMessage', result: 'sign_error' });
    return { ok: false, error: '签名失败。' };
  }

  const tabNotified = await finishPendingTron(pending, { result: { signature } });
  extLogInfo('resolve_tron', {
    requestId: pending.bridgeRequestId,
    origin: pending.origin,
    kind: 'signMessage',
    result: 'ok',
    tabNotified
  });
  return { ok: true };
}

async function approveSignTransaction(
  pending: Extract<PendingTron, { kind: 'signTransaction' }>,
  password: string
): Promise<SignApprovalResult> {
  if (!password) {
    return { ok: false, error: '请输入账户加密口令。', code: 'unlock_required' };
  }
  const unlocked = await unlockTvmAccountForAddress(pending.addressBase58, password);
  if (!unlocked) {
    extLogWarn('resolve_tron', {
      requestId: pending.bridgeRequestId,
      kind: 'signTransaction',
      result: 'unlock_failed'
    });
    return { ok: false, error: '口令错误或本地无该地址的加密账户。' };
  }

  const validation = validateTronTransactionForSigning(pending.transaction, pending.addressHex);
  if (validation.ok === false) {
    extLogWarn('resolve_tron', {
      requestId: pending.bridgeRequestId,
      kind: 'signTransaction',
      result: 'revalidate_failed',
      reason: validation.error
    });
    return { ok: false, error: '交易校验未通过，请拒绝该请求。' };
  }

  let signed: Record<string, unknown>;
  try {
    signed = signTronTransaction(unlocked.privateKeyHex, validation.transaction);
  } catch {
    extLogWarn('resolve_tron', {
      requestId: pending.bridgeRequestId,
      kind: 'signTransaction',
      result: 'sign_error'
    });
    return { ok: false, error: '交易签名失败。' };
  }

  const tabNotified = await finishPendingTron(pending, { result: signed });
  extLogInfo('resolve_tron', {
    requestId: pending.bridgeRequestId,
    origin: pending.origin,
    kind: 'signTransaction',
    result: 'ok',
    tabNotified
  });
  return { ok: true };
}

/**
 * 批准当前 TRON 挂起请求。
 *
 * @param input 连接类读取 `selectedAddress`；签名类读取 `password`（不落盘、不写日志）
 */
export async function approvePendingTronAndNotify(input: TronApprovalInput): Promise<SignApprovalResult> {
  const pending = await getPendingTron();
  if (!pending) {
    extLogWarn('resolve_tron', { result: 'no_pending' });
    return { ok: false, error: '没有待处理的 TRON 请求。' };
  }
  if (pending.kind === 'connect') {
    return approveConnect(pending, input.selectedAddress);
  }
  const password = typeof input.password === 'string' ? input.password : '';
  if (pending.kind === 'signMessage') {
    return approveSignMessage(pending, password);
  }
  return approveSignTransaction(pending, password);
}

/**
 * 拒绝当前 TRON 挂起请求。
 * `tron_requestAccounts`（旧式）按 TronLink 约定 **resolve** `{ code: 4001 }`（用户拒绝）；
 * 其它方法 reject `4001`。并发冲突由入口 / inpage 包装层映射为 `{ code: 4000 }`。
 */
export async function rejectPendingTronAndNotify(): Promise<{ ok: boolean }> {
  const pending = await getPendingTron();
  if (!pending) {
    extLogWarn('reject_tron', { result: 'no_pending' });
    return { ok: false };
  }
  const payload: TronNotifyPayload =
    pending.kind === 'connect' && pending.connectMethod === 'tron_requestAccounts'
      ? { result: { code: 4001, message: 'User rejected the request.' } }
      : {
          error: {
            code: EIP1193_ERROR_CODES.USER_REJECTED,
            message: 'User rejected the request.'
          }
        };
  const tabNotified = await finishPendingTron(pending, payload);
  extLogInfo('reject_tron', {
    requestId: pending.bridgeRequestId,
    origin: pending.origin,
    kind: pending.kind,
    tabNotified
  });
  return { ok: true };
}
