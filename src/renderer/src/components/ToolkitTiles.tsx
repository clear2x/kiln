// src/renderer/src/components/ToolkitTiles.tsx
// 底部常驻 Toolkit tiles：内置工具 + 用户自定义工具（持久化、可添加/删除）。
// 点击 tile → 对选中 worktree 执行，结果写入选中的"工具输出"视图（中区显示）。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { useStore } from '../store/useStore';
import type { ToolkitAction, ToolkitResult, CustomTool } from '@shared/types';
import { Wrench, Loader2, Plus, X } from 'lucide-react';

/** 内置 tile 用的小图标（按 action.id 映射，回退通用）。 */
const TILES: Record<string, { label: string; icon: string }> = {
  'git-status': { label: '状态', icon: '◉' },
  'git-log': { label: '日志', icon: '⌗' },
  'git-diff': { label: '差异', icon: '⇄' },
  'git-branch': { label: '分支', icon: '⌥' },
  build: { label: '构建', icon: '⚒' },
  test: { label: '测试', icon: '✓' },
  lint: { label: '检查', icon: '▦' },
  install: { label: '安装', icon: '⤓' },
};

export function ToolkitTiles() {
  const [builtins, setBuiltins] = useState<ToolkitAction[]>([]);
  const [customTools, setCustomTools] = useState<CustomTool[]>([]);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newCmd, setNewCmd] = useState('');
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const setToolkitResult = useStore((s) => s.setToolkitResult);
  const showToast = useStore((s) => s.showToast);

  // 加载内置 + 自定义工具
  useEffect(() => {
    api.toolkit.builtin().then(setBuiltins).catch(() => setBuiltins([]));
    api.store.getState().then((s) => setCustomTools(s.customTools ?? [])).catch(() => {});
  }, []);

  const run = async (a: ToolkitAction) => {
    if (!selectedWt) return;
    setRunningId(a.id);
    try {
      const res: ToolkitResult = await api.toolkit.run({
        worktreePath: selectedWt,
        command: a.command,
        args: a.args,
      });
      setToolkitResult({ action: a, res });
    } catch (e) {
      setToolkitResult({ action: a, res: { exitCode: -1, stdout: '', stderr: String(e) } });
    } finally {
      setRunningId(null);
    }
  };

  const addCustomTool = async () => {
    if (!newLabel.trim() || !newCmd.trim()) return;
    const tool: CustomTool = {
      id: `custom-${Date.now().toString(36)}`,
      label: newLabel.trim(),
      icon: '▸',
      command: newCmd.trim().split(' ')[0],
      args: newCmd.trim().split(' ').slice(1),
    };
    const state = await api.store.saveCustomTool(tool);
    setCustomTools(state.customTools ?? []);
    setNewLabel('');
    setNewCmd('');
    setAdding(false);
    showToast(`已添加工具「${tool.label}」`, 'ok');
  };

  const removeCustomTool = async (id: string, label: string) => {
    const state = await api.store.deleteCustomTool(id);
    setCustomTools(state.customTools ?? []);
    showToast(`已删除工具「${label}」`, 'ok');
  };

  // 合并内置 + 自定义
  const allActions: ToolkitAction[] = [
    ...builtins,
    ...customTools.map((t) => ({ id: t.id, label: t.label, command: t.command, args: t.args })),
  ];

  return (
    <div className="shrink-0 border-t border-line p-2">
      <div className="mb-1.5 flex items-center gap-1.5 px-0.5">
        <Wrench size={11} className="text-ink-faint" />
        <span className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">工具箱</span>
        <span className="text-2xs text-ink-faint/50">{allActions.length}</span>
        {!selectedWt && <span className="ml-auto text-2xs text-ink-faint/60">选择一个会话</span>}
        <button
          className="ml-auto rounded p-0.5 text-ink-faint transition-base hover:bg-bg-elev hover:text-ink"
          onClick={() => setAdding((a) => !a)}
          title="添加自定义工具"
          aria-label="添加自定义工具"
        >
          <Plus size={11} />
        </button>
      </div>
      {adding && (
        <div className="mb-1.5 space-y-1 rounded border border-line bg-bg-base/50 p-1.5">
          <input
            className="w-full rounded bg-black/40 px-1.5 py-0.5 text-2xs text-ink outline-none placeholder:text-ink-faint focus:ring-1 focus:ring-accent"
            placeholder="工具名（如「部署」）"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void addCustomTool(); }}
          />
          <input
            className="w-full rounded bg-black/40 px-1.5 py-0.5 font-mono text-2xs text-ink outline-none placeholder:text-ink-faint focus:ring-1 focus:ring-accent"
            placeholder="命令（如 npm run deploy）"
            value={newCmd}
            onChange={(e) => setNewCmd(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void addCustomTool(); }}
          />
          <div className="flex gap-1">
            <button className="flex-1 rounded bg-accent px-2 py-0.5 text-2xs text-black hover:bg-accent/90" onClick={() => void addCustomTool()}>添加</button>
            <button className="rounded px-2 py-0.5 text-2xs text-ink-faint hover:bg-bg-hover" onClick={() => setAdding(false)}>取消</button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-4 gap-1">
        {allActions.map((a) => {
          const tile = TILES[a.id] ?? { label: a.label, icon: '▸' };
          const busy = runningId === a.id;
          const isCustom = a.id.startsWith('custom-');
          return (
            <div key={a.id} className="group/tile relative">
              <button
                className="flex w-full flex-col items-center gap-0.5 rounded border border-line bg-bg-panel/60 py-1.5 text-ink-dim transition-base hover:border-accent/40 hover:bg-bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                disabled={!selectedWt || busy}
                onClick={() => void run(a)}
                title={`${a.label}${selectedWt ? '' : ' (选择一个会话)'}`}
                aria-label={a.label}
              >
                {busy ? (
                  <Loader2 size={13} className="animate-spin text-accent" />
                ) : (
                  <span className="text-sm leading-none">{tile.icon}</span>
                )}
                <span className="text-2xs">{tile.label}</span>
              </button>
              {isCustom && (
                <button
                  className="absolute -right-0.5 -top-0.5 hidden h-3.5 w-3.5 items-center justify-center rounded-full bg-err/80 text-white group-hover/tile:flex"
                  onClick={(e) => { e.stopPropagation(); void removeCustomTool(a.id, a.label); }}
                  title="删除此工具"
                >
                  <X size={8} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
