// src/renderer/src/components/RendezvousRoom.tsx
// 多 agent Rendezvous（深化的 Meeting）：多个 agent 在一个房间轮流发言协作。
// Floor-control 三模式：manual（手动点下一个）/ round-robin（自动轮询）/ orchestrator（AI 主持选下一个）。
// 每轮把 prompt 真发给持 floor 的 agent（sendToWorktree），捕获其输出摘要，记录到 transcript + backchannel。
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { RendezvousMode, RendezvousParticipant, RendezvousTurn } from '@shared/types';
import { Users, X, Play, Pause, SkipForward, Radio, Crown, Loader2, Check } from 'lucide-react';

type Props = {
  topic: string;
  participants: RendezvousParticipant[];
  initialMode?: RendezvousMode;
  onClose: () => void;
};

export function RendezvousRoom({ topic, participants, initialMode = 'round-robin', onClose }: Props) {
  const labels = useStore((s) => s.labels);
  const worktrees = useStore((s) => s.worktrees);
  const sendChat = useStore((s) => s.sendChat);

  const [mode, setMode] = useState<RendezvousMode>(initialMode);
  const [turns, setTurns] = useState<RendezvousTurn[]>([]);
  const [floorIdx, setFloorIdx] = useState<number | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [running, setRunning] = useState(false);
  const [inject, setInject] = useState('');
  /** 当前 floor agent 的累积输出（临时，用于摘要） */
  const floorBufferRef = useRef<string>('');
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const nameFor = (p: RendezvousParticipant) => p.name;
  const floor = floorIdx !== null ? participants[floorIdx] ?? null : null;

  // 订阅所有会话输出，捕获当前 floor agent 的输出
  useEffect(() => {
    const off = api.session.onData(({ id: _id, data }) => {
      if (floor && data) {
        floorBufferRef.current += data;
      }
    });
    return () => off();
  }, [floor]);

  // 清理
  useEffect(() => {
    return () => {
      if (autoTimer.current) clearTimeout(autoTimer.current);
    };
  }, []);

  /** 把 floor agent 当前累积输出固化成一轮记录，并把 floor 交给下一个 */
  const finalizeTurn = (prompt: string) => {
    if (!floor) return;
    const buf = floorBufferRef.current.trim();
    // 取最后 ~400 字符作为摘要（最新输出最有信息量）
    const reply = buf.length > 400 ? '…' + buf.slice(-400) : buf;
    const turn: RendezvousTurn = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      from: floor.path,
      name: nameFor(floor),
      prompt,
      reply: reply || undefined,
      ts: Date.now(),
    };
    setTurns((t) => [...t, turn]);
    floorBufferRef.current = '';
    setWaiting(false);
    // backchannel 留痕
    void sendChat('agent', nameFor(floor), `🗣️ ${prompt}\n\n${reply ? reply.slice(0, 200) + (reply.length > 200 ? '…' : '') : '(无输出)'}`);
  };

  /** 给指定 participant 发 prompt 并进入等待 */
  const giveFloor = async (idx: number, prompt: string) => {
    const p = participants[idx];
    if (!p) return;
    setFloorIdx(idx);
    setWaiting(true);
    floorBufferRef.current = '';
    const res = await api.session.sendToWorktree(p.path, `${prompt}\r`);
    if (!res.ok) {
      // 该 worktree 没活跃 agent → 记录一条系统提示并跳过
      setTurns((t) => [
        ...t,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          from: p.path,
          name: nameFor(p),
          prompt,
          reply: '⚠️ no running agent for this worktree',
          ts: Date.now(),
        },
      ]);
      setWaiting(false);
      return;
    }
    // round-robin / orchestrator：等待一段时间后自动收尾并轮到下一个
    if (mode !== 'manual') {
      if (autoTimer.current) clearTimeout(autoTimer.current);
      autoTimer.current = setTimeout(() => {
        finalizeTurn(prompt);
        advance(prompt);
      }, 4500);
    }
  };

  /** 把 floor 交给下一个 participant（按当前模式） */
  const advance = (lastPrompt: string) => {
    if (participants.length === 0) return;
    if (mode === 'orchestrator') {
      // AI 主持：用一个简单启发式选下一个——优先选还没发过言的，否则轮询
      const spoken = new Set(turns.map((t) => t.from));
      const nextUnspoken = participants.findIndex((p) => !spoken.has(p.path));
      const nextIdx = nextUnspoken >= 0 ? nextUnspoken : ((floorIdx ?? -1) + 1) % participants.length;
      const orchestratorPrompt = buildOrchestratorPrompt(topic, turns, lastPrompt);
      void giveFloor(nextIdx, orchestratorPrompt);
    } else {
      // round-robin：顺序下一个
      const nextIdx = ((floorIdx ?? -1) + 1) % participants.length;
      const prompt = buildFollowupPrompt(topic, nameFor(participants[nextIdx]), turns);
      void giveFloor(nextIdx, prompt);
    }
  };

  /** 开始会议：第一个发言者 */
  const startMeeting = async () => {
    if (participants.length === 0) return;
    setRunning(true);
    await sendChat('system', 'Rendezvous', `🤝 Room opened: "${topic}"\n模式： ${mode} · Participants: ${participants.map(nameFor).join(', ')}`);
    await giveFloor(0, `We're collaborating on: ${topic}. You're up first. Share your approach and any concerns.`);
  };

  /** 手动：确认当前发言者完成，进入下一个 */
  const manualNext = () => {
    if (autoTimer.current) clearTimeout(autoTimer.current);
    const curPrompt = turns.length > 0 ? turns[turns.length - 1].prompt : topic;
    finalizeTurn(curPrompt);
    if (floorIdx !== null && floorIdx < participants.length - 1) {
      const nextIdx = floorIdx + 1;
      const prompt = buildFollowupPrompt(topic, nameFor(participants[nextIdx]), turns);
      void giveFloor(nextIdx, prompt);
    } else {
      // 一轮结束
      setFloorIdx(null);
      setRunning(false);
    }
  };

  /** 用户注入一条消息（广播给当前 floor） */
  const doInject = async () => {
    const text = inject.trim();
    if (!text || !floor) return;
    setInject('');
    await api.session.sendToWorktree(floor.path, `${text}\r`);
    setTurns((t) => [
      ...t,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, from: 'user', name: 'You', prompt: text, ts: Date.now() },
    ]);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg-base animate-fade-in">
      {/* 房间头 */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <Radio size={14} className={running ? 'animate-pulse text-accent' : 'text-ink-faint'} />
        <span className="truncate text-sm font-semibold text-ink">{topic}</span>
        <span className="rounded bg-bg-elev px-1.5 py-0.5 text-2xs text-ink-faint">
          {participants.length} agents
        </span>
        {/* 模式切换 */}
        <div className="ml-2 flex items-center gap-0.5 rounded bg-bg-panel p-0.5">
          {(['manual', 'round-robin', 'orchestrator'] as const).map((m) => (
            <button
              key={m}
              className={`rounded px-1.5 py-0.5 text-2xs transition-base ${
                mode === m ? 'bg-accent/20 text-accent' : 'text-ink-faint hover:text-ink'
              }`}
              onClick={() => setMode(m)}
              disabled={running}
              title={modeLabel(m)}
            >
              {modeLabel(m)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {!running ? (
            <button
              className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs text-black transition-base hover:bg-accent/90 disabled:opacity-50"
              disabled={participants.length === 0}
              onClick={() => void startMeeting()}
            >
              <Play size={12} /> Start
            </button>
          ) : (
            <>
              {mode === 'manual' && (
                <button
                  className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs text-black transition-base hover:bg-accent/90 disabled:opacity-50"
                  disabled={!waiting}
                  onClick={manualNext}
                  title="Confirm this agent is done, pass to next"
                >
                  <SkipForward size={12} /> Next
                </button>
              )}
              <button
                className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
                onClick={() => {
                  if (autoTimer.current) clearTimeout(autoTimer.current);
                  setRunning(false);
                  setFloorIdx(null);
                  setWaiting(false);
                  void sendChat('system', 'Rendezvous', `🛑 Room paused: "${topic}"`);
                }}
              >
                <Pause size={12} /> Pause
              </button>
            </>
          )}
          <button
            className="rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={onClose}
            title="Close room"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* 左：参与者 */}
        <aside className="w-52 shrink-0 overflow-y-auto border-r border-line p-2">
          <p className="mb-1 px-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">参与者</p>
          {participants.map((p, i) => {
            const hasFloor = i === floorIdx;
            const spoken = turns.filter((t) => t.from === p.path).length;
            return (
              <div
                key={p.path}
                className={`mb-0.5 flex items-center gap-2 rounded border px-2 py-1.5 transition-base ${
                  hasFloor ? 'border-accent/60 bg-accent/10' : 'border-transparent hover:bg-bg-hover'
                }`}
              >
                {hasFloor ? (
                  <Loader2 size={12} className="shrink-0 animate-spin text-accent" />
                ) : (
                  <span className={`h-2 w-2 shrink-0 rounded-full ${spoken > 0 ? 'bg-ok' : 'bg-ink-faint'}`} />
                )}
                <span className="min-w-0 flex-1 truncate text-xs text-ink">{nameFor(p)}</span>
                {hasFloor && <Crown size={11} className="shrink-0 text-accent" />}
                {spoken > 0 && <span className="shrink-0 text-2xs text-ink-faint">{spoken}</span>}
              </div>
            );
          })}
          {participants.length === 0 && (
            <p className="px-1 py-2 text-xs text-ink-faint">No participants.</p>
          )}
        </aside>

        {/* 右：transcript */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {turns.length === 0 && !running && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <Users size={26} className="text-ink-faint/40" />
                <p className="text-xs text-ink-faint">
                  开启房间，让 agent 们轮流发言 on "{topic}".
                </p>
                <p className="text-2xs text-ink-faint/70">
                  模式： {modeLabel(mode)} — {modeHint(mode)}
                </p>
              </div>
            )}
            {turns.map((t) => (
              <TurnBubble key={t.id} turn={t} isUser={t.from === 'user'} />
            ))}
            {waiting && floor && (
              <div className="flex items-center gap-2 px-1 text-xs text-ink-faint">
                <Loader2 size={12} className="animate-spin text-accent" />
                <span>
                  <span className="text-accent">{nameFor(floor)}</span> 正在回复…
                </span>
              </div>
            )}
          </div>

          {/* 注入输入 */}
          <div className="shrink-0 border-t border-line p-2">
            <div className="flex items-end gap-1.5 rounded border border-line bg-bg-panel px-2 py-1 focus-within:border-accent transition-base">
              <input
                className="flex-1 bg-transparent py-1 text-[13px] text-ink outline-none placeholder:text-ink-faint"
                placeholder={floor ? `向… 注入消息 ${nameFor(floor)}…` : 'Start the room first…'}
                value={inject}
                disabled={!floor}
                onChange={(e) => setInject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doInject();
                }}
              />
              <button
                className="shrink-0 rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-accent disabled:opacity-40"
                disabled={!floor || !inject.trim()}
                onClick={() => void doInject()}
                title="Send to current speaker (Enter)"
              >
                <Check size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TurnBubble({ turn, isUser }: { turn: RendezvousTurn; isUser: boolean }) {
  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      <div className="mb-0.5 flex items-center gap-1.5 px-1">
        <span className={`text-2xs font-medium ${isUser ? 'text-accent' : 'text-ink-dim'}`}>{turn.name}</span>
        <span className="text-2xs text-ink-faint/60">{timeAgo(turn.ts)}</span>
      </div>
      <div className="max-w-[80%] space-y-1">
        {!isUser && <div className="rounded-lg bg-bg-elev px-2.5 py-1 text-2xs italic text-ink-faint">📨 {turn.prompt}</div>}
        {turn.reply && (
          <div
            className={`whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5 text-[13px] leading-relaxed transition-base ${
              isUser ? 'bg-accent/15 text-ink' : 'bg-bg-panel text-ink-dim'
            }`}
          >
            {turn.reply}
          </div>
        )}
      </div>
    </div>
  );
}

function modeLabel(m: RendezvousMode): string {
  return m === 'manual' ? 'Manual' : m === 'round-robin' ? 'Round-robin' : 'Orchestrator';
}
function modeHint(m: RendezvousMode): string {
  return m === 'manual'
    ? 'you pass the floor after each agent'
    : m === 'round-robin'
      ? 'agents take turns automatically in order'
      : 'an AI moderator picks who speaks next';
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
}

/** 编排器（AI 主持）给下一个发言者的 prompt：综合前文 */
function buildOrchestratorPrompt(topic: string, turns: RendezvousTurn[], _lastPrompt: string): string {
  const recap = turns
    .slice(-4)
    .map((t) => `${t.name}: ${t.reply?.slice(0, 120) ?? '(无输出)'}`)
    .join('\n');
  return `We're collaborating on: ${topic}.\nSo far:\n${recap || '(just starting)'}\n\nAs the next speaker, build on the above. Be concise.`;
}

/** round-robin 给下一个发言者的 prompt */
function buildFollowupPrompt(topic: string, name: string, turns: RendezvousTurn[]): string {
  const prev = turns[turns.length - 1];
  const ctx = prev ? `${prev.name} just said: ${prev.reply?.slice(0, 150) ?? '(nothing)'}` : 'You are first.';
  return `We're collaborating on: ${topic}. ${ctx}\n\n${name}, your turn — respond and contribute.`;
}
