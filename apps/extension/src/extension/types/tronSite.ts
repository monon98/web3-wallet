/**
 * **TRON(TVM) 站点授权**（P2-4，`utils/walletUi/tronSiteSessions.ts` 持久态）。
 *
 * 与 EVM `SiteAuthSession` 分开存储：TRON 使用 Base58Check 地址（`T...`），
 * 连接 / 签名语义来自 TronLink 与 TIP-1193，不与 EIP-1193 会话混用。
 * 记录只含公开地址与站点元数据，不含私钥、助记词或口令。
 */
export type TronSiteAuthSession = {
  origin: string;
  /** 非空表示仅对该标签页有效（刷新 / 关闭后失效） */
  tabId: number | null;
  /** 非空表示定时过期（毫秒时间戳） */
  expiresAt: number | null;
  /** 用户常见展示形态（TronLink 返回的地址） */
  addressBase58: string;
  /** `41` 前缀 hex 地址；比较时统一大写 */
  addressHex: string;
  /** 所属钱包档案；旧记录缺省时按默认档案 `default` 读取 */
  profileId?: string;
};
