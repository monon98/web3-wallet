/**
 * **多钱包档案持久态**（`utils/vault/profiles.ts`）：档案元数据索引与操作结果。
 *
 * 账户（EVM / TVM）与站点会话通过可选 `profileId` 关联到档案；旧数据缺少该字段时
 * 归入稳定的默认档案 `DEFAULT_PROFILE_ID`。档案元数据不含任何密钥材料。
 */

export type WalletProfile = {
  id: string;
  name: string;
  /** 创建时间（Unix ms） */
  createdAt: number;
  /** 最近切换 / 使用时间（Unix ms）；删除活动档案后据此选择回退档案 */
  lastUsedAt: number;
};

export type ProfilesBundleV1 = {
  version: 1;
  activeProfileId: string;
  profiles: WalletProfile[];
};

export type WalletProfileNameError = 'empty' | 'too_long' | 'duplicate';

export type CreateWalletProfileResult =
  | { ok: true; profile: WalletProfile }
  | { ok: false; reason: WalletProfileNameError | 'limit_reached' };

export type RenameWalletProfileResult =
  | { ok: true; profile: WalletProfile }
  | { ok: false; reason: WalletProfileNameError | 'not_found' };

export type SwitchWalletProfileResult =
  | { ok: true; profile: WalletProfile }
  | { ok: false; reason: 'not_found' | 'already_active' };

export type DeleteWalletProfileResult =
  | { ok: true; nextActiveProfileId: string }
  | { ok: false; reason: 'not_found' | 'last_profile' };

/** Service Worker 处理切换 / 删除档案后的统一响应（供侧栏 runtime 消息使用） */
export type WalletProfileMutationResponse = { ok: true; activeProfileId?: string } | { ok: false; reason: string };
