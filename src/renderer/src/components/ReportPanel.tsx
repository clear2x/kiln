// src/renderer/src/components/ReportPanel.tsx
// Reports：一键从 worktree 的 git 状态生成结构化报告（Kiln 的"reports"亮点）。
// 汇总：分支 / 领先-落后 / 改动文件 / 增删行 / 最近提交。可复制为 markdown 或写入该 worktree 的笔记。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { useStore } from '../store/useStore';
import type { DiffStat, BranchAhead } from '@shared/types';
import { FileBarChart2, X, RefreshCw, Copy, Check, StickyNote, Loader2 } from 'lucide-react';

export function ReportPanel({
  worktreePath,
  branch,
  onClose,
  embedded = false,
}: {
  worktreePath: string;
  branch: string;
  onClose: () => void;
  embedded?: boolean;
}) {
  const [stat, setStat] = useState<DiffStat | null>(null);
  const [ahead, setAhead] = useState<BranchAhead | null>(null);
  const [commits, setCommits] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const setNote = useStore((s) => s.setNote);

  const refresh = async () => {
    setLoading(true);
    try {
      const [s, a, c] = await Promise.all([
        api.diff.stat(worktreePath).catch(() => null),
        api.diff.ahead(worktreePath).catch(() => null),
        api.pr.recentCommits(worktreePath).catch(() => []),
      ]);
      setStat(s);
      setAhead(a);
      setCommits(c);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worktreePath]);

  const md = buildReport(branch, stat, ahead, commits);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const saveToNote = async () => {
    await setNote(worktreePath, md);
    setSavedNote(true);
    setTimeout(() => setSavedNote(false), 1500);
  };

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <FileBarChart2 size={13} className="text-accent" />
        <span className="text-xs font-medium text-ink-dim">报告</span>
        <span className="truncate font-mono text-[11px] text-ink-faint">{branch}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={() => void copy()}
            title="复制为 markdown"
          >
            {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} />} 复制
          </button>
          <button
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={() => void saveToNote()}
            title="保存到该工作树的笔记"
          >
            {savedNote ? <Check size={12} className="text-ok" /> : <StickyNote size={12} />} 笔记
          </button>
          <button
            className="rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={() => void refresh()}
            title="刷新"
          >
            <RefreshCw size={13} />
          </button>
          <button
            className="rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={onClose}
            title="关闭"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-ink-faint">
            <Loader2 size={14} className="animate-spin" /> 正在生成报告…
          </div>
        ) : (
          <div className="space-y-4">
            {/* 概要卡片 */}
            <div className="grid grid-cols-3 gap-2">
              <Stat label="改动文件" value={stat?.files.length ?? 0} />
              <Stat label="新增" value={`+${stat?.totalAdditions ?? 0}`} tone="ok" />
              <Stat label="删除" value={`-${stat?.totalDeletions ?? 0}`} tone="err" />
            </div>

            {ahead && (ahead.ahead > 0 || ahead.behind > 0) && (
              <div className="rounded border border-line bg-bg-panel p-2 text-xs text-ink-dim">
                {ahead.ahead > 0 && <span className="text-ok">{ahead.ahead} 领先</span>}
                {ahead.ahead > 0 && ahead.behind > 0 && <span className="text-ink-faint"> · </span>}
                {ahead.behind > 0 && <span className="text-err">{ahead.behind} 落后</span>}
                {ahead.upstream && <span className="ml-2 font-mono text-ink-faint">{ahead.upstream}</span>}
              </div>
            )}

            {/* 改动文件 */}
            <Section title="改动文件" count={stat?.files.length ?? 0}>
              {stat?.files.map((f) => (
                <div
                  key={f.path}
                  className="flex items-center gap-2 border-b border-line/40 py-1 text-xs last:border-0"
                >
                  <span className={`w-16 shrink-0 text-2xs font-semibold uppercase ${statusColor(f.status)}`}>
                    {f.status}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-ink-dim">{f.path}</span>
                  <span className="shrink-0 font-mono text-2xs">
                    <span className="text-ok">+{f.additions}</span>{' '}
                    <span className="text-err">-{f.deletions}</span>
                  </span>
                </div>
              ))}
            </Section>

            {/* 最近提交 */}
            <Section title="最近提交" count={commits.length}>
              {commits.slice(0, 15).map((c, i) => (
                <div key={i} className="border-b border-line/40 py-1 text-xs text-ink-dim last:border-0">
                  {c}
                </div>
              ))}
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'ok' | 'err' }) {
  return (
    <div className="rounded border border-line bg-bg-panel p-2.5 text-center">
      <div
        className={`font-mono text-lg font-semibold ${
          tone === 'ok' ? 'text-ok' : tone === 'err' ? 'text-err' : 'text-ink'
        }`}
      >
        {value}
      </div>
      <div className="mt-0.5 text-2xs text-ink-faint">{label}</div>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <h3 className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">{title}</h3>
        <span className="text-2xs text-ink-faint/60">{count}</span>
      </div>
      {count === 0 ? (
        <p className="text-xs text-ink-faint">无</p>
      ) : (
        <div className="rounded border border-line bg-bg-panel px-2">{children}</div>
      )}
    </div>
  );
}

function statusColor(s: string): string {
  if (s === 'added') return 'text-ok';
  if (s === 'deleted') return 'text-err';
  if (s === 'renamed') return 'text-accent';
  return 'text-warn';
}

function buildReport(branch: string, stat: DiffStat | null, ahead: BranchAhead | null, commits: string[]): string {
  const lines: string[] = [`# Report — ${branch}`, ''];
  lines.push('## Summary', '');
  lines.push(`- Files changed: **${stat?.files.length ?? 0}**`);
  lines.push(`- Additions: **+${stat?.totalAdditions ?? 0}**`);
  lines.push(`- Deletions: **-${stat?.totalDeletions ?? 0}**`);
  if (ahead) lines.push(`- Ahead/behind: ${ahead.ahead} / ${ahead.behind}`);
  lines.push('');

  if (stat && stat.files.length > 0) {
    lines.push('## Changed files', '');
    for (const f of stat.files) {
      lines.push(`- \`${f.path}\` (${f.status}) +${f.additions} -${f.deletions}`);
    }
    lines.push('');
  }
  if (commits.length > 0) {
    lines.push('## Recent commits', '');
    for (const c of commits.slice(0, 20)) lines.push(`- ${c}`);
    lines.push('');
  }
  lines.push('---', `_Generated with Kiln · ${new Date().toISOString().slice(0, 10)}_`);
  return lines.join('\n');
}
