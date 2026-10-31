import type { DeleteWalletProfileResult, SwitchWalletProfileResult } from '~/types';
import { extLogInfo } from '~lib/extensionLog';
import { revokeTronSiteSessionsForProfile } from '~lib/walletUi/tronSiteSessions';
import { revokeSiteAuthSessionsForProfile } from '~lib/walletUi/walletUiState';

import { deleteBtcAccountsByProfile } from './btcRecord';
import { deleteWalletProfileRecord, listWalletProfiles, switchWalletProfile } from './profiles';
import { deleteWalletAccountsByProfile } from './record';
import { deleteTvmAccountsByProfile } from './tvmRecord';
import { lockAllUnlockedAccounts } from './unlockSession';

/**
 * **多钱包档案生命周期编排**（P2-1，仅由 Service Worker 调用）。
 *
 * 为什么必须放在 background：`lockAllUnlockedAccounts()` 只作用于调用它的 JS 上下文；
 * 若在侧栏 / 弹窗直接切换，background 内存里的可签名账户不会被清除。
 *
 * 切换：只改 `activeProfileId`，随后清空所有已解锁账户；账户 / 会话按档案过滤，
 * 旧档案授权保留但不可见。
 *
 * 删除：先删除该档案的 EVM / TVM / BTC 账户与会话，再删除档案元数据并选择回退档案，
 * 最后清空解锁缓存。至少保留一个档案。
 */

/** 切换活动档案并清空 background 解锁缓存。 */
export async function switchActiveWalletProfile(id: string): Promise<SwitchWalletProfileResult> {
  const result = await switchWalletProfile(id);
  if (!result.ok) {
    return result;
  }
  const lockedCount = lockAllUnlockedAccounts();
  extLogInfo('wallet_profile', { action: 'switch', profileId: id, lockedCount });
  return result;
}

/**
 * 删除档案及其账户与会话，并在需要时切换活动档案；随后清空解锁缓存。
 * 数据先删、元数据后删，避免元数据已消失但账户残留成为不可见孤儿。
 */
export async function deleteWalletProfile(id: string): Promise<DeleteWalletProfileResult> {
  const profiles = await listWalletProfiles();
  if (!profiles.some((p) => p.id === id)) {
    return { ok: false, reason: 'not_found' };
  }
  if (profiles.length <= 1) {
    return { ok: false, reason: 'last_profile' };
  }

  const [removedEvm, removedTvm, removedBtc] = await Promise.all([
    deleteWalletAccountsByProfile(id),
    deleteTvmAccountsByProfile(id),
    deleteBtcAccountsByProfile(id),
    revokeSiteAuthSessionsForProfile(id),
    revokeTronSiteSessionsForProfile(id)
  ]);

  const result = await deleteWalletProfileRecord(id);
  if (!result.ok) {
    return result;
  }
  const lockedCount = lockAllUnlockedAccounts();
  extLogInfo('wallet_profile', {
    action: 'delete',
    profileId: id,
    nextActiveProfileId: result.nextActiveProfileId,
    removedEvm,
    removedTvm,
    removedBtc,
    lockedCount
  });
  return result;
}
