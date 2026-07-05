// src/renderer/src/components/FilePreview.tsx
// 中区文件预览：只读展示选中文件内容（代码/文本），按扩展名给一点着色提示。
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { FileText, Loader2 } from 'lucide-react';

export function FilePreview({ filePath }: { filePath: string }) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setContent(null);
    setError(null);
    api.fs
      .readFile(filePath)
      .then((c) => alive && setContent(c))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [filePath]);

  const name = filePath.split('/').pop() ?? filePath;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line px-3">
        <FileText size={12} className="text-accent/70" />
        <span className="truncate font-mono text-xs text-ink-dim">{name}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {error ? (
          <p className="p-4 text-xs text-err">{error}</p>
        ) : content === null ? (
          <div className="flex items-center gap-2 p-4 text-xs text-ink-faint">
            <Loader2 size={13} className="animate-spin" /> 读取中…
          </div>
        ) : (
          <pre className="whitespace-pre-wrap break-words p-3 font-mono text-[12px] leading-relaxed text-ink-dim">
            {content}
          </pre>
        )}
      </div>
    </div>
  );
}
