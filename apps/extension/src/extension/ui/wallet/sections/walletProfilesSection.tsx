import { FieldLabel, PanelSection, TextInput, UiButton } from '@plugin/ui';
import { useState } from 'react';

import type { WalletProfilesSectionProps } from '~/types';

/**
 * **多钱包档案管理**（P2-1）：切换、创建、重命名与删除。
 *
 * 账户与站点授权按档案隔离；切换会清空 background 解锁状态。删除有账户的档案时
 * 要求输入档案名确认，并由 Service Worker 一并清理该档案的账户与会话。
 */
export function WalletProfilesSection({
  profiles,
  activeProfileId,
  onSwitch,
  onCreate,
  onRename,
  onDelete
}: WalletProfilesSectionProps) {
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteText, setDeleteText] = useState('');

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) {
      return;
    }
    void onCreate(name);
    setNewName('');
  };

  const startRename = (id: string, currentName: string) => {
    setRenamingId(id);
    setRenameText(currentName);
    setDeletingId(null);
  };

  const startDelete = (id: string) => {
    setDeletingId(id);
    setDeleteText('');
    setRenamingId(null);
  };

  const list = (
    <div className='space-y-3'>
      <p className='text-[11px] leading-snug text-[var(--ui-muted-fg)]'>
        账户与已连接网站按档案隔离。切换档案会清空后台解锁状态，切回后签名需重新输入口令。
      </p>

      <ul className='space-y-2'>
        {profiles.map((p) => {
          const isActive = p.id === activeProfileId;
          const isRenaming = renamingId === p.id;
          const isDeleting = deletingId === p.id;
          return (
            <li key={p.id} className='rounded border border-[var(--ui-border)] bg-[var(--ui-surface-1)] p-2.5'>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <div className='min-w-0'>
                  <span className='break-words text-[12px] font-medium text-[var(--ui-fg)]'>{p.name}</span>{' '}
                  {isActive ? (
                    <span className='rounded bg-[var(--ui-surface-2)] px-1.5 py-0.5 text-[10px] text-[var(--ui-muted-fg)]'>
                      当前
                    </span>
                  ) : null}
                </div>
                <div className='flex flex-wrap items-center gap-1.5'>
                  <UiButton
                    variant={isActive ? 'outlineActive' : 'secondary'}
                    size='xs'
                    disabled={isActive}
                    onClick={() => void onSwitch(p.id)}>
                    {isActive ? '使用中' : '切换'}
                  </UiButton>
                  <UiButton variant='secondary' size='xs' onClick={() => startRename(p.id, p.name)}>
                    重命名
                  </UiButton>
                  <UiButton
                    variant='linkDanger'
                    size='xs'
                    disabled={profiles.length <= 1}
                    title={profiles.length <= 1 ? '至少保留一个档案' : '删除档案'}
                    onClick={() => startDelete(p.id)}>
                    删除
                  </UiButton>
                </div>
              </div>

              {isRenaming ? (
                <div className='mt-2 space-y-1.5'>
                  <FieldLabel htmlFor={`wallet-profile-rename-${p.id}`} className='text-[10px] opacity-100'>
                    新名称（1–32 字符）
                  </FieldLabel>
                  <TextInput
                    id={`wallet-profile-rename-${p.id}`}
                    value={renameText}
                    maxLength={32}
                    onChange={(e) => setRenameText(e.target.value)}
                    className='!mb-0'
                  />
                  <div className='flex gap-1.5'>
                    <UiButton
                      variant='primary'
                      size='xs'
                      disabled={!renameText.trim()}
                      onClick={() => {
                        void onRename(p.id, renameText);
                        setRenamingId(null);
                      }}>
                      保存
                    </UiButton>
                    <UiButton variant='secondary' size='xs' onClick={() => setRenamingId(null)}>
                      取消
                    </UiButton>
                  </div>
                </div>
              ) : null}

              {isDeleting ? (
                <div className='mt-2 space-y-1.5 rounded border border-[var(--ui-border)] bg-[var(--ui-surface-2)] p-2'>
                  <p className='text-[10px] leading-snug text-[var(--ui-muted-fg)]'>
                    将删除该档案内的全部 EVM / TVM 账户与站点授权。若仍有资产，请先备份助记词或私钥。
                  </p>
                  <FieldLabel htmlFor={`wallet-profile-delete-${p.id}`} className='text-[10px] opacity-100'>
                    输入档案名「{p.name}」确认
                  </FieldLabel>
                  <TextInput
                    id={`wallet-profile-delete-${p.id}`}
                    value={deleteText}
                    onChange={(e) => setDeleteText(e.target.value)}
                    className='!mb-0'
                  />
                  <div className='flex gap-1.5'>
                    <UiButton
                      variant='danger'
                      size='xs'
                      disabled={deleteText.trim() !== p.name}
                      onClick={() => {
                        void onDelete(p.id, p.name);
                        setDeletingId(null);
                      }}>
                      确认删除
                    </UiButton>
                    <UiButton variant='secondary' size='xs' onClick={() => setDeletingId(null)}>
                      取消
                    </UiButton>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className='space-y-1.5 rounded border border-[var(--ui-border)] bg-[var(--ui-surface-2)] p-2'>
        <FieldLabel htmlFor='wallet-profile-new-name' className='text-[10px] opacity-100'>
          新建档案（1–32 字符，名称不区分大小写唯一）
        </FieldLabel>
        <TextInput
          id='wallet-profile-new-name'
          value={newName}
          maxLength={32}
          placeholder='例如：工作钱包'
          onChange={(e) => setNewName(e.target.value)}
          className='!mb-0'
        />
        <UiButton variant='secondary' size='xs' disabled={!newName.trim()} onClick={handleCreate}>
          创建并切换
        </UiButton>
        <p className='text-[10px] leading-snug text-[var(--ui-muted-fg)]'>
          最多 10 个档案，每个档案最多 50 个 EVM / TVM 账户。新档案为空，可在「EVM / TVM 账户列表」导入账户。
        </p>
      </div>
    </div>
  );

  return (
    <PanelSection
      title={`钱包档案（${profiles.length}）`}
      description='隔离账户与站点授权；切换档案会清空后台解锁状态。'
      tone='default'>
      {list}
    </PanelSection>
  );
}
