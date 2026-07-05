// src/renderer/src/components/ConfirmDialog.tsx
import { useRef } from 'react';
import { useEscClose } from '../hooks/useEscClose';
import { useFocusTrap } from '../hooks/useFocusTrap';

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useEscClose(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-80 rounded-lg border border-line bg-bg-panel p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1 text-xs text-ink-dim">{message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            className="rounded px-3 py-1 text-sm text-ink-dim hover:bg-bg-hover"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className={`rounded px-3 py-1 text-sm text-white ${
              danger ? 'bg-err hover:bg-err/90' : 'bg-accent hover:bg-accent/90'
            }`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
