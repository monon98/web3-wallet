import { FieldHint, FieldLabel, PanelSection, SelectField, TextArea, TextInput, UiAlert, UiButton } from '@plugin/ui';
import { useState } from 'react';

import type { BtcAccountSummary, BtcPsbtPreview, BtcPsbtSignResult } from '~/types';

export type BtcPsbtSignerSectionProps = {
  variant?: 'panel' | 'plain';
  accounts: BtcAccountSummary[];
  selectedAddress: string;
  onSelectAddress: (address: string) => void;
  psbtInput: string;
  onPsbtInputChange: (v: string) => void;
  password: string;
  onPasswordChange: (v: string) => void;
  preview: BtcPsbtPreview | null;
  result: Extract<BtcPsbtSignResult, { ok: true }> | null;
  errorText: string;
  busy: boolean;
  onPreview: () => void;
  onSign: () => void;
};

function formatBtcFromSats(sats: string): string {
  let value: bigint;
  try {
    value = BigInt(sats);
  } catch {
    return sats;
  }
  const whole = value / 100_000_000n;
  const frac = (value % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

function formatFeeRatio(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps)) {
    return '—';
  }
  return `${(bps / 100).toFixed(2)}%`;
}

function shortAddress(address: string, head: number = 12, tail: number = 8): string {
  if (address.length <= head + tail + 2) {
    return address;
  }
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

function BtcPsbtPreviewBlock({ preview }: { preview: BtcPsbtPreview }) {
  return (
    <div className='mt-3 space-y-2 text-[11px]'>
      <div className='rounded border border-[var(--ui-border)] bg-[var(--ui-surface-1)] p-2.5'>
        <p className='font-medium text-[var(--ui-fg)]'>
          输入（{preview.inputCount}）· 合计{' '}
          {formatBtcFromSats(preview.inputs.reduce((s, i) => s + BigInt(i.valueSats), 0n).toString())} BTC
        </p>
        <ul className='mt-1 space-y-1'>
          {preview.inputs.map((input, idx) => (
            <li key={`${input.txid}:${input.vout}:${idx}`} className='break-all text-[var(--ui-muted-fg)]'>
              <span className='text-[var(--ui-fg)]'>{formatBtcFromSats(input.valueSats)} BTC</span>
              <span className='ml-2'>
                {input.txid}:{input.vout}
              </span>
              {input.address ? <div className='text-[10px]'>{input.address}</div> : null}
            </li>
          ))}
        </ul>
      </div>
      <div className='rounded border border-[var(--ui-border)] bg-[var(--ui-surface-1)] p-2.5'>
        <p className='font-medium text-[var(--ui-fg)]'>
          输出（{preview.outputCount}）· 合计{' '}
          {formatBtcFromSats(preview.outputs.reduce((s, o) => s + BigInt(o.valueSats), 0n).toString())} BTC
        </p>
        <ul className='mt-1 space-y-1'>
          {preview.outputs.map((output, idx) => (
            <li key={`${output.address ?? 'script'}:${idx}`} className='break-all text-[var(--ui-muted-fg)]'>
              <span className='text-[var(--ui-fg)]'>{formatBtcFromSats(output.valueSats)} BTC</span>
              <div className='text-[10px]'>
                {output.address ?? '（未知脚本，请谨慎核对）'}
                {output.isOwn ? ' · 当前账户' : ''}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-[var(--ui-border)] bg-[var(--ui-surface-1)] p-2.5'>
        <span>
          手续费：<span className='text-[var(--ui-fg)]'>{formatBtcFromSats(preview.feeSats)} BTC</span>
        </span>
        <span className='text-[var(--ui-muted-fg)]'>占输入 {formatFeeRatio(preview.feeRatioBps)}</span>
      </div>
      {preview.highFee ? (
        <UiAlert variant='error'>
          手续费偏高（超过输入 10% 或 0.01 BTC）。请再次核对输出地址与金额，确认无误后再签名。
        </UiAlert>
      ) : null}
    </div>
  );
}

function BtcPsbtResultBlock({ result }: { result: Extract<BtcPsbtSignResult, { ok: true }> }) {
  const [copied, setCopied] = useState<'tx' | 'psbt' | null>(null);

  const copy = async (kind: 'tx' | 'psbt') => {
    try {
      await navigator.clipboard.writeText(kind === 'tx' ? result.txHex : result.signedPsbtBase64);
      setCopied(kind);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className='mt-3 space-y-2 text-[11px]'>
      <UiAlert variant='success'>已签名并 finalize，但未广播。请核对 txid 后自行通过可信节点或区块浏览器广播。</UiAlert>
      <div className='rounded border border-[var(--ui-border)] bg-[var(--ui-surface-1)] p-2.5'>
        <p className='text-[var(--ui-muted-fg)]'>txid</p>
        <code className='block break-all text-[var(--ui-fg)]'>{result.txid}</code>
        <p className='mt-1 text-[var(--ui-muted-fg)]'>
          手续费 {formatBtcFromSats(result.feeSats)} BTC · {result.inputCount} 输入 / {result.outputCount} 输出
        </p>
      </div>
      <div>
        <div className='mb-1 flex flex-wrap items-center justify-between gap-2'>
          <span className='text-[var(--ui-muted-fg)]'>已签名 PSBT（base64）</span>
          <UiButton variant='outline' size='xs' onClick={() => void copy('psbt')}>
            {copied === 'psbt' ? '已复制' : '复制'}
          </UiButton>
        </div>
        <TextArea readOnly rows={3} value={result.signedPsbtBase64} className='font-mono text-[10px]' />
      </div>
      <div>
        <div className='mb-1 flex flex-wrap items-center justify-between gap-2'>
          <span className='text-[var(--ui-muted-fg)]'>raw transaction（hex）</span>
          <UiButton variant='outline' size='xs' onClick={() => void copy('tx')}>
            {copied === 'tx' ? '已复制' : '复制'}
          </UiButton>
        </div>
        <TextArea readOnly rows={4} value={result.txHex} className='font-mono text-[10px]' />
      </div>
    </div>
  );
}

/**
 * **BTC PSBT 签名工具**（P2-5 Stage 1）：本地解析预览 → 口令签名 → 展示已签名 PSBT / raw tx。
 *
 * 明文私钥只在 background 单次签名调用内存在；本组件不接触密钥材料，且**不广播**交易。
 */
export function BtcPsbtSignerSection({
  variant = 'panel',
  accounts,
  selectedAddress,
  onSelectAddress,
  psbtInput,
  onPsbtInputChange,
  password,
  onPasswordChange,
  preview,
  result,
  errorText,
  busy,
  onPreview,
  onSign
}: BtcPsbtSignerSectionProps) {
  const body = (
    <div className='space-y-2 text-[11px]'>
      {accounts.length === 0 ? (
        <UiAlert variant='neutral'>请先在「添加 BTC 账户」导入或生成账户，再使用 PSBT 签名。</UiAlert>
      ) : (
        <>
          <FieldLabel htmlFor='btc-sign-account'>签名账户</FieldLabel>
          <SelectField id='btc-sign-account' value={selectedAddress} onChange={(e) => onSelectAddress(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.address}>
                {a.label} · {shortAddress(a.address)}
              </option>
            ))}
          </SelectField>

          <FieldLabel htmlFor='btc-psbt'>未签名 PSBT（base64）</FieldLabel>
          <TextArea
            id='btc-psbt'
            rows={4}
            placeholder='cHNidP8…'
            value={psbtInput}
            onChange={(e) => onPsbtInputChange(e.target.value)}
            spellCheck={false}
            autoComplete='off'
            className='font-mono text-[10px]'
          />
          <FieldHint>
            Stage 1 仅支持主网 P2WPKH、全部输入均属于所选账户、每个输入带 witnessUtxo、SIGHASH_ALL。
          </FieldHint>

          <div className='flex flex-col gap-2 pt-1 sm:flex-row'>
            <UiButton variant='outline' size='sm' className='sm:flex-1' onClick={() => void onPreview()}>
              解析并预览
            </UiButton>
            <UiButton variant='primary' size='sm' className='sm:flex-1' disabled={busy} onClick={() => void onSign()}>
              {busy ? '签名中…' : '签名（需口令）'}
            </UiButton>
          </div>

          <FieldLabel htmlFor='btc-sign-pw'>vault 口令</FieldLabel>
          <TextInput
            id='btc-sign-pw'
            type='password'
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            autoComplete='current-password'
          />
          <FieldHint>每次签名都需要口令；不会缓存解锁状态。口令仅在本次请求内传给 background。</FieldHint>

          {errorText ? <UiAlert variant='error'>{errorText}</UiAlert> : null}
          {preview ? <BtcPsbtPreviewBlock preview={preview} /> : null}
          {result ? <BtcPsbtResultBlock result={result} /> : null}
        </>
      )}
    </div>
  );

  if (variant === 'plain') {
    return <div className='border-t border-[var(--ui-border)] pt-4'>{body}</div>;
  }

  return (
    <PanelSection
      title='BTC PSBT 签名（本地）'
      description='粘贴未签名 PSBT，先预览输入 / 输出 / 手续费，再用 vault 口令在本地签名；本页不会广播交易。'
      tone='default'>
      {body}
    </PanelSection>
  );
}
