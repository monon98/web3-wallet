import { useCallback, useEffect, useState } from 'react';

import type { BtcAccountSummary } from '~/types';
import { BTC_ACCOUNTS_BUNDLE_STORAGE_KEY, listBtcAccountSummaries } from '~lib/vault/btcRecord';

import { useStorageKeyRefresh } from './common/useStorageKeyRefresh';

/**
 * **BTC Vault 列表同步**：初次拉取、`chrome.storage.local` 变更时刷新；供 BTC 管理页展示。
 */
export function useBtcVaultSync() {
  const [accounts, setAccounts] = useState<BtcAccountSummary[]>([]);

  const refreshVaultUi = useCallback(async () => {
    const list = await listBtcAccountSummaries();
    setAccounts(list);
  }, []);

  useEffect(() => {
    void refreshVaultUi();
  }, [refreshVaultUi]);

  useStorageKeyRefresh([BTC_ACCOUNTS_BUNDLE_STORAGE_KEY], refreshVaultUi);

  return { accounts, refreshVaultUi };
}
