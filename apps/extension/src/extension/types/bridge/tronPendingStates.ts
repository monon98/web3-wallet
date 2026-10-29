/**
 * **TRON(TVM) DApp 桥挂起态**（`chrome.storage.session`，键 `web3_wallet_pending_tron_v1`）。
 * 一次只允许一个挂起审批，通过 `kind` 区分连接 / 消息签名 / 交易签名。
 * 实现见 `utils/bridge/tron/pendingTron.ts`。
 */

/** 连接请求来源：现代 `eth_requestAccounts` 返回地址数组；TronLink 旧式 `tron_requestAccounts` 返回 `{ code }` */
export type TronConnectMethod = 'eth_requestAccounts' | 'tron_requestAccounts';

/**
 * 消息签名编码：
 * - `tip191`：TIP-191（`\x19TRON Signed Message:\n` + 字节长度），等价 `tronWeb.trx.signMessageV2`
 * - `legacyHex`：`\x19TRON Signed Message:\n32` + 消息字节，等价 `tronWeb.trx.signMessage(hex)`
 */
export type TronMessageSignMode = 'tip191' | 'legacyHex';

/** 交易签名审批展示所需的最小字段（不包含原始字节） */
export type TronTransactionPreview = {
  contractType: string;
  ownerAddressBase58: string;
  toAddressBase58?: string;
  contractAddressBase58?: string;
  /** TransferContract / TransferAssetContract 等金额；TRX 时为 SUN，代币时为最小单位 */
  amountSun?: string;
  /** `amountSun` 的单位：`trx`（SUN）或 `token`（代币最小单位，无法在此推断精度） */
  amountUnit?: 'trx' | 'token';
  /** TransferAssetContract 的资产名（若 DApp 提供） */
  assetName?: string;
  /** TriggerSmartContract 附带 TRX（SUN） */
  callValueSun?: string;
  feeLimitSun?: string;
  /** 合约调用前 4 字节方法 ID（hex，含 `0x`） */
  methodId?: string;
  /** 合约调用 data 字节数 */
  dataBytes: number;
  expiration: number | null;
  resource?: string;
  votes?: ReadonlyArray<{ address: string; count: string }>;
};

type PendingTronBase = {
  bridgeRequestId: string;
  origin: string;
  tabId: number;
  windowId: number;
  ts: number;
  /** 独立审批 popup 的 chrome.windows id */
  approvalWindowId?: number;
  addressBase58: string;
  addressHex: string;
};

export type PendingTronConnect = PendingTronBase & {
  kind: 'connect';
  connectMethod: TronConnectMethod;
};

export type PendingTronSignMessage = PendingTronBase & {
  kind: 'signMessage';
  messageMode: TronMessageSignMode;
  /** 待签名字节（hex，含 `0x`）；仅存于 `chrome.storage.session`，审批弹窗只渲染预览 */
  messageHex: `0x${string}`;
};

export type PendingTronSignTransaction = PendingTronBase & {
  kind: 'signTransaction';
  /** 已通过 `validateTronTransactionForSigning` 校验的交易对象 */
  transaction: Record<string, unknown>;
  preview: TronTransactionPreview;
};

export type PendingTron = PendingTronConnect | PendingTronSignMessage | PendingTronSignTransaction;

export type TronApprovalKind = PendingTron['kind'];

/** 审批弹窗 → background 的批准参数（按 `kind` 取用） */
export type TronApprovalInput = {
  /** 签名类：vault 口令；为空表示未填写 */
  password?: string;
  /** 连接类：用户在弹窗中选择的 Base58 地址 */
  selectedAddress?: string;
};
