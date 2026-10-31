import type { BtcPsbtSignResult } from '~/types';
import { extLogInfo, extLogWarn } from '~lib/extensionLog';
import { signBtcPsbtWithPassword } from '~lib/vault/btcSigning';

/**
 * **BTC PSBT 签名入口**（P2-5 Stage 1，仅 background）。
 *
 * 上游：`background/serviceWorker.ts` 收到 `RUNTIME_MSG_BTC_SIGN_PSBT`（来源为扩展页 `tabs/btcAccounts`）。
 * 流程：参数形状校验 → `vault/btcSigning` 解密账户 → `web3/btc/btcPsbt` 再次校验并签名。
 * 本模块不广播交易；签名结果返回扩展页，由用户自行复制到节点或区块浏览器广播。
 *
 * 日志只记录结果与计数，不含地址、PSBT、口令或私钥。
 */
export async function signBtcPsbtFromExtensionPage(message: {
  address?: unknown;
  psbtBase64?: unknown;
  password?: unknown;
}): Promise<BtcPsbtSignResult> {
  const address = typeof message.address === 'string' ? message.address.trim() : '';
  const psbtBase64 = typeof message.psbtBase64 === 'string' ? message.psbtBase64 : '';
  const password = typeof message.password === 'string' ? message.password : '';
  if (!address || !psbtBase64 || !password) {
    extLogWarn('sign_btc_psbt', { result: 'invalid_params' });
    return { ok: false, error: 'invalid_params' };
  }

  const result = await signBtcPsbtWithPassword(address, psbtBase64, password);
  if (result.ok === false) {
    extLogWarn('sign_btc_psbt', { result: 'failed', error: result.error });
    return result;
  }
  extLogInfo('sign_btc_psbt', {
    result: 'ok',
    inputCount: result.inputCount,
    outputCount: result.outputCount
  });
  return result;
}
