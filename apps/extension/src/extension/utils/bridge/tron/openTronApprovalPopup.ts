import type { PendingTron } from '~/types/bridge';
import { setPendingTron } from '~lib/bridge/tron/pendingTron';
import { extLogDebug, extLogWarn } from '~lib/extensionLog';

/**
 * **TRON 审批弹窗**：连接 / 消息签名 / 交易签名共用 `tabs/tronApproval.html`。
 * 与 EVM 审批窗口一致：优先复用 `approvalWindowId`，失败时打 `approval_popup_create_failed`。
 */

const APPROVAL_TAB_PATH = 'tabs/tronApproval.html' as const;

export async function openTronApprovalPopup(pending: PendingTron): Promise<void> {
  const url = chrome.runtime.getURL(APPROVAL_TAB_PATH);
  const wid = pending.approvalWindowId;
  if (wid !== undefined) {
    try {
      await chrome.windows.get(wid);
      await chrome.windows.update(wid, { focused: true });
      extLogDebug('approval_popup_focus', {
        kind: `tron_${pending.kind}`,
        requestId: pending.bridgeRequestId,
        windowId: wid
      });
      return;
    } catch {
      /* 窗口已关闭，重新创建 */
    }
  }

  try {
    const created = await chrome.windows.create({
      url,
      type: 'popup',
      width: 420,
      height: 640,
      focused: true
    });
    const id = created?.id;
    if (id === undefined) {
      extLogWarn('approval_popup_create_failed', {
        kind: `tron_${pending.kind}`,
        requestId: pending.bridgeRequestId,
        reason: 'missing_window_id'
      });
      return;
    }
    pending.approvalWindowId = id;
    await setPendingTron(pending);
  } catch (e) {
    extLogWarn('approval_popup_create_failed', {
      kind: `tron_${pending.kind}`,
      requestId: pending.bridgeRequestId,
      reason: 'create_threw',
      message: e instanceof Error ? e.message : String(e)
    });
  }
}
