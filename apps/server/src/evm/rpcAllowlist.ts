/**
 * 轻量 JSON-RPC 转发（不是网络代理）：仅放行常见只读方法。
 * `eth_sendRawTransaction` 统一走 `/api/v1/tx/broadcast`，强制会话、限流与链 / 签名者校验。
 */
export const RPC_ALLOWED_METHODS = new Set([
  'net_version',
  'eth_chainId',
  'eth_blockNumber',
  'eth_gasPrice',
  'eth_getBalance',
  'eth_getCode',
  'eth_getStorageAt',
  'eth_getTransactionCount',
  'eth_getBlockByHash',
  'eth_getBlockByNumber',
  'eth_getTransactionByHash',
  'eth_getTransactionReceipt',
  'eth_call',
  'eth_estimateGas',
  'eth_getLogs'
]);

export const RPC_MAX_BATCH = 10;
