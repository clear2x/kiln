// src/renderer/src/components/SessionContextMenu.tsx
// 右键 agent 卡片的上下文菜单：管理（重命名/分组）+ subagent（派生/提升）+ 查看。
// 通过 createPortal 渲染到 document.body + position:fixed 定位在光标处——
// 否则右侧面板 aside.glass-app 的 backdrop-filter 会创建独立 stacking context，
// 菜单被锚定在面板内、被底部技能/工具箱区域遮挡（用户报告的「弹窗下面在技能下层」）。
import { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { Worktree } from '@shared/types';
import {
  RotateCw, Pencil, GitCompareArrows, FileBarChart2,
  StickyNote, Table2, Users, Copy, Trash2,
  ArrowUpFromLine, Box, Plus, Info, GitBranch,
  TerminalSquare, Wrench, BellRing, Square,
} from 'lucide-react';

/**
 * 递归收集某 worktree 的所有后代子 agent 路径（子、孙、…）。
 * subagents 是 Record<childPath, parentPath>，需反向遍历。
 */
function collectDescendants(parentPath: string, subagents: Record<string, string>): string[] {
  const out: string[] = [];
  const queue = [parentPath];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const [child, parent] of Object.entries(subagents)) {
      if (parent === cur && !out.includes(child)) {
        out.push(child);
        queue.push(child); // 递归找孙
      }
    }
  }
  return out;
}

export function SessionContextMenu({ wt, x, y, onSpawn, onClose }: { wt: Worktree; x: number; y: number; onSpawn: () => void; onClose: () => void }) {
  const selectWt = useStore((s) => s.selectWorktree);
  const setView = useStore((s) => s.setContentView);
  const removeWorktree = useStore((s) => s.removeWorktree);
  const renameLabel = useStore((s) => s.renameLabel);
  const removeSubagent = useStore((s) => s.removeSubagent);
  const setBox = useStore((s) => s.setBox);
  const subagents = useStore((s) => s.subagents);
  const showToast = useStore((s) => s.showToast);
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState('');
  const [boxOpen, setBoxOpen] = useState(false);
  const [boxVal, setBoxVal] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  // 视口边缘自适应：菜单超出右/下边界时翻到左/上侧，避免被裁切。
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setPos({
      left: x + w > vw - 8 ? Math.max(8, x - w) : x,
      top: y + h > vh - 8 ? Math.max(8, y - h) : y,
    });
  }, [x, y, renaming, boxOpen]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [onClose]);

  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const isSub = !!subagents[wt.path];

  const Item = ({ icon: Icon, label, onClick, danger, disabled }: {
    icon: React.ComponentType<{ size?: number }>; label: string; onClick: () => void; danger?: boolean; disabled?: boolean;
  }) => (
    <button
      className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs transition-base hover:bg-bg-hover ${danger ? 'text-err' : 'text-ink-dim hover:text-ink'} ${disabled ? 'opacity-40' : ''}`}
      onClick={act(onClick)}
      disabled={disabled}
    >
      <Icon size={13} />
      {label}
    </button>
  );

  const doRename = async () => {
    if (renameVal.trim()) await renameLabel(wt.path, renameVal.trim());
    setRenaming(false);
    onClose();
  };
  const doSetBox = async () => {
    if (boxVal.trim()) { await setBox(wt.path, boxVal.trim()); showToast(`已移入 Box「${boxVal.trim()}」`, 'ok'); }
    setBoxOpen(false);
    onClose();
  };
  // End Session：停止进程但保留 worktree（区别于「移除工作树」）。
  // 级联：同时停止所有后代子 agent（递归）。
  const doEndSession = async () => {
    const descendants = collectDescendants(wt.path, subagents);
    const all = [wt.path, ...descendants];
    let stopped = 0;
    for (const p of all) {
      const r = await api.session.stopByWorktree(p);
      if (r.ok) stopped++;
    }
    showToast(
      descendants.length > 0
        ? `已结束 ${stopped} 个会话（含 ${descendants.length} 个子 agent，保留工作树）`
        : stopped > 0 ? `已结束会话（保留工作树）` : '无活跃会话',
      stopped > 0 ? 'ok' : 'warn',
    );
    onClose();
  };

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60]" />
      <div ref={ref} className="fixed z-[61] w-48 overflow-hidden rounded-lg border border-line bg-bg-panel py-1 shadow-2xl animate-scale-in" style={{ left: pos.left, top: pos.top }}>
        {renaming ? (
          <div className="px-2 py-1.5">
            <input autoFocus className="w-full rounded border border-accent bg-bg-base px-1.5 py-1 text-xs text-ink outline-none" placeholder="新名称" value={renameVal} onChange={(e) => setRenameVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void doRename(); if (e.key === 'Escape') { setRenaming(false); onClose(); } }} />
          </div>
        ) : boxOpen ? (
          <div className="px-2 py-1.5">
            <input autoFocus className="w-full rounded border border-accent bg-bg-base px-1.5 py-1 text-xs text-ink outline-none" placeholder="Box 名称（如「认证模块」）" value={boxVal} onChange={(e) => setBoxVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void doSetBox(); if (e.key === 'Escape') { setBoxOpen(false); onClose(); } }} />
          </div>
        ) : (
          <>
            <Item icon={RotateCw} label="重启会话" onClick={() => selectWt(wt.path)} />
            <Item icon={TerminalSquare} label="切换到会话" onClick={() => { selectWt(wt.path); setView('terminal'); }} />
            <button className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink" onClick={() => setRenaming(true)}>
              <Pencil size={13} /> 重命名
            </button>
            <button className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink" onClick={() => setBoxOpen(true)}>
              <Box size={13} /> 移入 Box
            </button>
            <div className="my-1 border-t border-line" />
            <Item icon={Plus} label="派生子 agent" onClick={onSpawn} />
            <Item icon={GitBranch} label="创建工作树" onClick={() => void useStore.getState().addWorktree(`wt-${Date.now().toString(36)}`)} />
            <Item icon={BellRing} label="创建看门狗" onClick={() => { selectWt(wt.path); setView('watchdog'); }} />
            {isSub && <Item icon={ArrowUpFromLine} label="提升为顶级" onClick={() => void removeSubagent(wt.path)} />}
            <div className="my-1 border-t border-line" />
            <Item icon={Wrench} label="工具" onClick={() => { selectWt(wt.path); setView('toolkit-output'); }} />
            <div className="my-1 border-t border-line" />
            <Item icon={GitCompareArrows} label="查看改动" onClick={() => { selectWt(wt.path); setView('diff'); }} />
            {isSub && (
              <Item icon={GitBranch} label="合并到主线" onClick={async () => {
                selectWt(wt.path);
                const repo = useStore.getState().selectedRepoPath;
                if (!repo) { showToast('未选中仓库', 'err'); return; }
                showToast(`正在合并 ${wt.branch}…`, 'ok');
                try {
                  const res = await api.git.mergeBranch({ repoPath: repo, branch: wt.branch, noFf: true, message: `Merge ${wt.branch} into main` });
                  if (res.ok) {
                    showToast(`已合并 ${wt.branch} 到主线`, 'ok');
                  } else if (res.conflict) {
                    showToast(`合并冲突：${wt.branch}，已回退。请手动解决冲突后重试。`, 'warn');
                  } else {
                    showToast(`合并失败：${res.message.slice(0, 60)}`, 'err');
                  }
                } catch (e) {
                  showToast(`合并异常：${String(e).slice(0, 60)}`, 'err');
                }
              }} />
            )}
            <Item icon={FileBarChart2} label="报告" onClick={() => { selectWt(wt.path); setView('report'); }} />
            <Item icon={StickyNote} label="笔记" onClick={() => { selectWt(wt.path); setView('notes'); }} />
            <Item icon={Table2} label="表格" onClick={() => { selectWt(wt.path); setView('table'); }} />
            <div className="my-1 border-t border-line" />
            <Item icon={Users} label="加入联席会议" onClick={() => { selectWt(wt.path); window.dispatchEvent(new CustomEvent('kiln:meeting')); }} />
            <Item icon={Copy} label="复制分支名" onClick={() => void navigator.clipboard.writeText(wt.branch).then(() => showToast('已复制分支', 'ok'))} />
            <Item icon={Info} label="详情" onClick={() => { selectWt(wt.path); showToast(`分支 ${wt.branch} · HEAD ${wt.head} · ${wt.exists ? '存在' : '缺失'}`, 'ok'); }} />
            <div className="my-1 border-t border-line" />
            <Item icon={Square} label="结束会话" onClick={() => void doEndSession()} />
            <Item icon={Trash2} label="结束会话并移除工作树" danger onClick={async () => {
              // 级联：先停所有后代会话，再移除所有后代 worktree，最后移除自己
              const descendants = collectDescendants(wt.path, subagents);
              for (const p of descendants) await api.session.stopByWorktree(p);
              for (const p of descendants) await removeWorktree(p, true);
              await removeWorktree(wt.path, true);
              showToast(descendants.length > 0 ? `已结束并移除（含 ${descendants.length} 个子 agent）` : '已结束并移除工作树', 'ok');
              onClose();
            }} />
          </>
        )}
      </div>
    </>,
    document.body,
  );
}
