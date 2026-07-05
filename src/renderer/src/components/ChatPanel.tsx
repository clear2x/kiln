// src/renderer/src/components/ChatPanel.tsx
// Backchannel：跨 worktree 的消息频道。用户可发指令给 agent / 记录 agent 间通讯。
// 从右侧滑入的抽屉面板。消息持久化在 store.chat。
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { MessageSquare, X, Send, Trash2 } from 'lucide-react';
import type { ChatMessage } from '@shared/types';

export function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const chat = useStore((s) => s.chat);
  const sendChat = useStore((s) => s.sendChat);
  const clearChat = useStore((s) => s.clearChat);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  // 新消息自动滚到底
  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chat, open]);

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    await sendChat('user', 'You', text);
  };

  if (!open) return null;

  return (
    <>
      {/* 遮罩（仅遮主区，不遮标题栏；点击关闭） */}
      <div className="fixed inset-0 z-40" onClick={onClose} />
      {/* 右侧抽屉 */}
      <aside className="animate-slide-up glass-dark fixed right-0 top-9 bottom-0 z-50 flex w-80 flex-col border-l border-white/10 shadow-2xl">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
          <MessageSquare size={13} className="text-accent" />
          <span className="text-xs font-medium text-ink-dim">Backchannel</span>
          <span className="text-2xs text-ink-faint">{chat.length}</span>
          <div className="ml-auto flex items-center gap-1">
            {chat.length > 0 && (
              <button
                className="rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-err"
                onClick={() => void clearChat()}
                title="Clear"
              >
                <Trash2 size={13} />
              </button>
            )}
            <button
              className="rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
              onClick={onClose}
              title="关闭"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 消息流 */}
        <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {chat.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <MessageSquare size={22} className="text-ink-faint/40" />
              <p className="text-xs text-ink-faint">
                暂无消息。
                <br />
                给 agent 发指令或记录决策。
              </p>
            </div>
          ) : (
            chat.map((m) => <Bubble key={m.id} m={m} />)
          )}
        </div>

        {/* 输入 */}
        <div className="shrink-0 border-t border-line p-2">
          <div className="flex items-end gap-1.5 rounded border border-line bg-bg-base px-2 py-1 focus-within:border-accent transition-base">
            <textarea
              className="max-h-24 min-h-[20px] flex-1 resize-none bg-transparent py-1 text-[13px] text-ink outline-none placeholder:text-ink-faint"
              placeholder="给你的 agent 发消息…"
              value={draft}
              rows={1}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button
              className="shrink-0 rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-accent disabled:opacity-40"
              disabled={!draft.trim()}
              onClick={() => void send()}
              title="Send (Enter)"
            >
              <Send size={14} />
            </button>
          </div>
          <p className="mt-1 px-1 text-2xs text-ink-faint/70">回车发送 · Shift+回车换行</p>
        </div>
      </aside>
    </>
  );
}

function Bubble({ m }: { m: ChatMessage }) {
  const isUser = m.from === 'user';
  const isSystem = m.from === 'system';
  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      <div className="mb-0.5 flex items-center gap-1.5 px-1">
        <span className={`text-2xs font-medium ${isUser ? 'text-accent' : isSystem ? 'text-ink-faint' : 'text-ink-dim'}`}>
          {m.name}
        </span>
        <span className="text-2xs text-ink-faint/60">{timeAgo(m.ts)}</span>
      </div>
      <div
        className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5 text-[13px] leading-relaxed transition-base ${
          isUser
            ? 'bg-accent/15 text-ink'
            : isSystem
              ? 'border border-line bg-bg-base text-ink-dim'
              : 'bg-bg-elev text-ink'
        }`}
      >
        {m.text}
      </div>
    </div>
  );
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)}分钟`;
  return `${Math.floor(s / 3600)}小时`;
}
