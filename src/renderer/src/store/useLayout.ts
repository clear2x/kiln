// src/renderer/src/store/useLayout.ts
// 布局状态：三栏（左文件树 / 中内容 / 右 Sessions）的宽度与可见性，
// 支持拖拽调节占比 + 显示/隐藏。持久化到 localStorage。
import { create } from 'zustand';

export type PaneId = 'sidebar' | 'sessions';

const STORAGE_KEY = 'kiln:layout';

interface LayoutState {
  /** 各栏像素宽度（中区 flex 自适应，故只存左右两栏） */
  widths: Record<PaneId, number>;
  /** 各栏是否可见 */
  visible: Record<PaneId, boolean>;
  setWidth: (pane: PaneId, width: number) => void;
  toggle: (pane: PaneId) => void;
  setVisible: (pane: PaneId, v: boolean) => void;
}

/** 默认宽度（px） */
const DEFAULT_WIDTHS: Record<PaneId, number> = { sidebar: 224, sessions: 288 };

function load(): { widths: Record<PaneId, number>; visible: Record<PaneId, boolean> } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        widths: { ...DEFAULT_WIDTHS, ...(p.widths ?? {}) },
        visible: { sidebar: p.visible?.sidebar ?? true, sessions: p.visible?.sessions ?? true },
      };
    }
  } catch {
    // ignore
  }
  return { widths: { ...DEFAULT_WIDTHS }, visible: { sidebar: true, sessions: true } };
}

function persist(state: { widths: Record<PaneId, number>; visible: Record<PaneId, boolean> }) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

const initial = load();

export const useLayout = create<LayoutState>((set, get) => ({
  widths: initial.widths,
  visible: initial.visible,

  setWidth: (pane, width) => {
    // 限制范围，避免拖没或过宽
    const min = pane === 'sidebar' ? 160 : 220;
    const max = pane === 'sidebar' ? 480 : 520;
    const clamped = Math.max(min, Math.min(max, Math.round(width)));
    const next = { widths: { ...get().widths, [pane]: clamped }, visible: get().visible };
    persist(next);
    set({ widths: next.widths });
  },

  toggle: (pane) => {
    const next = { widths: get().widths, visible: { ...get().visible, [pane]: !get().visible[pane] } };
    persist(next);
    set({ visible: next.visible });
  },

  setVisible: (pane, v) => {
    const next = { widths: get().widths, visible: { ...get().visible, [pane]: v } };
    persist(next);
    set({ visible: next.visible });
  },
}));
