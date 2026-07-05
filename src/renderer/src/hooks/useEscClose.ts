// src/renderer/src/hooks/useEscClose.ts
// 共享 hook：按 Esc 关闭对话框/面板。挂载时注册，卸载时清理。
// 解决 5 个对话框（Settings/NewWorktree/SpawnSubagents/Confirm/Meeting）缺少 Esc 关闭的问题。
import { useEffect } from 'react';

/** 按 Esc 调用 onClose。disabled 时跳过（如 busy 态防止误关）。 */
export function useEscClose(onClose: () => void, disabled = false): void {
  useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, disabled]);
}
