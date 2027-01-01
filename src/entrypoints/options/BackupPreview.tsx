import React, { useState } from 'react';
import type { previewBackup } from '../../lib/storage';

export interface ImportState {
  payload: unknown;
  name: string;
  summary: Awaited<ReturnType<typeof previewBackup>>;
}

export function BackupPreview({ backup, current, known, busy, onCancel, onRestore }: {
  backup: ImportState; current: number; known: number; busy: boolean;
  onCancel: () => void; onRestore: (mode: 'merge' | 'replace') => void;
}) {
  const [replace, setReplace] = useState(false);
  const { summary } = backup;
  return <section className="rounded-2xl border border-indigo-300 bg-white dark:bg-zinc-900 p-5 text-sm space-y-3">
    <h3 className="font-bold break-all">恢复预览 · {backup.name}</h3>
    <p>文件含 {summary.saved} 项收藏和 {summary.known} 项已掌握词条。可新增 {summary.added} 项收藏，重合 {summary.overlap} 项。</p>
    <label className="flex gap-2 items-center">
      <input type="checkbox" checked={replace} disabled={busy} onChange={e => setReplace(e.target.checked)}/>
      覆盖本机收藏、熟词表和学习记录
    </label>
    {replace
      ? <p className="text-rose-600 dark:text-rose-300">备份将替换本机的 {current} 条收藏、{known} 条熟词和全部学习记录。仅保存在本机的 {current - summary.overlap} 条收藏将被移除。</p>
      : <p>合并后将保留 {current + summary.added} 条收藏。</p>}
    <p>两种方式都会应用备份中的偏好设置，保留本机 AI 配置。</p>
    <div className="flex items-center gap-3">
      <button disabled={busy} className={'px-4 py-2 rounded-lg text-white ' + (replace ? 'bg-rose-600' : 'bg-indigo-600')}
        onClick={() => onRestore(replace ? 'replace' : 'merge')}>{busy ? '恢复中…' : replace ? '确认覆盖' : '合并并恢复'}</button>
      <button disabled={busy} className="px-3 py-2" onClick={onCancel}>取消</button>
    </div>
  </section>;
}
