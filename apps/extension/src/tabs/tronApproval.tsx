import '~/assets/style.css';

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { PendingTron, TvmAccountSummary } from '~/types';
import { RUNTIME_MSG_APPROVE_TRON, RUNTIME_MSG_REJECT_TRON } from '~lib/bridge/constants';
import { getPendingTron } from '~lib/bridge/tron/pendingTron';
import { extLogInfo } from '~lib/extensionLog';
import { formatPersonalSignPreview } from '~lib/vault/signing';
import { listTvmAccountSummaries } from '~lib/vault/tvmRecord';

/**
 * **TRON 审批弹窗**（P2-4）：连接 / 消息签名 / 交易签名共用，按 `pending.kind` 渲染。
 *
 * 由 `utils/bridge/tron/openTronApprovalPopup.ts` 打开；提交后走
 * `RUNTIME_MSG_APPROVE_TRON` / `RUNTIME_MSG_REJECT_TRON`，background 负责解密、签名、
 * 通知 DApp 并清理挂起态。本页只展示公开信息与收集口令，不读取或缓存私钥。
 */

function closeSelfWindow(): void {
  chrome.windows.getCurrent((w) => {
    if (w.id !== undefined) {
      void chrome.windows.remove(w.id);
    } else {
      window.close();
    }
  });
}

function formatSun(sun: string | undefined): string {
  if (!sun) {
    return '—';
  }
  try {
    const n = BigInt(sun);
    const whole = n / 1_000_000n;
    const frac = n % 1_000_000n;
    if (frac === 0n) {
      return `${whole.toString()} TRX`;
    }
    const fracStr = frac.toString().padStart(6, '0').replace(/0+$/, '');
    return `${whole.toString()}.${fracStr} TRX`;
  } catch {
    return `${sun} SUN`;
  }
}

function kindTitle(pending: PendingTron): string {
  switch (pending.kind) {
    case 'connect':
      return '连接请求（TRON）';
    case 'signMessage':
      return '消息签名（TRON）';
    case 'signTransaction':
      return '交易签名（TRON）';
    default:
      return 'TRON 请求';
  }
}

function shortAddress(address: string): string {
  if (address.length < 14) {
    return address;
  }
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

type PreviewRow = { label: string; value: string };

export default function TronApprovalPage() {
  const [pending, setPending] = useState<PendingTron | null>(null);
  const [accounts, setAccounts] = useState<TvmAccountSummary[]>([]);
  const [selectedAddress, setSelectedAddress] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void getPendingTron().then((p) => {
      setPending(p);
      if (p?.kind === 'connect') {
        setSelectedAddress((prev) => prev || p.addressBase58);
      }
    });
  }, []);

  useEffect(() => {
    refresh();
    void listTvmAccountSummaries().then(setAccounts);
    const poll = window.setInterval(refresh, 600);
    const onStorage = (_c: unknown, area: string) => {
      if (area === 'session') {
        refresh();
      }
    };
    chrome.storage.onChanged.addListener(onStorage);
    return () => {
      window.clearInterval(poll);
      chrome.storage.onChanged.removeListener(onStorage);
    };
  }, [refresh]);

  const messagePreview = useMemo(() => {
    if (pending?.kind !== 'signMessage') {
      return null;
    }
    return formatPersonalSignPreview(pending.messageHex);
  }, [pending]);

  const transactionRows = useMemo<PreviewRow[]>(() => {
    if (pending?.kind !== 'signTransaction') {
      return [];
    }
    const p = pending.preview;
    const rows: PreviewRow[] = [
      { label: '合约类型', value: p.contractType },
      { label: '发起地址', value: p.ownerAddressBase58 }
    ];
    if (p.toAddressBase58) {
      rows.push({ label: '接收地址', value: p.toAddressBase58 });
    }
    if (p.contractAddressBase58) {
      rows.push({ label: '合约地址', value: p.contractAddressBase58 });
    }
    if (p.amountSun) {
      const amountText =
        p.amountUnit === 'token'
          ? `${p.amountSun}${p.assetName ? `（${p.assetName}）` : '（代币最小单位）'}`
          : formatSun(p.amountSun);
      rows.push({ label: '金额', value: amountText });
    }
    if (p.callValueSun) {
      rows.push({ label: '附带 TRX', value: formatSun(p.callValueSun) });
    }
    if (p.feeLimitSun) {
      rows.push({ label: 'Fee Limit', value: formatSun(p.feeLimitSun) });
    }
    if (p.methodId) {
      rows.push({ label: '方法 ID', value: p.methodId });
    }
    if (p.dataBytes > 0) {
      rows.push({ label: '调用数据', value: `${p.dataBytes} bytes` });
    }
    if (p.resource) {
      rows.push({ label: '资源', value: p.resource });
    }
    if (p.expiration !== null) {
      rows.push({ label: '过期时间', value: new Date(p.expiration).toLocaleString() });
    }
    if (p.votes && p.votes.length > 0) {
      rows.push({
        label: '投票',
        value: p.votes.map((v) => `${shortAddress(v.address)} × ${v.count}`).join('；')
      });
    }
    return rows;
  }, [pending]);

  const approve = useCallback(() => {
    if (!pending) {
      return;
    }
    setFormError(null);
    setBusy(true);
    extLogInfo('tab_approve_tron', {
      requestId: pending.bridgeRequestId,
      origin: pending.origin,
      kind: pending.kind
    });
    const message =
      pending.kind === 'connect'
        ? { type: RUNTIME_MSG_APPROVE_TRON, selectedAddress }
        : { type: RUNTIME_MSG_APPROVE_TRON, password };
    chrome.runtime.sendMessage(message, (resp: unknown) => {
      setBusy(false);
      void chrome.runtime.lastError;
      if (resp && typeof resp === 'object' && 'ok' in resp && resp.ok === true) {
        closeSelfWindow();
        return;
      }
      if (resp && typeof resp === 'object' && 'ok' in resp && resp.ok === false && 'error' in resp) {
        const failure = resp as { error?: string };
        if (typeof failure.error === 'string') {
          setFormError(failure.error);
          return;
        }
      }
      setFormError('无法完成 TRON 请求。');
    });
  }, [password, pending, selectedAddress]);

  const reject = useCallback(() => {
    if (pending) {
      extLogInfo('tab_reject_tron', {
        requestId: pending.bridgeRequestId,
        origin: pending.origin,
        kind: pending.kind
      });
    }
    chrome.runtime.sendMessage({ type: RUNTIME_MSG_REJECT_TRON }, () => {
      void chrome.runtime.lastError;
      closeSelfWindow();
    });
  }, [pending]);

  const needsPassword = pending?.kind === 'signMessage' || pending?.kind === 'signTransaction';
  const approveDisabled =
    busy || (needsPassword && password.length === 0) || (pending?.kind === 'connect' && !selectedAddress);

  return (
    <div className='box-border min-h-screen w-full p-4 text-left text-sm text-neutral-900 bg-white'>
      <h1 className='mb-2 text-base font-semibold'>{pending ? kindTitle(pending) : 'TRON 请求'}</h1>
      {!pending ? (
        <p className='text-neutral-600'>没有待处理的 TRON 请求，可关闭本窗口。</p>
      ) : (
        <>
          <p className='mb-1 text-xs text-neutral-600'>来源</p>
          <p className='mb-3 break-all rounded border border-neutral-200 bg-neutral-50 p-2 font-mono text-xs'>
            {pending.origin}
          </p>

          {pending.kind === 'connect' ? (
            <>
              <p className='mb-1 text-xs text-neutral-600'>连接账户</p>
              {accounts.length === 0 ? (
                <p className='mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800'>
                  当前档案没有 TVM 账户，请先在扩展中导入或生成。
                </p>
              ) : (
                <div className='mb-3 space-y-1'>
                  {accounts.map((a) => (
                    <label
                      key={a.addressBase58}
                      className='flex cursor-pointer items-center gap-2 rounded border border-neutral-200 bg-neutral-50 px-2 py-1.5 text-xs'>
                      <input
                        type='radio'
                        name='tron-connect-account'
                        checked={selectedAddress === a.addressBase58}
                        onChange={() => setSelectedAddress(a.addressBase58)}
                      />
                      <span className='break-all font-mono'>{a.addressBase58}</span>
                      {a.label ? <span className='text-neutral-500'>{a.label}</span> : null}
                    </label>
                  ))}
                </div>
              )}
            </>
          ) : null}

          {pending.kind === 'signMessage' ? (
            <>
              <p className='mb-1 text-xs text-neutral-600'>签名地址</p>
              <p className='mb-3 break-all rounded border border-neutral-200 bg-neutral-50 p-2 font-mono text-xs'>
                {pending.addressBase58}
              </p>
              <p className='mb-1 text-xs text-neutral-600'>
                编码方式：{pending.messageMode === 'tip191' ? 'TIP-191（signMessageV2）' : '旧式（signMessage）'}
              </p>
              <p className='mb-1 text-xs font-medium text-neutral-800'>消息内容</p>
              <div className='mb-3 max-h-40 overflow-y-auto rounded border border-neutral-200 bg-neutral-50 p-2 text-xs'>
                {messagePreview?.kind === 'utf8' ? (
                  <pre className='whitespace-pre-wrap break-words font-sans'>{messagePreview.text}</pre>
                ) : (
                  <code className='break-all font-mono text-[11px]'>{messagePreview?.short ?? pending.messageHex}</code>
                )}
              </div>
            </>
          ) : null}

          {pending.kind === 'signTransaction' ? (
            <>
              <p className='mb-1 text-xs text-neutral-600'>签名地址</p>
              <p className='mb-3 break-all rounded border border-neutral-200 bg-neutral-50 p-2 font-mono text-xs'>
                {pending.addressBase58}
              </p>
              <p className='mb-1 text-xs font-medium text-neutral-800'>交易内容</p>
              <dl className='mb-3 space-y-1 rounded border border-neutral-200 bg-neutral-50 p-2 text-xs'>
                {transactionRows.map((row) => (
                  <div key={row.label} className='flex gap-2'>
                    <dt className='w-20 shrink-0 text-neutral-500'>{row.label}</dt>
                    <dd className='break-all font-mono'>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <p className='mb-3 rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-800'>
                仅签名，不会自动广播；请确认地址、金额与合约后再生效。
              </p>
            </>
          ) : null}

          {needsPassword ? (
            <>
              <p className='mb-1 text-xs font-medium text-neutral-800'>账户加密口令</p>
              <input
                type='password'
                autoComplete='current-password'
                className='mb-3 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm'
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder='导入账户时设置的口令'
              />
            </>
          ) : null}

          {formError ? <p className='mb-2 text-xs text-red-700'>{formError}</p> : null}
          <div className='flex flex-wrap gap-2'>
            <button
              type='button'
              disabled={approveDisabled}
              className='cursor-pointer rounded-md bg-emerald-600 px-3 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50'
              onClick={approve}>
              {busy ? '处理中…' : pending.kind === 'connect' ? '允许连接' : '确认签名'}
            </button>
            <button
              type='button'
              disabled={busy}
              className='cursor-pointer rounded-md bg-neutral-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50'
              onClick={reject}>
              拒绝
            </button>
          </div>
        </>
      )}
    </div>
  );
}
