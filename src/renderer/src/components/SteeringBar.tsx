// src/renderer/src/components/SteeringBar.tsx
// Mid-turn steering bar：agent 活动时显示的快捷输入栏。
// 对齐 Codex 的 mid-turn steering（Enter=中断引导）。
//
// Codex 的差异点：Enter 立即中断/引导，Tab 排队等当前回合结束。
// Kiln 的实现：一个浮动输入栏，agent generating/thinking 时显示，
// 用户输入 + Enter → 把消息发给 agent（通过 PTY，agent 会收到）。
// 这让用户知道「agent 工作时你可以随时引导它」——不必等它完成。
import { useState, useEffect, useRef } from 'react';
import { api } from '../ipc';
import { useStore } from '../store/useStore';
import { useSessionStates } from '../store/useSessionStates';
import { Send, Loader2 } from 'lucide-react';

export function SteeringBar({ worktreePath }: { worktreePath: string }) {
  const myState = useSessionStates((s) => s.snapshots[worktreePath]?.state);
  const isActive = myState === 'generating' || myState === 'thinking';
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  const showToast = useStore((s) => s.showToast);
  const inputRef = useRef<HTMLInputElement>(null);

  // agent 活动时自动聚焦输入栏（但用 keydown 拦截，不干扰终端）
  useEffect(() => {
    if (isActive) {
      // 不自动聚焦——避免干扰终端输入。用户点击输入栏才聚焦。
    }
  }, [isActive]);

  const send = async () => {
    if (!msg.trim() || sending) return;
    setSending(true);
    const text = msg.trim();
    setMsg('');
    const res = await api.session.sendToWorktree(worktreePath, `${text}\r`);
    setSending(false);
    if (res.ok) {
      showToast(`已引导：${text.slice(0, 30)}`, 'ok');
    } else {
      showToast('引导失败：agent 无活跃会话', 'err');
    }
  };

  if (!isActive) return null;

  return (
    <div className="absolute bottom-2 right-2 z-10 flex h-7 items-center gap-1 rounded-lg border border-accent/30 bg-bg-panel/95 px-1.5 shadow-lg backdrop-blur-sm animate-scale-in">
      <Loader2 size={11} className="shrink-0 animate-spin text-accent" />
      <span className="shrink-0 text-2xs text-accent/80">引导</span>
      <input
        ref={inputRef}
        className="h-5 w-32 rounded bg-bg-base px-1.5 text-2xs text-ink outline-none placeholder:text-ink-faint focus:ring-1 focus:ring-accent/40"
        placeholder="输入消息引导 agent…"
        value={msg}
        onChange={(e) => setMsg(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); void send(); }
          if (e.key === 'Escape') { setMsg(''); (e.target as HTMLInputElement).blur(); }
          e.stopPropagation(); // 不让 keydown 冒泡到终端
        }}
        disabled={sending}
      />
      <button
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-accent transition-base hover:bg-accent/15 disabled:opacity-30"
        onClick={() => void send()}
        disabled={!msg.trim() || sending}
        title="发送引导消息（Enter）"
      >
        <Send size={11} />
      </button>
    </div>
  );
}
