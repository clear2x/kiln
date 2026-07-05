// src/renderer/src/components/TerminalPane.tsx
// 单个终端面板：挂载时在指定 worktree 启动 agent，渲染 xterm.js 全真终端，
// 输入输出双向流通；显示状态头部（分支/运行状态/重启）+ 实时活动条 + diff/PR 入口。
import { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { useTerminalSession } from '../hooks/useTerminalSession';
import { ActivityClassifier } from '../lib/activity';
import { SessionStateClassifier } from '../lib/session-state';
import { detectSubagentSpawn } from '../lib/subagent-detect';
import { useSessionStates } from '../store/useSessionStates';
import { ActivityBar } from './ActivityBar';
import { DiffView } from './DiffView';
import { PrPanel } from './PrPanel';
import { ToolkitPanel } from './ToolkitPanel';
import { NotePanel } from './NotePanel';
import { TablePanel } from './TablePanel';
import { ReportPanel } from './ReportPanel';
import { SlashCommandBar } from './SlashCommandBar';
import { SteeringBar } from './SteeringBar';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { Activity, DiffStat } from '@shared/types';
import { RotateCw, Square, GitCompareArrows, GitPullRequest, Pencil, Wrench, Maximize2, Minimize2, AlertTriangle, Settings2, Sparkles, StickyNote, Table2, FileBarChart2, ChevronDown } from 'lucide-react';
import '@xterm/xterm/css/xterm.css';

export function TerminalPane({
  worktreePath,
  label,
  active,
  focused,
  onFocus,
  onUnfocus,
  compact = false,
}: {
  worktreePath: string;
  label: string;
  active: boolean;
  focused?: boolean;
  onFocus?: () => void;
  onUnfocus?: () => void;
  /** 嵌入模式（中区 ContentStage 用）：隐藏头部按钮组与内嵌 overlay，只留终端+状态行。
   *  Notes/Table/Report/Diff 由 ContentStage 的 tab 负责。 */
  compact?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const classifierRef = useRef<ActivityClassifier>(new ActivityClassifier());
  const stateClassifierRef = useRef<SessionStateClassifier | null>(null);
  const setSnapshot = useSessionStates((s) => s.setSnapshot);
  const clearSnapshot = useSessionStates((s) => s.clearSnapshot);
  // 订阅自身 agent 状态：用于呼吸光判定（详见 session 声明后）。
  const myState = useSessionStates((s) => s.snapshots[worktreePath]?.state);

  const [activity, setActivity] = useState<Activity | null>(null);
  const [overlay, setOverlay] = useState<null | 'diff' | 'pr' | 'toolkit' | 'note' | 'table' | 'report'>(null);
  const [diffStat, setDiffStat] = useState<DiffStat | null>(null);
  const [baseBranch, setBaseBranch] = useState('main');

  // 自定义显示名（会话重命名）
  const customLabel = useStore((s) => s.labels?.[worktreePath]);
  const renameLabel = useStore((s) => s.renameLabel);
  const [editing, setEditing] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [scrolledUp, setScrolledUp] = useState(false);
  const displayLabel = customLabel ?? label;
  // 查当前 worktree 是否是某父 agent 的子（用于面包屑「← 父 agent」链接）
  const parentPath = useStore((s) => s.subagents[worktreePath]);
  // 子 agent（有父）= 自主模式：启动时传 autonomous，main 进程追加 --dangerously-skip-permissions。
  const isAutonomous = !!parentPath;
  const parentLabel = useStore((s) => {
    const p = s.subagents[worktreePath];
    if (!p) return null;
    return s.labels?.[p] ?? s.worktrees.find((w) => w.path === p)?.branch ?? null;
  });
  const selectWorktree = useStore((s) => s.selectWorktree);
  const editInputRef = useRef<HTMLInputElement>(null);

  const startEdit = () => {
    setDraftLabel(displayLabel);
    setEditing(true);
    setTimeout(() => editInputRef.current?.select(), 0);
  };
  const commitEdit = () => {
    const v = draftLabel.trim();
    setEditing(false);
    if (v && v !== label) void renameLabel(worktreePath, v);
    else if (!v) void useStore.getState().renameLabel(worktreePath, ''); // 清空→回退默认
  };

  // writeTerm: 把 PTY 输出写入 xterm，同时喂给活动分类器 + 状态分类器 + subagent 检测
  const writeTermRef = useRef<(data: string) => void>(() => {});
  writeTermRef.current = (data: string) => {
    termRef.current?.write(data);
    const a = classifierRef.current.feed(data);
    if (a) setActivity(a);
    stateClassifierRef.current?.feed(data);
    if (a) stateClassifierRef.current?.setActivity(a);
    // 自动检测派生子 agent：命中且 childId 对应一个已知 worktree → 建父子关系
    const sig = detectSubagentSpawn(data);
    if (sig) {
      const trees = useStore.getState().worktrees;
      const child = trees.find((t) => t.branch === sig.childId || t.path.endsWith(sig.childId));
      if (child && child.path !== worktreePath) {
        const cur = useStore.getState().subagents;
        if (!cur[child.path]) void useStore.getState().setSubagent(child.path, worktreePath);
      }
    }
  };

  const session = useTerminalSession((data) => writeTermRef.current(data));

  // 呼吸光：与 SessionsPanel 一致——所有「还活着」的 agent 都呼吸（用户明确要求：
  // 「所有处于活动的agent…边框都要有淡淡的呼吸光」）。alive = PTY 在跑且状态非终态。
  // - generating/thinking：明显脉动（animate-breathe）
  // - idle/userInput/ready/needsAttention：淡心跳（animate-breathe-soft）
  // - finished/ended 或进程已退出：不发光
  const alive = myState === 'generating' || myState === 'thinking' || myState === 'idle'
    || myState === 'userInput' || myState === 'ready' || myState === 'needsAttention'
    || myState === undefined; // 终端刚 mount、快照还没推上来时按 alive 处理（避免冷启动无光）
  const breathingStrong = myState === 'generating' || myState === 'thinking';
  const sessionRunning = session.state.status === 'running' || session.state.status === 'starting';
  const breatheClass = !sessionRunning || !alive
    ? ''
    : breathingStrong ? 'animate-breathe' : 'animate-breathe-soft';

  // 取默认分支（用于 PR base）
  useEffect(() => {
    // worktree 的父仓库路径：git rev-parse --git-common-dir 在渲染端不可用，
    // 这里用约定：worktree 路径形如 <repo>-<branch>，baseBranch 来自设置/探测。
    // 简化：直接默认 main，PR 面板允许用户改。这里只设默认值。
    setBaseBranch('main');
  }, []);

  // 初始化 xterm + 自动启动会话（仅一次）
  useEffect(() => {
    if (!containerRef.current) return;
    classifierRef.current.reset();
    setActivity(null);
    // 初始化细粒度状态分类器
    stateClassifierRef.current = new SessionStateClassifier(() => {}, useStore.getState().settings.agent.command);
    stateClassifierRef.current.start();

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: "'SF Mono', Menlo, monospace",
      fontSize: 13,
      theme: {
        background: '#282A35', // 与面板底统一（terminals.png 实测），非近黑
        foreground: '#EBEBEB', // 与 UI 主文字统一
        cursor: '#CA7C5E', // 陶土橙强调
        selectionBackground: '#CA7C5E55',
        black: '#282A35',
        brightBlack: '#5C5E62',
      },
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    term.open(containerRef.current);
    try {
      fit.fit();
    } catch {
      // 容器还未布局
    }
    termRef.current = term;
    fitRef.current = fit;

    // 滚动检测：用户向上滚动时显示「回到底部」按钮
    const viewport = containerRef.current?.querySelector('.xterm-viewport');
    const onScroll = () => {
      if (!viewport) return;
      const el = viewport as HTMLElement;
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      setScrolledUp(!atBottom);
    };
    viewport?.addEventListener('scroll', onScroll);

    const disp = term.onData((data) => {
      void session.writeInput(data);
    });
    const resizeDisp = term.onResize(({ cols, rows }) => {
      void session.resize(cols, rows);
    });

    void session.start(worktreePath, label, { autonomous: isAutonomous }).then(async (ok) => {
      if (ok && term.cols && term.rows) void session.resize(term.cols, term.rows);
      // 历史回放：如果该 worktree 之前有会话历史（remount 场景），写入 xterm。
      // 这样切走再切回终端时，用户能看到之前的输出，而不是空白。
      try {
        const history = await api.session.getHistoryByWorktree(worktreePath);
        if (history && history.length > 10) {
          // 只回放最后 ~4000 字符（避免大量历史撑爆 xterm）
          const tail = history.slice(-4000);
          term.write(tail);
        }
      } catch {
        // 无历史或获取失败——正常，新会话
      }
    });
    // 确保 worktree 有工具引导（CLAUDE.md/AGENTS.md 告诉 AI 优先用 spawn_subagents 工具）。
    // 失败静默（引导是增强，不阻断终端）。
    void api.kiln.ensureToolGuide(worktreePath).catch(() => {});

    return () => {
      viewport?.removeEventListener('scroll', onScroll);
      disp.dispose();
      resizeDisp.dispose();
      // 不在卸载时 stop session！PTY 进程独立于 UI 组件生命周期——
      // 切视图、点文件、超过 mount 上限被卸载时，agent 进程应继续后台运行。
      // 杀进程的唯一入口：右键「End Session」/「End Session & Remove Worktree」（走 stopByWorktree）。
      term.dispose();
      termRef.current = null;
      // 不 clearSnapshot——卸载后 Patrol/Watchdog 仍需该 agent 的最后状态来巡查。
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worktreePath]);

  // 定时把细粒度状态快照推到全局 store（供 SessionsPanel 渲染）
  useEffect(() => {
    const tick = () => {
      const cls = stateClassifierRef.current;
      if (!cls) return;
      // 同步进程退出态
      if (session.state.status === 'exited' && session.state.exitCode != null) {
        cls.onExit(session.state.exitCode);
      }
      const snap = cls.snapshot();
      setSnapshot(worktreePath, {
        state: snap.state,
        contextPercent: snap.contextPercent,
        tokens: snap.tokens,
        cost: snap.cost,
        activity: snap.activity,
      });
    };
    // 可见时 700ms 轮询；不可见时降到 3000ms（减少隐藏终端的 CPU 开销）。
    // 仍需保持低频轮询以更新退出态等（用户可能切回来看状态）。
    const iv = setInterval(tick, active ? 700 : 3000);
    return () => clearInterval(iv);
  }, [worktreePath, setSnapshot, session, active]);

  // 打开 diff/PR overlay 前刷新 diffStat
  useEffect(() => {
    if (overlay && worktreePath) {
      api.diff
        .stat(worktreePath)
        .then(setDiffStat)
        .catch(() => setDiffStat(null));
    }
  }, [overlay, worktreePath]);

  // 当本 pane 被选中（active 从 false→true，常驻模式下从隐藏切到显示）时重新 fit。
  // 因为隐藏态（opacity-0）下 xterm 的 fit 可能算到旧尺寸；切回显示时刷新一次避免错位。
  useEffect(() => {
    if (active) {
      try { fitRef.current?.fit(); } catch { /* ignore */ }
      // 自动聚焦终端：选中即聚焦，用户立即可打字（终端原生体验）。
      // 仅当当前焦点不在 input/textarea 上时才抢焦点（不打断用户在重命名/过滤框里的输入）。
      const ae = document.activeElement;
      const typingSomewhere = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
      if (!typingSomewhere) {
        // xterm 的 textarea 是真正接收键盘输入的元素
        const ta = containerRef.current?.querySelector('.xterm-helper-textarea') as HTMLTextAreaElement | null;
        ta?.focus();
      }
    }
  }, [active]);

  // 容器尺寸变化时重新 fit
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      try {
        fitRef.current?.fit();
      } catch {
        // ignore
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const status = session.state.status;
  const agentMissing = session.state.agentMissing;
  const dotColor =
    status === 'running' ? 'bg-active' : status === 'starting' ? 'bg-warn' : 'bg-err';
  const running = status === 'running';

  return (
    <div
      className={`group relative flex h-full flex-col overflow-hidden bg-bg-panel/78 transition-base ${
        compact
          ? 'rounded ' + (active ? 'ring-1 ring-inset ring-accent/40' : '')
          : 'rounded border ' + (active ? 'border-accent/60' : 'border-line hover:border-ink-faint/40')
      } ${breatheClass}`}
    >
      {/* 头部：compact 时只显示状态点+标签+少量操作；非 compact 显示完整按钮组 */}
      <div className="flex h-7 shrink-0 items-center gap-2 border-b border-line/70 bg-bg-panel/60 px-2.5">
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor} ${running ? 'animate-pulse-dot' : ''}`}
        />
        {editing ? (
          <input
            ref={editInputRef}
            className="min-w-0 flex-1 rounded bg-black/40 px-1 text-xs text-ink outline-none ring-1 ring-accent"
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitEdit();
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <>
            <span
              className="truncate text-xs font-medium text-ink"
              onDoubleClick={startEdit}
              title="双击重命名"
            >
              {displayLabel}
            </span>
            {/* 面包屑：子 agent 显示「← 父 agent」链接，点击切回父 */}
            {parentPath && parentLabel && (
              <button
                className="flex shrink-0 items-center gap-0.5 text-2xs text-ink-faint transition-base hover:text-accent"
                onClick={() => selectWorktree(parentPath)}
                title={`切换到父 agent：${parentLabel}`}
              >
                ← {parentLabel}
              </button>
            )}
          </>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          {!compact && (
            <HeaderButton title="重命名（双击）" onClick={startEdit} hoverText="hover:text-ink">
              <Pencil size={12} />
            </HeaderButton>
          )}
          {!compact && (focused ? (
            <HeaderButton title="取消聚焦（Esc）" onClick={() => onUnfocus?.()} hoverText="hover:text-ink">
              <Minimize2 size={12} />
            </HeaderButton>
          ) : (
            <HeaderButton title="聚焦" onClick={() => onFocus?.()} hoverText="hover:text-ink">
              <Maximize2 size={12} />
            </HeaderButton>
          ))}
          {!compact && (
            <>
              <HeaderButton title="查看改动" onClick={() => setOverlay('diff')} hoverText="hover:text-ink">
                <GitCompareArrows size={13} />
              </HeaderButton>
              <HeaderButton title="工具箱" onClick={() => setOverlay('toolkit')} hoverText="hover:text-ink">
                <Wrench size={12} />
              </HeaderButton>
              <HeaderButton title="笔记" onClick={() => setOverlay('note')} hoverText="hover:text-ink">
                <StickyNote size={13} />
              </HeaderButton>
              <HeaderButton title="表格" onClick={() => setOverlay('table')} hoverText="hover:text-ink">
                <Table2 size={13} />
              </HeaderButton>
              <HeaderButton title="报告" onClick={() => setOverlay('report')} hoverText="hover:text-ink">
                <FileBarChart2 size={13} />
              </HeaderButton>
              <HeaderButton title="拉取请求" onClick={() => setOverlay('pr')} hoverText="hover:text-accent">
                <GitPullRequest size={13} />
              </HeaderButton>
            </>
          )}
          {status === 'exited' && (
            <HeaderButton
              title="重启会话"
              onClick={() => {
                classifierRef.current.reset();
                setActivity(null);
                void session.restart();
              }}
              hoverText="hover:text-ink"
            >
              <RotateCw size={12} />
            </HeaderButton>
          )}
          {running && (
            <HeaderButton title="停止会话" onClick={() => void session.stop()} hoverText="hover:text-err">
              <Square size={11} />
            </HeaderButton>
          )}
        </span>
      </div>

      <ActivityBar activity={activity} running={running} />

      <div className="relative min-h-0 flex-1 overflow-hidden p-1">
        <div ref={containerRef} className="h-full w-full" />
        {/* Slash 命令栏：点击直接向 agent 发送命令（对齐 Codex 的 / 命令体验）。
            Codex 有 29+ slash 命令；Kiln 提供最常用的快捷操作。 */}
        <SlashCommandBar worktreePath={worktreePath} running={running} />
        {/* Mid-turn steering：agent 活动时显示快捷引导栏（对齐 Codex 的 steering UX）。 */}
        <SteeringBar worktreePath={worktreePath} />
        {/* 滚动到底部浮动按钮：用户向上滚动时显示 */}
        {scrolledUp && (
          <button
            className="absolute bottom-3 right-3 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-line bg-bg-panel/90 text-ink-faint shadow-lg transition-base hover:text-ink hover:bg-bg-elev animate-scale-in"
            onClick={() => {
              termRef.current?.scrollToBottom();
              setScrolledUp(false);
            }}
            title="回到底部"
            aria-label="回到底部"
          >
            <ChevronDown size={15} />
          </button>
        )}
        {agentMissing && (
          <div className="absolute inset-0 flex animate-fade-in items-center justify-center bg-black/80 p-4">
            <div className="max-w-xs text-center">
              <AlertTriangle size={22} className="mx-auto mb-2 text-warn" />
              <p className="text-sm font-medium text-ink">Agent 不可用</p>
              <p className="mt-1.5 break-words font-mono text-2xs text-ink-dim">
                {agentMissing.hint}
              </p>
              <div className="mt-3 flex items-center justify-center gap-2">
                <button
                  className="flex items-center gap-1 rounded bg-bg-elev px-2.5 py-1 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('kiln:open-settings'))
                  }
                >
                  <Settings2 size={12} /> 打开设置
                </button>
                <button
                  className="flex items-center gap-1 rounded bg-bg-elev px-2.5 py-1 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                  onClick={async () => {
                    // 切到 demo agent 并重启
                    await useStore.getState().setAgentConfig('demo', []);
                    void session.restart();
                  }}
                >
                  <Sparkles size={12} /> 试用 demo
                </button>
                <button
                  className="flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-xs text-black transition-base hover:bg-accent/90"
                  onClick={async () => {
                    const check = await session.recheckAgent();
                    if (check?.available) void session.restart();
                  }}
                >
                  <RotateCw size={12} /> 重试
                </button>
              </div>
            </div>
          </div>
        )}
        {status === 'exited' && !agentMissing && (
          <div className="absolute inset-0 flex animate-fade-in items-center justify-center bg-black/70">
            <div className="text-center">
              <p className="text-xs text-ink-faint">
                会话已退出
                {session.state.exitCode != null ? ` (code ${session.state.exitCode})` : ''}
              </p>
              <button
                className="mt-2 flex items-center gap-1 rounded bg-bg-elev px-2 py-1 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                onClick={() => void session.restart()}
              >
                <RotateCw size={12} /> Restart
              </button>
            </div>
          </div>
        )}

        {overlay === 'diff' && (
          <DiffView worktreePath={worktreePath} onClose={() => setOverlay(null)} />
        )}
        {overlay === 'pr' && (
          <PrPanel
            worktreePath={worktreePath}
            branch={label}
            baseBranch={baseBranch}
            diffStat={diffStat}
            onClose={() => setOverlay(null)}
          />
        )}
        {overlay === 'toolkit' && (
          <ToolkitPanel worktreePath={worktreePath} onClose={() => setOverlay(null)} />
        )}
        {overlay === 'note' && (
          <NotePanel worktreePath={worktreePath} onClose={() => setOverlay(null)} />
        )}
        {overlay === 'table' && (
          <TablePanel worktreePath={worktreePath} onClose={() => setOverlay(null)} />
        )}
        {overlay === 'report' && (
          <ReportPanel worktreePath={worktreePath} branch={label} onClose={() => setOverlay(null)} />
        )}
      </div>
    </div>
  );
}

/** 终端头部小按钮：统一 hover 过渡 + 透明度（默认弱、悬停显）。 */
function HeaderButton({
  children,
  title,
  onClick,
  hoverText = 'hover:text-ink',
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  hoverText?: string;
}) {
  return (
    <button
      className={`rounded p-0.5 text-ink-faint opacity-0 transition-base hover:bg-bg-elev group-hover:opacity-100 ${hoverText}`}
      onClick={onClick}
      title={title}
    >
      {children}
    </button>
  );
}

