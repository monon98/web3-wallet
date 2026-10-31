import {
  clearAllBtcAccounts,
  moveBtcAccountDown,
  moveBtcAccountUp,
  removeBtcAccount,
  renameBtcAccount
} from '~lib/vault/btcRecord';

import { createAccountMutations } from './common/createAccountMutations';
import type { PanelStatus } from './usePanelStatus';

type ShowStatus = (kind: PanelStatus['kind'], text: string) => void;

/**
 * **BTC 账户列表** 重命名、删除、排序与清空（不含导入表单）。
 */
export function useBtcAccountMutations(showStatus: ShowStatus, refreshVaultUi: () => Promise<void>) {
  return createAccountMutations(showStatus, refreshVaultUi, {
    confirmRemoveText: '确定删除此 BTC 账户？删除后需用原 WIF / 私钥重新导入。',
    confirmClearAllText: '将删除当前档案的所有本地 BTC 账户，是否继续？',
    remove: removeBtcAccount,
    rename: renameBtcAccount,
    moveUp: moveBtcAccountUp,
    moveDown: moveBtcAccountDown,
    clearAll: clearAllBtcAccounts,
    afterRemove: async () => ({ okText: '已删除该账户', logAction: 'btc_remove_account' }),
    afterRename: async () => ({ okText: '已重命名', logAction: 'btc_rename_account' }),
    afterMoveUp: async () => ({ okText: '已调整顺序', logAction: 'btc_move_account_up' }),
    afterMoveDown: async () => ({ okText: '已调整顺序', logAction: 'btc_move_account_down' }),
    afterClearAll: async () => ({ okText: '已清空 BTC 账户', logAction: 'btc_clear_all_accounts' })
  });
}
