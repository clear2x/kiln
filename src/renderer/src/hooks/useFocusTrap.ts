// src/renderer/src/hooks/useFocusTrap.ts
// 对话框 focus trap：Tab 键不会跑到遮罩后面。
// 挂载时聚焦容器内第一个可聚焦元素；Tab/Shift+Tab 在容器内循环。
import { useEffect } from 'react';

/** 把焦点限制在 containerRef 内，Tab/Shift+Tab 循环。 */
export function useFocusTrap<T extends HTMLElement>(containerRef: React.RefObject<T | null>, active = true): void {
  useEffect(() => {
    if (!active || !containerRef.current) return;
    const container = containerRef.current;

    // 聚焦容器内第一个 input/button/textarea
    const focusable = container.querySelector<HTMLElement>('input, button, textarea, select, [tabindex]');
    focusable?.focus();

    const handler = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return;
      const els = [...container.querySelectorAll<HTMLElement>('input, button, textarea, select, [tabindex]:not([tabindex="-1"])')];
      if (els.length === 0) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener('keydown', handler);
    return () => container.removeEventListener('keydown', handler);
  }, [containerRef, active]);
}
