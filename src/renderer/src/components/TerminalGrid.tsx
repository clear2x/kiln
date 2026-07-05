// src/renderer/src/components/TerminalGrid.tsx
// 终端网格：为每个 worktree 渲染一个真实 xterm 终端（每个跑一个 agent 会话）。
// 双击某格聚焦（占满），再点头部 Minimize2 或按 ESC 还原；onExit 回单终端模式。
import { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import { Terminal as TerminalIcon, Plus, RefreshCw, Minimize2, Grid3x3, ArrowLeft } from 'lucide-react';
import { TerminalPane } from './TerminalPane';
import type { Worktree } from '@shared/types';

type Density = 1 | 2 | 3;

export function TerminalGrid({ onExit }: { onExit: () => void }) {
  const worktrees = useStore((s) => s.worktrees);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const refresh = useStore((s) => s.refreshWorktrees);
  const openNewWorktree = useStore((s) => s.addWorktree);
  const [density, setDensity] = useState<Density>(2);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);

  const cols = density === 1 ? 1 : density === 2 ? 2 : 3;

  // ESC 还原聚焦
  useEffect(() => {
    if (!focusedPath) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusedPath(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusedPath]);

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-black">
      {/* 工具条 */}
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <button
          className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
          onClick={onExit}
          title="返回单终端模式"
        >
          <ArrowLeft size={13} /> Terminal
        </button>
        <span className="text-ink-faint/40">/</span>
        <Grid3x3 size={13} className="text-accent" />
        <span className="text-xs font-medium text-ink-dim">宫格</span>
        <span className="text-2xs text-ink-faint">{worktrees.length} 个 agent</span>
        {focusedPath && (
          <button
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-accent transition-base hover:bg-bg-hover"
            onClick={() => setFocusedPath(null)}
            title="返回宫格（Esc）"
          >
            <Minimize2 size={12} /> 返回宫格
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {!focusedPath && (
            <>
              <button
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                onClick={() => void refresh()}
                title="刷新"
              >
                <RefreshCw size={13} />
              </button>
              <button
                className="flex cursor-pointer items-center gap-1 rounded bg-bg-elev px-1.5 py-0.5 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                onClick={() => {
                  const name = `agent-${new Date().toISOString().slice(11, 19).replace(/[:]/g, '')}`;
                  void openNewWorktree(name);
                }}
                title="新建工作树 + 会话"
              >
                <Plus size={13} /> New
              </button>
              <div className="flex items-center gap-0.5 border-l border-line pl-2">
                {[1, 2, 3].map((d) => (
                  <button
                    key={d}
                    className={`cursor-pointer rounded px-1.5 py-0.5 text-xs transition-base ${
                      density === d ? 'bg-bg-hover text-ink' : 'text-ink-faint hover:bg-bg-hover/60'
                    }`}
                    onClick={() => setDensity(d as Density)}
                    title={`${d}×${d} grid`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* 终端网格 */}
      <div className="min-h-0 flex-1 overflow-auto p-1.5">
        {worktrees.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-xs text-ink-faint">还没有 agent。创建一个工作树即可启动。</p>
          </div>
        ) : (
          <div
            className="relative h-full"
          >
            {/* 聚焦态：聚焦的 pane 绝对定位全屏；非聚焦的仍 mount（隐藏）以保持 PTY 活跃。
                非聚焦态：正常网格布局，所有 pane 都可见。 */}
            {focusedPath ? (
              <>
                {worktrees
                  .filter((wt) => wt.path !== focusedPath)
                  .map((wt) => (
                    <div key={wt.path} className="absolute inset-0 opacity-0 pointer-events-none">
                      <FocusedPane wt={wt} active={wt.path === selectedWt} focused={false} onFocus={() => setFocusedPath(wt.path)} onUnfocus={() => setFocusedPath(null)} />
                    </div>
                  ))}
                {worktrees
                  .filter((wt) => wt.path === focusedPath)
                  .map((wt) => (
                    <div key={wt.path} className="absolute inset-0">
                      <FocusedPane wt={wt} active={wt.path === selectedWt} focused onFocus={() => setFocusedPath(wt.path)} onUnfocus={() => setFocusedPath(null)} />
                    </div>
                  ))}
              </>
            ) : (
              <div
                className="grid h-full gap-1.5"
                style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              >
                {worktrees.map((wt) => (
                  <FocusedPane
                    key={wt.path}
                    wt={wt}
                    active={wt.path === selectedWt}
                    focused={false}
                    onFocus={() => setFocusedPath(wt.path)}
                    onUnfocus={() => setFocusedPath(null)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <p className="shrink-0 px-3 py-1 text-center text-2xs text-ink-faint/50">
        双击某格聚焦 · Esc 或头部 <Minimize2 size={10} className="inline" /> 返回宫格
      </p>
    </main>
  );
}

function FocusedPane({
  wt,
  active,
  focused,
  onFocus,
  onUnfocus,
}: {
  wt: Worktree;
  active: boolean;
  focused: boolean;
  onFocus: () => void;
  onUnfocus: () => void;
}) {
  return (
    <div
      className={focused ? 'h-full' : undefined}
      // 双击非聚焦格 → 聚焦（占满）；双击聚焦格不重复触发（用头部 Minimize2 / Esc 退出）
      onDoubleClick={() => { if (!focused) onFocus(); }}
      title={focused ? undefined : '双击聚焦'}
    >
      <TerminalPane
        worktreePath={wt.path}
        label={wt.branch}
        active={active}
        focused={focused}
        onFocus={onFocus}
        onUnfocus={onUnfocus}
      />
    </div>
  );
}
