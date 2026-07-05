// src/renderer/src/components/Resizer.tsx
// 可拖拽的分隔条：拖动调节相邻栏的宽度。
// 鼠标按下 → 监听 mousemove/mouseup → 更新对应栏宽度。hover/active 时高亮。
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLayout } from '../store/useLayout';
import type { PaneId } from '../store/useLayout';

export function Resizer({ pane, side }: { pane: PaneId; /** 该栏在分隔条哪一侧（左栏='right' 表示条在其右侧） */ side: 'left' | 'right' }) {
  const setWidth = useLayout((s) => s.setWidth);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setDragging(true);
      startXRef.current = e.clientX;
      startWidthRef.current = useLayout.getState().widths[pane];
    },
    [pane],
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const delta = e.clientX - startXRef.current;
      // 左栏：向右拖增大宽度（delta 正 → 增）；右栏：向左拖增大宽度（delta 负 → 增）
      const newWidth = side === 'left' ? startWidthRef.current + delta : startWidthRef.current - delta;
      setWidth(pane, newWidth);
    };
    const onUp = () => setDragging(false);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dragging, pane, side, setWidth]);

  return (
    <div
      onMouseDown={onMouseDown}
      onDoubleClick={() => setWidth(pane, pane === 'sidebar' ? 224 : 288)}
      className={`group relative z-20 w-px shrink-0 cursor-col-resize bg-line transition-colors ${
        dragging ? 'bg-accent' : 'hover:bg-accent/60'
      }`}
      title="拖动调整大小 · 双击复位"
    >
      {/* 加宽的命中区，便于抓取 */}
      <div className="absolute inset-y-0 -left-1 -right-1" />
      {/* 拖动时的高亮线 */}
      {dragging && <div className="absolute inset-y-0 -left-px w-0.5 bg-accent" />}
    </div>
  );
}
