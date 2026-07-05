// src/renderer/src/components/SettingsModal.tsx
import { useState, useRef } from 'react';
import { useEscClose } from '../hooks/useEscClose';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useStore } from '../store/useStore';
import { Bot, Sparkles, Check } from 'lucide-react';

/** 预设 agent 快选。demo 是内置演示，无需安装。 */
const PRESETS: Array<{ command: string; label: string; desc: string; highlight?: boolean }> = [
  { command: 'claude', label: 'Claude Code', desc: 'Anthropic' },
  { command: 'codex', label: 'Codex', desc: 'OpenAI' },
  { command: 'opencode', label: 'OpenCode', desc: '开源' },
  { command: 'demo', label: 'Demo agent', desc: '内置，免安装', highlight: true },
];

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const agent = useStore((s) => s.settings.agent);
  const setAgentConfig = useStore((s) => s.setAgentConfig);
  const [command, setCommand] = useState(agent.command);
  const [args, setArgs] = useState(agent.args.join(' '));
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEscClose(onClose, busy);
  useFocusTrap(dialogRef, !busy);

  const save = async () => {
    setBusy(true);
    await setAgentConfig(
      command.trim() || 'claude',
      args.trim() ? args.trim().split(/\s+/) : [],
    );
    setBusy(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-[420px] rounded-lg border border-line bg-bg-panel p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Bot size={15} className="text-accent" /> Agent settings
        </h2>
        <p className="mt-1 text-xs text-ink-dim">
          选择在每个工作树中运行的编码 agent，或试用内置演示。
        </p>

        {/* 预设快选 */}
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          {PRESETS.map((p) => {
            const selected = command.trim() === p.command;
            return (
              <button
                key={p.command}
                className={`group flex cursor-pointer items-center gap-2 rounded border px-2.5 py-2 text-left transition-base ${
                  selected
                    ? 'border-accent/60 bg-accent/10'
                    : 'border-line hover:border-ink-faint/40 hover:bg-bg-hover'
                }`}
                onClick={() => setCommand(p.command)}
                title={p.command}
              >
                {p.highlight ? (
                  <Sparkles size={14} className="shrink-0 text-accent" />
                ) : (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-ink-faint" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-ink">{p.label}</span>
                  <span className="block truncate text-2xs text-ink-faint">{p.desc}</span>
                </span>
                {selected && <Check size={13} className="shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>

        {/* 自定义命令（高级） */}
        <details className="mt-3">
          <summary className="cursor-pointer text-2xs text-ink-faint hover:text-ink-dim">
            Custom command (advanced)
          </summary>
          <div className="mt-2">
            <label className="block text-xs text-ink-faint">命令</label>
            <input
              className="mt-1 w-full rounded border border-line bg-bg-base px-2 py-1.5 font-mono text-sm text-ink outline-none transition-base focus:border-accent"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
            <label className="mt-2 block text-xs text-ink-faint">参数</label>
            <input
              className="mt-1 w-full rounded border border-line bg-bg-base px-2 py-1.5 font-mono text-sm text-ink outline-none transition-base focus:border-accent"
              placeholder="（空格分隔）"
              value={args}
              onChange={(e) => setArgs(e.target.value)}
            />
          </div>
        </details>

        <div className="mt-4 flex justify-end gap-2">
          <button
            className="cursor-pointer rounded px-3 py-1 text-sm text-ink-dim transition-base hover:bg-bg-hover"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="cursor-pointer rounded bg-accent px-3 py-1 text-sm text-bg-base transition-base hover:bg-accent/90 disabled:opacity-50"
            disabled={busy}
            onClick={() => void save()}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
