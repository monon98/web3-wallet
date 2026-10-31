import '~/assets/style.css';

import { NewtabAccountsLayout } from '~/components/common/wallet/newtabAccountsLayout';
import { BtcAccountsListSection } from '~/components/wallet/sections/btcAccountsListSection';
import { BtcImportAccountSection } from '~/components/wallet/sections/btcImportAccountSection';
import { BtcPsbtSignerSection } from '~/components/wallet/sections/btcPsbtSignerSection';
import { useBtcAccountMutations } from '~/hooks/useBtcAccountMutations';
import { useBtcImportForm } from '~/hooks/useBtcImportForm';
import { useBtcPsbtSigner } from '~/hooks/useBtcPsbtSigner';
import { useBtcVaultSync } from '~/hooks/useBtcVaultSync';
import { usePanelStatus } from '~/hooks/usePanelStatus';

/**
 * 扩展内 **新标签页**：BTC 账户管理（列表 + WIF / 私钥导入 + 生成）与 PSBT 本地签名。
 *
 * Stage 1 只支持主网 P2WPKH；签名在 background 解密并返回 raw tx，**不广播**、不做 DApp 注入。
 */
function Newtab() {
  const { status, showStatus } = usePanelStatus();
  const vault = useBtcVaultSync();
  const importForm = useBtcImportForm(showStatus, vault.refreshVaultUi);
  const mutations = useBtcAccountMutations(showStatus, vault.refreshVaultUi);
  const signer = useBtcPsbtSigner(vault.accounts, showStatus);

  return (
    <NewtabAccountsLayout
      accountsTitle='BTC 账户与 PSBT 签名（新标签页）'
      addTitle='添加 BTC 账户（新标签页）'
      addButtonLabel='添加 BTC 账户'
      statusKind={status.kind}
      statusText={status.text}
      renderAccounts={() => (
        <div className='flex flex-col gap-3'>
          <BtcAccountsListSection
            variant='panel'
            accounts={vault.accounts}
            onRenameCommit={mutations.handleRenameCommit}
            onMoveUp={mutations.handleMoveAccountUp}
            onMoveDown={mutations.handleMoveAccountDown}
            onRemove={mutations.handleRemoveAccount}
            onClearAll={mutations.handleClearAllAccounts}
          />
          <BtcPsbtSignerSection
            variant='panel'
            accounts={vault.accounts}
            selectedAddress={signer.selectedAddress}
            onSelectAddress={signer.setSelectedAddress}
            psbtInput={signer.psbtInput}
            onPsbtInputChange={signer.setPsbtInput}
            password={signer.password}
            onPasswordChange={signer.setPassword}
            preview={signer.preview}
            result={signer.result}
            errorText={signer.errorText}
            busy={signer.busy}
            onPreview={signer.handlePreview}
            onSign={() => void signer.handleSign()}
          />
        </div>
      )}
      renderAddAccount={() => (
        <BtcImportAccountSection
          variant='panel'
          accountLabel={importForm.accountLabel}
          onAccountLabelChange={importForm.setAccountLabel}
          privateKeyInput={importForm.privateKeyInput}
          onPrivateKeyChange={importForm.setPrivateKeyInput}
          password={importForm.password}
          onPasswordChange={importForm.setPassword}
          password2={importForm.password2}
          onPassword2Change={importForm.setPassword2}
          backupWif={importForm.backupWif}
          onClearBackupWif={importForm.clearBackupWif}
          onGenerate={() => void importForm.handleGenerate()}
          onSubmit={() => void importForm.handleImport()}
        />
      )}
    />
  );
}

export default Newtab;
