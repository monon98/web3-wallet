import type { WalletViewGlobalSettingsProps } from '~/types';

import { FormModuleFrame } from '../layout/formModuleFrame';
import { ConnectedSitesSection } from '../sections/connectedSitesSection';
import { CustomEvmChainsSection } from '../sections/customEvmChainsSection';
import { DefaultChainAccountsSection } from '../sections/defaultChainAccountsSection';
import { EvmTxSubmitModeSection } from '../sections/evmTxSubmitModeSection';
import { InterfaceModeSection } from '../sections/interfaceModeSection';
import { SiteAuthPolicySection } from '../sections/siteAuthPolicySection';
import { UnlockSessionSection } from '../sections/unlockSessionSection';
import { WalletProfilesSection } from '../sections/walletProfilesSection';

/**
 * **子页**：DApp 全局偏好一页聚合——钱包档案、默认 EVM/TVM 账户、工具栏打开方式、网络与自定义 RPC、
 * 账户解锁与自动锁定、交易提交方式、已连接网站、站点授权策略（与 `~lib/walletUi/globalSettings` 概念对齐）。
 */
export function WalletViewGlobalSettings({
  profiles,
  activeProfileId,
  onSwitch,
  onCreate,
  onRename,
  onDelete,
  evmDefaultAccount,
  tvmDefaultAccount,
  evmTxSubmitMode,
  onEvmTxSubmitModeChange,
  sessions,
  onRevokeOrigin,
  onRevokeAll,
  tronSessions,
  onRevokeTronOrigin,
  onRevokeAllTron,
  authPolicy,
  onPolicyChange,
  authTimedMinutes,
  onTimedMinutesChange,
  onSave
}: WalletViewGlobalSettingsProps) {
  return (
    <div className='flex flex-col gap-6'>
      <FormModuleFrame resetSectionMargin>
        <WalletProfilesSection
          profiles={profiles}
          activeProfileId={activeProfileId}
          onSwitch={onSwitch}
          onCreate={onCreate}
          onRename={onRename}
          onDelete={onDelete}
        />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <DefaultChainAccountsSection evmDefaultAccount={evmDefaultAccount} tvmDefaultAccount={tvmDefaultAccount} />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <InterfaceModeSection />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <CustomEvmChainsSection />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <UnlockSessionSection />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <EvmTxSubmitModeSection
          variant='panel'
          evmTxSubmitMode={evmTxSubmitMode}
          onEvmTxSubmitModeChange={onEvmTxSubmitModeChange}
        />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <ConnectedSitesSection
          variant='panel'
          sessions={sessions}
          onRevokeOrigin={onRevokeOrigin}
          onRevokeAll={onRevokeAll}
          tronSessions={tronSessions}
          onRevokeTronOrigin={onRevokeTronOrigin}
          onRevokeAllTron={onRevokeAllTron}
        />
      </FormModuleFrame>
      <FormModuleFrame resetSectionMargin>
        <SiteAuthPolicySection
          variant='panel'
          authPolicy={authPolicy}
          onPolicyChange={onPolicyChange}
          authTimedMinutes={authTimedMinutes}
          onTimedMinutesChange={onTimedMinutesChange}
          onSave={onSave}
        />
      </FormModuleFrame>
    </div>
  );
}
