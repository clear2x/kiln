// src/renderer/src/components/PrPanel.tsx
// 一键 PR：显示当前 PR 状态，或创建新 PR（push + gh pr create）。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { LoadingSpinner } from './LoadingSpinner';
import type { PrInfo, CreatePrResult, DiffStat } from '@shared/types';
import { GitPullRequest, ExternalLink, RefreshCw, X } from 'lucide-react';

export function PrPanel({
  worktreePath,
  branch,
  baseBranch,
  diffStat,
  onClose,
}: {
  worktreePath: string;
  branch: string;
  baseBranch: string;
  diffStat: DiffStat | null;
  onClose: () => void;
}) {
  const [pr, setPr] = useState<PrInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState<CreatePrResult | null>(null);
  const [title, setTitle] = useState('');

  const refresh = async () => {
    setLoading(true);
    try {
      const info = await api.pr.view(worktreePath);
      setPr(info);
      if (!info) {
        // 预填标题：取最近一条提交
        const commits = await api.pr.recentCommits(worktreePath);
        if (commits.length > 0) setTitle(commits[0].slice(0, 72));
      }
    } catch {
      setPr(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [worktreePath]);

  const create = async (draft: boolean) => {
    setCreating(true);
    setResult(null);
    try {
      const commits = await api.pr.recentCommits(worktreePath).catch(() => []);
      const body = buildBody(title || branch, diffStat, commits);
      const res = await api.pr.create({
        worktreePath,
        branch,
        baseBranch,
        title: title || branch,
        body,
        draft,
      });
      setResult(res);
      if (res.ok) {
        await refresh();
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-bg-base">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <GitPullRequest size={13} className="text-ink-faint" />
        <span className="text-xs font-medium text-ink-dim">Pull Request</span>
        <span className="font-mono text-[11px] text-ink-faint">
          {branch} → {baseBranch}
        </span>
        <button
          className="ml-auto rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink"
          onClick={() => void refresh()}
          title="刷新"
        >
          <RefreshCw size={13} />
        </button>
        <button
          className="rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink"
          onClick={onClose}
          title="关闭"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex-1 overflow-auto p-4">
        {loading ? (
          <LoadingSpinner text="加载 PR 状态" />
        ) : pr ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  pr.state === 'OPEN'
                    ? 'bg-ok/20 text-ok'
                    : pr.state === 'MERGED'
                      ? 'bg-accent/20 text-accent'
                      : 'bg-ink-faint/20 text-ink-faint'
                }`}
              >
                {pr.state}
              </span>
              <span className="text-sm text-ink">#{pr.number} {pr.title}</span>
            </div>
            {pr.url && (
              <a
                className="flex items-center gap-1 text-xs text-accent hover:underline"
                onClick={() => window.open(pr.url, '_blank')}
                href={pr.url}
              >
                <ExternalLink size={12} /> {pr.url}
              </a>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-ink-dim">
              该分支暂无 PR。推送后用 GitHub CLI 创建一个。
            </p>
            <label className="block text-xs text-ink-faint">标题</label>
            <input
              className="w-full rounded border border-line bg-bg-base px-2 py-1.5 text-sm text-ink outline-none focus:border-accent"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={branch}
            />
            {diffStat && diffStat.files.length > 0 && (
              <p className="text-[11px] text-ink-faint">
                包含 {diffStat.files.length} 个文件（+{diffStat.totalAdditions} -{diffStat.totalDeletions}）
              </p>
            )}
            <div className="flex gap-2">
              <button
                className="rounded bg-accent px-3 py-1.5 text-xs text-bg-base hover:bg-accent/90 disabled:opacity-50"
                disabled={creating}
                onClick={() => void create(false)}
              >
                {creating ? '创建中…' : '创建 PR'}
              </button>
              <button
                className="rounded border border-line px-3 py-1.5 text-xs text-ink-dim hover:bg-bg-hover disabled:opacity-50"
                disabled={creating}
                onClick={() => void create(true)}
              >
                Draft
              </button>
            </div>
            {result && !result.ok && (
              <div className="rounded border border-err/40 bg-err/10 p-2 text-xs text-err">
                <p className="font-medium">失败</p>
                <p className="mt-1 break-words">{result.error}</p>
                {result.hint && <p className="mt-1 text-ink-dim">{result.hint}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function buildBody(title: string, diffStat: DiffStat | null, commits: string[]): string {
  const lines: string[] = [`## ${title}`, ''];
  if (diffStat && diffStat.files.length > 0) {
    lines.push('### Changed files', '');
    for (const f of diffStat.files) {
      lines.push(`- \`${f.path}\` (${f.status}) +${f.additions} -${f.deletions}`);
    }
    lines.push('');
  }
  if (commits.length > 0) {
    lines.push('### Commits', '');
    for (const c of commits.slice(0, 20)) lines.push(`- ${c}`);
    lines.push('');
  }
  lines.push('---', '_Created with Kiln_');
  return lines.join('\n');
}
