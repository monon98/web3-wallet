import { useCallback, useEffect, useMemo, useState } from 'react';

import type { EvmTxSubmitMode, SiteAuthSession, TvmAccountSummary, WalletAccountSummary, WalletProfile } from '~/types';
import { getActiveProfileId, listWalletProfiles, WALLET_PROFILES_STORAGE_KEY } from '~lib/vault/profiles';
import { listWalletAccountSummaries, WALLET_ACCOUNTS_BUNDLE_STORAGE_KEY } from '~lib/vault/record';
import { listTvmAccountSummaries, TVM_ACCOUNTS_BUNDLE_STORAGE_KEY } from '~lib/vault/tvmRecord';
import { loadWalletUiState, WALLET_UI_STATE_STORAGE_KEY } from '~lib/walletUi/globalSettings';

import { useStorageKeyRefresh } from './common/useStorageKeyRefresh';
import { accountsSectionSummaryText, buildApprovalChoices, connectedSitesSummaryText } from './walletPanelHelpers';

/**
 * **Vault + 钱包档案 + 钱包 UI 会话** 列表同步：初次拉取、`chrome.storage.local` 变更时刷新。
 *
 * 账户与会话读取 API 已按当前活动档案过滤；档案索引变化（切换 / 创建 / 删除）时，
 * 本 hook 会重新加载，因此侧栏无需自行判断 `profileId`。
 */
export function useWalletVaultSync() {
  const [accounts, setAccounts] = useState<WalletAccountSummary[]>([]);
  const [tvmAccounts, setTvmAccounts] = useState<TvmAccountSummary[]>([]);
  const [profiles, setProfiles] = useState<WalletProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState('');
  const [siteSessions, setSiteSessions] = useState<SiteAuthSession[]>([]);
  const [evmTxSubmitMode, setEvmTxSubmitMode] = useState<EvmTxSubmitMode>('signAndBroadcast');

  const refreshVaultUi = useCallback(async () => {
    const [list, tvmList, profileList, activeId, uiState] = await Promise.all([
      listWalletAccountSummaries(),
      listTvmAccountSummaries(),
      listWalletProfiles(),
      getActiveProfileId(),
      loadWalletUiState()
    ]);
    setAccounts(list);
    setTvmAccounts(tvmList);
    setProfiles(profileList);
    setActiveProfileId(activeId);
    setSiteSessions([...uiState.siteAuthSessions]);
    setEvmTxSubmitMode(uiState.evmTxSubmitMode);
  }, []);

  const approvalChoices = useMemo(() => buildApprovalChoices(accounts), [accounts]);

  const accountsSectionSummary = useMemo(() => accountsSectionSummaryText(accounts), [accounts]);

  const connectedSitesSummary = useMemo(() => connectedSitesSummaryText(siteSessions.length), [siteSessions.length]);

  useEffect(() => {
    void refreshVaultUi();
  }, [refreshVaultUi]);

  useStorageKeyRefresh(
    [
      WALLET_ACCOUNTS_BUNDLE_STORAGE_KEY,
      TVM_ACCOUNTS_BUNDLE_STORAGE_KEY,
      WALLET_PROFILES_STORAGE_KEY,
      WALLET_UI_STATE_STORAGE_KEY
    ],
    refreshVaultUi
  );

  return {
    accounts,
    tvmAccounts,
    profiles,
    activeProfileId,
    siteSessions,
    evmTxSubmitMode,
    refreshVaultUi,
    approvalChoices,
    accountsSectionSummary,
    connectedSitesSummary
  };
}
