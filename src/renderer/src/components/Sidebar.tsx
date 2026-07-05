// src/renderer/src/components/Sidebar.tsx
// 左栏：仓库选择器 + 当前选中 session/worktree 的文件树。
// worktree（=agent session）的选择在右栏 Sessions 面板完成，这里只展示其文件。
// 这样 agent 与 worktree 是同一个概念：一个 session = 一个 worktree + 跑在里面的 agent。
import { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/useStore';
import { useLayout } from '../store/useLayout';
import { RepoList } from './RepoList';
import { FileTree } from './FileTree';
import { FolderOpen, GitBranch, MousePointerClick, FolderPlus, FilePlus2 } from 'lucide-react';

export function Sidebar() {
  const selectedRepo = useStore((s) => s.selectedRepoPath);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const selectedWtBranch = useStore(
    (s) => s.worktrees.find((w) => w.path === s.selectedWorktreePath)?.branch,
  );
  const addRepo = useStore((s) => s.addRepoFromPicker);
  const createProject = useStore((s) => s.createNewProject);
  const width = useLayout((s) => s.widths.sidebar);

  // + 号下拉菜单
  const [menuOpen, setMenuOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState({ left: 0, top: 0 });
  // 打开时根据 + 按钮位置定位下拉（左对齐按钮、紧贴其下方）。
  useLayoutEffect(() => {
    if (!menuOpen || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setMenuPos({ left: r.left, top: r.bottom + 4 });
  }, [menuOpen]);
  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      // 点击在 + 按钮或 portal 菜单外 → 关闭
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  return (
    <aside className="glass-app flex shrink-0 flex-col border-r border-line" style={{ width }}>
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-2xs font-semibold uppercase tracking-wider text-ink-faint">
          Repositories
        </span>
        <div className="relative">
          <button
            ref={btnRef}
            className="flex h-4 w-4 items-center justify-center rounded text-ink-faint transition-base hover:bg-bg-elev hover:text-ink"
            onClick={() => setMenuOpen((o) => !o)}
            title="打开或新建项目"
            aria-label="打开或新建项目"
          >
            +
          </button>
          {menuOpen && createPortal(
            <div ref={menuRef} className="fixed z-[61] w-44 overflow-hidden rounded-lg border border-line bg-bg-panel py-1 shadow-2xl animate-scale-in" style={{ left: menuPos.left, top: menuPos.top }}>
              <button
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                onClick={() => { setMenuOpen(false); void addRepo(); }}
              >
                <FolderPlus size={13} /> 打开项目文件夹
              </button>
              <button
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                onClick={() => { setMenuOpen(false); void createProject(); }}
              >
                <FilePlus2 size={13} /> 新建项目
              </button>
            </div>,
            document.body,
          )}
        </div>
      </div>
      <RepoList />
      {selectedRepo && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-line">
          {/* 文件树头：显示当前选中的 worktree/分支；未选则提示去右侧选 */}
          <div className="flex items-center gap-1.5 px-3 py-1.5">
            <FolderOpen size={12} className="text-accent/70" />
            {selectedWt ? (
              <>
                <GitBranch size={11} className="text-ink-faint" />
                <span className="truncate text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                  {selectedWtBranch ?? selectedWt.split('/').pop()}
                </span>
              </>
            ) : (
              <span className="flex items-center gap-1 text-2xs text-ink-faint">
                <MousePointerClick size={11} /> 选择一个会话 →
              </span>
            )}
          </div>
          {selectedWt ? (
            <FileTree rootPath={selectedWt} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-3 text-center">
              <FolderOpen size={20} className="text-ink-faint/30" />
              <p className="text-2xs leading-relaxed text-ink-faint">
                在右侧选择一个会话以浏览其工作树文件。
              </p>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
