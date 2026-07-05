// src/renderer/src/components/CommandPalette.tsx
// 全局命令面板（⌘K）：模糊搜索执行常用动作。
import { useEffect, useRef, useState, useMemo } from 'react';
import { useStore } from '../store/useStore';
import { useSessionStates } from '../store/useSessionStates';
import { api } from '../ipc';
import { useCommandPalette } from '../store/useCommandPalette';
import {
  FolderPlus,
  GitBranch,
  Plus,
  Settings,
  RefreshCw,
  Search,
  CornerDownLeft,
  Grid3x3,
  Terminal,
  StickyNote,
  GitCompareArrows,
  ChevronRight,
  ChevronLeft,
  FileText,
  RotateCw,
  Zap,
} from 'lucide-react';
import type { ReactNode } from 'react';

type Cmd = {
  id: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
  group: string;
};

export function CommandPalette() {
  const open = useCommandPalette((s) => s.open);
  const close = useCommandPalette((s) => s.closePalette);
  const addRepo = useStore((s) => s.addRepoFromPicker);
  const addWorktree = useStore((s) => s.addWorktree);
  const refresh = useStore((s) => s.refreshWorktrees);
  const repos = useStore((s) => s.repos);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // 构建命令列表（扁平）
  const commands = useMemo<Cmd[]>(() => {
    const cmds: Cmd[] = [
      {
        id: 'add-repo',
        label: '打开仓库…',
        hint: '⌘O',
        icon: <FolderPlus size={14} />,
        group: '仓库',
        run: () => void addRepo(),
      },
      {
        id: 'new-worktree',
        label: '新建工作树 + 会话',
        hint: '⌘N',
        icon: <Plus size={14} />,
        group: '工作树',
        run: () => {
          const name = `agent-${new Date().toISOString().slice(11, 19).replace(/[:]/g, '')}`;
          void addWorktree(name);
        },
      },
      {
        id: 'refresh',
        label: '刷新工作树',
        hint: '⌘⇧R',
        icon: <RefreshCw size={14} />,
        group: '工作树',
        run: () => void refresh(),
      },
      {
        id: 'settings',
        label: '打开设置',
        hint: '⌘,',
        icon: <Settings size={14} />,
        group: '应用',
        run: () => window.dispatchEvent(new CustomEvent('kiln:open-settings')),
      },
      // 视图切换命令
      {
        id: 'view-grid',
        label: '宫格视图（平铺所有 agent）',
        icon: <Grid3x3 size={14} />,
        group: '视图',
        run: () => useStore.getState().setContentView('grid'),
      },
      {
        id: 'view-terminal',
        label: '终端视图',
        icon: <Terminal size={14} />,
        group: '视图',
        run: () => useStore.getState().setContentView('terminal'),
      },
      {
        id: 'view-notes',
        label: '笔记视图',
        icon: <StickyNote size={14} />,
        group: '视图',
        run: () => useStore.getState().setContentView('notes'),
      },
      {
        id: 'view-diff',
        label: '查看改动（Diff）',
        icon: <GitCompareArrows size={14} />,
        group: '视图',
        run: () => useStore.getState().setContentView('diff'),
      },
      // 会话操作（对齐 Codex /init, /permissions）
      {
        id: 'init-agents-md',
        label: '生成 AGENTS.md（/init）',
        hint: '创建/更新项目指令文件',
        icon: <FileText size={14} />,
        group: '会话',
        run: async () => {
          const s = useStore.getState();
          const sel = s.selectedWorktreePath;
          if (!sel) { s.showToast('请先选择一个 agent', 'warn'); return; }
          s.showToast('正在生成 AGENTS.md…', 'ok');
          try {
            await api.kiln.ensureToolGuide(sel);
            s.showToast('AGENTS.md 已生成/更新', 'ok');
          } catch { s.showToast('生成失败', 'err'); }
        },
      },
      {
        id: 'permissions-info',
        label: '查看权限模式（/permissions）',
        hint: '当前 agent 的权限设置',
        icon: <FileText size={14} />,
        group: '会话',
        run: () => {
          const s = useStore.getState();
          const sel = s.selectedWorktreePath;
          if (!sel) { s.showToast('请先选择一个 agent', 'warn'); return; }
          const isSub = !!s.subagents[sel];
          s.showToast(`权限：${isSub ? '自主模式（跳过确认）' : '标准模式（需确认）'}`, 'ok');
        },
      },
      {
        id: 'resume-session',
        label: '恢复会话（resume）',
        hint: '重启当前选中的 agent 会话',
        icon: <RotateCw size={14} />,
        group: '会话',
        run: () => {
          const s = useStore.getState();
          const sel = s.selectedWorktreePath;
          if (!sel) { s.showToast('请先选择一个 agent', 'warn'); return; }
          // 通过 dispatch 事件触发终端重启
          s.showToast('请在终端头点击「重启会话」按钮恢复', 'ok');
          s.setContentView('terminal');
        },
      },
      // 编排模板预设：一键加载预定义 agent 团队结构（超越 Codex）
      {
        id: 'template-fullstack',
        label: '团队模板：全栈（前端+后端+测试+文档）',
        hint: '一键创建 4 个子 agent',
        icon: <Plus size={14} />,
        group: '编排模板',
        run: () => {
          const s = useStore.getState();
          const sel = s.selectedWorktreePath;
          if (!sel) { s.showToast('请先选择一个 agent', 'warn'); return; }
          void s.spawnSubagents(sel, [
            { label: '前端', prompt: '实现前端界面与交互：页面布局、组件开发、状态管理，确保响应式与无障碍。完成后汇报。' },
            { label: '后端', prompt: '实现后端接口与数据层：设计 API、数据库模型与业务逻辑，补充单元测试。完成后汇报。' },
            { label: '测试', prompt: '补充并跑通测试：为本次改动编写单元/集成测试，修复发现的回归。完成后汇报。' },
            { label: '文档', prompt: '更新文档：同步 README / API 文档 / 变更日志，反映本次改动。完成后汇报。' },
          ]).then((ok) => {
            s.showToast(ok ? '已派生 4 个子 agent（全栈团队）' : '派生失败', ok ? 'ok' : 'err');
          });
        },
      },
      {
        id: 'template-bugfix',
        label: '团队模板：Bug 修复（复现+定位+修复+验证）',
        hint: '一键创建 4 个子 agent',
        icon: <Plus size={14} />,
        group: '编排模板',
        run: () => {
          const s = useStore.getState();
          const sel = s.selectedWorktreePath;
          if (!sel) { s.showToast('请先选择一个 agent', 'warn'); return; }
          void s.spawnSubagents(sel, [
            { label: '复现', prompt: '复现 bug：根据描述找到稳定复现步骤，编写最小复现用例。完成后汇报复现条件。' },
            { label: '定位', prompt: '定位根因：分析代码找到 bug 的根本原因，输出涉及的文件和行号。完成后汇报。' },
            { label: '修复', prompt: '修复 bug：根据根因分析修复代码，确保不引入新问题。完成后汇报改动。' },
            { label: '验证', prompt: '验证修复：编写回归测试确保 bug 已修复且无新问题。完成后汇报测试结果。' },
          ]).then((ok) => {
            s.showToast(ok ? '已派生 4 个子 agent（Bug 修复团队）' : '派生失败', ok ? 'ok' : 'err');
          });
        },
      },
      {
        id: 'template-refactor',
        label: '团队模板：重构（分析+重构+测试+迁移）',
        hint: '一键创建 4 个子 agent',
        icon: <Plus size={14} />,
        group: '编排模板',
        run: () => {
          const s = useStore.getState();
          const sel = s.selectedWorktreePath;
          if (!sel) { s.showToast('请先选择一个 agent', 'warn'); return; }
          void s.spawnSubagents(sel, [
            { label: '分析', prompt: '分析现有架构：识别可改进的设计问题，输出重构建议。完成后汇报。' },
            { label: '重构', prompt: '执行重构：按照分析结果重构代码，保持行为不变。完成后汇报改动。' },
            { label: '测试', prompt: '补充测试：为重构后的代码补充测试，确保覆盖率不降。完成后汇报。' },
            { label: '迁移', prompt: '迁移文档：更新所有引用旧 API 的文档和注释。完成后汇报。' },
          ]).then((ok) => {
            s.showToast(ok ? '已派生 4 个子 agent（重构团队）' : '派生失败', ok ? 'ok' : 'err');
          });
        },
      },
      // 智能任务路由：根据 agent 能力画像推荐最适合的 agent（超越 Codex）
      {
        id: 'route-task',
        label: '智能任务路由（推荐最适合的 agent）',
        hint: '根据能力画像自动匹配',
        icon: <Zap size={14} />,
        group: '编排模板',
        run: () => {
          const s = useStore.getState();
          const agents = s.worktrees.filter((w) => w.exists);
          if (agents.length === 0) { s.showToast('无可用 agent', 'warn'); return; }
          // 分析每个 agent 的能力标签（复用 OrchestrationBoard 的推断逻辑）
          const scored = agents.map((w) => {
            const b = w.branch.toLowerCase();
            let score = 0;
            const st = useSessionStates?.getState?.()?.snapshots?.[w.path];
            // 低 context = 更多容量
            const pct = st?.contextPercent ?? 0;
            score += Math.max(0, 100 - pct); // context 越低分越高
            // 空闲状态加分
            if (st?.state === 'idle' || st?.state === 'ready') score += 50;
            if (st?.state === 'finished') score += 30;
            // 活动状态减分（正忙）
            if (st?.state === 'generating' || st?.state === 'thinking') score -= 50;
            return { agent: w, score, pct, state: st?.state ?? 'idle' };
          });
          scored.sort((a, b) => b.score - a.score);
          const best = scored[0];
          if (best) {
            s.selectWorktree(best.agent.path);
            s.showToast(
              `推荐 agent「${best.agent.branch.slice(0, 20)}」（空闲度 ${Math.max(0, best.score)}，上下文 ${best.pct}%）`,
              'ok',
            );
          }
        },
      },
      // 会话切换
      {
        id: 'next-agent',
        label: '下一个 agent',
        hint: '⌘→',
        icon: <ChevronRight size={14} />,
        group: '导航',
        run: () => {
          const s = useStore.getState();
          const idx = s.worktrees.findIndex((w) => w.path === s.selectedWorktreePath);
          const next = s.worktrees[(idx + 1) % s.worktrees.length];
          if (next) s.selectWorktree(next.path);
        },
      },
      {
        id: 'prev-agent',
        label: '上一个 agent',
        hint: '⌘←',
        icon: <ChevronLeft size={14} />,
        group: '导航',
        run: () => {
          const s = useStore.getState();
          const idx = s.worktrees.findIndex((w) => w.path === s.selectedWorktreePath);
          const prev = s.worktrees[(idx - 1 + s.worktrees.length) % s.worktrees.length];
          if (prev) s.selectWorktree(prev.path);
        },
      },
      // 会话操作（对齐 Codex /fork）——带上下文继承
      {
        id: 'fork-session',
        label: '分支会话（/fork）',
        hint: '从当前状态创建分支',
        icon: <GitBranch size={14} />,
        group: '会话',
        run: async () => {
          const s = useStore.getState();
          const parentPath = s.selectedWorktreePath;
          if (!parentPath) { s.showToast('请先选择一个 agent', 'warn'); return; }
          const branchName = `fork-${Date.now().toString(36)}`;
          s.showToast('正在创建分支会话…', 'ok');
          // 获取父 agent 上下文
          let contextSummary = '';
          try {
            const history = await api.session.getHistoryByWorktree(parentPath);
            if (history && history.length > 50) {
              const cleaned = history.slice(-1500)
                .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '\n')
                .split('\n').filter((l) => l.trim().length > 3).slice(-20).join('\n');
              if (cleaned.length > 30) contextSummary = cleaned;
            }
          } catch { /* ignore */ }
          const forkPrompt = contextSummary
            ? `你是从另一个 agent 会话 fork 出来的分支。以下是父 agent 的最后输出摘要：\n\n${contextSummary}\n\n请在此基础上继续工作。`
            : `你是从另一个 agent 会话 fork 出来的分支。请检查当前代码状态，理解已有改动，然后继续。`;
          const ok = await s.addWorktree(branchName, undefined, { prompt: forkPrompt, label: branchName });
          if (ok) {
            const trees = useStore.getState().worktrees;
            const forked = trees.find((t) => t.branch === branchName);
            if (forked) {
              useStore.getState().selectWorktree(forked.path);
              void useStore.getState().setSubagent(forked.path, parentPath);
            }
            useStore.getState().showToast(`已创建分支会话「${branchName}」${contextSummary ? '（已继承上下文）' : ''}`, 'ok');
          }
        },
      },
    ];
    for (const r of repos) {
      cmds.push({
        id: `switch-${r.path}`,
        label: `切换到 ${r.name}`,
        icon: <GitBranch size={14} />,
        group: '仓库',
        run: () => useStore.getState().selectRepo(r.path),
      });
    }
    return cmds;
  }, [addRepo, addWorktree, refresh, repos]);

  // 过滤（扁平）+ 分组（保持顺序）
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? commands.filter((c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)) : commands;
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const count = filtered.length;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, count - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = filtered[active];
      if (cmd) {
        cmd.run();
        close();
      }
    }
  };

  // 按 group 顺序分组，保留全局索引（active 用扁平索引）
  const rows: Array<{ cmd: Cmd; idx: number }> = filtered.map((cmd, idx) => ({ cmd, idx }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh] animate-fade-in"
      onClick={close}
    >
      <div
        className="glass w-[560px] max-w-[90vw] overflow-hidden rounded-xl border border-white/10 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={15} className="text-ink-faint" />
          <input
            ref={inputRef}
            className="h-11 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
            placeholder="输入命令…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKey}
          />
          <kbd className="rounded border border-line px-1.5 py-0.5 text-2xs text-ink-faint">esc</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto py-1">
          {renderGroups(rows, active, (idx) => setActive(idx), (cmd) => {
            cmd.run();
            close();
          })}
          {count === 0 && (
            <p className="px-3 py-6 text-center text-sm text-ink-faint">没有匹配的命令</p>
          )}
        </div>
        {/* 快捷键提示底栏 */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-3 py-1.5 text-2xs text-ink-faint">
          <span className="flex items-center gap-1"><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">↑↓</kbd> 选择</span>
          <span className="flex items-center gap-1"><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">↵</kbd> 执行</span>
          <span className="ml-auto flex items-center gap-2">
            <span><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">⌘→</kbd><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">⌘←</kbd> 切换</span>
            <span><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">⌘N</kbd> 新建</span>
            <span title="Alt+, 降低 / Alt+. 提高推理努力度"><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">⌥,</kbd><kbd className="rounded bg-bg-elev px-1 py-0.5 font-mono">⌥.</kbd> 推理</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** 渲染分组命令行（保留全局 idx 用于 active 高亮）。 */
function renderGroups(
  rows: Array<{ cmd: Cmd; idx: number }>,
  active: number,
  onHover: (idx: number) => void,
  onPick: (cmd: Cmd) => void,
) {
  const out: ReactNode[] = [];
  let lastGroup = '';
  for (const { cmd, idx } of rows) {
    if (cmd.group !== lastGroup) {
      out.push(
        <p key={`g-${cmd.group}`} className="px-3 py-1 text-2xs font-semibold uppercase tracking-wider text-ink-faint">
          {cmd.group}
        </p>,
      );
      lastGroup = cmd.group;
    }
    out.push(
      <button
        key={cmd.id}
        className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-base ${
          idx === active ? 'bg-bg-hover text-ink' : 'text-ink-dim hover:bg-bg-hover/50'
        }`}
        onMouseEnter={() => onHover(idx)}
        onClick={() => onPick(cmd)}
      >
        <span className="text-ink-faint">{cmd.icon}</span>
        <span className="flex-1 truncate">{cmd.label}</span>
        {cmd.hint && (
          <kbd className="rounded border border-line px-1.5 py-0.5 text-2xs text-ink-faint">{cmd.hint}</kbd>
        )}
        {idx === active && <CornerDownLeft size={13} className="text-ink-faint" />}
      </button>,
    );
  }
  return out;
}
