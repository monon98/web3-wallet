import { useCallback } from 'react';

import type { WalletProfileMutationResponse } from '~/types';
import { RUNTIME_MSG_DELETE_WALLET_PROFILE, RUNTIME_MSG_SWITCH_WALLET_PROFILE } from '~lib/bridge/constants';
import { extLogDebug } from '~lib/extensionLog';
import { createWalletProfile, renameWalletProfile } from '~lib/vault/profiles';

import type { PanelStatus } from './usePanelStatus';

type ShowStatus = (kind: PanelStatus['kind'], text: string) => void;

function profileErrorText(reason: string): string {
  switch (reason) {
    case 'empty':
      return '档案名不能为空';
    case 'too_long':
      return '档案名不能超过 32 个字符';
    case 'duplicate':
      return '档案名已存在（不区分大小写）';
    case 'limit_reached':
      return '最多创建 10 个档案';
    case 'last_profile':
      return '至少保留一个档案';
    case 'not_found':
      return '档案不存在，请刷新后重试';
    default:
      return '操作失败';
  }
}

async function sendProfileMessage(
  type: typeof RUNTIME_MSG_SWITCH_WALLET_PROFILE | typeof RUNTIME_MSG_DELETE_WALLET_PROFILE,
  profileId: string
): Promise<WalletProfileMutationResponse> {
  const response = (await chrome.runtime.sendMessage({ type, profileId })) as WalletProfileMutationResponse | undefined;
  return response ?? { ok: false, reason: 'no_response' };
}

/**
 * **多钱包档案** 侧栏操作：创建 / 重命名直接写元数据；切换 / 删除必须经 Service Worker，
 * 以便同时清空 background 内存解锁态并清理档案数据。
 */
export function useWalletProfilesActions(
  showStatus: ShowStatus,
  refreshVaultUi: () => Promise<void>,
  activeProfileId: string
) {
  const handleSwitchProfile = useCallback(
    async (id: string) => {
      if (!id || id === activeProfileId) {
        return;
      }
      try {
        const result = await sendProfileMessage(RUNTIME_MSG_SWITCH_WALLET_PROFILE, id);
        if (result.ok === false) {
          showStatus('err', `切换失败：${profileErrorText(result.reason)}`);
          return;
        }
        showStatus('ok', '已切换钱包档案，后台解锁状态已清空');
        extLogDebug('panel_action', { action: 'switch_wallet_profile' });
        await refreshVaultUi();
      } catch {
        showStatus('err', '切换失败');
      }
    },
    [activeProfileId, refreshVaultUi, showStatus]
  );

  const handleCreateProfile = useCallback(
    async (name: string) => {
      try {
        const created = await createWalletProfile(name);
        if (created.ok === false) {
          showStatus('err', profileErrorText(created.reason));
          return;
        }
        const switched = await sendProfileMessage(RUNTIME_MSG_SWITCH_WALLET_PROFILE, created.profile.id);
        if (switched.ok === true) {
          showStatus('ok', `已创建并切换到「${created.profile.name}」，可在账户管理页导入账户`);
        } else {
          showStatus('ok', `已创建「${created.profile.name}」，请手动切换`);
        }
        extLogDebug('panel_action', { action: 'create_wallet_profile' });
        await refreshVaultUi();
      } catch {
        showStatus('err', '创建档案失败');
      }
    },
    [refreshVaultUi, showStatus]
  );

  const handleRenameProfile = useCallback(
    async (id: string, name: string) => {
      try {
        const renamed = await renameWalletProfile(id, name);
        if (renamed.ok === false) {
          showStatus('err', profileErrorText(renamed.reason));
          return;
        }
        showStatus('ok', '档案已重命名');
        extLogDebug('panel_action', { action: 'rename_wallet_profile' });
        await refreshVaultUi();
      } catch {
        showStatus('err', '重命名失败');
      }
    },
    [refreshVaultUi, showStatus]
  );

  const handleDeleteProfile = useCallback(
    async (id: string, name: string) => {
      try {
        const result = await sendProfileMessage(RUNTIME_MSG_DELETE_WALLET_PROFILE, id);
        if (result.ok === false) {
          showStatus('err', `删除失败：${profileErrorText(result.reason)}`);
          return;
        }
        showStatus('ok', `已删除档案「${name}」及其账户与站点授权`);
        extLogDebug('panel_action', { action: 'delete_wallet_profile' });
        await refreshVaultUi();
      } catch {
        showStatus('err', '删除失败');
      }
    },
    [refreshVaultUi, showStatus]
  );

  return {
    handleSwitchProfile,
    handleCreateProfile,
    handleRenameProfile,
    handleDeleteProfile
  };
}
