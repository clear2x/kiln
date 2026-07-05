// src/renderer/src/components/AgentDuoPanel.tsx
// Agent ↔ Agent Chat：同机两 agent 互查/辩论/分工（本地版，区别于跨机 Rendezvous）。
// 选 2 个 worktree 的 agent + 问题 → 它们轮流回应对方，直到回合上限或停止。
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import { PixelAvatar } from './PixelAvatar';
import type { RendezvousTurn } from '@shared/types';
import { Bot, X, Play, Pause, ArrowLeftRight } from 'lucide-react';

export function AgentDuoPanel({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const worktrees = useStore((s) => s.worktrees);
  const labels = useStore((s) => s.labels);
  const sendChat = useStore((s) => s.sendChat);
  const [aPath, setAPath] = useState<string>('');
  const [bPath, setBPath] = useState<string>('');
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<RendezvousTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [currentTurn, setCurrentTurn] = useState<'a' | 'b' | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    if (!aPath && worktrees[0]) setAPath(worktrees[0].path);
    if (!bPath && worktrees[1]) setBPath(worktrees[1].path);
  }, [worktrees, aPath, bPath]);

  const nameFor = (p: string) => labels?.[p] ?? worktrees.find((w) => w.path === p)?.branch ?? '?';

  const runDuo = async () => {
    if (!aPath || !bPath || !question.trim()) return;
    setRunning(true);
    stopRef.current = false;
    const maxTurns = 6;
    let lastReply = '';
    await sendChat('system', 'Duo', `🤖 ${nameFor(aPath)} ↔ ${nameFor(bPath)} on: "${question.trim()}"`);
    for (let i = 0; i < maxTurns; i++) {
      if (stopRef.current) break;
      const who = i % 2 === 0 ? 'a' : 'b';
      const path = who === 'a' ? aPath : bPath;
      setCurrentTurn(who);
      // 给当前 agent 的 prompt：首轮是原问题，之后是对上一条回应的反驳/构建
      const prompt =
        i === 0
          ? `Question: ${question.trim()}\nGive your take, concisely.`
          : `${nameFor(who === 'a' ? bPath : aPath)} said: ${lastReply.slice(0, 200)}\nRespond — agree, push back, or build on it.`;
      const bufRef: string[] = [];
      const off = api.session.onData(({ id: _id, data }) => bufRef.push(data));
      const res = await api.session.sendToWorktree(path, `${prompt}\r`);
      // 收集 ~3.5s 输出作为这一轮的回应
      await new Promise((r) => setTimeout(r, 3500));
      off();
      const reply = bufRef.join('').trim().slice(-500);
      lastReply = reply;
      setTurns((t) => [
        ...t,
        {
          id: `${Date.now()}-${i}`,
          from: path,
          name: nameFor(path),
          prompt,
          reply: reply || (res.ok ? '(无输出)' : '⚠️ no running agent'),
          ts: Date.now(),
        },
      ]);
    }
    setCurrentTurn(null);
    setRunning(false);
    await sendChat('system', 'Duo', `🤝 Duo finished: ${nameFor(aPath)} ↔ ${nameFor(bPath)}`);
  };

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <ArrowLeftRight size={13} className="text-accent" />
        <span className="text-xs font-medium text-ink-dim">Agent ↔ Agent</span>
        <span className="text-2xs text-ink-faint">本地辩论</span>
        <div className="ml-auto flex items-center gap-1">
          {running ? (
            <button
              className="flex items-center gap-1 rounded border border-line px-2 py-1 text-2xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
              onClick={() => { stopRef.current = true; }}
            >
              <Pause size={12} /> Stop
            </button>
          ) : (
            <button
              className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-2xs text-black transition-base hover:bg-accent/90 disabled:opacity-50"
              disabled={!aPath || !bPath || !question.trim() || running}
              onClick={() => void runDuo()}
            >
              <Play size={12} /> Start
            </button>
          )}
          {!embedded && (
            <button className="rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={onClose} title="关闭">
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* 配置 */}
      <div className="shrink-0 space-y-2 border-b border-line p-3">
        <div className="flex items-center gap-2">
          <DuoPicker label="Agent A" value={aPath} onChange={setAPath} worktrees={worktrees} nameFor={nameFor} exclude={bPath} />
          <ArrowLeftRight size={14} className="shrink-0 text-ink-faint" />
          <DuoPicker label="Agent B" value={bPath} onChange={setBPath} worktrees={worktrees} nameFor={nameFor} exclude={aPath} />
        </div>
        <input
          className="w-full rounded border border-line bg-bg-base px-2 py-1.5 text-[13px] text-ink outline-none transition-base focus:border-accent"
          placeholder="交给两个 agent 的问题…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !running) void runDuo(); }}
        />
      </div>

      {/* 对话流 */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {turns.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Bot size={26} className="text-ink-faint/40" />
            <p className="text-xs text-ink-faint">选择两个 agent 和一个问题。它们将轮流辩论。</p>
          </div>
        )}
        {turns.map((t) => {
          const isA = t.from === aPath;
          return (
            <div key={t.id} className={`flex flex-col ${isA ? 'items-start' : 'items-end'}`}>
              <div className="mb-0.5 flex items-center gap-1.5 px-1">
                <PixelAvatar name={t.name} size={16} />
                <span className={`text-2xs font-medium ${isA ? 'text-accent' : 'text-ok'}`}>{t.name}</span>
              </div>
              <div className={`max-w-[80%] whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5 text-[13px] leading-relaxed ${
                isA ? 'bg-accent/15 text-ink' : 'bg-ok/15 text-ink'
              }`}>
                {t.reply}
              </div>
            </div>
          );
        })}
        {currentTurn && (
          <div className={`flex items-center gap-1.5 px-1 text-2xs text-ink-faint ${currentTurn === 'b' ? 'justify-end' : ''}`}>
            <PixelAvatar name={nameFor(currentTurn === 'a' ? aPath : bPath)} size={14} />
            <span>{nameFor(currentTurn === 'a' ? aPath : bPath)} 正在回复…</span>
          </div>
        )}
      </div>
    </div>
  );
}

function DuoPicker({ label, value, onChange, worktrees, nameFor, exclude }: {
  label: string; value: string; onChange: (v: string) => void;
  worktrees: { path: string }[]; nameFor: (p: string) => string; exclude: string;
}) {
  return (
    <div className="flex-1">
      <label className="mb-0.5 block text-2xs uppercase tracking-wide text-ink-faint">{label}</label>
      <select
        className="w-full rounded border border-line bg-bg-base px-2 py-1 text-xs text-ink outline-none focus:border-accent"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">— pick —</option>
        {worktrees.filter((w) => w.path !== exclude).map((w) => (
          <option key={w.path} value={w.path}>{nameFor(w.path)}</option>
        ))}
      </select>
    </div>
  );
}
