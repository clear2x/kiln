// src/renderer/src/components/MeetingDialog.tsx
// Rendezvous 设置对话框：选参与者 + 主题 + 模式 → 打开 RendezvousRoom 进行真正的多 agent 轮流发言。
import { useState, useRef } from 'react';
import { useEscClose } from '../hooks/useEscClose';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useStore } from '../store/useStore';
import type { RendezvousMode, RendezvousParticipant } from '@shared/types';
import { Users, X, Check, Radio } from 'lucide-react';

const MODES: { id: RendezvousMode; label: string; desc: string }[] = [
  { id: 'round-robin', label: '轮询', desc: 'Agent 按顺序自动轮流发言' },
  { id: 'manual', label: '手动', desc: '每个 agent 发言后由你传递话语权' },
  { id: 'orchestrator', label: '编排器', desc: '由 AI 主持人决定下一位发言者' },
];

export function MeetingDialog({ onClose }: { onClose: () => void }) {
  const worktrees = useStore((s) => s.worktrees);
  const labels = useStore((s) => s.labels);
  useEscClose(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<RendezvousMode>('round-robin');
  const [started, setStarted] = useState(false);

  const toggle = (path: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const participants: RendezvousParticipant[] = worktrees
    .filter((w) => selected.has(w.path))
    .map((w) => ({ path: w.path, name: labels?.[w.path] ?? w.branch }));

  // 已开始 → 渲染房间，关闭对话框
  if (started && participants.length > 0 && topic.trim()) {
    return (
      <RendezvousRoomLazy
        topic={topic.trim()}
        participants={participants}
        initialMode={mode}
        onClose={() => {
          setStarted(false);
          onClose();
        }}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-[480px] rounded-lg border border-line bg-bg-panel p-4 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <Radio size={15} className="text-accent" />
          <h2 className="text-sm font-semibold text-ink">Agent 联席会议</h2>
        </div>
        <p className="mt-1 text-xs text-ink-dim">
          打开一个实时房间，让多个 agent 围绕同一主题轮流协作。
        </p>

        {/* 主题 */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">主题</label>
        <input
          className="mt-1 w-full rounded border border-line bg-bg-base px-2 py-1.5 text-[13px] text-ink outline-none transition-base focus:border-accent"
          placeholder="例如：我们该如何组织新的认证模块？"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          autoFocus
        />

        {/* 模式 */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">发言控制</label>
        <div className="mt-1.5 space-y-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              className={`flex w-full cursor-pointer items-start gap-2 rounded border px-2 py-1.5 text-left transition-base ${
                mode === m.id ? 'border-accent/60 bg-accent/10' : 'border-line hover:bg-bg-hover'
              }`}
              onClick={() => setMode(m.id)}
            >
              <span
                className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                  mode === m.id ? 'border-accent bg-accent' : 'border-ink-faint'
                }`}
              >
                {mode === m.id && <span className="h-1.5 w-1.5 rounded-full bg-bg-base" />}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-medium text-ink">{m.label}</span>
                <span className="block text-2xs text-ink-faint">{m.desc}</span>
              </span>
            </button>
          ))}
        </div>

        {/* 选 worktree */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">
          Participants <span className="text-ink-faint/60">（已选 {selected.size}）</span>
        </label>
        <div className="mt-1.5 max-h-36 space-y-0.5 overflow-y-auto">
          {worktrees.length === 0 && (
            <p className="px-1 py-2 text-xs text-ink-faint">此仓库中没有工作树。</p>
          )}
          {worktrees.map((w) => {
            const on = selected.has(w.path);
            return (
              <button
                key={w.path}
                className={`flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left transition-base ${
                  on ? 'border-accent/60 bg-accent/10' : 'border-line hover:bg-bg-hover'
                }`}
                onClick={() => toggle(w.path)}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                    on ? 'border-accent bg-accent' : 'border-ink-faint'
                  }`}
                >
                  {on && <Check size={11} className="text-bg-base" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-ink">
                  {labels?.[w.path] ?? w.branch}
                </span>
                <span className="shrink-0 font-mono text-2xs text-ink-faint">{w.head}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            className="rounded px-3 py-1 text-sm text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="flex items-center gap-1 rounded bg-accent px-3 py-1 text-sm text-black transition-base hover:bg-accent/90 disabled:opacity-50"
            disabled={!topic.trim() || selected.size === 0}
            onClick={() => setStarted(true)}
          >
            <Users size={13} /> Open room
          </button>
        </div>
      </div>
    </div>
  );
}

/** 延迟导入房间组件，避免未开始时就 mount（捕获会话输出等副作用） */
import { RendezvousRoom } from './RendezvousRoom';
function RendezvousRoomLazy(props: React.ComponentProps<typeof RendezvousRoom>) {
  return <RendezvousRoom {...props} />;
}
