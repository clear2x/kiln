// src/renderer/src/components/ContentStage.tsx
// 中区内容视图：根据选中项路由 —— 终端 / 文件预览 / Notes / Table / Report / Diff / Toolkit 输出。
// 终端不再网格化：选中某个 Session → 中区显示其终端。顶部有视图切换 tab。
import { useStore } from '../store/useStore';
import { EmptyState } from './EmptyState';
import { TerminalPane } from './TerminalPane';
import { InspectorPanel } from './InspectorPanel';
import { NotePanel } from './NotePanel';
import { TablePanel } from './TablePanel';
import { ReportPanel } from './ReportPanel';
import { DiffView } from './DiffView';
import { PlaybookPanel } from './PlaybookPanel';
import { WatchdogPanel } from './WatchdogPanel';
import { AgentDuoPanel } from './AgentDuoPanel';
import { DevServersPanel } from './DevServersPanel';
import { VoicePanel } from './VoicePanel';
import { EncryptedRoom } from './EncryptedRoom';
import { TerminalGrid } from './TerminalGrid';
import { Terminal as TerminalIcon, StickyNote, Table2, FileBarChart2, GitCompareArrows, Wrench, BookOpen, Dog, ArrowLeftRight, Server, Mic, Lock, Grid3x3 } from 'lucide-react';
import type { ContentView } from '../store/useStore';

const TABS: { id: ContentView; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'terminal', label: 'Terminal', icon: TerminalIcon },
  { id: 'grid', label: 'Grid', icon: Grid3x3 },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'table', label: 'Table', icon: Table2 },
  { id: 'report', label: 'Report', icon: FileBarChart2 },
  { id: 'diff', label: 'Diff', icon: GitCompareArrows },
  { id: 'playbook', label: 'Playbook', icon: BookOpen },
  { id: 'watchdog', label: 'Watchdog', icon: Dog },
  { id: 'duo', label: 'Agent↔Agent', icon: ArrowLeftRight },
  { id: 'devserver', label: 'Dev server', icon: Server },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'encrypted', label: 'Encrypted', icon: Lock },
];

/** 顶部视图切换 tab 栏。duo/encrypted 等全局视图也复用它，确保始终能切回其他视图。 */
function ViewTabs({ contentView, setView }: { contentView: ContentView; setView: (v: ContentView) => void }) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-line px-2">
      {TABS.map((t) => {
        const Icon = t.icon;
        const active = contentView === t.id;
        return (
          <button
            key={t.id}
            className={`flex items-center gap-1 rounded px-2 py-0.5 text-2xs transition-base ${
              active ? 'bg-bg-hover text-ink' : 'text-ink-faint hover:text-ink'
            }`}
            onClick={() => setView(t.id)}
          >
            <Icon size={12} /> {t.label}
          </button>
        );
      })}
      <button
        className="ml-auto flex items-center gap-1 rounded px-2 py-0.5 text-2xs text-ink-faint transition-base hover:text-ink"
        onClick={() => setView('terminal')}
        title="返回终端"
      >
        <TerminalIcon size={12} /> Terminal
      </button>
    </div>
  );
}

export function ContentStage() {
  const selectedRepo = useStore((s) => s.selectedRepoPath);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const selectedFile = useStore((s) => s.selectedFilePath);
  const contentView = useStore((s) => s.contentView);
  const setView = useStore((s) => s.setContentView);
  const labels = useStore((s) => s.labels);
  const worktrees = useStore((s) => s.worktrees);

  if (!selectedRepo) return <EmptyState />;

  const wt = selectedWt ? worktrees.find((w) => w.path === selectedWt) : null;
  const hasSelection = !!wt;
  const showTabs = contentView !== 'terminal';

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      {/* 视图切换 tab（仅非终端模式显示；终端自带头部） */}
      {showTabs && <ViewTabs contentView={contentView} setView={setView} />}

      <div className="relative min-h-0 flex-1">
        {/* === 终端常驻层（永不卸载）===
            所有 worktree 的 TerminalPane 始终 mount（key=path 稳定身份）。
            关键架构决策：终端层不再因切视图而被替换/卸载——之前 file/toolkit/grid/duo/encrypted
            视图用 early return 替换整个 main → 终端层卸载 → 所有 agent PTY 被杀。
            现在所有视图都作为终端层之上的 overlay 渲染（absolute inset-0），
            终端层始终在 DOM 里 → agent 进程永不因 UI 操作而中断。
            不再有 MAX_MOUNTED 上限。TerminalPane 内部 lazy xterm 控制内存。 */}
        {worktrees
          .filter((w) => w.exists)
          .map((w) => {
            const isSel = w.path === selectedWt;
            const show = isSel && contentView === 'terminal';
            return (
              <div key={w.path} className={`absolute inset-0 transition-opacity duration-150 ${show ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none'}`}>
                <TerminalPane worktreePath={w.path} label={labels?.[w.path] ?? w.branch} active={isSel} compact />
              </div>
            );
          })}
        {/* 无选中 agent 且在终端视图时，显示空状态提示（终端层在背后仍常驻、session 仍启动） */}
        {!hasSelection && contentView === 'terminal' && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <p className="text-xs text-ink-faint">选择一个会话以查看其终端。</p>
          </div>
        )}

        {/* === 视图 overlay 层（覆盖在终端之上，z-20 > 终端的 z-10）=== */}
        {/* 选中了文件 → Code Editor & Inspector（行号代码 + localhost 预览） */}
        {contentView === 'file' && selectedFile && (
          <div key="file" className="view-enter absolute inset-0 z-20">
            <InspectorPanel filePath={selectedFile} worktreePath={selectedWt ?? ''} />
          </div>
        )}
        {/* toolkit 输出 */}
        {contentView === 'toolkit-output' && (
          <div key="toolkit" className="view-enter absolute inset-0 z-20">
            <ToolkitOutputView />
          </div>
        )}
        {/* 多 agent 宫格视图 */}
        {contentView === 'grid' && (
          <div key="grid" className="absolute inset-0 z-20">
            <TerminalGrid onExit={() => setView('terminal')} />
          </div>
        )}
        {/* 全局视图（duo / encrypted） */}
        {contentView === 'duo' && (
          <div key="duo" className="view-enter absolute inset-0 z-20">
            <AgentDuoPanel onClose={() => setView('terminal')} embedded />
          </div>
        )}
        {contentView === 'encrypted' && (
          <div key="encrypted" className="view-enter absolute inset-0 z-20">
            <EncryptedRoom onClose={() => setView('terminal')} embedded />
          </div>
        )}
        {/* worktree 级视图（需有选中 agent） */}
        {hasSelection && contentView === 'notes' && <div key="notes" className="view-enter absolute inset-0 z-20"><NotePanel worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'table' && <div key="table" className="view-enter absolute inset-0 z-20"><TablePanel worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'report' && <div key="report" className="view-enter absolute inset-0 z-20"><ReportPanel worktreePath={wt!.path} branch={wt!.branch} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'diff' && <div key="diff" className="view-enter absolute inset-0 z-20"><DiffView worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'playbook' && <div key="playbook" className="view-enter absolute inset-0 z-20"><PlaybookPanel worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'watchdog' && <div key="watchdog" className="view-enter absolute inset-0 z-20"><WatchdogPanel worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'devserver' && <div key="devserver" className="view-enter absolute inset-0 z-20"><DevServersPanel worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
        {hasSelection && contentView === 'voice' && <div key="voice" className="view-enter absolute inset-0 z-20"><VoicePanel worktreePath={wt!.path} onClose={() => setView('terminal')} embedded /></div>}
      </div>
    </main>
  );
}

/** toolkit 输出视图。 */
function ToolkitOutputView() {
  const r = useStore((s) => s.toolkitResult);
  const setView = useStore((s) => s.setContentView);
  if (!r) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-xs text-ink-faint">暂无工具输出。请在会话面板中运行一个操作项。</p>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3">
        <Wrench size={12} className="text-accent" />
        <span className="font-mono text-xs text-ink-dim">{r.action.label}</span>
        <span
          className={`rounded px-1.5 py-0.5 text-2xs font-semibold ${
            r.res.exitCode === 0 ? 'bg-ok/20 text-ok' : 'bg-err/20 text-err'
          }`}
        >
          {r.res.exitCode === 0 ? 'OK' : `exit ${r.res.exitCode}`}
        </span>
        <button
          className="ml-auto text-2xs text-ink-faint transition-base hover:text-ink"
          onClick={() => setView('terminal')}
        >
          ← 返回终端
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {r.res.stdout && (
          <pre className="whitespace-pre-wrap break-all font-mono text-[12px] text-ink-dim">{r.res.stdout}</pre>
        )}
        {r.res.stderr && (
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[12px] text-err/80">{r.res.stderr}</pre>
        )}
        {!r.res.stdout && !r.res.stderr && <p className="text-xs text-ink-faint">(无输出)</p>}
      </div>
    </div>
  );
}
