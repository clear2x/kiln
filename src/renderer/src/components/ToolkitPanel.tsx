// src/renderer/src/components/ToolkitPanel.tsx
// Toolkit 面板：在选定 worktree 一键执行内置动作（git status/log、build/test/lint 等），
// 显示命令输出。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import type { ToolkitAction, ToolkitResult } from '@shared/types';
import { Wrench, X, Play, Loader2 } from 'lucide-react';

export function ToolkitPanel({ worktreePath, onClose }: { worktreePath: string; onClose: () => void }) {
  const [actions, setActions] = useState<ToolkitAction[]>([]);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [result, setResult] = useState<{ action: ToolkitAction; res: ToolkitResult } | null>(null);

  useEffect(() => {
    api.toolkit.builtin().then(setActions).catch(() => setActions([]));
  }, []);

  const run = async (a: ToolkitAction) => {
    setRunningId(a.id);
    setResult(null);
    try {
      const res = await api.toolkit.run({ worktreePath, command: a.command, args: a.args });
      setResult({ action: a, res });
    } catch (e) {
      setResult({ action: a, res: { exitCode: -1, stdout: '', stderr: String(e) } });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-bg-base">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Wrench size={13} className="text-ink-faint" />
        <span className="text-xs font-medium text-ink-dim">工具箱</span>
        <span className="truncate font-mono text-[11px] text-ink-faint">{worktreePath.split('/').pop()}</span>
        <button
          className="ml-auto rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink"
          onClick={onClose}
          title="关闭"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* 动作列表 */}
        <div className="w-52 shrink-0 overflow-y-auto border-r border-line p-1.5">
          {actions.map((a) => (
            <button
              key={a.id}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink disabled:opacity-50"
              disabled={runningId === a.id}
              onClick={() => void run(a)}
            >
              {runningId === a.id ? (
                <Loader2 size={13} className="shrink-0 animate-spin" />
              ) : (
                <Play size={13} className="shrink-0 text-ink-faint" />
              )}
              <span className="truncate font-mono">{a.label}</span>
            </button>
          ))}
        </div>

        {/* 输出 */}
        <div className="min-w-0 flex-1 overflow-auto">
          {result ? (
            <div className="p-2">
              <div className="mb-2 flex items-center gap-2">
                <span className="font-mono text-xs text-ink">$ {result.action.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-2xs font-semibold ${
                    result.res.exitCode === 0 ? 'bg-ok/20 text-ok' : 'bg-err/20 text-err'
                  }`}
                >
                  {result.res.exitCode === 0 ? 'OK' : `exit ${result.res.exitCode}`}
                </span>
              </div>
              {result.res.stdout && (
                <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-ink-dim">
                  {result.res.stdout}
                </pre>
              )}
              {result.res.stderr && (
                <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-err/80">
                  {result.res.stderr}
                </pre>
              )}
              {!result.res.stdout && !result.res.stderr && (
                <p className="text-xs text-ink-faint">(无输出)</p>
              )}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <p className="text-xs text-ink-faint">运行一个动作以查看其输出</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
