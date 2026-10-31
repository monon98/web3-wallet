import { useCallback, useState } from 'react';

import { WALLET_PROFILE_ACCOUNT_MAX } from '~/constants';
import { extLogDebug } from '~lib/extensionLog';
import { addBtcAccountFromPrivateKey, generateAndAddBtcAccount, listBtcAccountSummaries } from '~lib/vault/btcRecord';

import type { PanelStatus } from './usePanelStatus';

type ShowStatus = (kind: PanelStatus['kind'], text: string) => void;

/**
 * **BTC 导入/生成表单**：WIF / 64 位十六进制私钥导入，或在本地生成新账户；依赖外部 `refreshVaultUi`。
 *
 * 生成账户返回的 WIF **仅用于一次性备份展示**：只保存在本 hook 的 `backupWif` 状态中，
 * 不写日志、不持久化；用户确认「已备份」或下次操作时清空。
 */
export function useBtcImportForm(showStatus: ShowStatus, refreshVaultUi: () => Promise<void>) {
  const [accountLabel, setAccountLabel] = useState('');
  const [privateKeyInput, setPrivateKeyInput] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [backupWif, setBackupWif] = useState<string | null>(null);

  const validatePassword = () => {
    if (password.length < 8) {
      showStatus('err', '密码至少 8 位');
      return false;
    }
    if (password !== password2) {
      showStatus('err', '两次密码不一致');
      return false;
    }
    return true;
  };

  const resetSecrets = () => {
    setPrivateKeyInput('');
    setPassword('');
    setPassword2('');
    setAccountLabel('');
  };

  const handleImport = useCallback(async () => {
    setBackupWif(null);
    if (!validatePassword()) {
      return;
    }
    const pk = privateKeyInput.trim();
    if (!pk) {
      showStatus('err', '请输入 WIF 或 64 位十六进制私钥');
      return;
    }
    if ((await listBtcAccountSummaries()).length >= WALLET_PROFILE_ACCOUNT_MAX) {
      showStatus('err', `当前档案最多保留 ${WALLET_PROFILE_ACCOUNT_MAX} 个 BTC 账户，请先删除部分账户`);
      return;
    }
    try {
      await addBtcAccountFromPrivateKey(pk, password, accountLabel.trim() || undefined);
      resetSecrets();
      showStatus('ok', '已添加 BTC 账户（私钥 / WIF）');
      extLogDebug('panel_action', { action: 'btc_import_private_key_ok' });
      await refreshVaultUi();
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'duplicate_btc_address') {
        showStatus('err', '该 BTC 地址已存在于当前档案');
        return;
      }
      if (code === 'profile_account_limit') {
        showStatus('err', `当前档案最多保留 ${WALLET_PROFILE_ACCOUNT_MAX} 个 BTC 账户，请先删除部分账户`);
        return;
      }
      showStatus('err', '私钥无效或保存失败，请检查输入后重试');
    }
  }, [accountLabel, password, password2, privateKeyInput, refreshVaultUi, showStatus]);

  const handleGenerate = useCallback(async () => {
    setBackupWif(null);
    if (!validatePassword()) {
      return;
    }
    if ((await listBtcAccountSummaries()).length >= WALLET_PROFILE_ACCOUNT_MAX) {
      showStatus('err', `当前档案最多保留 ${WALLET_PROFILE_ACCOUNT_MAX} 个 BTC 账户，请先删除部分账户`);
      return;
    }
    try {
      const { wif } = await generateAndAddBtcAccount(password, accountLabel.trim() || undefined);
      resetSecrets();
      setBackupWif(wif);
      showStatus('ok', '已生成并保存 BTC 账户；请立即抄写下方 WIF 备份');
      extLogDebug('panel_action', { action: 'btc_generate_account_ok' });
      await refreshVaultUi();
    } catch {
      showStatus('err', '生成失败，请重试');
    }
  }, [accountLabel, password, password2, refreshVaultUi, showStatus]);

  const clearBackupWif = useCallback(() => {
    setBackupWif(null);
  }, []);

  return {
    accountLabel,
    setAccountLabel,
    privateKeyInput,
    setPrivateKeyInput,
    password,
    setPassword,
    password2,
    setPassword2,
    backupWif,
    clearBackupWif,
    handleImport,
    handleGenerate
  };
}
