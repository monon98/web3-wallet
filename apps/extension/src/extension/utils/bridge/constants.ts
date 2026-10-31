/**
 * 桥接与弹窗相关的 **字符串常量**（channel、`postMessage` source、`runtime` 消息 `type`）。
 *
 * **须同步修改的消费者**：`background.ts` / `extension/background/serviceWorker.ts`（`runtime.onMessage`）、`contents/allUrls.ts`、`contents/inpageEvm.ts`、
 * `contents/inpageTron.ts`、`tabs/siteConnect.tsx`、`tabs/signPersonal.tsx`、`tabs/signTypedData.tsx`、`tabs/signSendTransaction.tsx`、
 * `tabs/tronApproval.tsx`、侧栏 `~/hooks/useWalletPanel.ts`。字符串值漂移会导致消息对不上、挂起无法解析。
 *
 * 本文件不含运行时逻辑；开发态日志见 `~lib/extensionLog` 与各 bridge / `resolvePending*` 模块。
 */

/** 隔离脚本 ↔ runtime 的 chrome.runtime.sendMessage channel */
export const WEB3_WALLET_BRIDGE_RUNTIME_CHANNEL = 'web3-wallet-bridge' as const;

/** window.postMessage 信封 source（inpage 实现时需与此一致） */
export const WEB3_WALLET_POSTMESSAGE_INPAGE_SOURCE = 'web3-wallet-inpage-v0' as const;
export const WEB3_WALLET_POSTMESSAGE_CONTENT_SOURCE = 'web3-wallet-content-v0' as const;

/** background → 隔离脚本：挂起请求已有结果；`type` 同 `DeferredBridgeRuntimeMessage`（`allUrls.ts` 监听） */
export const RUNTIME_MSG_DEFERRED_BRIDGE_RESULT = 'web3-wallet-deferred-bridge-result' as const;

/** 侧栏 / 弹窗 → background：批准或拒绝待处理的站点连接 */
export const RUNTIME_MSG_APPROVE_SITE_CONNECT = 'web3-wallet-approve-site-connect' as const;
export const RUNTIME_MSG_REJECT_SITE_CONNECT = 'web3-wallet-reject-site-connect' as const;

/** 签名弹窗 → background：`personal_sign` 口令确认或拒绝 */
export const RUNTIME_MSG_APPROVE_PERSONAL_SIGN = 'web3-wallet-approve-personal-sign' as const;
export const RUNTIME_MSG_REJECT_PERSONAL_SIGN = 'web3-wallet-reject-personal-sign' as const;

/** 签名弹窗 → background：EIP-712 `eth_signTypedData*` 口令确认或拒绝 */
export const RUNTIME_MSG_APPROVE_TYPED_DATA_SIGN = 'web3-wallet-approve-typed-data-sign' as const;
export const RUNTIME_MSG_REJECT_TYPED_DATA_SIGN = 'web3-wallet-reject-typed-data-sign' as const;

/** 发送交易弹窗 → background：`eth_sendTransaction` 口令确认或拒绝 */
export const RUNTIME_MSG_APPROVE_SEND_TRANSACTION = 'web3-wallet-approve-send-transaction' as const;
export const RUNTIME_MSG_REJECT_SEND_TRANSACTION = 'web3-wallet-reject-send-transaction' as const;

/** TRON 审批弹窗 → background：连接 / 消息签名 / 交易签名共用（按 pending.kind 分发，P2-4） */
export const RUNTIME_MSG_APPROVE_TRON = 'web3-wallet-approve-tron' as const;
export const RUNTIME_MSG_REJECT_TRON = 'web3-wallet-reject-tron' as const;

/** BTC PSBT 签名（P2-5）：扩展页 → background，口令解密后签名并返回已 finalize 的 PSBT */
export const RUNTIME_MSG_BTC_SIGN_PSBT = 'web3-wallet-btc-sign-psbt' as const;

/** 审批弹窗 / 侧栏 ↔ background：读取账户解锁状态、手动锁定全部（P2-2） */
export const RUNTIME_MSG_GET_UNLOCK_STATUS = 'web3-wallet-get-unlock-status' as const;
export const RUNTIME_MSG_LOCK_UNLOCKED_ACCOUNTS = 'web3-wallet-lock-unlocked-accounts' as const;

/** 侧栏 → background：切换 / 删除多钱包档案（切换与删除均清空解锁缓存，P2-1） */
export const RUNTIME_MSG_SWITCH_WALLET_PROFILE = 'web3-wallet-switch-wallet-profile' as const;
export const RUNTIME_MSG_DELETE_WALLET_PROFILE = 'web3-wallet-delete-wallet-profile' as const;

/** 隔离脚本 → inpage：`kind` 与 `ContentBridgePending` 一致，inpage 据此延长 RPC 超时 */
export const BRIDGE_POSTMESSAGE_KIND_PENDING = 'bridge-pending' as const;
