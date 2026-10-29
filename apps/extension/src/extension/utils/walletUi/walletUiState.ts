import type { EvmTxSubmitMode, SiteAuthSession, SiteAuthSettings, WalletUiStateV1 } from '~/types';
import { extLogDebug, extLogInfo } from '~lib/extensionLog';
import { DEFAULT_PROFILE_ID, getActiveProfileId } from '~lib/vault/profiles';
import { listWalletAccountSummaries } from '~lib/vault/record';
import { loadSiteAuthSettings } from '~lib/walletUi/siteAuthSettings';
import { getAddress } from '~web3/evm/viem';

/**
 * **钱包 UI 持久态**（`chrome.storage.local`）：当前链 ID（`chainIdHex`）与 **站点会话**列表。
 *
 * **多钱包档案（P2-1）**：每条 `SiteAuthSession` 带 `profileId`（旧记录缺省归入默认档案）。
 * `loadWalletUiState` 对调用方只返回**当前活动档案**的会话；写操作基于完整原始状态合并，
 * 因此不会误删其它档案的授权。过期会话与「账户已删除」的清理也只作用于当前档案。
 *
 * 会话与 **origin** 绑定，并可按策略绑定 **tab** 或过期时间（见 `siteAuthSettings` +
 * `authorizeSiteSession`）。侧栏 React 应监听 {@link WALLET_UI_STATE_STORAGE_KEY} 刷新
 * 「已连接站点」等 UI。
 *
 * 开发日志：`site_session`（授权 / 撤销）、`wallet_chain_set`（切换网络）、
 * `wallet_ui_pruned`（读状态时自动修剪写回）；可记 **origin** / **policy**，勿记录口令或私钥。
 */

/** 当前 `chrome.storage.local` 键；侧栏监听变更时需与此一致 */
export const WALLET_UI_STATE_STORAGE_KEY = 'web3_wallet_ui_v1' as const;

const DEFAULT_WALLET_UI_STATE: WalletUiStateV1 = {
  chainIdHex: '0x1',
  siteAuthSessions: [],
  evmTxSubmitMode: 'signAndBroadcast'
};

function sessionProfileId(session: SiteAuthSession): string {
  return session.profileId ?? DEFAULT_PROFILE_ID;
}

function coerceWalletUiState(raw: unknown): WalletUiStateV1 {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_WALLET_UI_STATE };
  }
  const o = raw as Record<string, unknown>;
  const chainIdHex =
    typeof o.chainIdHex === 'string' && o.chainIdHex.startsWith('0x')
      ? o.chainIdHex
      : DEFAULT_WALLET_UI_STATE.chainIdHex;

  const evmTxSubmitMode: EvmTxSubmitMode = o.evmTxSubmitMode === 'signOnly' ? 'signOnly' : 'signAndBroadcast';

  const sessionsRaw = o.siteAuthSessions;
  if (!Array.isArray(sessionsRaw)) {
    return { chainIdHex, siteAuthSessions: [], evmTxSubmitMode };
  }

  const siteAuthSessions: SiteAuthSession[] = [];
  for (const item of sessionsRaw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const s = item as Record<string, unknown>;
    if (typeof s.origin !== 'string' || typeof s.address !== 'string') {
      continue;
    }
    const tabId = s.tabId === null || s.tabId === undefined ? null : typeof s.tabId === 'number' ? s.tabId : null;
    const expiresAt =
      s.expiresAt === null || s.expiresAt === undefined ? null : typeof s.expiresAt === 'number' ? s.expiresAt : null;
    const profileId = typeof s.profileId === 'string' && s.profileId.trim() !== '' ? s.profileId : DEFAULT_PROFILE_ID;
    try {
      const address = getAddress(s.address as `0x${string}`);
      siteAuthSessions.push({ origin: s.origin, tabId, expiresAt, address, profileId });
    } catch {
      continue;
    }
  }
  return { chainIdHex, siteAuthSessions, evmTxSubmitMode };
}

/** 读取完整状态（含所有档案），不做任何修剪；仅供本模块写操作合并使用。 */
async function loadRawWalletUiState(): Promise<WalletUiStateV1> {
  const bag = await chrome.storage.local.get(WALLET_UI_STATE_STORAGE_KEY);
  return coerceWalletUiState(bag[WALLET_UI_STATE_STORAGE_KEY]);
}

/** 全量覆盖写入（含所有档案）。调用方应基于原始状态合并后再改字段。 */
export async function saveWalletUiState(state: WalletUiStateV1): Promise<void> {
  await chrome.storage.local.set({ [WALLET_UI_STATE_STORAGE_KEY]: state });
}

function withActiveSessions(state: WalletUiStateV1, activeProfileId: string): WalletUiStateV1 {
  return {
    ...state,
    siteAuthSessions: state.siteAuthSessions.filter((s) => sessionProfileId(s) === activeProfileId)
  };
}

async function pruneExpiredSessions(state: WalletUiStateV1): Promise<WalletUiStateV1> {
  const now = Date.now();
  const next = state.siteAuthSessions.filter((sess) => sess.expiresAt === null || sess.expiresAt > now);
  if (next.length !== state.siteAuthSessions.length) {
    const removedCount = state.siteAuthSessions.length - next.length;
    const updated = { ...state, siteAuthSessions: next };
    await saveWalletUiState(updated);
    extLogDebug('wallet_ui_pruned', { reason: 'expired_sessions', removedCount });
    return updated;
  }
  return state;
}

/**
 * 仅修剪**当前档案**的会话：无账户时清空该档案会话，有账户时去掉已删除账户对应的会话。
 * 其它档案的会话原样保留。
 */
async function pruneSessionsAgainstVault(state: WalletUiStateV1, activeProfileId: string): Promise<WalletUiStateV1> {
  const metas = await listWalletAccountSummaries();
  const isActive = (sess: SiteAuthSession) => sessionProfileId(sess) === activeProfileId;

  if (metas.length === 0) {
    const nextSessions = state.siteAuthSessions.filter((sess) => !isActive(sess));
    if (nextSessions.length === state.siteAuthSessions.length) {
      return state;
    }
    const removedCount = state.siteAuthSessions.length - nextSessions.length;
    const next = { ...state, siteAuthSessions: nextSessions };
    await saveWalletUiState(next);
    extLogDebug('wallet_ui_pruned', { reason: 'no_vault_accounts', removedCount, profileId: activeProfileId });
    return next;
  }

  const allowed = new Set(metas.map((m) => m.address.toLowerCase()));
  const nextSessions = state.siteAuthSessions.filter(
    (sess) => !isActive(sess) || allowed.has(sess.address.toLowerCase())
  );
  if (nextSessions.length === state.siteAuthSessions.length) {
    return state;
  }
  const removedCount = state.siteAuthSessions.length - nextSessions.length;
  const next = { ...state, siteAuthSessions: nextSessions };
  await saveWalletUiState(next);
  extLogDebug('wallet_ui_pruned', {
    reason: 'session_address_not_in_vault',
    removedCount,
    profileId: activeProfileId
  });
  return next;
}

/**
 * 读取并修剪：过期时间（所有档案）与当前档案的账户对齐。
 * 返回值中的 `siteAuthSessions` **只包含当前活动档案**；其它档案授权仍在存储中。
 */
export async function loadWalletUiState(): Promise<WalletUiStateV1> {
  const [raw, activeProfileId] = await Promise.all([loadRawWalletUiState(), getActiveProfileId()]);
  const prunedTime = await pruneExpiredSessions(raw);
  const prunedVault = await pruneSessionsAgainstVault(prunedTime, activeProfileId);
  return withActiveSessions(prunedVault, activeProfileId);
}

/** 规范为 chainId 的 EIP-155 十六进制字符串（如 `0x1`）。 */
export function normalizeChainIdHexInput(raw: string): `0x${string}` | null {
  if (typeof raw !== 'string' || !raw.startsWith('0x')) {
    return null;
  }
  try {
    const n = BigInt(raw);
    if (n <= 0n) {
      return null;
    }
    return `0x${n.toString(16)}` as `0x${string}`;
  } catch {
    return null;
  }
}

/** 更新当前钱包网络（全局持久化）；用于 EIP-3326 / EIP-3085。 */
export async function setWalletChainIdHex(chainIdHex: `0x${string}`): Promise<WalletUiStateV1> {
  const raw = await loadRawWalletUiState();
  const next = { ...raw, chainIdHex };
  await saveWalletUiState(next);
  extLogDebug('wallet_chain_set', { chainIdHex });
  return withActiveSessions(next, await getActiveProfileId());
}

/** 全局：`eth_sendTransaction` 仅返回已签名 RLP，或签名后由当前链 RPC 广播。 */
export async function setWalletEvmTxSubmitMode(mode: EvmTxSubmitMode): Promise<WalletUiStateV1> {
  const raw = await loadRawWalletUiState();
  const next = { ...raw, evmTxSubmitMode: mode };
  await saveWalletUiState(next);
  extLogDebug('wallet_evm_tx_submit_mode_set', { mode });
  return withActiveSessions(next, await getActiveProfileId());
}

/** 首次安装或尚无该键时写入默认状态。 */
export async function ensureWalletUiStateInitialized(): Promise<void> {
  const bag = await chrome.storage.local.get(WALLET_UI_STATE_STORAGE_KEY);
  if (bag[WALLET_UI_STATE_STORAGE_KEY] === undefined) {
    await saveWalletUiState({ ...DEFAULT_WALLET_UI_STATE });
  }
}

function sessionMatchesTab(sess: SiteAuthSession, tabId: number): boolean {
  if (sess.tabId === null) {
    return true;
  }
  return sess.tabId === tabId;
}

export function isOriginAuthorizedInState(state: WalletUiStateV1, origin: string, tabId: number): boolean {
  const now = Date.now();
  return state.siteAuthSessions.some((sess) => {
    if (sess.origin !== origin) {
      return false;
    }
    if (sess.expiresAt !== null && sess.expiresAt <= now) {
      return false;
    }
    return sessionMatchesTab(sess, tabId);
  });
}

/** 是否存在未过期且对当前 `tabId` 有效的会话（`tabId` 策略见 `SiteAuthSession.tabId`）。 */
export async function isSiteOriginAuthorized(origin: string, tabId: number): Promise<boolean> {
  const s = await loadWalletUiState();
  return isOriginAuthorizedInState(s, origin, tabId);
}

function findMatchingSession(
  state: WalletUiStateV1,
  origin: string,
  tabId: number,
  activeProfileId: string
): SiteAuthSession | undefined {
  const now = Date.now();
  return state.siteAuthSessions.find((sess) => {
    if (sess.origin !== origin || sessionProfileId(sess) !== activeProfileId) {
      return false;
    }
    if (sess.expiresAt !== null && sess.expiresAt <= now) {
      return false;
    }
    return sessionMatchesTab(sess, tabId);
  });
}

/**
 * 按当前「站点授权策略」写入一条授权（替换**当前档案内**同 origin 的已有条目）。
 */
export async function authorizeSiteSession(
  origin: string,
  tabId: number,
  settings: SiteAuthSettings | undefined,
  authorizedAddress: `0x${string}`
): Promise<WalletUiStateV1> {
  const [cfg, raw, activeProfileId] = await Promise.all([
    settings ? Promise.resolve(settings) : loadSiteAuthSettings(),
    loadRawWalletUiState(),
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

  const addr = getAddress(authorizedAddress);
  const rest = raw.siteAuthSessions.filter((x) => !(x.origin === origin && sessionProfileId(x) === activeProfileId));
  rest.push({ origin, tabId: sessionTabId, expiresAt, address: addr, profileId: activeProfileId });
  const next = { ...raw, siteAuthSessions: rest };
  await saveWalletUiState(next);
  extLogInfo('site_session', { action: 'authorize', origin, policy: cfg.policy });
  return withActiveSessions(next, activeProfileId);
}

/** 撤销当前档案内某个 origin 的授权；其它档案保留。 */
export async function revokeSiteSessionOrigin(origin: string): Promise<WalletUiStateV1> {
  const [raw, activeProfileId] = await Promise.all([loadRawWalletUiState(), getActiveProfileId()]);
  const next = {
    ...raw,
    siteAuthSessions: raw.siteAuthSessions.filter(
      (x) => !(x.origin === origin && sessionProfileId(x) === activeProfileId)
    )
  };
  await saveWalletUiState(next);
  extLogInfo('site_session', { action: 'revoke_origin', origin, profileId: activeProfileId });
  return withActiveSessions(next, activeProfileId);
}

/** 撤销当前档案的全部站点连接（不影响本地加密账户与其它档案）。 */
export async function revokeAllSiteAuthSessions(): Promise<WalletUiStateV1> {
  const [raw, activeProfileId] = await Promise.all([loadRawWalletUiState(), getActiveProfileId()]);
  const next: WalletUiStateV1 = {
    ...raw,
    siteAuthSessions: raw.siteAuthSessions.filter((x) => sessionProfileId(x) !== activeProfileId)
  };
  await saveWalletUiState(next);
  extLogInfo('site_session', { action: 'revoke_all', profileId: activeProfileId });
  return withActiveSessions(next, activeProfileId);
}

/** 标签页关闭或刷新导致：移除绑定到该 tab 的会话（所有档案，tabId 全局唯一）。 */
export async function revokeSiteAuthSessionsForTab(tabId: number): Promise<void> {
  const raw = await loadRawWalletUiState();
  const next = {
    ...raw,
    siteAuthSessions: raw.siteAuthSessions.filter((sess) => sess.tabId !== tabId)
  };
  if (next.siteAuthSessions.length !== raw.siteAuthSessions.length) {
    const removedCount = raw.siteAuthSessions.length - next.siteAuthSessions.length;
    extLogDebug('site_session', { action: 'revoke_tab', tabId, removedCount });
    await saveWalletUiState(next);
  }
}

/** 删除指定档案的全部站点会话（供档案删除编排使用，可跨活动档案）。 */
export async function revokeSiteAuthSessionsForProfile(profileId: string): Promise<void> {
  const raw = await loadRawWalletUiState();
  const next = {
    ...raw,
    siteAuthSessions: raw.siteAuthSessions.filter((sess) => sessionProfileId(sess) !== profileId)
  };
  if (next.siteAuthSessions.length !== raw.siteAuthSessions.length) {
    const removedCount = raw.siteAuthSessions.length - next.siteAuthSessions.length;
    extLogInfo('site_session', { action: 'revoke_profile', profileId, removedCount });
    await saveWalletUiState(next);
  }
}

/** 已连接时返回单元素地址数组（当前档案每个 origin 仅保留一个 active 地址）；未连接返回 `[]`。 */
export async function getSiteSessionAccountsForOrigin(origin: string, tabId: number): Promise<readonly string[]> {
  const [raw, activeProfileId] = await Promise.all([loadRawWalletUiState(), getActiveProfileId()]);
  const sess = findMatchingSession(raw, origin, tabId, activeProfileId);
  if (!sess) {
    return [];
  }
  return [sess.address];
}

/** 清空**当前档案**的站点授权并保留其它档案与全局设置（删除当前档案全部账户后调用）。 */
export async function resetWalletUiStateToDefaults(): Promise<void> {
  const [raw, activeProfileId] = await Promise.all([loadRawWalletUiState(), getActiveProfileId()]);
  await saveWalletUiState({
    ...raw,
    siteAuthSessions: raw.siteAuthSessions.filter((sess) => sessionProfileId(sess) !== activeProfileId)
  });
  extLogInfo('site_session', { action: 'reset_sessions_keep_chain', profileId: activeProfileId });
}
