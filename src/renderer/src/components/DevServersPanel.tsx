// src/renderer/src/components/DevServersPanel.tsx
// 1-Click Dev Servers：保存启动脚本，一键跑（后台 spawn）+ 打开 localhost 页面 + 看输出。
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { DevServer } from '@shared/types';
import { Server, X, Play, Square, ExternalLink, Plus, Trash2, Loader2 } from 'lucide-react';

function uid(): string {
  return `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function DevServersPanel({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const devServers = useStore((s) => s.devServers);
  const [list, setList] = useState<DevServer[]>(devServers);
  const [activeId, setActiveId] = useState<string | null>(devServers[0]?.id ?? null);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [output, setOutput] = useState<Record<string, string>>({});
  const outRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    setList(devServers);
    if (!activeId && devServers.length) setActiveId(devServers[0].id);
  }, [devServers, activeId]);

  // 订阅 dev server 输出
  useEffect(() => {
    const off = api.dev.onOutput(({ id, data }) => {
      setOutput((o) => ({ ...o, [id]: (o[id] ?? '') + data }));
    });
    return () => off();
  }, []);

  const persist = async (ds: DevServer) => {
    const state = await api.store.saveDevServer(ds);
    setList(state.devServers ?? []);
  };
  const create = async () => {
    const ds: DevServer = { id: uid(), name: '开发服务器', command: 'npm run dev', port: 3000, worktreePath };
    await persist(ds);
    setActiveId(ds.id);
  };
  const del = async (id: string) => {
    await api.dev.stop(id);
    setRunning((r) => { const n = new Set(r); n.delete(id); return n; });
    const state = await api.store.deleteDevServer(id);
    setList(state.devServers ?? []);
    if (activeId === id) setActiveId(state.devServers?.[0]?.id ?? null);
  };

  const active = list.find((d) => d.id === activeId) ?? null;
  const isRunning = active ? running.has(active.id) : false;

  const start = async () => {
    if (!active) return;
    setOutput((o) => ({ ...o, [active.id]: '' }));
    setRunning((r) => new Set(r).add(active.id));
    await api.dev.run({ id: active.id, command: active.command, cwd: worktreePath });
  };
  const stopServer = async () => {
    if (!active) return;
    await api.dev.stop(active.id);
    setRunning((r) => { const n = new Set(r); n.delete(active.id); return n; });
  };

  useEffect(() => {
    if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [output, activeId]);

  return (
    <div className={embedded ? 'flex h-full bg-bg-base' : 'absolute inset-0 z-30 flex bg-bg-base'}>
      <div className="flex min-h-0 w-full">
        {/* 左：服务器列表 */}
        <div className="w-48 shrink-0 flex flex-col border-r border-line">
          <div className="flex items-center gap-1.5 border-b border-line px-2 py-1.5">
            <Server size={12} className="text-accent" />
            <span className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">开发服务器</span>
            <button className="ml-auto rounded p-0.5 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={() => void create()} title="New">
              <Plus size={13} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {list.length === 0 && <p className="px-2 py-3 text-2xs text-ink-faint">暂无开发服务器。</p>}
            {list.map((d) => (
              <button key={d.id} className={`group flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs transition-base ${activeId === d.id ? 'bg-bg-hover text-ink' : 'text-ink-dim hover:bg-bg-hover'}`} onClick={() => setActiveId(d.id)}>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${running.has(d.id) ? 'bg-ok animate-pulse' : 'bg-ink-faint'}`} />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="hidden text-ink-faint hover:text-err group-hover:block" onClick={(e) => { e.stopPropagation(); void del(d.id); }}><Trash2 size={11} /></span>
              </button>
            ))}
          </div>
        </div>

        {/* 右：配置 + 输出 */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {active ? (
            <>
              <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
                <input className="min-w-0 flex-1 rounded bg-transparent text-sm font-medium text-ink outline-none focus:bg-bg-hover" value={active.name} onChange={(e) => { const n = { ...active, name: e.target.value }; setList(l => l.map(d => d.id === n.id ? n : d)); void persist(n); }} />
                {isRunning ? (
                  <button className="flex items-center gap-1 rounded border border-line px-2 py-1 text-2xs text-ink-dim transition-base hover:bg-bg-hover hover:text-err" onClick={() => void stopServer()}><Square size={12} /> Stop</button>
                ) : (
                  <button className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-2xs text-black transition-base hover:bg-accent/90" onClick={() => void start()}><Play size={12} /> Run</button>
                )}
                <button className="flex items-center gap-1 rounded border border-line px-2 py-1 text-2xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink" onClick={() => void api.dev.open(active.port)} title="Open in browser"><ExternalLink size={12} /> :{active.port}</button>
                {!embedded && <button className="rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={onClose}><X size={15} /></button>}
              </div>
              <div className="shrink-0 grid grid-cols-2 gap-2 border-b border-line p-2">
                <div>
                  <label className="mb-0.5 block text-2xs uppercase tracking-wide text-ink-faint">命令</label>
                  <input className="w-full rounded border border-line bg-bg-base px-2 py-1 font-mono text-2xs text-ink outline-none focus:border-accent" value={active.command} onChange={(e) => { const n = { ...active, command: e.target.value }; setList(l => l.map(d => d.id === n.id ? n : d)); void persist(n); }} />
                </div>
                <div>
                  <label className="mb-0.5 block text-2xs uppercase tracking-wide text-ink-faint">端口</label>
                  <input type="number" className="w-full rounded border border-line bg-bg-base px-2 py-1 font-mono text-2xs text-ink outline-none focus:border-accent" value={active.port} onChange={(e) => { const n = { ...active, port: parseInt(e.target.value) || 3000 }; setList(l => l.map(d => d.id === n.id ? n : d)); void persist(n); }} />
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto bg-black/40 p-2">
                {isRunning && !output[active.id] ? (
                  <div className="flex items-center gap-2 text-2xs text-ink-faint"><Loader2 size={12} className="animate-spin" /> 启动中…</div>
                ) : (
                  <pre ref={outRef} className="whitespace-pre-wrap break-all font-mono text-2xs leading-relaxed text-ink-dim">{output[active.id] ?? '运行服务器后在此查看输出。'}</pre>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2">
              <Server size={24} className="text-ink-faint/40" />
              <p className="text-xs text-ink-faint">暂无开发服务器。</p>
              <button className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs text-black hover:bg-accent/90" onClick={() => void create()}><Plus size={12} /> Create</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
