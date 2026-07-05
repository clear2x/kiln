// src/renderer/src/components/SessionsPanel.tsx
// 右栏 Sessions 面板：agent 列表（树形——父 agent 下嵌套 subagent）+ 管理工具栏（过滤/排序/分组/剪枝）。
// 右键 agent → 上下文菜单（重命名/分组/subagent/查看等）。
import { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import { useLayout } from '../store/useLayout';
import { useSessionStates } from '../store/useSessionStates';
import { PixelAvatar } from './PixelAvatar';
import { ToolkitTiles } from './ToolkitTiles';
import { SkillsPanel } from './SkillsPanel';
import { SessionContextMenu } from './SessionContextMenu';
import { SpawnSubagentsDialog } from './SpawnSubagentsDialog';
import { OrchestrationBoard } from './OrchestrationBoard';
import { createPortal } from 'react-dom';
import { Radio, Plus, Filter, ArrowUpDown, Trash2, ChevronDown, ChevronRight, Box, Grid3x3, Square, SquareX } from 'lucide-react';
import { AGENT_STATE_META } from '@shared/types';
import * as Lucide from 'lucide-react';
import type { Worktree, AgentState } from '@shared/types';
import { describeActivity } from '../lib/activity';

export function SessionsPanel() {
  const worktrees = useStore((s) => s.worktrees);
  const labels = useStore((s) => s.labels);
  const settings = useStore((s) => s.settings);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const selectWt = useStore((s) => s.selectWorktree);
  const openNewWorktree = useStore((s) => s.addWorktree);
  const snapshots = useSessionStates((s) => s.snapshots);
  const subagents = useStore((s) => s.subagents);
  const boxes = useStore((s) => s.boxes);
  const boxOrder = useStore((s) => s.boxOrder);
  const wtFilter = useStore((s) => s.wtFilter);
  const wtSort = useStore((s) => s.wtSort);
  const wtGroupBy = useStore((s) => s.wtGroupBy);
  const setWtFilter = useStore((s) => s.setWtFilter);
  const setWtSort = useStore((s) => s.setWtSort);
  const setWtGroupBy = useStore((s) => s.setWtGroupBy);
  const pruneOrphan = useStore((s) => s.pruneOrphanWorktrees);
  const endAllSubagents = useStore((s) => s.endAllSubagents);
  const purgeAllSubagents = useStore((s) => s.purgeAllSubagents);
  const purgeAllAgents = useStore((s) => s.purgeAllAgents);
  const showToast = useStore((s) => s.showToast);
  const [cleanupMenu, setCleanupMenu] = useState(false);
  const cleanupBtnRef = useRef<HTMLButtonElement>(null);
  const [cleanupPos, setCleanupPos] = useState({ right: 8, top: 100 });
  useLayoutEffect(() => {
    if (!cleanupMenu || !cleanupBtnRef.current) return;
    const r = cleanupBtnRef.current.getBoundingClientRect();
    setCleanupPos({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 4 });
  }, [cleanupMenu]);
  const setView = useStore((s) => s.setContentView);
  const sessionsWidth = useLayout((s) => s.widths.sessions);
  const [collapsedBoxes, setCollapsedBoxes] = useState<Set<string>>(new Set());

  const nameFor = (p: string) => labels?.[p] ?? worktrees.find((w) => w.path === p)?.branch ?? p.split('/').pop();
  // 有子 agent 时才显示编排看板
  const subagentCount = Object.keys(subagents).length;

  // 顶级 worktree（不是任何 worktree 的子）
  const roots = useMemo(() => worktrees.filter((w) => !subagents[w.path]), [worktrees, subagents]);
  // 按 path 索引子节点
  const childrenOf = useMemo(() => {
    const m: Record<string, Worktree[]> = {};
    for (const [child, parent] of Object.entries(subagents)) {
      const cw = worktrees.find((w) => w.path === child);
      if (cw) (m[parent] ??= []).push(cw);
    }
    return m;
  }, [subagents, worktrees]);

  // 过滤 + 排序
  const applyFilterSort = (list: Worktree[]) => {
    let r = list;
    if (wtFilter.trim()) {
      const q = wtFilter.toLowerCase();
      r = r.filter((w) => (labels?.[w.path] ?? w.branch).toLowerCase().includes(q));
    }
    const byName = (a: Worktree, b: Worktree) => (labels?.[a.path] ?? a.branch).localeCompare(labels?.[b.path] ?? b.branch);
    const snapState = (w: Worktree): number => {
      const st = snapshots[w.path]?.state;
      // running 类排前
      if (st === 'generating' || st === 'thinking') return 0;
      if (st === 'needsAttention') return 1;
      if (st === 'userInput' || st === 'idle') return 2;
      return 3;
    };
    if (wtSort === 'name') r = [...r].sort(byName);
    else if (wtSort === 'status') r = [...r].sort((a, b) => snapState(a) - snapState(b) || byName(a, b));
    else if (wtSort === 'recent') r = [...r].reverse();
    return r;
  };

  const renderTree = (wts: Worktree[], depth = 0) =>
    applyFilterSort(wts).map((wt) => {
      const kids = childrenOf[wt.path] ?? [];
      return (
        <div key={wt.path}>
          <SessionCard
            wt={wt}
            name={nameFor(wt.path)}
            model={settings.agent.command}
            snapshot={snapshots[wt.path]}
            selected={selectedWt === wt.path}
            onSelect={() => selectWt(wt.path)}
            depth={depth}
            childCount={kids.length}
          />
          {kids.length > 0 && depth < 3 && (
            <div className="ml-3 border-l border-line/40 pl-1">{renderTree(kids, depth + 1)}</div>
          )}
        </div>
      );
    });

  // 分组渲染
  const renderBody = () => {
    const filteredRoots = applyFilterSort(roots);
    if (filteredRoots.length === 0 && worktrees.length === 0) {
      return (
        <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
          <p className="text-2xs text-ink-faint">还没有会话。</p>
          <button
            className="rounded bg-accent px-3 py-1 text-2xs font-medium text-black transition-base hover:bg-accent/90"
            onClick={() => { const name = `agent-${Date.now().toString(36)}`; void openNewWorktree(name); }}
          >
            创建工作树启动智能体
          </button>
        </div>
      );
    }
    if (wtGroupBy === 'box') {
      const grouped: Record<string, Worktree[]> = {};
      for (const w of filteredRoots) {
        const b = boxes[w.path] ?? '未分组';
        (grouped[b] ??= []).push(w);
      }
      const allBoxes = [...new Set([...(boxOrder ?? []), ...Object.keys(grouped)])];
      return allBoxes
        .filter((b) => grouped[b]?.length)
        .map((boxName) => {
          const collapsed = collapsedBoxes.has(boxName);
          return (
            <div key={boxName} className="mb-1">
              <button
                className="flex w-full items-center gap-1 px-2 py-1 text-left text-2xs font-semibold uppercase tracking-wide text-ink-faint transition-base hover:text-ink-dim"
                onClick={() => setCollapsedBoxes((s) => { const n = new Set(s); n.has(boxName) ? n.delete(boxName) : n.add(boxName); return n; })}
              >
                {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                <Box size={11} className="text-accent/60" />
                {boxName}
                <span className="text-ink-faint/50">{grouped[boxName].length}</span>
              </button>
              {!collapsed && renderTree(grouped[boxName])}
            </div>
          );
        });
    }
    return renderTree(roots);
  };

  return (
    <aside className="glass-app flex shrink-0 flex-col border-l border-line" style={{ width: sessionsWidth }}>
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line px-3">
        <Radio size={12} className="text-accent" />
        <span className="text-2xs font-semibold uppercase tracking-wider text-ink-faint">会话</span>
        <span className="text-2xs text-ink-faint/60">{roots.length}</span>
        {/* 活动状态汇总 */}
        {(() => {
          const allSnaps = Object.values(snapshots);
          const active = allSnaps.filter((s) => s && (s.state === 'generating' || s.state === 'thinking')).length;
          const done = allSnaps.filter((s) => s && (s.state === 'finished' || s.state === 'ready')).length;
          if (active === 0 && done === 0) return null;
          return (
            <span className="flex items-center gap-1 text-2xs text-ink-faint/70">
              {active > 0 && <span className="text-accent">{active} 运行</span>}
              {active > 0 && done > 0 && <span className="text-ink-faint/30">·</span>}
              {done > 0 && <span className="text-ok">{done} 完成</span>}
            </span>
          );
        })()}
        <button
          className="ml-auto flex items-center gap-0.5 rounded p-0.5 text-ink-faint transition-base hover:bg-bg-elev hover:text-ink"
          onClick={() => { const name = `agent-${Date.now().toString(36)}`; void openNewWorktree(name); }}
          title="新建工作树 + 会话"
        >
          <Plus size={13} />
        </button>
      </div>

      {/* 编排进度看板：可视化多 agent 团队层级 + 实时状态 + 进度。
          超越 Codex 的核心差异化——Codex 没有可视化编排看板。 */}
      {subagentCount > 0 && <OrchestrationBoard />}

      {/* 管理工具栏 */}
      {worktrees.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1">
          <input
            className="min-w-0 flex-1 rounded bg-bg-base px-1.5 py-0.5 text-2xs text-ink outline-none placeholder:text-ink-faint focus:ring-1 focus:ring-accent"
            placeholder="过滤…"
            value={wtFilter}
            onChange={(e) => setWtFilter(e.target.value)}
          />
          <select
            className="rounded bg-bg-base px-1 py-0.5 text-2xs text-ink-dim outline-none"
            value={wtSort}
            onChange={(e) => setWtSort(e.target.value as typeof wtSort)}
            title="排序"
          >
            <option value="default">默认</option>
            <option value="name">名称</option>
            <option value="status">状态</option>
            <option value="recent">最近</option>
          </select>
          <select
            className="rounded bg-bg-base px-1 py-0.5 text-2xs text-ink-dim outline-none"
            value={wtGroupBy}
            onChange={(e) => setWtGroupBy(e.target.value as typeof wtGroupBy)}
            title="分组"
          >
            <option value="none">不分组</option>
            <option value="box">按 Box</option>
            <option value="status">按状态</option>
          </select>
          {/* 清理下拉：剪枝孤儿 + 一键结束子 agent + 一键清除子 agent(worktree) */}
          <div className="relative">
            <button
              ref={cleanupBtnRef}
              className="rounded p-0.5 text-ink-faint transition-base hover:bg-bg-elev hover:text-err"
              title="清理"
              onClick={() => setCleanupMenu((o) => !o)}
              aria-label="清理"
            >
              <Trash2 size={12} />
            </button>
            {cleanupMenu && createPortal(
              <>
                <div className="fixed inset-0 z-[60]" onClick={() => setCleanupMenu(false)} />
                <div className="fixed z-[61] w-56 overflow-hidden rounded-lg border border-line bg-bg-panel py-1 shadow-2xl animate-scale-in"
                  style={{ right: cleanupPos.right, top: cleanupPos.top }}>
                  <button
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                    onClick={() => { setCleanupMenu(false); void pruneOrphan().then((n) => showToast(n > 0 ? `已清理 ${n} 个孤儿工作树` : '无孤儿工作树', 'ok')); }}
                  >
                    <Trash2 size={13} className="shrink-0" />
                    <span className="min-w-0">
                      <span className="block">剪枝孤儿工作树</span>
                      <span className="block text-2xs text-ink-faint">清理已删除目录的残留引用</span>
                    </span>
                  </button>
                  <div className="my-1 border-t border-line" />
                  <button
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                    onClick={() => { setCleanupMenu(false); void endAllSubagents(); }}
                  >
                    <Square size={13} className="shrink-0 text-warn" />
                    <span className="min-w-0">
                      <span className="block">结束所有子 agent 会话</span>
                      <span className="block text-2xs text-ink-faint">仅停止进程，保留 worktree</span>
                    </span>
                  </button>
                  <button
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-err transition-base hover:bg-err/10"
                    onClick={() => {
                      setCleanupMenu(false);
                      if (confirm('确定清除所有子 agent？将结束会话并删除其 worktree（只保留 main）。此操作不可撤销。')) {
                        void purgeAllSubagents();
                      }
                    }}
                  >
                    <SquareX size={13} className="shrink-0" />
                    <span className="min-w-0">
                      <span className="block">清除所有子 agent</span>
                      <span className="block text-2xs text-ink-faint/70">结束会话 + 删除 worktree</span>
                    </span>
                  </button>
                  <div className="my-1 border-t border-line" />
                  <button
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-err font-medium transition-base hover:bg-err/10"
                    onClick={() => {
                      setCleanupMenu(false);
                      if (confirm('确定清除所有 agent？将结束全部会话并删除所有 worktree（含顶级 agent，只保留 main）。此操作不可撤销。')) {
                        void purgeAllAgents();
                      }
                    }}
                  >
                    <SquareX size={13} className="shrink-0" />
                    <span className="min-w-0">
                      <span className="block">清除所有 agent</span>
                      <span className="block text-2xs text-ink-faint/70">结束全部会话 + 删除全部 worktree（仅留 main）</span>
                    </span>
                  </button>
                </div>
              </>,
              document.body,
            )}
          </div>
          <button
            className="rounded p-0.5 text-accent transition-base hover:bg-bg-elev"
            title="宫格视图 —— 中间平铺所有 agent 终端"
            onClick={() => setView('grid')}
          >
            <Grid3x3 size={12} />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">{renderBody()}</div>

      <SkillsPanel />
      <ToolkitTiles />
    </aside>
  );
}

function SessionCard({
  wt,
  name,
  model,
  snapshot,
  selected,
  onSelect,
  depth = 0,
  childCount = 0,
}: {
  wt: Worktree;
  name: string;
  model: string;
  snapshot?: { state: AgentState; contextPercent: number; tokens: number; cost: number; activity: { kind: string; target?: string } | null };
  selected: boolean;
  onSelect: () => void;
  depth?: number;
  childCount?: number;
}) {
  const [menu, setMenu] = useState(false);
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 });
  const [spawnOpen, setSpawnOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState(name);
  const renameLabel = useStore((s) => s.renameLabel);
  const showToast = useStore((s) => s.showToast);
  const state: AgentState = snapshot?.state ?? 'idle';
  const meta = AGENT_STATE_META[state];
  const Icon = (Lucide as unknown as Record<string, React.ComponentType<{ size?: number; className?: string }>>)[meta.icon] ?? Lucide.Circle;
  const pct = snapshot?.contextPercent ?? 0;
  const activityText = snapshot?.activity ? describeActivity(snapshot.activity as never) : meta.label;
  // subagent 用更小的头像 + 不同缩进
  const avatarSize = depth === 0 ? 28 : 22;

  // 呼吸光：所有「还活着」的 agent 都要有淡淡的呼吸光（用户明确要求）。
  // - generating/thinking：明显脉动（animate-breathe）
  // - idle/userInput/ready/needsAttention：淡心跳（animate-breathe-soft）
  // - finished/ended：不发光（已退出）
  const alive = state === 'generating' || state === 'thinking' || state === 'idle'
    || state === 'userInput' || state === 'ready' || state === 'needsAttention';
  const breathingStrong = state === 'generating' || state === 'thinking';
  const breatheClass = breathingStrong ? 'animate-breathe' : alive ? 'animate-breathe-soft' : '';

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`agent ${name}，状态 ${meta.label}`}
      className={`group relative mb-1 cursor-pointer rounded border px-2 py-1.5 transition-base focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
        selected ? 'border-accent/50 bg-accent/10' : 'border-transparent hover:bg-bg-hover'
      } ${breatheClass} ${depth > 0 ? 'opacity-90' : ''} ${!wt.exists ? 'border-err/30' : ''}`}
      style={{ marginLeft: 0 }}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
      onContextMenu={(e) => { e.preventDefault(); setMenuPos({ x: e.clientX, y: e.clientY }); setMenu(true); }}
      title="点击查看 · 右键查看操作"
    >
      <div className="flex items-center gap-2">
        <PixelAvatar name={wt.branch} size={avatarSize} status={state} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {renaming ? (
              <input
                autoFocus
                className="min-w-0 flex-1 rounded border border-accent bg-bg-base px-1 py-0.5 text-xs text-ink outline-none"
                value={renameVal}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenameVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (renameVal.trim()) { void renameLabel(wt.path, renameVal.trim()).then(() => showToast('已重命名', 'ok')); }
                    setRenaming(false);
                  }
                  if (e.key === 'Escape') { setRenaming(false); }
                  e.stopPropagation();
                }}
                onBlur={() => setRenaming(false)}
              />
            ) : (
              <span
                className="cursor-text truncate text-xs font-medium text-ink hover:underline"
                title="点击重命名"
                onClick={(e) => { e.stopPropagation(); setRenameVal(name); setRenaming(true); }}
              >
                {name}
              </span>
            )}
            {depth > 0 && <span className="rounded bg-accent/15 px-1 text-2xs text-accent">子</span>}
            {!wt.exists && <span className="rounded bg-err/15 px-1 text-2xs text-err" title="工作树目录已被删除，建议剪枝清理">缺失</span>}
            {childCount > 0 && <span className="rounded bg-bg-elev px-1 text-2xs text-ink-faint">{childCount}</span>}
          </div>
          {/* context 进度条 */}
          <div className="mt-1 flex items-center gap-1.5">
            <div className="relative h-1 flex-1 overflow-hidden rounded-sm bg-ink-faint/20">
              <div className={`absolute inset-y-0 left-0 rounded-sm transition-all duration-500 ${pct > 80 ? 'bg-warn' : meta.bg}`} style={{ width: `${Math.max(3, pct)}%`, opacity: pct > 80 ? 1 : 0.7 }} />
            </div>
            <span className={`w-7 text-right font-mono text-2xs tabular-nums ${pct > 80 ? 'text-warn' : 'text-ink-faint'}`}>{pct}%</span>
            {/* 上下文 > 80% 时显示 /compact 快捷按钮（对齐 Codex /compact 命令） */}
            {pct > 80 && (
              <button
                className="shrink-0 rounded bg-warn/15 px-1 text-3xs font-medium text-warn transition-base hover:bg-warn/25"
                onClick={(e) => { e.stopPropagation(); void api.session.sendToWorktree(wt.path, '/compact\r').then(() => showToast('已发送 /compact', 'ok')); }}
                title="上下文较高，点击发送 /compact 压缩"
              >
                压缩
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="mt-1 flex items-center gap-2 px-0.5">
        <span className={`flex items-center gap-1 text-2xs ${meta.text}`}>
          <Icon size={11} />
          {activityText}
        </span>
        <span className="ml-auto flex items-center gap-1.5 text-2xs text-ink-faint">
          <span className="capitalize">{model}</span>
          {snapshot && snapshot.cost > 0 && <span className="font-mono tabular-nums text-ink-faint/70">${snapshot.cost.toFixed(2)}</span>}
        </span>
      </div>
      {menu && (
        <SessionContextMenu
          wt={wt}
          x={menuPos.x}
          y={menuPos.y}
          onSpawn={() => { setMenu(false); setSpawnOpen(true); }}
          onClose={() => setMenu(false)}
        />
      )}
      {spawnOpen && (
        <SpawnSubagentsDialog parentPath={wt.path} parentName={name} onClose={() => setSpawnOpen(false)} />
      )}
    </div>
  );
}
