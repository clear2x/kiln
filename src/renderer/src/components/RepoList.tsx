// src/renderer/src/components/RepoList.tsx
import { useStore } from '../store/useStore';
import { FolderGit2, X } from 'lucide-react';

export function RepoList() {
  const repos = useStore((s) => s.repos);
  const selected = useStore((s) => s.selectedRepoPath);
  const selectRepo = useStore((s) => s.selectRepo);
  const removeRepo = useStore((s) => s.removeRepo);
  const addRepo = useStore((s) => s.addRepoFromPicker);

  if (repos.length === 0) {
    return (
      <button
        className="mx-2 mb-2 flex flex-col items-center gap-1 rounded border border-dashed border-line px-2 py-4 text-xs text-ink-faint hover:border-ink-faint hover:text-ink-dim"
        onClick={() => void addRepo()}
      >
        <FolderGit2 size={18} />
        Open a repository
      </button>
    );
  }

  return (
    <div className="px-1.5">
      {repos.map((r) => (
        <div
          key={r.path}
          className={`group flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm ${
            selected === r.path ? 'bg-bg-hover text-ink' : 'text-ink-dim hover:bg-bg-hover/60'
          }`}
          onClick={() => void selectRepo(r.path)}
        >
          <FolderGit2 size={14} className="shrink-0 text-ink-faint" />
          <span className="truncate">{r.name}</span>
          <button
            className="ml-auto hidden shrink-0 rounded p-0.5 text-ink-faint hover:bg-bg-elev hover:text-err group-hover:block"
            onClick={(e) => {
              e.stopPropagation();
              void removeRepo(r.path);
            }}
            title="Remove"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
