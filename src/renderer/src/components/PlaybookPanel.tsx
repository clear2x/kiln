// src/renderer/src/components/PlaybookPanel.tsx
// Playbook 真编排：可编辑的步骤序列（bash 命令 / agent prompt）+ 循环次数。
// 运行：顺序执行 bash 步骤（toolkit.run），agent 步骤发给该 worktree 的 agent（sendToWorktree）。
// 持久化到 store.playbooks。对照真实 Kiln 的 bash/Claude 步骤 + 循环。
import { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { CustomPlaybook, PlaybookStep } from '@shared/types';
import { BookOpen, X, Plus, Trash2, Play, Terminal as TerminalIcon, Bot, Loader2, Check, RotateCcw } from 'lucide-react';

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function PlaybookPanel({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const playbooks = useStore((s) => s.playbooks ?? []);
  const [list, setList] = useState<CustomPlaybook[]>(playbooks);
  const [activeId, setActiveId] = useState<string | null>(playbooks[0]?.id ?? null);
  const [runLog, setRunLog] = useState<{ text: string; kind: 'info' | 'ok' | 'err' }[]>([]);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setList(playbooks);
    if (!activeId && playbooks.length) setActiveId(playbooks[0].id);
  }, [playbooks, activeId]);

  const active = list.find((p) => p.id === activeId) ?? null;

  const newPlaybook = async () => {
    const pb: CustomPlaybook = {
      id: uid(),
      name: '新剧本',
      steps: [{ id: uid(), kind: 'bash', text: 'npm test' }],
      loops: 1,
      worktreePath,
    };
    const state = await api.store.savePlaybook(pb);
    setList(state.playbooks ?? []);
    setActiveId(pb.id);
  };

  const persist = async (pb: CustomPlaybook) => {
    const state = await api.store.savePlaybook(pb);
    setList(state.playbooks ?? []);
  };

  const del = async (id: string) => {
    const state = await api.store.deletePlaybook(id);
    setList(state.playbooks ?? []);
    if (activeId === id) setActiveId(state.playbooks?.[0]?.id ?? null);
  };

  const updateActive = (patch: Partial<CustomPlaybook>) => {
    if (!active) return;
    const next = { ...active, ...patch };
    setList((l) => l.map((p) => (p.id === active.id ? next : p)));
    void persist(next);
  };

  const addStep = (kind: PlaybookStep['kind']) => {
    if (!active) return;
    const step: PlaybookStep = { id: uid(), kind, text: kind === 'bash' ? 'npm run build' : 'Refactor the auth module' };
    updateActive({ steps: [...active.steps, step] });
  };
  const updateStep = (id: string, patch: Partial<PlaybookStep>) => {
    if (!active) return;
    updateActive({ steps: active.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  };
  const delStep = (id: string) => {
    if (!active) return;
    updateActive({ steps: active.steps.filter((s) => s.id !== id) });
  };

  const log = (text: string, kind: 'info' | 'ok' | 'err' = 'info') =>
    setRunLog((l) => [...l, { text, kind }]);

  const run = async () => {
    if (!active || active.steps.length === 0) return;
    setRunning(true);
    setRunLog([]);
    log(`▶ Running "${active.name}" (${active.loops}×) on ${worktreePath.split('/').pop()}`, 'info');
    for (let loop = 0; loop < active.loops; loop++) {
      if (active.loops > 1) log(`— loop ${loop + 1}/${active.loops} —`, 'info');
      for (const step of active.steps) {
        if (step.kind === 'bash') {
          log(`$ ${step.text}`, 'info');
          try {
            const res = await api.toolkit.run({ worktreePath, command: '/bin/sh', args: ['-c', step.text] });
            if (res.stdout.trim()) log(res.stdout.trim().slice(0, 500), res.exitCode === 0 ? 'ok' : 'err');
            if (res.stderr.trim()) log(res.stderr.trim().slice(0, 500), 'err');
            log(res.exitCode === 0 ? `✓ exit 0` : `✗ exit ${res.exitCode}`, res.exitCode === 0 ? 'ok' : 'err');
            if (res.exitCode !== 0) {
              log('已中止：步骤失败', 'err');
              setRunning(false);
              return;
            }
          } catch (e) {
            log(`✗ ${String(e)}`, 'err');
            setRunning(false);
            return;
          }
        } else {
          log(`🤖 → agent: ${step.text.slice(0, 60)}`, 'info');
          const r = await api.session.sendToWorktree(worktreePath, `${step.text}\r`);
          log(r.ok ? '✓ delivered to agent' : '✗ no running agent', r.ok ? 'ok' : 'err');
          await new Promise((res) => setTimeout(res, 1200)); // 给 agent 处理时间
        }
      }
    }
    log('✔ Done', 'ok');
    setRunning(false);
  };

  return (
    <div className={embedded ? 'flex h-full bg-bg-base' : 'absolute inset-0 z-30 flex bg-bg-base'}>
      <div className="flex min-h-0 w-full">
        {/* 左：playbook 列表 */}
        <div className="w-48 shrink-0 flex flex-col border-r border-line">
          <div className="flex items-center gap-1.5 border-b border-line px-2 py-1.5">
            <BookOpen size={12} className="text-accent" />
            <span className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">剧本</span>
            <button className="ml-auto rounded p-0.5 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={() => void newPlaybook()} title="New">
              <Plus size={13} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {list.length === 0 && <p className="px-2 py-3 text-2xs text-ink-faint">暂无剧本。</p>}
            {list.map((p) => (
              <button
                key={p.id}
                className={`group flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs transition-base ${
                  activeId === p.id ? 'bg-bg-hover text-ink' : 'text-ink-dim hover:bg-bg-hover'
                }`}
                onClick={() => setActiveId(p.id)}
              >
                <BookOpen size={11} className="shrink-0 text-ink-faint" />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="hidden shrink-0 text-ink-faint hover:text-err group-hover:block" onClick={(e) => { e.stopPropagation(); void del(p.id); }}>
                  <Trash2 size={11} />
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* 右：编辑器 + 运行日志 */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {active ? (
            <>
              <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
                <input
                  className="min-w-0 flex-1 rounded bg-transparent text-sm font-medium text-ink outline-none focus:bg-bg-hover"
                  value={active.name}
                  onChange={(e) => updateActive({ name: e.target.value })}
                />
                <label className="flex items-center gap-1 text-2xs text-ink-faint">
                  循环
                  <input
                    type="number" min={1} max={20}
                    className="w-10 rounded border border-line bg-bg-base px-1 py-0.5 text-center font-mono text-2xs text-ink outline-none focus:border-accent"
                    value={active.loops}
                    onChange={(e) => updateActive({ loops: Math.max(1, parseInt(e.target.value) || 1) })}
                  />
                </label>
                <button
                  className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs text-black transition-base hover:bg-accent/90 disabled:opacity-50"
                  disabled={running || active.steps.length === 0}
                  onClick={() => void run()}
                  title={`Run on ${worktreePath.split('/')?.pop() ?? 'worktree'}`}
                >
                  {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Run
                </button>
                {!embedded && (
                  <button className="rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={onClose} title="关闭">
                    <X size={15} />
                  </button>
                )}
              </div>

              {/* 步骤 */}
              <div className="min-h-0 flex-1 overflow-auto p-2">
                <div className="mb-2 flex gap-1">
                  <button className="flex items-center gap-1 rounded border border-line px-2 py-0.5 text-2xs text-ink-dim hover:bg-bg-hover hover:text-ink" onClick={() => addStep('bash')}>
                    <TerminalIcon size={11} /> bash 步骤
                  </button>
                  <button className="flex items-center gap-1 rounded border border-line px-2 py-0.5 text-2xs text-ink-dim hover:bg-bg-hover hover:text-ink" onClick={() => addStep('agent')}>
                    <Bot size={11} /> agent 步骤
                  </button>
                </div>
                {active.steps.map((s, i) => (
                  <div key={s.id} className="group mb-1.5 flex items-start gap-2 rounded border border-line bg-bg-panel/50 p-1.5">
                    <span className="mt-1 w-4 shrink-0 text-center font-mono text-2xs text-ink-faint">{i + 1}</span>
                    <span className="mt-0.5 shrink-0">
                      {s.kind === 'bash' ? <TerminalIcon size={12} className="text-warn" /> : <Bot size={12} className="text-accent" />}
                    </span>
                    <textarea
                      className="min-h-[40px] flex-1 resize-none rounded bg-bg-base px-1.5 py-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent"
                      value={s.text}
                      onChange={(e) => updateStep(s.id, { text: e.target.value })}
                      placeholder={s.kind === 'bash' ? 'npm test' : '给 agent 的提示'}
                    />
                    <button className="mt-0.5 hidden text-ink-faint hover:text-err group-hover:block" onClick={() => delStep(s.id)} title="Remove">
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
                {active.steps.length === 0 && <p className="px-1 py-4 text-center text-2xs text-ink-faint">添加步骤来构建你的剧本。</p>}
              </div>

              {/* 运行日志 */}
              {runLog.length > 0 && (
                <div className="max-h-40 shrink-0 overflow-auto border-t border-line bg-bg-base p-2">
                  <div className="mb-1 flex items-center gap-1">
                    <RotateCcw size={10} className="text-ink-faint" />
                    <span className="text-2xs uppercase tracking-wide text-ink-faint">运行日志</span>
                    {!running && <Check size={11} className="ml-auto text-ok" />}
                  </div>
                  {runLog.map((l, i) => (
                    <pre key={i} className={`whitespace-pre-wrap break-all font-mono text-2xs ${l.kind === 'ok' ? 'text-ok' : l.kind === 'err' ? 'text-err' : 'text-ink-dim'}`}>{l.text}</pre>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2">
              <BookOpen size={24} className="text-ink-faint/40" />
              <p className="text-xs text-ink-faint">未选中剧本。</p>
              <button className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs text-black hover:bg-accent/90" onClick={() => void newPlaybook()}>
                <Plus size={12} /> 创建一个
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
