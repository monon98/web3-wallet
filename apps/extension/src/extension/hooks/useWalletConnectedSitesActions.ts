import { useCallback } from 'react';

import { extLogDebug } from '~lib/extensionLog';
import { revokeAllSiteAuthSessions, revokeSiteSessionOrigin } from '~lib/walletUi/globalSettings';
import { revokeAllTronSiteSessions, revokeTronSiteSessionOrigin } from '~lib/walletUi/tronSiteSessions';

import type { PanelStatus } from './usePanelStatus';

type ShowStatus = (kind: PanelStatus['kind'], text: string) => void;

/**
 * **已连接站点** 单站断开与全部断开（EVM 与 TRON 分开清理）。
 *
 * TRON 会话存储在 `web3_wallet_tron_site_sessions_v1`，不能走 EVM 的
 * `revokeSiteSessionOrigin`，否则界面显示已断开但 `window.tron` 仍可用。
 */
export function useWalletConnectedSitesActions(showStatus: ShowStatus, refreshVaultUi: () => Promise<void>) {
  const handleRevokeSiteOrigin = useCallback(
    async (origin: string) => {
      if (!confirm(`确定断开网站授权？\n${origin}`)) {
        return;
      }
      try {
        await revokeSiteSessionOrigin(origin);
        showStatus('ok', '已断开该网站');
        extLogDebug('panel_action', { action: 'revoke_site_origin', origin });
        await refreshVaultUi();
      } catch {
        showStatus('err', '断开失败');
      }
    },
    [refreshVaultUi, showStatus]
  );

  const handleRevokeAllSites = useCallback(async () => {
    if (!confirm('将断开当前档案的所有已连接网站（不影响账户），是否继续？')) {
      return;
    }
    try {
      await revokeAllSiteAuthSessions();
      showStatus('ok', '已断开当前档案的全部网站');
      extLogDebug('panel_action', { action: 'revoke_all_site_sessions' });
      await refreshVaultUi();
    } catch {
      showStatus('err', '操作失败');
    }
  }, [refreshVaultUi, showStatus]);

  const handleRevokeTronSiteOrigin = useCallback(
    async (origin: string) => {
      if (!confirm(`确定断开该网站的 TRON 授权？\n${origin}`)) {
        return;
      }
      try {
        await revokeTronSiteSessionOrigin(origin);
        showStatus('ok', '已断开该网站的 TRON 授权');
        extLogDebug('panel_action', { action: 'revoke_tron_site_origin', origin });
        await refreshVaultUi();
      } catch {
        showStatus('err', '断开失败');
      }
    },
    [refreshVaultUi, showStatus]
  );

  const handleRevokeAllTronSites = useCallback(async () => {
    if (!confirm('将断开当前档案的全部 TRON 网站授权（不影响账户），是否继续？')) {
      return;
    }
    try {
      await revokeAllTronSiteSessions();
      showStatus('ok', '已断开当前档案的全部 TRON 网站');
      extLogDebug('panel_action', { action: 'revoke_all_tron_site_sessions' });
      await refreshVaultUi();
    } catch {
      showStatus('err', '操作失败');
    }
  }, [refreshVaultUi, showStatus]);

  return {
    handleRevokeSiteOrigin,
    handleRevokeAllSites,
    handleRevokeTronSiteOrigin,
    handleRevokeAllTronSites
  };
}
