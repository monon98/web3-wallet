import { useCallback, useEffect, useState } from 'react';

import type { BtcAccountSummary, BtcPsbtPreview, BtcPsbtSignResult } from '~/types';
import { RUNTIME_MSG_BTC_SIGN_PSBT } from '~lib/bridge/constants';
import { extLogDebug } from '~lib/extensionLog';
import { inspectBtcPsbt } from '~web3/btc/btcPsbt';

import type { PanelStatus } from './usePanelStatus';

type ShowStatus = (kind: PanelStatus['kind'], text: string) => void;

const BTC_PSBT_ERROR_TEXT: Record<string, string> = {
  psbt_empty: 'PSBT 为空',
  psbt_parse_failed: 'PSBT 格式无法解析，请确认粘贴的是 base64 PSBT',
  psbt_invalid_own_address: '当前 BTC 账户地址无效',
  psbt_no_inputs: 'PSBT 缺少输入',
  psbt_no_outputs: 'PSBT 缺少输出',
  psbt_too_large: 'PSBT 输入或输出数量超过 100，暂不支持',
  psbt_unsupported_script: '仅支持主网 P2WPKH（bc1q…）输入，且不支持 redeem / witness script',
  psbt_already_signed: 'PSBT 已包含签名，请使用未签名的原始 PSBT',
  psbt_unsupported_sighash: '仅支持 SIGHASH_ALL',
  psbt_missing_witness_utxo: '每个输入都必须携带 witnessUtxo（Stage 1 不下载前序交易）',
  psbt_input_not_owned: 'PSBT 含不属于当前账户的输入',
  psbt_invalid_input_value: '输入金额无效',
  psbt_invalid_output_value: '输出金额无效',
  psbt_invalid_fee: '手续费必须大于 0，请检查输出金额',
  psbt_key_address_mismatch: '解密私钥与账户地址不匹配',
  psbt_sign_failed: '签名失败，请检查 PSBT 后重试',
  invalid_btc_private_key: '账户私钥无效',
  unlock_failed: '口令错误或账户不存在',
  invalid_params: '请填写账户、PSBT 与口令',
  no_response: '后台未响应，请重试'
};

function btcPsbtErrorText(code: string): string {
  return BTC_PSBT_ERROR_TEXT[code] ?? `操作失败（${code}）`;
}

/**
 * **BTC PSBT 预览与签名**（P2-5 Stage 1）。
 *
 * 预览在扩展页本地解析（不接触私钥）；签名通过 `RUNTIME_MSG_BTC_SIGN_PSBT` 交给 background 解密并签名。
 * 每次签名都要求 vault 口令，不做解锁缓存；签名后返回 raw tx，但**不广播**。
 */
export function useBtcPsbtSigner(accounts: BtcAccountSummary[], showStatus: ShowStatus) {
  const [selectedAddress, setSelectedAddress] = useState('');
  const [psbtInput, setPsbtInput] = useState('');
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState<BtcPsbtPreview | null>(null);
  const [result, setResult] = useState<Extract<BtcPsbtSignResult, { ok: true }> | null>(null);
  const [errorText, setErrorText] = useState('');
  const [busy, setBusy] = useState(false);

  // 账户列表变化时保持选中项有效；无账户时清空，避免向不存在地址发起签名。
  useEffect(() => {
    setSelectedAddress((current) => {
      if (accounts.some((a) => a.address === current)) {
        return current;
      }
      return accounts[0]?.address ?? '';
    });
  }, [accounts]);

  // PSBT 或账户变化后旧预览 / 旧签名结果立即失效，防止“预览 A、签名 B”。
  useEffect(() => {
    setPreview(null);
    setResult(null);
    setErrorText('');
  }, [psbtInput, selectedAddress]);

  const handlePreview = useCallback(() => {
    setResult(null);
    setErrorText('');
    if (!selectedAddress) {
      showStatus('err', '请先导入并选择一个 BTC 账户');
      return;
    }
    try {
      const next = inspectBtcPsbt(psbtInput, selectedAddress);
      setPreview(next);
      showStatus('ok', 'PSBT 解析完成，请核对输入、输出与手续费');
      extLogDebug('panel_action', {
        action: 'btc_psbt_preview_ok',
        inputCount: next.inputCount,
        outputCount: next.outputCount
      });
    } catch (error) {
      setPreview(null);
      const code = error instanceof Error ? error.message : 'psbt_parse_failed';
      const text = btcPsbtErrorText(code);
      setErrorText(text);
      showStatus('err', text);
    }
  }, [psbtInput, selectedAddress, showStatus]);

  const handleSign = useCallback(async () => {
    setErrorText('');
    setResult(null);
    if (!selectedAddress) {
      showStatus('err', '请先导入并选择一个 BTC 账户');
      return;
    }
    if (!psbtInput.trim()) {
      showStatus('err', '请粘贴 PSBT');
      return;
    }
    if (!password) {
      showStatus('err', '请输入 vault 口令');
      return;
    }
    setBusy(true);
    try {
      const response = (await chrome.runtime.sendMessage({
        type: RUNTIME_MSG_BTC_SIGN_PSBT,
        address: selectedAddress,
        psbtBase64: psbtInput,
        password
      })) as BtcPsbtSignResult | undefined;
      if (!response) {
        throw new Error('no_response');
      }
      if (response.ok === false) {
        const text = btcPsbtErrorText(response.error);
        setErrorText(text);
        showStatus('err', text);
        return;
      }
      setResult(response);
      setPassword('');
      showStatus('ok', '签名完成：raw tx 未广播，请自行核对后广播');
      extLogDebug('panel_action', {
        action: 'btc_psbt_sign_ok',
        inputCount: response.inputCount,
        outputCount: response.outputCount
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'no_response';
      const text = btcPsbtErrorText(code);
      setErrorText(text);
      showStatus('err', text);
    } finally {
      setBusy(false);
    }
  }, [password, psbtInput, selectedAddress, showStatus]);

  return {
    selectedAddress,
    setSelectedAddress,
    psbtInput,
    setPsbtInput,
    password,
    setPassword,
    preview,
    result,
    errorText,
    busy,
    handlePreview,
    handleSign
  };
}
