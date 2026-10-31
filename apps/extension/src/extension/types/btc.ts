/**
 * **BTC（Bitcoin）本地签名类型**（P2-5 Stage 1）。
 *
 * 仅覆盖 `web3_wallet_btc_accounts_bundle_v1` 账户摘要与 PSBT 预览 / 签名结果；
 * 不含私钥、WIF 或任何解密材料。账户存储形状见 `./vault`。
 */

/** Stage 1 仅支持主网 P2WPKH（`bc1q...`）。 */
export type BtcAccountScriptKind = 'p2wpkh';

/** 当前仅主网；测试网待后续。 */
export type BtcAccountNetwork = 'mainnet';

export type BtcAccountSummary = {
  id: string;
  label: string;
  walletKind: 'privateKey';
  address: string;
  scriptKind: BtcAccountScriptKind;
  network: BtcAccountNetwork;
};

export type BtcPsbtInputPreview = {
  /** 前一笔交易哈希（大端展示，与区块浏览器一致） */
  txid: string;
  vout: number;
  valueSats: string;
  address: string | null;
};

export type BtcPsbtOutputPreview = {
  address: string | null;
  valueSats: string;
  /** 收款地址是否属于当前账户 */
  isOwn: boolean;
};

export type BtcPsbtPreview = {
  inputs: BtcPsbtInputPreview[];
  outputs: BtcPsbtOutputPreview[];
  inputCount: number;
  outputCount: number;
  feeSats: string;
  /** 手续费占输入总额的比例（万分比）；输入为 0 时缺失 */
  feeRatioBps: number | null;
  /** 费率偏高时提示用户复核（不阻断签名） */
  highFee: boolean;
};

/** 背景签名结果：成功返回已 finalize 的 PSBT 与可直接广播的 raw tx。 */
export type BtcPsbtSignResult =
  | {
      ok: true;
      signedPsbtBase64: string;
      txHex: string;
      txid: string;
      feeSats: string;
      inputCount: number;
      outputCount: number;
    }
  | { ok: false; error: string };
