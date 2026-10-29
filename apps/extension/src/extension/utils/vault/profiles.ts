import { WALLET_PROFILE_MAX, WALLET_PROFILE_NAME_MAX } from '~/constants';
import type {
  CreateWalletProfileResult,
  DeleteWalletProfileResult,
  ProfilesBundleV1,
  RenameWalletProfileResult,
  SwitchWalletProfileResult,
  WalletProfile
} from '~/types';

/**
 * **多钱包档案元数据**（`chrome.storage.local['web3_wallet_profiles_v1']`）。
 *
 * 仅保存档案 ID / 名称 / 时间戳与 `activeProfileId`，**不包含任何密钥材料**。
 * 账户包（`record.ts` / `tvmRecord.ts`）与站点会话（`walletUiState.ts`）通过
 * `profileId` 关联到这里；旧数据缺少该字段时统一归入 `DEFAULT_PROFILE_ID`。
 *
 * 本模块只做元数据读写，不清理账户 / 会话，也不触碰背景解锁缓存；切换与删除的
 * 完整编排见 `profileLifecycle.ts`（由 Service Worker 调用）。
 */

export const WALLET_PROFILES_STORAGE_KEY = 'web3_wallet_profiles_v1' as const;

/** 旧数据与初始安装使用的稳定默认档案 ID（不随当前活动档案变化） */
export const DEFAULT_PROFILE_ID = 'default' as const;
export const DEFAULT_PROFILE_NAME = '默认钱包' as const;

function now(): number {
  return Date.now();
}

function createDefaultBundle(): ProfilesBundleV1 {
  const ts = now();
  return {
    version: 1,
    activeProfileId: DEFAULT_PROFILE_ID,
    profiles: [
      {
        id: DEFAULT_PROFILE_ID,
        name: DEFAULT_PROFILE_NAME,
        createdAt: ts,
        lastUsedAt: ts
      }
    ]
  };
}

function coerceProfile(raw: unknown): WalletProfile | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || o.id.trim() === '' || typeof o.name !== 'string') {
    return null;
  }
  const name = o.name.trim().slice(0, WALLET_PROFILE_NAME_MAX);
  if (!name) {
    return null;
  }
  const createdAt = typeof o.createdAt === 'number' && Number.isFinite(o.createdAt) ? o.createdAt : 0;
  const lastUsedAt = typeof o.lastUsedAt === 'number' && Number.isFinite(o.lastUsedAt) ? o.lastUsedAt : createdAt;
  return {
    id: o.id.trim(),
    name,
    createdAt,
    lastUsedAt
  };
}

/**
 * 规范化存储值：丢弃损坏条目、去重 ID，并把无效 `activeProfileId` 回退到首个档案。
 * 空档案列表视为「尚未初始化」，返回内存中的默认档案（不写回）。
 */
function coerceBundle(raw: unknown): ProfilesBundleV1 {
  if (!raw || typeof raw !== 'object') {
    return createDefaultBundle();
  }
  const o = raw as Record<string, unknown>;
  if (o.version !== 1 || !Array.isArray(o.profiles)) {
    return createDefaultBundle();
  }

  const seen = new Set<string>();
  const profiles: WalletProfile[] = [];
  for (const item of o.profiles) {
    const profile = coerceProfile(item);
    if (!profile || seen.has(profile.id)) {
      continue;
    }
    seen.add(profile.id);
    profiles.push(profile);
  }
  if (profiles.length === 0) {
    return createDefaultBundle();
  }

  const active =
    typeof o.activeProfileId === 'string' && seen.has(o.activeProfileId) ? o.activeProfileId : profiles[0].id;
  return { version: 1, activeProfileId: active, profiles };
}

async function loadProfilesBundle(): Promise<ProfilesBundleV1> {
  const bag = await chrome.storage.local.get(WALLET_PROFILES_STORAGE_KEY);
  return coerceBundle(bag[WALLET_PROFILES_STORAGE_KEY]);
}

async function saveProfilesBundle(bundle: ProfilesBundleV1): Promise<void> {
  await chrome.storage.local.set({ [WALLET_PROFILES_STORAGE_KEY]: bundle });
}

/** 首次安装 / 启动时确保档案索引存在；损坏或空列表时重建默认档案。 */
export async function ensureProfilesInitialized(): Promise<void> {
  const bag = await chrome.storage.local.get(WALLET_PROFILES_STORAGE_KEY);
  const raw = bag[WALLET_PROFILES_STORAGE_KEY];
  if (!raw || typeof raw !== 'object') {
    await saveProfilesBundle(createDefaultBundle());
    return;
  }
  const coerced = coerceBundle(raw);
  const active = (raw as Record<string, unknown>).activeProfileId;
  if (active !== coerced.activeProfileId) {
    await saveProfilesBundle(coerced);
  }
}

/** 当前活动档案 ID；存储缺失时返回稳定的默认 ID（不写回）。 */
export async function getActiveProfileId(): Promise<string> {
  const bundle = await loadProfilesBundle();
  return bundle.activeProfileId;
}

/** 档案列表（按存储顺序，默认档案通常在最前）。 */
export async function listWalletProfiles(): Promise<WalletProfile[]> {
  const bundle = await loadProfilesBundle();
  return bundle.profiles;
}

function normalizeProfileName(raw: string): { ok: true; name: string } | { ok: false; reason: 'empty' | 'too_long' } {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) {
    return { ok: false, reason: 'empty' };
  }
  if (name.length > WALLET_PROFILE_NAME_MAX) {
    return { ok: false, reason: 'too_long' };
  }
  return { ok: true, name };
}

function isDuplicateName(profiles: readonly WalletProfile[], name: string, excludeId?: string): boolean {
  const lower = name.toLocaleLowerCase();
  return profiles.some((p) => p.id !== excludeId && p.name.toLocaleLowerCase() === lower);
}

/**
 * 新建档案（不自动切换）。名称 1–32 字符、不区分大小写唯一，最多 `WALLET_PROFILE_MAX` 个。
 */
export async function createWalletProfile(rawName: string): Promise<CreateWalletProfileResult> {
  const checked = normalizeProfileName(rawName);
  if (checked.ok === false) {
    return { ok: false, reason: checked.reason };
  }
  const bundle = await loadProfilesBundle();
  if (bundle.profiles.length >= WALLET_PROFILE_MAX) {
    return { ok: false, reason: 'limit_reached' };
  }
  if (isDuplicateName(bundle.profiles, checked.name)) {
    return { ok: false, reason: 'duplicate' };
  }
  const ts = now();
  const profile: WalletProfile = {
    id: `profile_${crypto.randomUUID()}`,
    name: checked.name,
    createdAt: ts,
    lastUsedAt: ts
  };
  await saveProfilesBundle({
    version: 1,
    activeProfileId: bundle.activeProfileId,
    profiles: [...bundle.profiles, profile]
  });
  return { ok: true, profile };
}

/** 重命名档案；名称规则与新建一致。 */
export async function renameWalletProfile(id: string, rawName: string): Promise<RenameWalletProfileResult> {
  const checked = normalizeProfileName(rawName);
  if (checked.ok === false) {
    return { ok: false, reason: checked.reason };
  }
  const bundle = await loadProfilesBundle();
  const target = bundle.profiles.find((p) => p.id === id);
  if (!target) {
    return { ok: false, reason: 'not_found' };
  }
  if (isDuplicateName(bundle.profiles, checked.name, id)) {
    return { ok: false, reason: 'duplicate' };
  }
  const profile: WalletProfile = { ...target, name: checked.name };
  await saveProfilesBundle({
    version: 1,
    activeProfileId: bundle.activeProfileId,
    profiles: bundle.profiles.map((p) => (p.id === id ? profile : p))
  });
  return { ok: true, profile };
}

/**
 * 只切换 `activeProfileId` 并刷新 `lastUsedAt`；**不**清理账户、会话或解锁缓存。
 * 完整切换流程请使用 `profileLifecycle.switchActiveWalletProfile`。
 */
export async function switchWalletProfile(id: string): Promise<SwitchWalletProfileResult> {
  const bundle = await loadProfilesBundle();
  const target = bundle.profiles.find((p) => p.id === id);
  if (!target) {
    return { ok: false, reason: 'not_found' };
  }
  if (bundle.activeProfileId === id) {
    return { ok: false, reason: 'already_active' };
  }
  const profile: WalletProfile = { ...target, lastUsedAt: now() };
  await saveProfilesBundle({
    version: 1,
    activeProfileId: id,
    profiles: bundle.profiles.map((p) => (p.id === id ? profile : p))
  });
  return { ok: true, profile };
}

/**
 * 只删除档案元数据，并计算/写入下一个活动档案；不删除账户与会话。
 * 至少保留一个档案；完整删除流程见 `profileLifecycle.deleteWalletProfile`。
 */
export async function deleteWalletProfileRecord(id: string): Promise<DeleteWalletProfileResult> {
  const bundle = await loadProfilesBundle();
  const target = bundle.profiles.find((p) => p.id === id);
  if (!target) {
    return { ok: false, reason: 'not_found' };
  }
  const rest = bundle.profiles.filter((p) => p.id !== id);
  if (rest.length === 0) {
    return { ok: false, reason: 'last_profile' };
  }
  const nextActive =
    bundle.activeProfileId === id
      ? rest.reduce((a, b) => (a.lastUsedAt >= b.lastUsedAt ? a : b)).id
      : bundle.activeProfileId;
  await saveProfilesBundle({ version: 1, activeProfileId: nextActive, profiles: rest });
  return { ok: true, nextActiveProfileId: nextActive };
}
