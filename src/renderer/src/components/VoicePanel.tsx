// src/renderer/src/components/VoicePanel.tsx
// Voice Transcription：优先本地 whisper.cpp（MediaRecorder→whisper），回退浏览器引擎。
// 显示当前使用的引擎 + 缺失依赖提示。转写结果可一键发给当前 agent。
import { useVoiceTranscription } from '../hooks/useVoiceTranscription';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import { Mic, MicOff, Square, Send, Trash2, AlertTriangle, Loader2, Cpu, Globe } from 'lucide-react';

export function VoicePanel({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const { listening, transcript, engine, hint, busy, supported, start, stop, clear } = useVoiceTranscription();
  const showToast = useStore((s) => s.showToast);

  const send = async () => {
    const t = transcript.trim();
    if (!t) return;
    const res = await api.session.sendToWorktree(worktreePath, `${t}\r`);
    showToast(res.ok ? '已发送给 agent' : '没有运行中的 agent', res.ok ? 'ok' : 'err');
    clear();
  };

  const engineLabel = engine === 'whisper.cpp' ? 'whisper.cpp · local' : engine === 'webspeech' ? 'browser engine' : engine === 'checking' ? '检测中…' : 'unavailable';

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        {listening ? <Mic size={13} className="animate-pulse text-accent" /> : <MicOff size={13} className="text-ink-faint" />}
        <span className="text-xs font-medium text-ink-dim">语音</span>
        <span className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs ${engine === 'whisper.cpp' ? 'bg-ok/15 text-ok' : 'bg-bg-elev text-ink-faint'}`}>
          {engine === 'whisper.cpp' ? <Cpu size={10} /> : <Globe size={10} />} {engineLabel}
        </span>
        {listening && <span className="rounded bg-accent/20 px-1.5 py-0.5 text-2xs text-accent">recording</span>}
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
        {!supported && engine === 'unavailable' ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <AlertTriangle size={22} className="text-warn" />
            <p className="text-xs text-ink-faint">语音转写不可用。{hint}</p>
          </div>
        ) : (
          <>
            <button
              className={`flex h-20 w-20 items-center justify-center rounded-full transition-all duration-300 ${
                listening ? 'bg-accent text-black scale-110 shadow-lg shadow-accent/30' : 'bg-bg-panel text-ink-dim hover:bg-bg-hover hover:text-ink'
              } ${busy ? 'opacity-60' : ''}`}
              onClick={() => (busy ? undefined : listening ? stop() : start())}
              disabled={busy}
              title={listening ? 'Stop' : 'Start listening'}
            >
              {busy ? <Loader2 size={26} className="animate-spin" /> : listening ? <Square size={26} /> : <Mic size={30} />}
            </button>
            <p className="text-2xs text-ink-faint">{busy ? '转写中…' : listening ? '点击停止 · 自然说话' : '点击麦克风开始说话'}</p>

            <div className="w-full max-w-lg min-h-[80px] rounded-lg border border-line bg-bg-panel/50 p-3">
              {transcript ? (
                <p className="text-[13px] leading-relaxed text-ink">{transcript}</p>
              ) : (
                <p className="text-2xs text-ink-faint/60">转写内容显示在这里…</p>
              )}
            </div>

            {hint && engine !== 'whisper.cpp' && (
              <p className="max-w-lg text-center text-2xs leading-relaxed text-ink-faint/70">{hint}</p>
            )}

            {transcript && (
              <div className="flex gap-2">
                <button className="flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink" onClick={clear}>
                  <Trash2 size={13} /> Clear
                </button>
                <button className="flex items-center gap-1 rounded bg-accent px-3 py-1.5 text-xs text-black transition-base hover:bg-accent/90" onClick={() => void send()}>
                  <Send size={13} /> Send to agent
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
