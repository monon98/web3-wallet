import type { SiteAuthSettings, TronSiteAuthSession } from '~/types';
import { extLogDebug, extLogInfo } from '~lib/extensionLog';
import { DEFAULT_PROFILE_ID, getActiveProfileId } from '~lib/vault/profiles';
import { listTvmAccountSummaries } from '~lib/vault/tvmRecord';
import { loadSiteAuthSettings } from '~lib/walletUi/siteAuthSettings';
import { normalizeTronHexAddress, tronAddressToHex } from '~web3/tvm/tronWeb';

/**
 * **TRON(TVM) 站点授权持久态**（P2-4，`chrome.storage.local`）。
 *
 * 上游：`utils/bridge/tron/tronBridge.ts`（检查授权）、`resolvePendingTron.ts`（写入授权）、
 * 侧栏「已连接网站」与 `useWalletVaultSync`（列表 / 撤销）。
 *
 * 与 EVM `walletUiState.siteAuthSessions` **分开存储**：TronLink 连接语义与地址格式不同，
 * 混存会让 EVM 的 `eth_accounts` / 会话修剪逻辑误判。授权策略复用 `siteAuthSettings`。
 *
 * 安全边界：只保存公开地址与站点元数据；不读取 vault 密文，不接触私钥 / 口令。
 * 日志仅记录 origin / policy / action。
 */

export const TRON_SITE_SESSIONS_STORAGE_KEY = 'web3_wallet_tron_site_sessions_v1' as const;

const SESSIONS_KEY = TRON_SITE_SESSIONS_STORAGE_KEY;

type TronSiteSessionsBundleV1 = {
  version: 1;
  sessions: TronSiteAuthSession[];
};

function isBundle(raw: unknown): raw is TronSiteSessionsBundleV1 {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const o = raw as Record<string, unknown>;
  return o.version === 1 && Array.isArray(o.sessions);
}

function sessionProfileId(session: TronSiteAuthSession): string {
  return session.profileId ?? DEFAULT_PROFILE_ID;
}

function coerceSession(raw: unknown): TronSiteAuthSession | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.origin !== 'string' || typeof o.addressBase58 !== 'string') {
    return null;
  }
  const addressHex =
    typeof o.addressHex === 'string' ? normalizeTronHexAddress(o.addressHex) : tronAddressToHex(o.addressBase58);
  if (!addressHex) {
    return null;
  }
  // Base58 必须能还原到同一 hex，避免存储被篡改后授权到其它地址。
  if (tronAddressToHex(o.addressBase58) !== addressHex) {
    return null;
  }
  const tabId = o.tabId === null || o.tabId === undefined ? null : typeof o.tabId === 'number' ? o.tabId : null;
  const expiresAt =
    o.expiresAt === null || o.expiresAt === undefined ? null : typeof o.expiresAt === 'number' ? o.expiresAt : null;
  const profileId = typeof o.profileId === 'string' && o.profileId.trim() !== '' ? o.profileId : DEFAULT_PROFILE_ID;
  return {
    origin: o.origin,
    tabId,
    expiresAt,
    addressBase58: o.addressBase58,
    addressHex,
    profileId
  };
}

async function loadRawBundle(): Promise<TronSiteSessionsBundleV1> {
  const bag = await chrome.storage.local.get(SESSIONS_KEY);
  const raw = bag[SESSIONS_KEY];
  if (!isBundle(raw)) {
    return { version: 1, sessions: [] };
  }
  const sessions: TronSiteAuthSession[] = [];
  for (const item of raw.sessions) {
    const session = coerceSession(item);
    if (session) {
      sessions.push(session);
    }
  }
  return { version: 1, sessions };
}

async function saveBundle(bundle: TronSiteSessionsBundleV1): Promise<void> {
  await chrome.storage.local.set({ [SESSIONS_KEY]: bundle });
}

function withActiveSessions(bundle: TronSiteSessionsBundleV1, activeProfileId: string): TronSiteSessionsBundleV1 {
  return {
    ...bundle,
    sessions: bundle.sessions.filter((s) => sessionProfileId(s) === activeProfileId)
  };
}

async function pruneExpired(bundle: TronSiteSessionsBundleV1): Promise<TronSiteSessionsBundleV1> {
  const now = Date.now();
  const sessions = bundle.sessions.filter((s) => s.expiresAt === null || s.expiresAt > now);
  if (sessions.length === bundle.sessions.length) {
    return bundle;
  }
  const removedCount = bundle.sessions.length - sessions.length;
  const next = { ...bundle, sessions };
  await saveBundle(next);
  extLogDebug('tron_site_session_pruned', { reason: 'expired_sessions', removedCount });
  return next;
}

/**
 * 仅修剪当前档案：无 TVM 账户时清空该档案会话；有账户时移除已删除地址的会话。
 * 其它档案的授权保持原样。
 */
async function pruneAgainstVault(
  bundle: TronSiteSessionsBundleV1,
  activeProfileId: string
): Promise<TronSiteSessionsBundleV1> {
  const accounts = await listTvmAccountSummaries();
  const isActive = (s: TronSiteAuthSession) => sessionProfileId(s) === activeProfileId;
  const allowed = new Set(accounts.map((a) => a.addressBase58));
  const sessions =
    accounts.length === 0
      ? bundle.sessions.filter((s) => !isActive(s))
      : bundle.sessions.filter((s) => !isActive(s) || allowed.has(s.addressBase58));
  if (sessions.length === bundle.sessions.length) {
    return bundle;
  }
  const removedCount = bundle.sessions.length - sessions.length;
  const next = { ...bundle, sessions };
  await saveBundle(next);
  extLogDebug('tron_site_session_pruned', {
    reason: accounts.length === 0 ? 'no_tvm_accounts' : 'session_address_not_in_vault',
    removedCount,
    profileId: activeProfileId
  });
  return next;
}

/** 当前活动档案的 TRON 站点授权（已修剪过期 / 已删除账户）。 */
export async function loadTronSiteSessions(): Promise<TronSiteAuthSession[]> {
  const [raw, activeProfileId] = await Promise.all([loadRawBundle(), getActiveProfileId()]);
  const prunedTime = await pruneExpired(raw);
  const prunedVault = await pruneAgainstVault(prunedTime, activeProfileId);
  return withActiveSessions(prunedVault, activeProfileId).sessions;
}

function sessionMatchesTab(session: TronSiteAuthSession, tabId: number): boolean {
  return session.tabId === null || session.tabId === tabId;
}

function findSession(
  bundle: TronSiteSessionsBundleV1,
  origin: string,
  tabId: number,
  activeProfileId: string
): TronSiteAuthSession | undefined {
  const now = Date.now();
  return bundle.sessions.find((s) => {
    if (s.origin !== origin || sessionProfileId(s) !== activeProfileId) {
      return false;
    }
    if (s.expiresAt !== null && s.expiresAt <= now) {
      return false;
    }
    return sessionMatchesTab(s, tabId);
  });
}

/** 返回当前 origin + tab 的有效授权；未连接 / 过期返回 `null`。 */
export async function getTronSiteSessionForOrigin(origin: string, tabId: number): Promise<TronSiteAuthSession | null> {
  const [bundle, activeProfileId] = await Promise.all([loadRawBundle(), getActiveProfileId()]);
  return findSession(bundle, origin, tabId, activeProfileId) ?? null;
}

export async function isTronSiteOriginAuthorized(origin: string, tabId: number): Promise<boolean> {
  return (await getTronSiteSessionForOrigin(origin, tabId)) !== null;
}

/**
 * 按当前「站点授权策略」写入授权；替换**当前档案内**同 origin 的已有 TRON 会话。
 * 与 EVM 授权策略共用 `siteAuthSettings`，但互不影响彼此会话。
 */
export async function authorizeTronSiteSession(
  origin: string,
  tabId: number,
  settings: SiteAuthSettings | undefined,
  account: { addressBase58: string; addressHex: string }
): Promise<TronSiteAuthSession> {
  const [cfg, raw, activeProfileId] = await Promise.all([
    settings ? Promise.resolve(settings) : loadSiteAuthSettings(),
    loadRawBundle(),
    getActiveProfileId()
  ]);
  const now = Date.now();
  let sessionTabId: number | null;
  let expiresAt: number | null;
  if (cfg.policy === 'persistent') {
    sessionTabId = null;
    expiresAt = null;
  } else if (cfg.policy === 'timed') {
    sessionTabId = null;
    expiresAt = now + cfg.timedMinutes * 60_000;
  } else {
    sessionTabId = tabId;
    expiresAt = null;
  }

  const addressHex = normalizeTronHexAddress(account.addressHex);
  if (!addressHex) {
    throw new Error('invalid_tron_address');
  }

  const session: TronSiteAuthSession = {
    origin,
    tabId: sessionTabId,
    expiresAt,
    addressBase58: account.addressBase58,
    addressHex,
    profileId: activeProfileId
  };
  const rest = raw.sessions.filter((s) => !(s.origin === origin && sessionProfileId(s) === activeProfileId));
  await saveBundle({ version: 1, sessions: [...rest, session] });
  extLogInfo('tron_site_session', { action: 'authorize', origin, policy: cfg.policy });
  return session;
}

/** 撤销当前档案内某个 origin 的 TRON 授权。 */
export async function revokeTronSiteSessionOrigin(origin: string): Promise<void> {
  const [raw, activeProfileId] = await Promise.all([loadRawBundle(), getActiveProfileId()]);
  const sessions = raw.sessions.filter((s) => !(s.origin === origin && sessionProfileId(s) === activeProfileId));
  if (sessions.length !== raw.sessions.length) {
    await saveBundle({ version: 1, sessions });
    extLogInfo('tron_site_session', { action: 'revoke_origin', origin, profileId: activeProfileId });
  }
}

/** 撤销当前档案的全部 TRON 站点授权。 */
export async function revokeAllTronSiteSessions(): Promise<void> {
  const [raw, activeProfileId] = await Promise.all([loadRawBundle(), getActiveProfileId()]);
  const sessions = raw.sessions.filter((s) => sessionProfileId(s) !== activeProfileId);
  if (sessions.length !== raw.sessions.length) {
    await saveBundle({ version: 1, sessions });
    extLogInfo('tron_site_session', { action: 'revoke_all', profileId: activeProfileId });
  }
}

/** 标签页关闭 / 刷新时清理绑定到该 tab 的会话（所有档案，tabId 全局唯一）。 */
export async function revokeTronSiteSessionsForTab(tabId: number): Promise<void> {
  const raw = await loadRawBundle();
  const sessions = raw.sessions.filter((s) => s.tabId !== tabId);
  if (sessions.length !== raw.sessions.length) {
    await saveBundle({ version: 1, sessions });
    extLogDebug('tron_site_session', {
      action: 'revoke_tab',
      tabId,
      removedCount: raw.sessions.length - sessions.length
    });
  }
}

/** 删除指定档案的全部 TRON 会话（档案删除编排使用，可跨活动档案）。 */
export async function revokeTronSiteSessionsForProfile(profileId: string): Promise<void> {
  const raw = await loadRawBundle();
  const sessions = raw.sessions.filter((s) => sessionProfileId(s) !== profileId);
  if (sessions.length !== raw.sessions.length) {
    await saveBundle({ version: 1, sessions });
    extLogInfo('tron_site_session', {
      action: 'revoke_profile',
      profileId,
      removedCount: raw.sessions.length - sessions.length
    });
  }
}
