// src/renderer/src/components/NotePanel.tsx
// Notes：每个 worktree 一份 markdown 笔记（Kiln 的"tables and notes you own"亮点）。
// 编辑/预览切换，自动持久化（防抖写入），空态有引导。
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { StickyNote, X, Eye, Pencil, Check, Send, Table2 } from 'lucide-react';
import { api } from '../ipc';

export function NotePanel({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const note = useStore((s) => s.notes?.[worktreePath] ?? '');
  const setNote = useStore((s) => s.setNote);
  const tableData = useStore((s) => s.notes?.[worktreePath + ':table'] ?? '');
  const showToast = useStore((s) => s.showToast);
  const [draft, setDraft] = useState(note);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [saved, setSaved] = useState(true);
  const [sending, setSending] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 切换 worktree 时同步草稿
  useEffect(() => {
    setDraft(note);
    setSaved(true);
  }, [worktreePath, note]);

  // 防抖持久化
  const scheduleSave = (value: string) => {
    setDraft(value);
    setSaved(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      await setNote(worktreePath, value);
      setSaved(true);
    }, 600);
  };

  // 把笔记正文（去掉 markdown 标题/格式行）作为 prompt 发给该 worktree 的 agent
  const sendToAgent = async () => {
    const prompt = draft
      .replace(/^#.*$/gm, '')
      .replace(/[*_`]/g, '')
      .trim();
    if (!prompt) return;
    setSending(true);
    const res = await api.session.sendToWorktree(worktreePath, `${prompt}\r`);
    setSending(false);
    showToast(res.ok ? '已发送给 agent' : '没有运行中的 agent for this worktree', res.ok ? 'ok' : 'err');
  };

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <StickyNote size={13} className="text-accent" />
        <span className="text-xs font-medium text-ink-dim">Note</span>
        <span className="truncate font-mono text-[11px] text-ink-faint">
          {worktreePath.split('/').pop()}
        </span>
        {/* 保存状态 */}
        <span className="flex items-center gap-1 text-2xs text-ink-faint">
          {saved ? (
            <>
              <Check size={11} className="text-ok" /> saved
            </>
          ) : (
            'saving…'
          )}
        </span>
        {/* 编辑/预览切换 */}
        <div className="ml-auto flex items-center gap-0.5">
          <button
            className={`rounded p-1 transition-base ${
              mode === 'edit' ? 'bg-bg-hover text-ink' : 'text-ink-faint hover:text-ink'
            }`}
            onClick={() => setMode('edit')}
            title="编辑"
          >
            <Pencil size={13} />
          </button>
          <button
            className={`rounded p-1 transition-base ${
              mode === 'preview' ? 'bg-bg-hover text-ink' : 'text-ink-faint hover:text-ink'
            }`}
            onClick={() => setMode('preview')}
            title="预览"
          >
            <Eye size={13} />
          </button>
          {/* 插入当前 worktree 的 Table 数据 */}
          <button
            className="rounded p-1 text-ink-faint transition-base hover:text-ink disabled:opacity-30"
            disabled={!tableData.trim()}
            onClick={() => {
              const insertion = `\n\n## 关联表格数据\n\n${tableData}\n`;
              scheduleSave(draft + insertion);
              showToast('已插入表格数据', 'ok');
            }}
            title={tableData.trim() ? '插入当前工作树的表格数据' : '无表格数据（先在表格视图创建）'}
          >
            <Table2 size={13} />
          </button>
          <button
            className="ml-1 flex items-center gap-1 rounded bg-accent/15 px-1.5 py-0.5 text-2xs text-accent transition-base hover:bg-accent/25 disabled:opacity-40"
            disabled={sending || !draft.trim()}
            onClick={() => void sendToAgent()}
            title="把该笔记正文发给运行中的 agent"
          >
            <Send size={11} /> {sending ? '发送中…' : '发给 agent'}
          </button>
          <button
            className="ml-1 rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={onClose}
            title="关闭"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {mode === 'edit' ? (
        <textarea
          className="min-h-0 flex-1 resize-none bg-transparent p-3 font-mono text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
          value={draft}
          onChange={(e) => scheduleSave(e.target.value)}
          placeholder={
            '# 笔记\n\n记下这个 agent 正在做什么、决策、待办……\n\n支持 **markdown**。'
          }
          autoFocus
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {draft.trim() ? (
            <MarkdownPreview source={draft} />
          ) : (
            <p className="text-xs text-ink-faint">暂无内容可预览。</p>
          )}
        </div>
      )}
    </div>
  );
}

/** 极简 markdown 预览：标题/粗体/斜体/代码/列表/链接/分隔线。
 *  不引外部依赖，覆盖笔记常见用法即可。 */
function MarkdownPreview({ source }: { source: string }) {
  const lines = source.split('\n');
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const flushList = (key: number) => {
    if (list.length) {
      out.push(
        <ul key={`ul-${key}`} className="my-1 ml-4 list-disc space-y-0.5">
          {list.map((li, i) => (
            <li key={i} className="text-[13px] leading-relaxed text-ink">
              {inline(li)}
            </li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    if (/^#{1,3}\s/.test(line)) {
      flushList(i);
      const level = (line.match(/^#+/) ?? ['#'])[0].length;
      const text = line.replace(/^#+\s/, '');
      const cls =
        level === 1
          ? 'mt-2 mb-1 text-base font-semibold text-ink'
          : level === 2
            ? 'mt-2 mb-0.5 text-sm font-semibold text-ink'
            : 'mt-1.5 mb-0.5 text-[13px] font-medium text-ink-dim';
      out.push(
        <div key={i} className={cls}>
          {inline(text)}
        </div>,
      );
    } else if (/^[-*]\s/.test(line)) {
      list.push(line.replace(/^[-*]\s/, ''));
    } else if (/^---+$/.test(line)) {
      flushList(i);
      out.push(<hr key={i} className="my-2 border-line" />);
    } else if (/^```/.test(line)) {
      flushList(i);
      out.push(<div key={i} className="my-1 h-px" />);
    } else if (line.trim() === '') {
      flushList(i);
    } else {
      flushList(i);
      out.push(
        <p key={i} className="my-0.5 text-[13px] leading-relaxed text-ink-dim">
          {inline(line)}
        </p>,
      );
    }
  });
  flushList(lines.length);
  return <>{out}</>;
}

/** 行内格式：`code`、**bold**、*italic*、[text](url)。 */
function inline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('`')) {
      nodes.push(
        <code key={k++} className="rounded bg-bg-panel px-1 py-0.5 font-mono text-[12px] text-accent">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**')) {
      nodes.push(
        <strong key={k++} className="font-semibold text-ink">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith('*')) {
      nodes.push(
        <em key={k++} className="italic">
          {tok.slice(1, -1)}
        </em>,
      );
    } else {
      const mm = tok.match(/\[([^\]]+)\]\(([^)]+)\)/);
      if (mm)
        nodes.push(
          <a key={k++} href={mm[2]} className="text-accent underline" target="_blank" rel="noreferrer">
            {mm[1]}
          </a>,
        );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
