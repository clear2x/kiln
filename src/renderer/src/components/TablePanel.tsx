// src/renderer/src/components/TablePanel.tsx
// Tables：每个 worktree 一份结构化表格（Kiln 的"tables you own"亮点）。
// 可编辑单元格、增删行列、导入 markdown 表格。持久化在 store.notes[wt + ':table']。
import { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import { Table2, X, Plus, Trash2, ArrowDownToLine } from 'lucide-react';

/** 表格数据：首行为表头。 */
type Table = { header: string[]; rows: string[][] };

const EMPTY: Table = { header: ['状态', '任务', '负责人'], rows: [] };

function parseMarkdownTable(src: string): Table | null {
  const lines = src.trim().split('\n').filter((l) => l.includes('|'));
  if (lines.length < 2) return null;
  const split = (l: string) =>
    l.split('|').slice(1, -1).map((c) => c.trim());
  // 跳过分隔行 |---|---|
  const filtered = lines.filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l));
  if (filtered.length === 0) return null;
  return { header: split(filtered[0]), rows: filtered.slice(1).map(split) };
}

function toMarkdown(t: Table): string {
  const head = `| ${t.header.join(' | ')} |`;
  const sep = `| ${t.header.map(() => '---').join(' | ')} |`;
  const body = t.rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
  return [head, sep, body].filter(Boolean).join('\n');
}

export function TablePanel({ worktreePath, onClose, embedded = false }: { worktreePath: string; onClose: () => void; embedded?: boolean }) {
  const tableKey = worktreePath + ':table';
  const raw = useStore((s) => s.notes?.[tableKey] ?? '');
  const setNote = useStore((s) => s.setNote);
  const [table, setTable] = useState<Table>(() => parseMarkdownTable(raw) ?? { ...EMPTY, rows: [] });

  useEffect(() => {
    void setNote(tableKey, toMarkdown(table));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table]);

  const updateCell = (ri: number, ci: number, val: string) => {
    setTable((t) => {
      const rows = t.rows.map((r) => [...r]);
      if (rows[ri]) rows[ri][ci] = val;
      return { ...t, rows };
    });
  };
  const updateHeader = (ci: number, val: string) => {
    setTable((t) => {
      const header = [...t.header];
      header[ci] = val;
      return { ...t, header };
    });
  };
  const addRow = () => setTable((t) => ({ ...t, rows: [...t.rows, t.header.map(() => '')] }));
  const addCol = () => setTable((t) => ({ ...t, header: [...t.header, '新列'], rows: t.rows.map((r) => [...r, '']) }));
  const delRow = (ri: number) => setTable((t) => ({ ...t, rows: t.rows.filter((_, i) => i !== ri) }));
  const delCol = (ci: number) =>
    setTable((t) => ({
      header: t.header.filter((_, i) => i !== ci),
      rows: t.rows.map((r) => r.filter((_, i) => i !== ci)),
    }));

  const importMd = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const parsed = parseMarkdownTable(text);
      if (parsed) setTable(parsed);
    } catch {
      // 剪贴板不可读
    }
  };

  return (
    <div className={embedded ? 'flex h-full flex-col bg-bg-base' : 'absolute inset-0 z-30 flex flex-col bg-bg-base'}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Table2 size={13} className="text-accent" />
        <span className="text-xs font-medium text-ink-dim">表格</span>
        <span className="truncate font-mono text-[11px] text-ink-faint">{worktreePath.split('/').pop()}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
            onClick={importMd}
            title="从剪贴板导入 markdown 表格"
          >
            <ArrowDownToLine size={12} /> Import
          </button>
          <button className="rounded p-1 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink" onClick={onClose} title="关闭">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {table.rows.length === 0 && (
          <p className="mb-2 text-xs text-ink-faint">暂无行。添加一行，或从剪贴板导入 markdown 表格。</p>
        )}
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              {table.header.map((h, ci) => (
                <th key={ci} className="border-b border-line px-2 py-1.5 text-left">
                  <div className="group flex items-center gap-1">
                    <input
                      className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-2xs font-semibold uppercase tracking-wide text-ink-faint outline-none transition-base hover:bg-bg-hover focus:bg-bg-hover focus:text-ink"
                      value={h}
                      onChange={(e) => updateHeader(ci, e.target.value)}
                    />
                    <button
                      className="hidden shrink-0 text-ink-faint hover:text-err group-hover:block"
                      onClick={() => delCol(ci)}
                      title="删除列"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </th>
              ))}
              <th className="w-8 border-b border-line px-1" />
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, ri) => (
              <tr key={ri} className="group transition-base hover:bg-bg-hover/40">
                {table.header.map((_, ci) => (
                  <td key={ci} className="border-b border-line/50 px-1 py-0.5">
                    <input
                      className="w-full rounded bg-transparent px-1.5 py-1 text-ink-dim outline-none transition-base focus:bg-bg-panel focus:text-ink"
                      value={row[ci] ?? ''}
                      onChange={(e) => updateCell(ri, ci, e.target.value)}
                    />
                  </td>
                ))}
                <td className="border-b border-line/50 px-1 text-center">
                  <button
                    className="hidden text-ink-faint hover:text-err group-hover:block"
                    onClick={() => delRow(ri)}
                    title="删除行"
                  >
                    <Trash2 size={11} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-2 flex gap-2">
          <button
            className="flex items-center gap-1 rounded border border-line px-2 py-1 text-2xs text-ink-dim transition-base hover:border-ink-faint/40 hover:bg-bg-hover hover:text-ink"
            onClick={addRow}
          >
            <Plus size={12} /> Row
          </button>
          <button
            className="flex items-center gap-1 rounded border border-line px-2 py-1 text-2xs text-ink-dim transition-base hover:border-ink-faint/40 hover:bg-bg-hover hover:text-ink"
            onClick={addCol}
          >
            <Plus size={12} /> Column
          </button>
        </div>
      </div>
    </div>
  );
}
