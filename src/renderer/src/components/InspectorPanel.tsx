// src/renderer/src/components/InspectorPanel.tsx
// Code Editor & Inspector：对照真实 Kiln「stop switching windows」。
// - 代码预览：行号 + 可点选（轻量只读查看，不做完整编辑器）
// - localhost 预览：iframe 内嵌检查运行中的开发服务器
// 两栏：左文件路径，右预览；顶部可切 code / localhost。
import { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import { Code2, Globe, RefreshCw, Loader2 } from 'lucide-react';

export function InspectorPanel({ filePath, worktreePath }: { filePath: string; worktreePath: string }) {
  const [mode, setMode] = useState<'code' | 'localhost'>('code');
  const [content, setContent] = useState<string | null>(null);
  const [port, setPort] = useState(3000);
  const [iframeKey, setIframeKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setContent(null);
    if (mode === 'code') {
      api.fs.readFile(filePath).then((c) => alive && setContent(c)).catch(() => alive && setContent(''));
    }
    return () => { alive = false; };
  }, [filePath, mode]);

  const name = filePath.split('/').pop() ?? filePath;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2">
        <button className={`flex items-center gap-1 rounded px-2 py-0.5 text-2xs transition-base ${mode === 'code' ? 'bg-bg-hover text-ink' : 'text-ink-faint hover:text-ink'}`} onClick={() => setMode('code')}>
          <Code2 size={12} /> Code
        </button>
        <button className={`flex items-center gap-1 rounded px-2 py-0.5 text-2xs transition-base ${mode === 'localhost' ? 'bg-bg-hover text-ink' : 'text-ink-faint hover:text-ink'}`} onClick={() => setMode('localhost')}>
          <Globe size={12} /> localhost
        </button>
        <span className="ml-1 truncate font-mono text-2xs text-ink-faint">{mode === 'code' ? name : `localhost:${port}`}</span>
        {mode === 'localhost' && (
          <>
            <input type="number" className="ml-auto w-16 rounded border border-line bg-bg-base px-1 py-0.5 text-center font-mono text-2xs text-ink outline-none focus:border-accent" value={port} onChange={(e) => setPort(parseInt(e.target.value) || 3000)} />
            <button className="rounded p-1 text-ink-faint hover:bg-bg-hover hover:text-ink" onClick={() => setIframeKey((k) => k + 1)} title="重新加载"><RefreshCw size={12} /></button>
          </>
        )}
      </div>

      {mode === 'code' ? (
        <div className="min-h-0 flex-1 overflow-auto">
          {content === null ? (
            <div className="flex items-center gap-2 p-4 text-2xs text-ink-faint"><Loader2 size={13} className="animate-spin" /> 读取中…</div>
          ) : (
            <div className="flex">
              <pre className="select-none px-2 py-2 text-right font-mono text-2xs leading-relaxed text-ink-faint/50">
                {content.split('\n').map((_, i) => `${i + 1}\n`).join('')}
              </pre>
              <pre className="flex-1 whitespace-pre-wrap break-words px-2 py-2 font-mono text-[12px] leading-relaxed text-ink-dim">{content}</pre>
            </div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 bg-white">
          <iframe key={iframeKey} src={`http://localhost:${port}`} className="h-full w-full border-0" title="localhost 预览" />
        </div>
      )}
    </div>
  );
}
