// src/renderer/src/components/FileTree.tsx
// 左栏文件树：浏览选中 worktree 的文件结构，点击文件 → 选中（中区预览）。
// 懒加载：目录点击展开时才 listDir。文件图标按扩展名简单着色。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { useStore } from '../store/useStore';
import type { DirEntry } from '@shared/types';
import { ChevronRight, ChevronDown, File as FileIcon, Folder, FolderOpen } from 'lucide-react';

/** 文件扩展名 → 图标颜色（轻量，无外部依赖）。 */
function fileTint(name: string): string {
  if (/\.(ts|tsx)$/.test(name)) return 'text-accent';
  if (/\.(js|jsx|mjs|cjs)$/.test(name)) return 'text-warn';
  if (/\.(json)$/.test(name)) return 'text-ok';
  if (/\.(md|markdown)$/.test(name)) return 'text-ink-dim';
  if (/\.(css|scss)$/.test(name)) return 'text-accent';
  if (/\.(sh)$/.test(name)) return 'text-ok';
  return 'text-ink-faint';
}

export function FileTree({ rootPath }: { rootPath: string }) {
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set([rootPath]));
  const selectedFilePath = useStore((s) => s.selectedFilePath);
  const selectFile = useStore((s) => s.selectFile);

  // 加载根目录
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api.fs
      .listDir(rootPath)
      .then((e) => {
        if (alive) setEntries(e);
      })
      .catch(() => {
        if (alive) setEntries([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [rootPath]);

  const toggle = (path: string) => {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-1">
      {loading ? (
        <p className="px-3 py-2 text-2xs text-ink-faint">加载中…</p>
      ) : entries.length === 0 ? (
        <p className="px-3 py-2 text-2xs text-ink-faint">空文件夹</p>
      ) : (
        <ul className="select-none">
          {entries.map((e) => (
            <TreeNode
              key={e.path}
              entry={e}
              depth={0}
              expanded={expanded}
              selectedPath={selectedFilePath}
              onToggle={toggle}
              onSelectFile={selectFile}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function TreeNode({
  entry,
  depth,
  expanded,
  selectedPath,
  onToggle,
  onSelectFile,
}: {
  entry: DirEntry;
  depth: number;
  expanded: Set<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onSelectFile: (path: string) => void;
}) {
  const isOpen = expanded.has(entry.path);
  const isSelected = selectedPath === entry.path;
  const pad = 8 + depth * 12;

  if (entry.isDir) {
    return (
      <li>
        <button
          className="group flex w-full cursor-pointer items-center gap-1 py-0.5 pr-2 text-left text-xs text-ink-dim transition-base hover:bg-bg-hover hover:text-ink"
          style={{ paddingLeft: pad }}
          onClick={() => onToggle(entry.path)}
        >
          {isOpen ? (
            <ChevronDown size={12} className="shrink-0 text-ink-faint" />
          ) : (
            <ChevronRight size={12} className="shrink-0 text-ink-faint" />
          )}
          {isOpen ? (
            <FolderOpen size={13} className="shrink-0 text-accent/70" />
          ) : (
            <Folder size={13} className="shrink-0 text-accent/70" />
          )}
          <span className="truncate">{entry.name}</span>
        </button>
        {isOpen && <DirChildren dirPath={entry.path} depth={depth + 1} expanded={expanded} selectedPath={selectedPath} onToggle={onToggle} onSelectFile={onSelectFile} />}
      </li>
    );
  }

  // 文件
  return (
    <li>
      <button
        className={`group flex w-full cursor-pointer items-center gap-1 py-0.5 pr-2 text-left text-xs transition-base ${
          isSelected ? 'bg-accent/15 text-ink' : 'text-ink-dim hover:bg-bg-hover hover:text-ink'
        }`}
        style={{ paddingLeft: pad + 12 }}
        onClick={() => onSelectFile(entry.path)}
        title={entry.path}
      >
        <FileIcon size={12} className={`shrink-0 ${fileTint(entry.name)}`} />
        <span className="truncate">{entry.name}</span>
      </button>
    </li>
  );
}

/** 目录展开后懒加载子条目。 */
function DirChildren({
  dirPath,
  depth,
  expanded,
  selectedPath,
  onToggle,
  onSelectFile,
}: {
  dirPath: string;
  depth: number;
  expanded: Set<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onSelectFile: (path: string) => void;
}) {
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.fs
      .listDir(dirPath)
      .then((e) => alive && setEntries(e))
      .catch(() => alive && setEntries([]));
    return () => {
      alive = false;
    };
  }, [dirPath]);

  if (entries === null) return <p className="py-0.5 text-2xs text-ink-faint" style={{ paddingLeft: 8 + depth * 12 }}>…</p>;
  if (entries.length === 0) return null;
  return (
    <ul>
      {entries.map((e) => (
        <TreeNode
          key={e.path}
          entry={e}
          depth={depth}
          expanded={expanded}
          selectedPath={selectedPath}
          onToggle={onToggle}
          onSelectFile={onSelectFile}
        />
      ))}
    </ul>
  );
}
