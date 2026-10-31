import type { BridgeRequest } from '@plugin/shared';

import {
  RUNTIME_MSG_APPROVE_PERSONAL_SIGN,
  RUNTIME_MSG_APPROVE_SEND_TRANSACTION,
  RUNTIME_MSG_APPROVE_SITE_CONNECT,
  RUNTIME_MSG_APPROVE_TRON,
  RUNTIME_MSG_APPROVE_TYPED_DATA_SIGN,
  RUNTIME_MSG_BTC_SIGN_PSBT,
  RUNTIME_MSG_DELETE_WALLET_PROFILE,
  RUNTIME_MSG_GET_UNLOCK_STATUS,
  RUNTIME_MSG_LOCK_UNLOCKED_ACCOUNTS,
  RUNTIME_MSG_REJECT_PERSONAL_SIGN,
  RUNTIME_MSG_REJECT_SEND_TRANSACTION,
  RUNTIME_MSG_REJECT_SITE_CONNECT,
  RUNTIME_MSG_REJECT_TRON,
  RUNTIME_MSG_REJECT_TYPED_DATA_SIGN,
  RUNTIME_MSG_SWITCH_WALLET_PROFILE,
  WEB3_WALLET_BRIDGE_RUNTIME_CHANNEL
} from '~lib/bridge/constants';
import { handleBridgeRequest } from '~lib/bridge/handleBridgeMessage';
import {
  approvePendingPersonalSignAndNotify,
  rejectPendingPersonalSignAndNotify
} from '~lib/bridge/personalSign/resolvePendingPersonalSign';
import {
  approvePendingSiteConnectAndNotify,
  rejectPendingSiteConnectAndNotify
} from '~lib/bridge/siteConnect/resolvePendingSiteConnect';
import {
  approvePendingSendTransactionAndNotify,
  rejectPendingSendTransactionAndNotify
} from '~lib/bridge/transaction/resolvePendingSendTransaction';
import { approvePendingTronAndNotify, rejectPendingTronAndNotify } from '~lib/bridge/tron/resolvePendingTron';
import {
  approvePendingTypedDataSignAndNotify,
  rejectPendingTypedDataSignAndNotify
} from '~lib/bridge/typedData/resolvePendingTypedDataSign';
import { signBtcPsbtFromExtensionPage } from '~lib/btc/btcPsbtSigning';
import { maybeOpenOnboardingTab } from '~lib/extension/onboarding';
import { extLogDebug, extLogInfo, extLogWarn } from '~lib/extensionLog';
import { deleteWalletProfile, switchActiveWalletProfile } from '~lib/vault/profileLifecycle';
import { getUnlockStatus, getUnlockSummary, lockAllUnlockedAccounts } from '~lib/vault/unlockSession';
import {
  applyWalletInterfaceMode,
  ensureWalletGlobalSettingsInitialized,
  loadWalletInterfaceMode,
  WALLET_INTERFACE_MODE_STORAGE_KEY
} from '~lib/walletUi/globalSettings';
import { revokeTronSiteSessionsForTab } from '~lib/walletUi/tronSiteSessions';
import { revokeSiteAuthSessionsForTab } from '~lib/walletUi/walletUiState';

/**
 * Chrome MV3 **Service Worker** 实现（由根目录 `src/background.ts` 侧载，以满足 Plasmo 入口路径约定）。
 *
 * **职责**：按用户设置应用工具栏的弹窗 / 侧栏打开方式、右键菜单；安装/升级时打开安全与使用指南；启动时初始化钱包 UI 状态与站点授权策略；接收两类 `runtime` 消息——
 * （1）连接/签名弹窗的批准或拒绝；（2）隔离内容脚本转发的 {@link BridgeRequest}（网页 DApp → `contents/allUrls` → 本处 → `handleBridgeRequest`）。
 *
 * **生命周期**：标签页关闭或**整页刷新**（非 iframe）时按 tab 撤销站点会话（EVM 与 TRON 分开存储，需分别撤销），避免残留授权。
 *
 * **安全**：不记录私钥/助记词/口令；解密后的 viem 账户仅在 background 内存缓存至解锁 TTL（P2-2）；
 * TRON 签名与 BTC PSBT 签名每次审批都要求口令，不做解锁缓存。签名仍须用户在每个审批弹窗 / 扩展页确认
 * （见 `vault/unlockSession`、`vault/tvmSigning`、`vault/btcSigning` 与 `resolvePending*`）。
 *
 * 架构边界见 `docs/engineering/TECHNICAL-SOLUTION.md` 信任边界与扩展章节。
 */

/** MV3 service worker：右键菜单打开侧边栏（contextMenus 仅在此上下文可用） */

const MENU_ID = 'openSidePanel' as const;

/**
 * 按用户设置应用工具栏打开方式（弹窗 / 侧边栏）。
 *
 * Chrome 会持久化 `openPanelOnActionClick` 与动态 action popup，因此 Service Worker
 * 每次启动都要重新读取 `web3_wallet_interface_mode_v1`：`popup` 恢复 `popup.html`
 * 且关闭侧栏点击，`sidePanel` 清空 action popup 且开启侧栏点击。
 * 右键菜单「打开侧边栏」始终可用。
 */
async function applyStoredWalletInterfaceMode(): Promise<void> {
  const mode = await loadWalletInterfaceMode();
  await applyWalletInterfaceMode(mode);
}

function ensureContextMenu(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: MENU_ID,
        title: '打开侧边栏',
        contexts: ['all']
      },
      () => void chrome.runtime.lastError
    );
  });
}

// Service Worker 每次启动都按当前用户设置重新应用，避免 Chrome 持久化的旧行为覆盖设置。
void applyStoredWalletInterfaceMode();

// 设置页保存后即使没有直接调用 sidePanel API，也由后台监听兜底应用。
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !(WALLET_INTERFACE_MODE_STORAGE_KEY in changes)) {
    return;
  }
  void applyStoredWalletInterfaceMode();
});

/** 主框架整页刷新时撤销该 tab 的站点会话（防旧页面授权被新文档继承）。 */
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) {
    return;
  }
  if (details.transitionType !== 'reload') {
    return;
  }
  extLogDebug('tab_sessions_revoked', { reason: 'main_frame_reload', tabId: details.tabId });
  void revokeSiteAuthSessionsForTab(details.tabId);
  void revokeTronSiteSessionsForTab(details.tabId);
});

/** 关闭标签即清理其站点会话。 */
chrome.tabs.onRemoved.addListener((tabId) => {
  extLogDebug('tab_sessions_revoked', { reason: 'tab_removed', tabId });
  void revokeSiteAuthSessionsForTab(tabId);
  void revokeTronSiteSessionsForTab(tabId);
});

chrome.runtime.onInstalled.addListener((details) => {
  extLogInfo('sw_lifecycle', { event: 'installed', reason: details.reason });
  void ensureWalletGlobalSettingsInitialized()
    .then(() => applyStoredWalletInterfaceMode())
    .catch(() => {
      extLogWarn('wallet_interface_mode', { action: 'initialize', result: 'failed' });
    });
  ensureContextMenu();

  // 首次安装 / 版本变化时打开安全与使用指南；同版本重载不重复弹页。
  void maybeOpenOnboardingTab(details)
    .then((opened) => {
      if (opened) {
        extLogInfo('sw_lifecycle', { event: 'onboarding_opened', reason: details.reason });
      }
    })
    .catch(() => {
      extLogWarn('sw_lifecycle', { event: 'onboarding_open_failed', reason: details.reason });
    });
});

chrome.runtime.onStartup.addListener(() => {
  extLogInfo('sw_lifecycle', { event: 'startup' });
  void ensureWalletGlobalSettingsInitialized()
    .then(() => applyStoredWalletInterfaceMode())
    .catch(() => {
      extLogWarn('wallet_interface_mode', { action: 'initialize', result: 'failed' });
    });
  ensureContextMenu();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || tab?.windowId === undefined) {
    return;
  }
  const windowId = tab.windowId;
  extLogDebug('side_panel_open', { source: 'context_menu', windowId });
  void chrome.sidePanel.open({ windowId }).catch(() => {
    extLogWarn('side_panel_open_failed', { source: 'context_menu', windowId });
  });
});

/**
 * `runtime` 消息入口：
 * - **弹窗 / 侧栏 → 后台**：`type` 为 `RUNTIME_MSG_*`，用于批准/拒绝挂起的连接或个人签名、typed data 签名（须 `return true` 异步 `sendResponse`）；日志前缀为 `runtime_*`。
 * - **隔离脚本 → 后台**：`channel === WEB3_WALLET_BRIDGE_RUNTIME_CHANNEL` 且含 `request: BridgeRequest`（见 `contents/allUrls.ts`）。
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && typeof message === 'object' && 'type' in message) {
    const t = (message as { type?: string }).type;
    // --- 站点连接弹窗结果 ---
    if (t === RUNTIME_MSG_APPROVE_SITE_CONNECT) {
      extLogInfo('runtime_approve_site_connect', { type: t });
      const raw = message as { selectedAddress?: string };
      const selected =
        typeof raw.selectedAddress === 'string' && raw.selectedAddress.trim() !== ''
          ? raw.selectedAddress.trim()
          : undefined;
      void approvePendingSiteConnectAndNotify(selected).then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_REJECT_SITE_CONNECT) {
      extLogInfo('runtime_reject_site_connect', { type: t });
      void rejectPendingSiteConnectAndNotify().then(sendResponse);
      return true;
    }
    // --- personal_sign 弹窗：口令解密签名 ---
    if (t === RUNTIME_MSG_APPROVE_PERSONAL_SIGN) {
      extLogInfo('runtime_approve_personal_sign', { type: t });
      const raw = message as { password?: string };
      const password = typeof raw.password === 'string' ? raw.password : '';
      void approvePendingPersonalSignAndNotify(password).then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_REJECT_PERSONAL_SIGN) {
      extLogInfo('runtime_reject_personal_sign', { type: t });
      void rejectPendingPersonalSignAndNotify().then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_APPROVE_TYPED_DATA_SIGN) {
      extLogInfo('runtime_approve_typed_data_sign', { type: t });
      const raw = message as { password?: string };
      const password = typeof raw.password === 'string' ? raw.password : '';
      void approvePendingTypedDataSignAndNotify(password).then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_REJECT_TYPED_DATA_SIGN) {
      extLogInfo('runtime_reject_typed_data_sign', { type: t });
      void rejectPendingTypedDataSignAndNotify().then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_APPROVE_SEND_TRANSACTION) {
      extLogInfo('runtime_approve_send_transaction', { type: t });
      const raw = message as { password?: string };
      const password = typeof raw.password === 'string' ? raw.password : '';
      void approvePendingSendTransactionAndNotify(password).then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_REJECT_SEND_TRANSACTION) {
      extLogInfo('runtime_reject_send_transaction', { type: t });
      void rejectPendingSendTransactionAndNotify().then(sendResponse);
      return true;
    }
    // --- TRON 审批弹窗（P2-4）：连接 / 消息签名 / 交易签名共用 ---
    if (t === RUNTIME_MSG_APPROVE_TRON) {
      extLogInfo('runtime_approve_tron', { type: t });
      const raw = message as { password?: unknown; selectedAddress?: unknown };
      const password = typeof raw.password === 'string' ? raw.password : undefined;
      const selectedAddress = typeof raw.selectedAddress === 'string' ? raw.selectedAddress : undefined;
      void approvePendingTronAndNotify({ password, selectedAddress }).then(sendResponse);
      return true;
    }
    if (t === RUNTIME_MSG_REJECT_TRON) {
      extLogInfo('runtime_reject_tron', { type: t });
      void rejectPendingTronAndNotify().then(sendResponse);
      return true;
    }
    // --- BTC PSBT 签名（P2-5）：扩展页提交账户地址 / PSBT / vault 口令 ---
    if (t === RUNTIME_MSG_BTC_SIGN_PSBT) {
      const raw = message as { address?: unknown; psbtBase64?: unknown; password?: unknown };
      void signBtcPsbtFromExtensionPage(raw).then(sendResponse);
      return true;
    }
    // --- 账户解锁态（P2-2）：审批弹窗按地址读取，侧栏读取全部摘要 ---
    if (t === RUNTIME_MSG_GET_UNLOCK_STATUS) {
      const raw = message as { address?: unknown };
      const address = typeof raw.address === 'string' && raw.address ? raw.address : null;
      const task = address ? getUnlockStatus(address) : getUnlockSummary();
      void task.then(sendResponse).catch(() => sendResponse(null));
      return true;
    }
    if (t === RUNTIME_MSG_LOCK_UNLOCKED_ACCOUNTS) {
      const removedCount = lockAllUnlockedAccounts();
      extLogInfo('unlock_session', { action: 'lock_all', removedCount });
      sendResponse({ ok: true });
      return false;
    }
    // --- 多钱包档案（P2-1）：切换 / 删除必须在 Service Worker 执行以清空内存解锁态 ---
    if (t === RUNTIME_MSG_SWITCH_WALLET_PROFILE) {
      const raw = message as { profileId?: unknown };
      const profileId = typeof raw.profileId === 'string' ? raw.profileId : '';
      void switchActiveWalletProfile(profileId).then((result) => {
        if (result.ok === false) {
          sendResponse({ ok: false, reason: result.reason });
          return;
        }
        sendResponse({ ok: true, activeProfileId: result.profile.id });
      });
      return true;
    }
    if (t === RUNTIME_MSG_DELETE_WALLET_PROFILE) {
      const raw = message as { profileId?: unknown };
      const profileId = typeof raw.profileId === 'string' ? raw.profileId : '';
      void deleteWalletProfile(profileId).then((result) => {
        if (result.ok === false) {
          sendResponse({ ok: false, reason: result.reason });
          return;
        }
        sendResponse({ ok: true, activeProfileId: result.nextActiveProfileId });
      });
      return true;
    }
  }

  // --- DApp bridge：EIP-1193 与高层 connect/disconnect 等 ---
  if (
    !message ||
    typeof message !== 'object' ||
    !('channel' in message) ||
    message.channel !== WEB3_WALLET_BRIDGE_RUNTIME_CHANNEL ||
    !('request' in message) ||
    !message.request ||
    typeof message.request !== 'object'
  ) {
    return false;
  }

  void (async () => {
    const req = message.request as BridgeRequest;
    extLogInfo('bridge_dispatch', { requestId: req.id, bridgeMethod: req.method });
    const out = await handleBridgeRequest(req, sender);
    if ('error' in out && out.error) {
      extLogInfo('bridge_out', {
        requestId: req.id,
        errorCode: out.error.code,
        errorMessage: out.error.message
      });
    } else if ('deferred' in out && out.deferred) {
      extLogInfo('bridge_out', { requestId: req.id, deferred: true });
    } else {
      extLogInfo('bridge_out', { requestId: req.id, deferred: false });
    }
    sendResponse(out);
  })();

  return true;
});
