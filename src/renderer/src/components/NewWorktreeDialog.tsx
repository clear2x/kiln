// src/renderer/src/components/NewWorktreeDialog.tsx
// 新建 worktree 对话框：分支模板 + base ref + 自定义名 + Playbook（预置 agent 任务）。
import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEscClose } from '../hooks/useEscClose';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useStore } from '../store/useStore';
import { BUILTIN_PLAYBOOKS, type Playbook } from '@shared/types';
import { Bug, Sparkles, FlaskConical, GitBranch, Eye, FileText } from 'lucide-react';

const ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  Bug,
  Sparkles,
  FlaskConical,
  GitBranch,
  Eye,
  FileText,
};

const PREFIXES = [
  { prefix: 'feat-', label: 'feat' },
  { prefix: 'fix-', label: 'fix' },
  { prefix: 'chore-', label: 'chore' },
  { prefix: 'docs-', label: 'docs' },
  { prefix: 'test-', label: 'test' },
  { prefix: 'agent-', label: 'agent' },
];

export function NewWorktreeDialog({ onClose }: { onClose: () => void }) {
  const addWorktree = useStore((s) => s.addWorktree);
  const [branch, setBranch] = useState('');
  const [baseRef, setBaseRef] = useState('');
  const [selectedPb, setSelectedPb] = useState<Playbook | null>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEscClose(onClose, busy);
  useFocusTrap(dialogRef, !busy);

  const pickPlaybook = (pb: Playbook) => {
    setSelectedPb((cur) => (cur?.id === pb.id ? null : pb));
    setBranch((b) => (b && !PREFIXES.some((p) => b.startsWith(p.prefix)) ? `${pb.prefix}${b}` : b.startsWith(pb.prefix) ? b : pb.prefix));
  };

  const submit = async () => {
    if (!branch.trim()) return;
    setBusy(true);
    const ok = await addWorktree(
      branch.trim(),
      baseRef.trim() || undefined,
      selectedPb ? { prompt: selectedPb.prompt, label: selectedPb.label } : undefined,
    );
    setBusy(false);
    if (ok) onClose();
  };

  // 用 Portal 渲染到 document.body：侧边栏（aside.glass-app）的 backdrop-filter 会
  // 创建独立 stacking context，导致 fixed 对话框被锚定在侧边栏内（只占面板宽、偏在一侧）。
  // Portal 跳出该 context，让对话框真正全屏居中。
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="max-h-[88vh] w-[460px] overflow-y-auto rounded-lg border border-line bg-bg-panel p-4 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-ink">新建工作树</h2>

        {/* Playbooks */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">剧本</label>
        <p className="mb-1.5 text-2xs text-ink-faint/70">可选 — 为 agent 预载一个任务。</p>
        <div className="grid grid-cols-2 gap-1.5">
          {BUILTIN_PLAYBOOKS.map((pb) => {
            const Icon = ICONS[pb.icon] ?? Sparkles;
            const selected = selectedPb?.id === pb.id;
            return (
              <button
                key={pb.id}
                className={`flex cursor-pointer items-start gap-2 rounded border px-2 py-1.5 text-left transition-base ${
                  selected
                    ? 'border-accent/60 bg-accent/10'
                    : 'border-line hover:border-ink-faint/40 hover:bg-bg-hover'
                }`}
                onClick={() => pickPlaybook(pb)}
              >
                <Icon size={14} className={selected ? 'mt-0.5 shrink-0 text-accent' : 'mt-0.5 shrink-0 text-ink-faint'} />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-ink">{pb.label}</span>
                  <span className="block truncate text-2xs text-ink-faint">{pb.desc}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* 分支前缀快选 */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">前缀</label>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {PREFIXES.map((t) => (
            <button
              key={t.prefix}
              className="rounded border border-line bg-black/30 px-2 py-0.5 font-mono text-2xs text-ink-dim transition-base hover:border-accent/50 hover:text-accent"
              onClick={() => setBranch(t.prefix)}
            >
              {t.label}/
            </button>
          ))}
        </div>

        <label className="mt-3 block text-2xs text-ink-faint">分支名</label>
        <input
          autoFocus
          className="mt-1 w-full rounded border border-line bg-black/40 px-2 py-1.5 font-mono text-sm text-ink outline-none transition-base focus:border-accent"
          placeholder="feat-my-change"
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
        />
        <label className="mt-3 block text-2xs text-ink-faint">
          Base ref <span className="text-ink-faint/60">（可选 — 默认为默认分支）</span>
        </label>
        <input
          className="mt-1 w-full rounded border border-line bg-black/40 px-2 py-1.5 font-mono text-sm text-ink outline-none transition-base focus:border-accent"
          placeholder="main"
          value={baseRef}
          onChange={(e) => setBaseRef(e.target.value)}
        />

        <div className="mt-4 flex justify-end gap-2">
          <button
            className="rounded px-3 py-1 text-sm text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="rounded bg-accent px-3 py-1 text-sm text-black transition-base hover:bg-accent/90 disabled:opacity-50"
            disabled={!branch.trim() || busy}
            onClick={() => void submit()}
          >
            {busy ? '创建中…' : '创建'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
