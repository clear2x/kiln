// src/renderer/src/components/DiffView.tsx
// 某 worktree 的文件 diff 视图：文件列表（增删行数 + 状态）+ 选中文件的 diff 文本。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import type { DiffStat, DiffFile } from '@shared/types';
import { X, FilePlus, FileEdit, FileMinus, RefreshCw } from 'lucide-react';

export function DiffView({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const [stat, setStat] = useState<DiffStat | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const s = await api.diff.stat(worktreePath);
      setStat(s);
      if (s.files.length > 0 && !selected) setSelected(s.files[0].path);
    } catch {
      setStat({ files: [], totalAdditions: 0, totalDeletions: 0 });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [worktreePath]);

  useEffect(() => {
    if (!selected) {
      setText('');
      return;
    }
    let cancelled = false;
    api.diff
      .text(worktreePath, { file: selected })
      .then((t) => {
        if (!cancelled) setText(t);
      })
      .catch(() => {
        if (!cancelled) setText('');
      });
    return () => {
      cancelled = true;
    };
  }, [selected, worktreePath]);

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="text-xs font-medium text-ink-dim">Changes</span>
        {stat && (
          <span className="text-[11px] text-ink-faint">
            {stat.files.length} 个文件 · <span className="text-ok">+{stat.totalAdditions}</span>{' '}
            <span className="text-err">-{stat.totalDeletions}</span>
          </span>
        )}
        <button
          className="ml-auto rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink"
          onClick={() => void load()}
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

      <div className="flex min-h-0 flex-1">
        {/* 文件列表 */}
        <div className="w-56 shrink-0 overflow-y-auto border-r border-line">
          {loading && <p className="px-3 py-2 text-xs text-ink-faint">加载中…</p>}
          {stat?.files.map((f) => (
            <FileRow
              key={f.path}
              file={f}
              active={selected === f.path}
              onClick={() => setSelected(f.path)}
            />
          ))}
          {stat && stat.files.length === 0 && (
            <p className="px-3 py-4 text-center text-xs text-ink-faint">无改动</p>
          )}
        </div>

        {/* diff 文本 */}
        <div className="min-w-0 flex-1 overflow-auto">
          <pre className="whitespace-pre-wrap break-all p-2 font-mono text-[11px] leading-relaxed text-ink-dim">
            {text ? colorizeDiffLines(text) : (selected ? '无文本差异' : '选择一个文件')}
          </pre>
        </div>
      </div>
    </div>
  );
}

function FileRow({ file, active, onClick }: { file: DiffFile; active: boolean; onClick: () => void }) {
  const Icon = file.status === 'added' ? FilePlus : file.status === 'deleted' ? FileMinus : FileEdit;
  const color =
    file.status === 'added'
      ? 'text-ok'
      : file.status === 'deleted'
        ? 'text-err'
        : 'text-warn';
  return (
    <button
      className={`flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-xs ${
        active ? 'bg-bg-hover text-ink' : 'text-ink-dim hover:bg-bg-hover/60'
      }`}
      onClick={onClick}
    >
      <Icon size={12} className={`shrink-0 ${color}`} />
      <span className="truncate">{file.path}</span>
      <span className="ml-auto shrink-0 font-mono text-[10px] text-ink-faint">
        +{file.additions} -{file.deletions}
      </span>
    </button>
  );
}

/** 简单 diff 着色：+行绿，-行红，@@ 段蓝。返回 React 元素数组（每行一个 span）。 */
function colorizeDiffLines(text: string): React.ReactNode {
  if (!text) return null;
  return text.split('\n').map((line, i) => {
    let color = '';
    if (line.startsWith('+++') || line.startsWith('---')) color = '#9A9AA5';
    else if (line.startsWith('+')) color = '#4ADE80';
    else if (line.startsWith('-')) color = '#F87171';
    else if (line.startsWith('@@')) color = '#7C9CFF';
    return (
      <span key={i} style={color ? { color } : undefined}>
        {line}
        {'\n'}
      </span>
    );
  });
}
