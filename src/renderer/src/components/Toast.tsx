// src/renderer/src/components/Toast.tsx
import { useStore } from '../store/useStore';
import { CheckCircle2, AlertCircle, AlertTriangle, X } from 'lucide-react';

export function Toast() {
  const toast = useStore((s) => s.toast);
  const clear = useStore((s) => s.clearToast);
  if (!toast) return null;
  const tone =
    toast.kind === 'err'
      ? 'border-err/40 bg-err/15 text-err'
      : toast.kind === 'warn'
        ? 'border-warn/40 bg-warn/15 text-warn'
        : 'border-ok/40 bg-ok/15 text-ok';
  const Icon = toast.kind === 'err' ? AlertCircle : toast.kind === 'warn' ? AlertTriangle : CheckCircle2;
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
      <div className={`pointer-events-auto flex max-w-md items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-xl ${tone}`}>
        <Icon size={15} />
        <span className="break-words">{toast.message}</span>
        <button className="ml-2 cursor-pointer text-current opacity-60 hover:opacity-100" onClick={clear}>
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
