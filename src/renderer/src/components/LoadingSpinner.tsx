// src/renderer/src/components/LoadingSpinner.tsx
// 共享加载态组件：旋转的陶土橙 spinner + 文字。用于所有异步面板的加载状态。
import { Loader2 } from 'lucide-react';

export function LoadingSpinner({ text = '加载中', size = 14 }: { text?: string; size?: number }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2">
      <Loader2 size={size} className="animate-spin text-accent" style={{ animationDuration: '0.8s' }} />
      <span className="text-xs text-ink-faint">{text}…</span>
    </div>
  );
}
