// src/renderer/src/components/WorktreeList.tsx
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/useStore';
import { GitBranch, Plus, Trash2, RefreshCw } from 'lucide-react';
import { NewWorktreeDialog } from './NewWorktreeDialog';

export function WorktreeList() {
  const repo = useStore((s) => s.selectedRepoPath);
  const worktrees = useStore((s) => s.worktrees);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const selectWt = useStore((s) => s.selectWorktree);
  const refresh = useStore((s) => s.refreshWorktrees);
  const [showNew, setShowNew] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  return (
    <>
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
          Worktrees
        </span>
        <div className="flex items-center gap-1">
          <button
            className="rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink"
            onClick={() => void refresh()}
            title="刷新"
          >
            <RefreshCw size={13} />
          </button>
          <button
            className="flex items-center gap-1 rounded bg-bg-elev px-1.5 py-0.5 text-xs text-ink-dim hover:bg-bg-hover hover:text-ink"
            onClick={() => setShowNew(true)}
            title="New worktree"
          >
            <Plus size={13} /> New
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {worktrees.map((wt) => (
          <div
            key={wt.path}
            className={`group flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 ${
              selectedWt === wt.path ? 'bg-bg-hover' : 'hover:bg-bg-hover/60'
            }`}
            onClick={() => selectWt(wt.path)}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${wt.exists ? 'bg-ok' : 'bg-err'}`}
            />
            <GitBranch size={13} className="shrink-0 text-ink-faint" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm text-ink">{wt.branch}</div>
              <div className="truncate font-mono text-[10px] text-ink-faint">{wt.head}</div>
            </div>
            {!wt.isMain && (
              <button
                className="hidden shrink-0 rounded p-0.5 text-ink-faint hover:bg-bg-elev hover:text-err group-hover:block"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete(wt.path);
                }}
                title="Remove"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
      </div>

      {showNew && repo && <NewWorktreeDialog onClose={() => setShowNew(false)} />}
      {confirmDelete && (
        <DeleteWorktreeConfirm path={confirmDelete} onClose={() => setConfirmDelete(null)} />
      )}
    </>
  );
}

function DeleteWorktreeConfirm({ path, onClose }: { path: string; onClose: () => void }) {
  const removeWorktree = useStore((s) => s.removeWorktree);
  // Portal 到 body：侧边栏 glass-app 的 backdrop-filter 会锚定 fixed 元素。
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-80 rounded-lg border border-line bg-bg-panel p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm font-medium">Remove worktree?</p>
        <p className="mt-1 break-all font-mono text-xs text-ink-faint">{path}</p>
        <p className="mt-2 text-xs text-warn">Uncommitted changes will be lost if forced.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            className="rounded px-3 py-1 text-sm text-ink-dim hover:bg-bg-hover"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="rounded bg-err/90 px-3 py-1 text-sm text-white hover:bg-err"
            onClick={async () => {
              await removeWorktree(path, true);
              onClose();
            }}
          >
            Force remove
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
