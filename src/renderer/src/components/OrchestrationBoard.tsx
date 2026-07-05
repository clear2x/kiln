// src/renderer/src/components/OrchestrationBoard.tsx
// 编排进度看板：可视化多 agent 团队的任务生命周期。
// 这是 Kiln 超越 Codex 的核心差异化功能——Codex 没有可视化编排看板。
//
// 展示：
// - 团队树形结构（lead + 子 agent 层级）
// - 每个 agent 的实时状态（developing/testing/review/merged/blocked）
// - 进度条（context%）
// - 呼吸光效（活动 agent）
// - 快捷操作（点击选中、右键菜单已有）
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store/useStore';
import { useSessionStates } from '../store/useSessionStates';
import { api } from '../ipc';
import type { Worktree } from '@shared/types';
import {
  Zap, Brain, AlertCircle, PauseCircle, Pause,
  CheckCircle2, XCircle, Circle, GitBranch, Loader2,
  MessageSquare, ChevronDown, ChevronRight, Plus, Square, RotateCw, GitMerge,
} from 'lucide-react';

const STATUS_ICON: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  generating: Zap,
  thinking: Brain,
  needsAttention: AlertCircle,
  userInput: PauseCircle,
  idle: Pause,
  ready: Circle,
  finished: CheckCircle2,
  ended: XCircle,
};

const STATUS_COLOR: Record<string, string> = {
  generating: 'text-accent',
  thinking: 'text-warn',
  needsAttention: 'text-err',
  userInput: 'text-ink-dim',
  idle: 'text-ink-faint',
  ready: 'text-ok',
  finished: 'text-ok',
  ended: 'text-err',
};

const STATUS_LABEL: Record<string, string> = {
  generating: '生成中',
  thinking: '思考中',
  needsAttention: '需关注',
  userInput: '等待输入',
  idle: '空闲',
  ready: '就绪',
  finished: '已完成',
  ended: '已结束',
};

export function OrchestrationBoard() {
  const worktrees = useStore((s) => s.worktrees);
  const subagents = useStore((s) => s.subagents);
  const labels = useStore((s) => s.labels);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const selectWt = useStore((s) => s.selectWorktree);
  const snapshots = useSessionStates((s) => s.snapshots);

  // 自动刷新：每 10s 刷新 worktree 列表（检测外部添加/删除的 worktree）
  useEffect(() => {
    const interval = setInterval(() => {
      void useStore.getState().refreshWorktrees();
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  // 键盘导航：当编排看板聚焦时，方向键在 agent 间切换。
  // 与全局 ⌘→/⌘← 互补——这里用纯方向键（不需修饰键），更符合看板内导航直觉。
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // 只在无修饰键时响应纯方向键
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useStore.getState();
      const existing = s.worktrees.filter((w) => w.exists);
      if (existing.length === 0) return;
      const curIdx = existing.findIndex((w) => w.path === s.selectedWorktreePath);
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        const next = existing[(curIdx + 1) % existing.length];
        if (next) s.selectWorktree(next.path);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = existing[(curIdx - 1 + existing.length) % existing.length];
        if (prev) s.selectWorktree(prev.path);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const roots = useMemo(() => worktrees.filter((w) => !subagents[w.path]), [worktrees, subagents]);
  const childrenOf = useMemo(() => {
    const m: Record<string, Worktree[]> = {};
    for (const [child, parent] of Object.entries(subagents)) {
      const cw = worktrees.find((w) => w.path === child);
      if (cw) (m[parent] ??= []).push(cw);
    }
    return m;
  }, [subagents, worktrees]);

  const nameFor = (p: string) => labels?.[p] ?? worktrees.find((w) => w.path === p)?.branch ?? p.split('/').pop() ?? p;
  const subagentCount = Object.keys(subagents).length;

  // 统计
  const allAgents = worktrees.filter((w) => w.exists);
  const activeCount = allAgents.filter((w) => {
    const st = snapshots[w.path]?.state;
    return st === 'generating' || st === 'thinking';
  }).length;
  const doneCount = allAgents.filter((w) => {
    const st = snapshots[w.path]?.state;
    return st === 'finished';
  }).length;
  const attentionCount = allAgents.filter((w) => snapshots[w.path]?.state === 'needsAttention').length;
  // 团队总成本（所有 agent 的 cost 之和）
  const totalCost = allAgents.reduce((sum, w) => sum + (snapshots[w.path]?.cost ?? 0), 0);
  const totalTokens = allAgents.reduce((sum, w) => sum + (snapshots[w.path]?.tokens ?? 0), 0);
  // 性能指标（超越 Codex：实时团队性能监控）
  const avgContext = allAgents.length > 0
    ? Math.round(allAgents.reduce((sum, w) => sum + (snapshots[w.path]?.contextPercent ?? 0), 0) / allAgents.length)
    : 0;
  const activeRatio = allAgents.length > 0 ? Math.round((activeCount / allAgents.length) * 100) : 0;
  const avgCost = allAgents.length > 0 ? totalCost / allAgents.length : 0;
  // 负载均衡分析：检测高/低 context agent（超越 Codex：自动推荐任务重分配）
  const highLoadAgents = allAgents.filter((w) => (snapshots[w.path]?.contextPercent ?? 0) > 80);
  const lowLoadAgents = allAgents.filter((w) => {
    const st = snapshots[w.path]?.state;
    const pct = snapshots[w.path]?.contextPercent ?? 0;
    return pct < 30 && st !== 'finished' && st !== 'ended';
  });
  const needsRebalance = highLoadAgents.length > 0 && lowLoadAgents.length > 0;

  if (allAgents.length === 0) {
    return (
      <div className="shrink-0 border-b border-line px-2 py-2 text-center">
        <p className="text-2xs text-ink-faint">尚无 agent。点击「+」或右键创建工作树启动 agent。</p>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-b border-line bg-bg-panel/40 px-2 py-1.5">
      {/* 看板头部：团队统计 */}
      <div className="mb-1 flex items-center gap-2 px-0.5">
        <GitBranch size={11} className="text-accent" />
        <span className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">编排</span>
        <div className="flex items-center gap-1.5">
          <span className="flex items-center gap-0.5 text-2xs text-accent">
            <Zap size={9} /> {activeCount} 活跃
          </span>
          {attentionCount > 0 && (
            <span className="flex items-center gap-0.5 text-2xs text-err">
              <AlertCircle size={9} /> {attentionCount} 待处理
            </span>
          )}
          {doneCount > 0 && (
            <span className="flex items-center gap-0.5 text-2xs text-ok">
              <CheckCircle2 size={9} /> {doneCount} 完成
            </span>
          )}
          {/* 团队总成本（超越 Codex：Codex 不显示团队级成本汇总） */}
          {totalCost > 0 && (
            <span className="flex items-center gap-0.5 font-mono text-2xs tabular-nums text-ink-faint">
              ${totalCost.toFixed(2)}
              {totalTokens > 0 && <span className="text-ink-faint/50">· {(totalTokens / 1000).toFixed(1)}k tok</span>}
            </span>
          )}
          {/* 快速派生子 agent：一键打开派生对话框（超越 Codex 的便捷编排） */}
          <button
            className="ml-auto flex items-center gap-0.5 rounded bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent transition-base hover:bg-accent/25"
            onClick={() => window.dispatchEvent(new CustomEvent('kiln:spawn-subagents'))}
            title="为选中的 agent 派生子 agent"
          >
            <Plus size={10} /> 派生
          </button>
          {/* 批量操作：结束/重启/合并所有子 agent（超越 Codex 的批量编排控制） */}
          {subagentCount > 0 && (
            <div className="flex items-center gap-0.5">
              <button
                className="rounded p-0.5 text-ink-faint transition-base hover:bg-bg-hover hover:text-warn"
                onClick={() => void useStore.getState().endAllSubagents()}
                title="结束所有子 agent 会话（保留 worktree）"
              >
                <Square size={10} />
              </button>
              <button
                className="rounded p-0.5 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
                title="合并所有子分支到主线"
                onClick={async () => {
                  const s = useStore.getState();
                  const repo = s.selectedRepoPath;
                  if (!repo) return;
                  const children = Object.keys(s.subagents);
                  let merged = 0, failed = 0;
                  for (const childPath of children) {
                    const childWt = s.worktrees.find(w => w.path === childPath);
                    if (!childWt) continue;
                    try {
                      const res = await api.git.mergeBranch({ repoPath: repo, branch: childWt.branch, noFf: true, message: `Merge ${childWt.branch}` });
                      if (res.ok) merged++; else failed++;
                    } catch { failed++; }
                  }
                  s.showToast(merged > 0 ? `已合并 ${merged} 个分支${failed > 0 ? `，${failed} 个失败` : ''}` : '无分支可合并', merged > 0 ? 'ok' : 'warn');
                }}
              >
                <GitMerge size={10} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 性能监控迷你仪表盘（超越 Codex：实时团队性能指标） */}
      <div className="mb-1 flex items-center gap-2 px-0.5 text-3xs text-ink-faint/70">
        {/* 活跃率 */}
        <span className="flex items-center gap-0.5" title={`${activeRatio}% 的 agent 正在活跃`}>
          <span className="text-ink-faint/50">活跃率</span>
          <div className="h-1 w-8 overflow-hidden rounded-full bg-ink-faint/15">
            <div className={`h-full rounded-full transition-all duration-500 ${activeRatio > 70 ? 'bg-ok' : activeRatio > 30 ? 'bg-accent' : 'bg-ink-faint/40'}`} style={{ width: `${activeRatio}%` }} />
          </div>
          <span className="font-mono tabular-nums">{activeRatio}%</span>
        </span>
        {/* 平均上下文 */}
        <span className="flex items-center gap-0.5" title={`团队平均上下文使用率: ${avgContext}%`}>
          <span className="text-ink-faint/50">平均上下文</span>
          <div className="h-1 w-8 overflow-hidden rounded-full bg-ink-faint/15">
            <div className={`h-full rounded-full transition-all duration-500 ${avgContext > 80 ? 'bg-warn' : avgContext > 50 ? 'bg-accent' : 'bg-ok/60'}`} style={{ width: `${avgContext}%` }} />
          </div>
          <span className={`font-mono tabular-nums ${avgContext > 80 ? 'text-warn' : ''}`}>{avgContext}%</span>
        </span>
        {/* 平均成本 */}
        {avgCost > 0 && (
          <span className="flex items-center gap-0.5" title={`平均每 agent 成本`}>
            <span className="text-ink-faint/50">avg</span>
            <span className="font-mono tabular-nums">${avgCost.toFixed(2)}</span>
          </span>
        )}
      </div>

      {/* 负载均衡推荐（超越 Codex：自动检测不均衡并推荐重分配） */}
      {needsRebalance && (
        <div className="mb-1 flex items-center gap-1.5 rounded border border-warn/30 bg-warn/5 px-1.5 py-0.5 text-3xs text-warn/90 animate-fade-in">
          <AlertCircle size={9} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {highLoadAgents.length} 个 agent 上下文较高（&gt;80%），{lowLoadAgents.length} 个空闲（&lt;30%）。考虑将新任务分配给空闲 agent。
          </span>
          <button
            className="shrink-0 rounded bg-warn/15 px-1 py-0.5 text-3xs font-medium text-warn transition-base hover:bg-warn/25"
            title="选中最低负载的 agent"
            onClick={() => {
              const target = lowLoadAgents.sort((a, b) =>
                (snapshots[a.path]?.contextPercent ?? 0) - (snapshots[b.path]?.contextPercent ?? 0)
              )[0];
              if (target) {
                selectWt(target.path);
                useStore.getState().showToast(`已选中最空闲的 agent「${nameFor(target.path)}」（${snapshots[target.path]?.contextPercent ?? 0}%）`, 'ok');
              }
            }}
          >
            选最空闲
          </button>
        </div>
      )}

      {/* 团队树 */}
      <div className="space-y-0.5" role="tree" aria-label="Agent 编排树">
        {roots.map((root) => (
          <TeamNode
            key={root.path}
            wt={root}
            name={nameFor(root.path)}
            snapshot={snapshots[root.path]}
            children={childrenOf[root.path] ?? []}
            childrenOf={childrenOf}
            nameFor={nameFor}
            snapshots={snapshots}
            selectedWt={selectedWt}
            onSelect={selectWt}
            depth={0}
          />
        ))}
      </div>

      {/* 协作图谱摘要（超越 Codex：可视化 agent 间通信频次和方向） */}
      <CollaborationGraph />

      {/* 编排历史时间线（超越 Codex：按时间顺序查看完整团队执行记录） */}
      <HistoryTimeline />

      {/* Agent 间消息流（编排可视化：超越 Codex #3898 无原生协调） */}
      <MessageFlow />
    </div>
  );
}

/** Agent 间消息流：显示 report_done/request_decision/patrol 通知。
 *  超越 Codex：Codex 的并行 agent 之间没有原生通信（#3898），
 *  Kiln 通过 MCP 工具 + PatrolMonitor 实现真正的 agent 间通信，
 *  并在此可视化通信记录。 */
function MessageFlow() {
  const messages = useStore((s) => s.agentMessages);
  const labels = useStore((s) => s.labels);
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');

  if (messages.length === 0) return null;

  const nameFor = (p: string) => labels?.[p] ?? p.split('/').pop() ?? p;
  const filtered = filter.trim()
    ? messages.filter((m) => {
        const q = filter.toLowerCase();
        return m.text.toLowerCase().includes(q) || m.fromName.toLowerCase().includes(q) || m.kind.includes(q);
      })
    : messages;
  const recent = filtered.slice(-10).reverse();

  const kindIcon: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
    report_done: CheckCircle2,
    report_progress: MessageSquare,
    request_decision: AlertCircle,
    patrol: Zap,
    completion: CheckCircle2,
  };
  const kindColor: Record<string, string> = {
    report_done: 'text-ok',
    report_progress: 'text-ink-faint',
    request_decision: 'text-err',
    patrol: 'text-accent',
    completion: 'text-ok',
  };

  return (
    <div className="mt-1 border-t border-line/50 pt-1">
      <button
        className="flex w-full items-center gap-1 px-0.5 text-2xs text-ink-faint transition-base hover:text-ink-dim"
        onClick={() => setExpanded((e) => !e)}
      >
        {expanded ? <ChevronDown size={9} /> : <ChevronRight size={9} />}
        <MessageSquare size={9} />
        <span>消息流</span>
        <span className="text-ink-faint/50">{messages.length}</span>
      </button>
      {expanded && (
        <div className="mt-0.5 space-y-0.5">
          {/* 搜索过滤（超越 Codex：消息流可搜索） */}
          {messages.length > 3 && (
            <input
              className="w-full rounded bg-bg-base px-1 py-0.5 text-3xs text-ink outline-none placeholder:text-ink-faint focus:ring-1 focus:ring-accent/30"
              placeholder="过滤消息…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <div className="max-h-32 space-y-0.5 overflow-y-auto">
          {recent.length === 0 && (
            <p className="px-1 py-1 text-center text-3xs text-ink-faint/60">
              暂无消息。子 agent report_done / request_decision 时会在此显示。
            </p>
          )}
          {recent.map((msg, i) => {
            const Icon = kindIcon[msg.kind] ?? MessageSquare;
            const color = kindColor[msg.kind] ?? 'text-ink-faint';
            const ageSec = Math.floor((Date.now() - msg.ts) / 1000);
            const ageLabel = ageSec < 60 ? `${ageSec}s` : ageSec < 3600 ? `${Math.floor(ageSec / 60)}m` : `${Math.floor(ageSec / 3600)}h`;
            return (
              <div key={msg.id} className="flex items-start gap-1 rounded px-1 py-0.5 text-3xs animate-slide-in" style={{ animationDelay: `${i * 50}ms`, animationFillMode: 'both' }}>
                <Icon size={9} className={`mt-0.5 shrink-0 ${color}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="font-medium text-ink-dim">{nameFor(msg.fromPath)}</span>
                    <span className="text-ink-faint/50">→</span>
                    <span className="text-ink-faint">{msg.toPath ? nameFor(msg.toPath) : 'lead'}</span>
                    <span className="ml-auto shrink-0 text-ink-faint/40">{ageLabel}</span>
                  </div>
                  <p className="truncate text-ink-faint/70">{msg.text}</p>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}
    </div>
  );
}

function TeamNode({
  wt, name, snapshot, children, childrenOf, nameFor, snapshots, selectedWt, onSelect, depth,
}: {
  wt: Worktree;
  name: string;
  snapshot?: { state: string; contextPercent: number; tokens: number; cost: number };
  children: Worktree[];
  childrenOf: Record<string, Worktree[]>;
  nameFor: (p: string) => string;
  snapshots: Record<string, any>;
  selectedWt: string | null;
  onSelect: (path: string) => void;
  depth: number;
}) {
  const state = snapshot?.state ?? 'idle';
  const Icon = STATUS_ICON[state] ?? Circle;
  const color = STATUS_COLOR[state] ?? 'text-ink-faint';
  const label = STATUS_LABEL[state] ?? state;
  const pct = snapshot?.contextPercent ?? 0;
  const isSelected = selectedWt === wt.path;
  const isActive = state === 'generating' || state === 'thinking';
  const isChild = depth > 0;

  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.setData('text/agent-path', wt.path); e.dataTransfer.effectAllowed = 'move'; }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
      onDrop={(e) => {
        e.preventDefault();
        const draggedPath = e.dataTransfer.getData('text/agent-path');
        if (draggedPath && draggedPath !== wt.path) {
          void useStore.getState().setSubagent(draggedPath, wt.path).then(() => {
            useStore.getState().showToast(`已将「${nameFor(draggedPath)}」移到「${name}」下`, 'ok');
          });
        }
      }}
      onContextMenu={(e) => {
        // 右键看板 agent → 选中 + 触发 SessionsPanel 的上下文菜单
        e.preventDefault();
        onSelect(wt.path);
        // 派发右键事件让 SessionsPanel 的 SessionCard 捕获
        window.dispatchEvent(new CustomEvent('kiln:board-context-menu', {
          detail: { worktreePath: wt.path, clientX: e.clientX, clientY: e.clientY },
        }));
      }}
    >
      <button
        role="treeitem"
        aria-selected={isSelected}
        aria-label={`Agent ${name}，状态 ${label}，上下文 ${pct}%${snapshot?.cost ? `，成本 $${snapshot.cost.toFixed(2)}` : ''}${children.length > 0 ? `，${children.length} 个子 agent` : ''}`}
        aria-expanded={children.length > 0}
        tabIndex={isSelected ? 0 : -1}
        className={`group relative flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left transition-all duration-200 ${
          isSelected ? 'bg-accent/10 shadow-[inset_2px_0_0_0] shadow-accent' : 'hover:bg-bg-hover hover:translate-x-0.5'
        } ${isActive ? 'animate-breathe-soft' : ''} cursor-grab active:cursor-grabbing active:scale-[0.98] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/50`}
        style={{ marginLeft: depth * 12 }}
        onClick={() => onSelect(wt.path)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(wt.path); }
        }}
        title={`${name} · ${label}（拖拽可重新编排父子关系）`}
      >
        {/* 状态图标——状态变化时平滑过渡颜色 */}
        <Icon size={10} className={`shrink-0 ${color} transition-colors duration-300 ${isActive ? 'animate-pulse-dot' : ''}`} />
        {/* 名称 */}
        <span className={`min-w-0 flex-1 truncate text-2xs font-medium transition-colors duration-200 ${isSelected ? 'text-ink' : 'text-ink-dim'}`}>
          {name}
          {isChild && <span className="ml-1 rounded bg-accent/15 px-0.5 text-3xs text-accent">子</span>}
        </span>
        {/* 进度条——颜色随 context 平滑过渡 */}
        <div className="h-0.5 w-10 shrink-0 overflow-hidden rounded-full bg-ink-faint/20" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div
            className={`h-full rounded-full transition-all duration-700 ease-out ${isActive ? 'bg-accent' : pct > 80 ? 'bg-warn' : 'bg-ink-faint/50'}`}
            style={{ width: `${Math.max(3, pct)}%` }}
          />
        </div>
        {/* 成本 */}
        {snapshot && snapshot.cost > 0 && (
          <span className="shrink-0 font-mono text-3xs tabular-nums text-ink-faint/60">
            ${snapshot.cost.toFixed(2)}
          </span>
        )}
        {/* 悬停快捷操作（超越 Codex：hover 即可操作，无需右键菜单） */}
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
          <button
            className="rounded p-0.5 text-ink-faint transition-base hover:bg-bg-elev hover:text-accent"
            title={`为 ${name} 派生子 agent`}
            onClick={(e) => { e.stopPropagation(); onSelect(wt.path); window.dispatchEvent(new CustomEvent('kiln:spawn-subagents')); }}
          >
            <Plus size={9} />
          </button>
          {depth > 0 && (
            <button
              className="rounded p-0.5 text-ink-faint transition-base hover:bg-bg-elev hover:text-ok"
              title={`合并 ${wt.branch} 到主线`}
              onClick={(e) => {
                e.stopPropagation();
                const s = useStore.getState();
                if (!s.selectedRepoPath) return;
                void api.git.mergeBranch({ repoPath: s.selectedRepoPath, branch: wt.branch, noFf: true, message: `Merge ${wt.branch}` }).then((res) => {
                  s.showToast(res.ok ? `已合并 ${wt.branch}` : res.conflict ? '合并冲突，已回退' : '合并失败', res.ok ? 'ok' : 'warn');
                });
              }}
            >
              <GitMerge size={9} />
            </button>
          )}
          <button
            className="rounded p-0.5 text-ink-faint transition-base hover:bg-bg-elev hover:text-err"
            title={`结束 ${name} 会话`}
            onClick={(e) => { e.stopPropagation(); void api.session.stopByWorktree(wt.path).then(() => useStore.getState().showToast(`已结束 ${name}`, 'ok')); }}
          >
            <Square size={9} />
          </button>
        </div>
        {/* 悬停展开详情卡片（超越 Codex：hover 即看完整状态，无需点击） */}
        <div className="pointer-events-none absolute left-0 top-full z-50 hidden min-w-48 rounded-lg border border-line bg-bg-panel p-2 shadow-2xl group-hover:block">
          <div className="mb-1 flex items-center gap-1.5">
            <Icon size={11} className={color} />
            <span className="text-xs font-semibold text-ink">{name}</span>
            <span className={`ml-auto rounded px-1 text-3xs ${color} bg-bg-elev`}>{label}</span>
          </div>
          <div className="space-y-0.5 text-3xs text-ink-faint">
            <div className="flex justify-between"><span>分支</span><span className="font-mono text-ink-dim">{wt.branch.slice(0, 20)}</span></div>
            <div className="flex justify-between"><span>上下文</span><span className={`font-mono ${pct > 80 ? 'text-warn' : 'text-ink-dim'}`}>{pct}%</span></div>
            {snapshot && snapshot.tokens > 0 && (
              <div className="flex justify-between"><span>Tokens</span><span className="font-mono text-ink-dim">{(snapshot.tokens / 1000).toFixed(1)}k</span></div>
            )}
            {snapshot && snapshot.cost > 0 && (
              <div className="flex justify-between"><span>成本</span><span className="font-mono text-ink-dim">${snapshot.cost.toFixed(3)}</span></div>
            )}
            <div className="flex justify-between"><span>HEAD</span><span className="font-mono text-ink-dim">{(wt.head ?? '').slice(0, 8)}</span></div>
            {children.length > 0 && (
              <div className="flex justify-between"><span>子 agent</span><span className="text-ink-dim">{children.length}</span></div>
            )}
          </div>
          {/* 能力画像（超越 Codex：自动推断 agent 擅长的任务类型） */}
          {(() => {
            const tags = inferCapabilityTags(wt.branch, snapshot?.activity);
            if (tags.length === 0) return null;
            return (
              <div className="mt-1.5 border-t border-line/50 pt-1">
                <div className="mb-0.5 text-3xs font-medium text-ink-faint/60">能力画像</div>
                <div className="flex flex-wrap gap-0.5">
                  {tags.map((tag) => (
                    <span key={tag} className="rounded bg-accent/10 px-1 py-0.5 text-3xs text-accent/80">{tag}</span>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      </button>
      {/* 子 agent */}
      {children.length > 0 && (
        <div className="mt-0.5 space-y-0.5 border-l border-line/30" style={{ marginLeft: depth * 12 + 6 }}>
          {children.map((child) => (
            <TeamNode
              key={child.path}
              wt={child}
              name={nameFor(child.path)}
              snapshot={snapshots[child.path]}
              children={childrenOf[child.path] ?? []}
              childrenOf={childrenOf}
              nameFor={nameFor}
              snapshots={snapshots}
              selectedWt={selectedWt}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 协作图谱摘要：可视化 agent 间的通信频次和方向。
 * 超越 Codex：Codex 的并行 agent 无原生协调（#3898），更无通信图谱。
 * 分析 agentMessages，统计每对 from→to 的消息数，显示为方向流摘要。
 */
function CollaborationGraph() {
  const messages = useStore((s) => s.agentMessages);
  const labels = useStore((s) => s.labels);
  const [expanded, setExpanded] = useState(false);
  const nameFor = (p: string) => labels?.[p] ?? p.split('/').pop() ?? p;

  if (messages.length === 0) return null;

  // 统计通信对：from→to 的消息数
  const pairs: Record<string, number> = {};
  for (const msg of messages) {
    const key = `${msg.fromName || nameFor(msg.fromPath)} → ${msg.toPath ? nameFor(msg.toPath) : 'lead'}`;
    pairs[key] = (pairs[key] ?? 0) + 1;
  }
  const sortedPairs = Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxCount = sortedPairs[0]?.[1] ?? 1;

  return (
    <div className="mt-1 border-t border-line/50 pt-1">
      <button
        className="flex w-full items-center gap-1 px-0.5 text-2xs text-ink-faint transition-base hover:text-ink-dim"
        onClick={() => setExpanded((e) => !e)}
      >
        {expanded ? <ChevronDown size={9} /> : <ChevronRight size={9} />}
        <GitBranch size={9} />
        <span>协作图谱</span>
        <span className="text-ink-faint/50">{Object.keys(pairs).length} 条链路</span>
      </button>
      {expanded && (
        <div className="mt-0.5 space-y-0.5">
          {sortedPairs.map(([pair, count]) => (
            <div key={pair} className="flex items-center gap-1 px-1 text-3xs">
              <span className="min-w-0 flex-1 truncate text-ink-dim">{pair}</span>
              <div className="h-0.5 w-8 shrink-0 overflow-hidden rounded-full bg-ink-faint/15">
                <div className="h-full rounded-full bg-accent/60 transition-all duration-500" style={{ width: `${(count / maxCount) * 100}%` }} />
              </div>
              <span className="shrink-0 font-mono tabular-nums text-ink-faint/50">{count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 编排历史时间线：按时间顺序展示完整团队执行记录。
 * 超越 Codex：Codex 无编排历史回放或时间线。
 * 显示所有 agentMessages 的完整时间线（不限最近 5/10 条）。
 */
function HistoryTimeline() {
  const messages = useStore((s) => s.agentMessages);
  const labels = useStore((s) => s.labels);
  const [expanded, setExpanded] = useState(false);
  const nameFor = (p: string) => labels?.[p] ?? p.split('/').pop() ?? p;

  if (messages.length === 0) return null;

  // 全部消息按时间正序（旧→新），最多显示 30 条
  const timeline = [...messages].slice(-30);

  const kindColor: Record<string, string> = {
    report_done: 'text-ok',
    report_progress: 'text-ink-faint',
    request_decision: 'text-err',
    patrol: 'text-accent',
    completion: 'text-ok',
  };

  return (
    <div className="mt-1 border-t border-line/50 pt-1">
      <button
        className="flex w-full items-center gap-1 px-0.5 text-2xs text-ink-faint transition-base hover:text-ink-dim"
        onClick={() => setExpanded((e) => !e)}
      >
        {expanded ? <ChevronDown size={9} /> : <ChevronRight size={9} />}
        <span className="font-mono">⏱</span>
        <span>历史时间线</span>
        <span className="text-ink-faint/50">{messages.length} 条记录</span>
      </button>
      {expanded && (
        <div className="mt-0.5 max-h-40 space-y-px overflow-y-auto border-l border-line/30 pl-1.5">
          {timeline.map((msg) => {
            const color = kindColor[msg.kind] ?? 'text-ink-faint';
            const time = new Date(msg.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            return (
              <div key={msg.id} className="flex items-start gap-1 text-3xs">
                <span className="shrink-0 font-mono text-ink-faint/40">{time}</span>
                <span className={`shrink-0 ${color}`}>●</span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium text-ink-dim">{nameFor(msg.fromPath)}</span>
                  <span className={`ml-1 ${color}`}>{msg.text.slice(0, 50)}</span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * 能力画像推断：从 agent 的分支名和活动历史推断其擅长的任务类型。
 * 超越 Codex：Codex 不跟踪 agent 的能力画像。
 */
function inferCapabilityTags(branch: string, activity?: { kind: string; target?: string } | null): string[] {
  const tags: string[] = [];
  const b = branch.toLowerCase();
  if (/front|ui|component|page|view|css|tailwind|react|vue/.test(b)) tags.push('前端');
  if (/back|api|server|endpoint|database|model|schema|graphql/.test(b)) tags.push('后端');
  if (/test|spec|e2e|jest|vitest|cypress|pytest/.test(b)) tags.push('测试');
  if (/doc|readme|changelog|guide|tutorial/.test(b)) tags.push('文档');
  if (/refactor|cleanup|optimi[sz]e|perf/.test(b)) tags.push('重构');
  if (/fix|bug|patch|hotfix/.test(b)) tags.push('修复');
  if (/auth|login|token|session|password|security/.test(b)) tags.push('安全');
  if (/deploy|ci\/?cd|docker|k8s|infra/.test(b)) tags.push('部署');
  if (/sub|child/.test(b)) tags.push('子 agent');
  if (activity?.target) {
    const t = activity.target.toLowerCase();
    if (/\.test\.|\.spec\./.test(t) && !tags.includes('测试')) tags.push('测试');
    if (/\.md$/.test(t) && !tags.includes('文档')) tags.push('文档');
  }
  return tags.slice(0, 4);
}
