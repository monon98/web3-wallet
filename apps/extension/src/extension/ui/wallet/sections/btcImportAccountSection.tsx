import { FieldHint, FieldLabel, TextArea, TextInput, UiAlert, UiButton, UiTipBubble } from '@plugin/ui';
import type { ReactNode } from 'react';

import { FormModuleFrame } from '../layout/formModuleFrame';

export type BtcImportAccountSectionProps = {
  variant?: 'panel' | 'plain';
  accountLabel: string;
  onAccountLabelChange: (v: string) => void;
  privateKeyInput: string;
  onPrivateKeyChange: (v: string) => void;
  password: string;
  onPasswordChange: (v: string) => void;
  password2: string;
  onPassword2Change: (v: string) => void;
  /** 生成账户后的一次性 WIF 备份；离开或确认后清空 */
  backupWif: string | null;
  onClearBackupWif: () => void;
  onGenerate: () => void;
  onSubmit: () => void;
};

const PRIVATE_KEY_HINT =
  '支持主网压缩 WIF（以 5 / K / L 开头）或 64 位十六进制私钥；仅加密保存到本机 chrome.storage.local，不上传。';
const GENERATE_HINT = '生成账户会在内存中短暂出现明文 WIF；确认备份后本页不再展示，仅存加密密文。';

function BtcImportModuleHeading({ children }: { children: ReactNode }) {
  return <h3 className='mb-3 text-sm font-semibold tracking-tight text-[var(--ui-fg)]'>{children}</h3>;
}

/** BTC：WIF / 私钥导入 + 本地加密保存；支持在当前页生成主网 P2WPKH 账户并一次性展示 WIF。 */
export function BtcImportAccountSection({
  variant = 'panel',
  accountLabel,
  onAccountLabelChange,
  privateKeyInput,
  onPrivateKeyChange,
  password,
  onPasswordChange,
  password2,
  onPassword2Change,
  backupWif,
  onClearBackupWif,
  onGenerate,
  onSubmit
}: BtcImportAccountSectionProps) {
  const titleWithTip = (
    <span className='inline-flex items-center gap-1'>
      <span>{variant === 'plain' ? '导入 BTC 账户' : '添加 BTC 账户'}</span>
      <UiTipBubble content={GENERATE_HINT} placement='bottom' ariaLabel='生成账户说明' />
    </span>
  );

  const modularForm = (
    <div className='flex flex-col gap-6'>
      {backupWif ? (
        <UiAlert variant='info'>
          <p className='font-medium'>请立即抄写并离线保存 WIF（仅本次展示）</p>
          <code className='mt-2 block break-all rounded border border-[var(--ui-border)] bg-[var(--ui-surface-1)] p-2 text-[11px]'>
            {backupWif}
          </code>
          <p className='mt-2 text-[11px] text-[var(--ui-muted-fg)]'>
            任何获得该 WIF 的人都能控制此地址资产；不要截图、不要发送到聊天工具或云端。
          </p>
          <UiButton variant='outline' size='sm' className='mt-2' onClick={onClearBackupWif}>
            我已备份，隐藏 WIF
          </UiButton>
        </UiAlert>
      ) : null}

      <FormModuleFrame>
        <BtcImportModuleHeading>账户名称</BtcImportModuleHeading>
        <FieldLabel htmlFor='btc-acc-label'>新账户显示名（可选）</FieldLabel>
        <TextInput
          id='btc-acc-label'
          type='text'
          placeholder='默认：Bitcoin 账户 1、Bitcoin 账户 2…'
          value={accountLabel}
          onChange={(e) => onAccountLabelChange(e.target.value)}
          autoComplete='off'
        />
      </FormModuleFrame>

      <FormModuleFrame>
        <BtcImportModuleHeading>私钥材料</BtcImportModuleHeading>
        <FieldLabel htmlFor='btc-pk'>WIF 或 64 位十六进制私钥</FieldLabel>
        <TextArea
          id='btc-pk'
          rows={2}
          placeholder='L… / K… / 5… 或 64 位 hex'
          value={privateKeyInput}
          onChange={(e) => onPrivateKeyChange(e.target.value)}
          autoComplete='off'
          spellCheck={false}
          className='mb-1'
        />
        <FieldHint>{PRIVATE_KEY_HINT}</FieldHint>
      </FormModuleFrame>

      <FormModuleFrame>
        <BtcImportModuleHeading>加密口令与操作</BtcImportModuleHeading>
        <FieldLabel htmlFor='btc-pw1'>加密密码</FieldLabel>
        <TextInput
          id='btc-pw1'
          type='password'
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          autoComplete='new-password'
          className='mb-2'
        />
        <FieldLabel htmlFor='btc-pw2'>确认密码</FieldLabel>
        <TextInput
          id='btc-pw2'
          type='password'
          value={password2}
          onChange={(e) => onPassword2Change(e.target.value)}
          autoComplete='new-password'
          className='mb-0'
        />
        <div className='mt-4 flex flex-col gap-2 border-t border-[var(--ui-border)] pt-4 sm:flex-row sm:flex-wrap'>
          <UiButton
            variant='primary'
            size='lg'
            className='w-full sm:min-w-[10rem] sm:flex-1'
            onClick={() => void onSubmit()}>
            导入并保存
          </UiButton>
          <UiButton
            variant='outline'
            size='lg'
            className='w-full sm:min-w-[10rem] sm:flex-1'
            onClick={() => void onGenerate()}>
            生成并保存
          </UiButton>
        </div>
      </FormModuleFrame>
    </div>
  );

  if (variant === 'plain') {
    return (
      <div className='flex flex-col gap-4 border-t border-[var(--ui-border)] pt-4'>
        <h3 className='flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[var(--ui-fg)]'>
          {titleWithTip}
        </h3>
        {modularForm}
      </div>
    );
  }

  return modularForm;
}
