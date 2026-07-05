// src/renderer/src/components/SpawnSubagentsDialog.tsx
// 批量派生子 agent 对话框：在父 worktree 下创建 N 个独立子分支，
// 各自启动独立 agent 会话并行干活，并自动建立父子关系（树形嵌套显示）。
// 视觉风格与 NewWorktreeDialog 一致。
import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEscClose } from '../hooks/useEscClose';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useStore } from '../store/useStore';
import { Plus, X, Sparkles, Server, FlaskConical, FileText, Cpu } from 'lucide-react';

interface TaskRow {
  id: number;
  label: string;
  prompt: string;
}

/** 快捷任务模板：点击追加一行并填入预置 label + prompt 占位。 */
const TEMPLATES: { key: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; prompt: string }[] = [
  { key: 'frontend', label: '前端', icon: Cpu, prompt: '实现前端界面与交互：根据需求完成页面布局、组件开发、状态管理，并确保响应式与无障碍。' },
  { key: 'backend', label: '后端', icon: Server, prompt: '实现后端接口与数据层：设计 API、数据库模型与业务逻辑，补充单元测试。' },
  { key: 'test', label: '测试', icon: FlaskConical, prompt: '补充并跑通测试：为本次改动编写单元/集成测试，修复发现的回归。' },
  { key: 'docs', label: '文档', icon: FileText, prompt: '更新文档：同步 README / API 文档 / 变更日志，反映本次改动。' },
];

let rowSeq = 1;

export function SpawnSubagentsDialog({ parentPath, parentName, onClose }: { parentPath: string; parentName: string; onClose: () => void }) {
  const spawnSubagents = useStore((s) => s.spawnSubagents);
  const [rows, setRows] = useState<TaskRow[]>([
    { id: rowSeq++, label: '', prompt: '' },
    { id: rowSeq++, label: '', prompt: '' },
  ]);
  const [busy, setBusy] = useState(false);
  useEscClose(onClose, busy);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, !busy);

  const update = (id: number, patch: Partial<Omit<TaskRow, 'id'>>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRow = () => setRows((rs) => [...rs, { id: rowSeq++, label: '', prompt: '' }]);
  const removeRow = (id: number) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : rs));

  const applyTemplate = (t: (typeof TEMPLATES)[number]) => {
    // 找第一个空行填入；都非空则追加一行
    const emptyIdx = rows.findIndex((r) => !r.label && !r.prompt);
    if (emptyIdx >= 0) {
      setRows((rs) => rs.map((r, i) => (i === emptyIdx ? { ...r, label: t.label, prompt: t.prompt } : r)));
    } else {
      setRows((rs) => [...rs, { id: rowSeq++, label: t.label, prompt: t.prompt }]);
    }
  };

  const validTasks = rows.filter((r) => r.prompt.trim());
  const canSubmit = validTasks.length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    const ok = await spawnSubagents(
      parentPath,
      validTasks.map((r) => ({ label: r.label.trim() || r.prompt.trim().slice(0, 16), prompt: r.prompt.trim() })),
    );
    setBusy(false);
    if (ok) onClose();
  };

  // 用 Portal 渲染到 document.body：侧边栏（aside.glass-app）的 backdrop-filter 会
  // 创建独立的 stacking context，导致 fixed 定位的对话框被锚定在侧边栏内而非视口，
  // 表现为对话框只占右侧面板那么宽、偏在一边（明显 bug）。Portal 跳出该 context。
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 animate-fade-in" onClick={onClose}>
      <div
        ref={dialogRef}
        className="max-h-[88vh] w-[520px] overflow-y-auto rounded-lg border border-line bg-bg-panel p-4 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <Sparkles size={15} className="text-accent" />
          <h2 className="text-sm font-semibold text-ink">派生子 agent</h2>
        </div>
        <p className="mt-1 text-2xs text-ink-faint/70">
          在「<span className="text-ink-dim">{parentName}</span>」下创建 {rows.length} 个独立分支，各自启动 agent 并行干活，结果挂在父 agent 下方。
        </p>

        {/* 快捷模板 */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">快捷模板</label>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {TEMPLATES.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                className="flex items-center gap-1 rounded border border-line bg-black/30 px-2 py-1 text-2xs text-ink-dim transition-base hover:border-accent/50 hover:text-accent"
                onClick={() => applyTemplate(t)}
              >
                <Icon size={12} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* 任务列表 */}
        <label className="mt-3 block text-2xs uppercase tracking-wide text-ink-faint">任务（每个任务 = 一个并行子 agent）</label>
        <div className="mt-1.5 space-y-2">
          {rows.map((r, idx) => (
            <div key={r.id} className="rounded border border-line bg-black/30 p-2">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded bg-bg-elev px-1 text-2xs text-ink-faint">{idx + 1}</span>
                <input
                  className="min-w-0 flex-1 rounded border border-line bg-bg-base px-1.5 py-1 text-xs text-ink outline-none transition-base focus:border-accent"
                  placeholder="标签（如「登录页」），留空则取任务前 16 字"
                  value={r.label}
                  onChange={(e) => update(r.id, { label: e.target.value })}
                />
                <button
                  className="shrink-0 rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-err disabled:opacity-30"
                  onClick={() => removeRow(r.id)}
                  disabled={rows.length <= 1}
                  title="删除此任务"
                >
                  <X size={13} />
                </button>
              </div>
              <textarea
                className="mt-1.5 w-full resize-none rounded border border-line bg-bg-base px-1.5 py-1 text-xs text-ink outline-none transition-base focus:border-accent"
                rows={2}
                placeholder="任务描述：这个子 agent 要干什么（会作为 prompt 投递给它）"
                value={r.prompt}
                onChange={(e) => update(r.id, { prompt: e.target.value })}
              />
            </div>
          ))}
        </div>

        <button
          className="mt-2 flex items-center gap-1 rounded border border-dashed border-line px-2 py-1 text-2xs text-ink-faint transition-base hover:border-accent/50 hover:text-accent"
          onClick={addRow}
        >
          <Plus size={12} /> 增加任务
        </button>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-2xs text-ink-faint/60">{validTasks.length} 个有效任务将派生</span>
          <div className="flex gap-2">
            <button
              className="rounded px-3 py-1 text-sm text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
              onClick={onClose}
              disabled={busy}
            >
              取消
            </button>
            <button
              className="rounded bg-accent px-3 py-1 text-sm text-black transition-base hover:bg-accent/90 disabled:opacity-50"
              disabled={!canSubmit}
              onClick={() => void submit()}
            >
              {busy ? '派生中…' : `派生 ${validTasks.length} 个`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
