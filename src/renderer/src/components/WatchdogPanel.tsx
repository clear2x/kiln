// src/renderer/src/components/WatchdogPanel.tsx
// Watchdog 配置面板：为当前 worktree 设置"会话需要关注时自动回应"的规则。
// 对照真实 Kiln 的 Watchdogs：给 agent 指令，自动处理后向往返。
import { useState } from 'react';
import { useStore } from '../store/useStore';
import type { WatchdogRule } from '@shared/types';
import { Dog, X, Power, Shield } from 'lucide-react';

const DEFAULT_RULE: WatchdogRule = {
  enabled: false,
  response: 'yes, proceed with the safest option',
  delayMs: 1500,
  maxTriggers: 10,
};

export function WatchdogPanel({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const existing = useStore((s) => s.watchdogs[worktreePath]);
  const setWatchdog = useStore((s) => s.setWatchdog);
  const [rule, setRule] = useState<WatchdogRule>(existing ?? DEFAULT_RULE);

  const update = (patch: Partial<WatchdogRule>) => setRule((r) => ({ ...r, ...patch }));
  const save = async () => {
    await setWatchdog(worktreePath, rule);
    onClose();
  };

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Dog size={13} className="text-accent" />
        <span className="text-xs font-medium text-ink-dim">看护</span>
        <span className="truncate font-mono text-[11px] text-ink-faint">{worktreePath.split('/').pop()}</span>
        <button className="ml-auto rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={onClose} title="关闭">
          <X size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        <div className="mx-auto max-w-md space-y-4">
          {/* 说明 */}
          <div className="rounded-lg border border-line bg-bg-panel/50 p-3">
            <div className="mb-1 flex items-center gap-1.5">
              <Shield size={13} className="text-accent" />
              <span className="text-xs font-medium text-ink">工作原理</span>
            </div>
            <p className="text-2xs leading-relaxed text-ink-dim">
              当该 agent 的会话卡在等待决策、澄清或 yes/no 时，看护会自动发送你的回应 —— 处理这些来回，直到工作达到可审查的状态。
            </p>
          </div>

          {/* 启用开关 */}
          <button
            className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 transition-base ${
              rule.enabled ? 'border-accent/60 bg-accent/10' : 'border-line hover:bg-bg-hover'
            }`}
            onClick={() => update({ enabled: !rule.enabled })}
          >
            <Power size={14} className={rule.enabled ? 'text-accent' : 'text-ink-faint'} />
            <span className="flex-1 text-left text-xs text-ink">
              {rule.enabled ? '看护已启用' : '看护已停用'}
            </span>
            <span className={`h-4 w-7 rounded-full p-0.5 transition-base ${rule.enabled ? 'bg-accent' : 'bg-ink-faint/30'}`}>
              <span className={`block h-3 w-3 rounded-full bg-white transition-transform ${rule.enabled ? 'translate-x-3' : ''}`} />
            </span>
          </button>

          {/* 自动回应 */}
          <div>
            <label className="mb-1 block text-2xs uppercase tracking-wide text-ink-faint">自动回应</label>
            <textarea
              className="w-full resize-none rounded border border-line bg-bg-base px-2 py-1.5 text-[13px] text-ink outline-none transition-base focus:border-accent"
              rows={2}
              value={rule.response}
              onChange={(e) => update({ response: e.target.value })}
              placeholder="yes, proceed with the safest option"
            />
            <p className="mt-1 text-2xs text-ink-faint/70">每当 agent 请求输入时发送给它。</p>
          </div>

          {/* 延迟 + 上限 */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-2xs uppercase tracking-wide text-ink-faint">延迟（毫秒）</label>
              <input
                type="number" min={0} max={30000} step={500}
                className="w-full rounded border border-line bg-bg-base px-2 py-1.5 font-mono text-2xs text-ink outline-none focus:border-accent"
                value={rule.delayMs}
                onChange={(e) => update({ delayMs: Math.max(0, parseInt(e.target.value) || 0) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-2xs uppercase tracking-wide text-ink-faint">最大触发次数</label>
              <input
                type="number" min={1} max={100}
                className="w-full rounded border border-line bg-bg-base px-2 py-1.5 font-mono text-2xs text-ink outline-none focus:border-accent"
                value={rule.maxTriggers}
                onChange={(e) => update({ maxTriggers: Math.max(1, parseInt(e.target.value) || 1) })}
              />
            </div>
          </div>

          <button
            className="w-full rounded-lg bg-accent py-2 text-xs font-medium text-black transition-base hover:bg-accent/90"
            onClick={() => void save()}
          >
            Save watchdog
          </button>
        </div>
      </div>
    </div>
  );
}
