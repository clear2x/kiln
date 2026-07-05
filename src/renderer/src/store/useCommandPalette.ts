// src/renderer/src/store/useCommandPalette.ts
// 命令面板的 UI 状态（开/关）+ 全局快捷键监听（⌘K 打开，⌘, 设置，⌘N 新建 worktree）。
import { create } from 'zustand';
import { useStore } from './useStore';

type PaletteState = {
  open: boolean;
  openPalette: () => void;
  closePalette: () => void;
  toggle: () => void;
};

export const useCommandPalette = create<PaletteState>((set) => ({
  open: false,
  openPalette: () => set({ open: true }),
  closePalette: () => set({ open: false }),
  toggle: () => set((s) => ({ open: !s.open })),
}));

/**
 * 注册全局快捷键。在 App 顶层调用一次。
 * - ⌘K / Ctrl+K：命令面板
 * - ⌘N / Ctrl+N：新建 worktree（派发自定义事件）
 * - ⌘M / Ctrl+M：多 agent 会议（Argus 编排）
 * - ⌘, / Ctrl+,：设置（派发自定义事件）
 * - ⌘⇧R：刷新 worktree
 * - ⌘→ / ⌘←：切换 agent
 * - Alt+, / Alt+.：调节 reasoning effort（对齐 Codex 的推理努力度热键）
 *   Alt+, = 降低一级（less thinking），Alt+. = 提高一级（more thinking）
 *   发送 /model 命令给当前选中的 agent，调整其推理深度。
 */
const REASONING_LEVELS = ['low', 'medium', 'high'] as const;
let reasoningIdx = 1; // 默认 medium

export function registerGlobalShortcuts(): () => void {
  const handler = (e: KeyboardEvent) => {
    // Alt+, / Alt+. — reasoning effort 调节（不需要 ⌘/Ctrl）
    if (e.altKey && !e.metaKey && !e.ctrlKey) {
      if (e.key === ',') {
        e.preventDefault();
        reasoningIdx = Math.max(0, reasoningIdx - 1);
        const level = REASONING_LEVELS[reasoningIdx];
        const s = useStore.getState();
        if (s.selectedWorktreePath) {
          void import('../ipc').then(({ api }) => {
            void api.session.sendToWorktree(s.selectedWorktreePath!, `/model reasoning ${level}\r`);
          });
        }
        s.showToast(`推理努力度: ${level}（${reasoningIdx + 1}/3）`, 'ok');
        return;
      }
      if (e.key === '.') {
        e.preventDefault();
        reasoningIdx = Math.min(REASONING_LEVELS.length - 1, reasoningIdx + 1);
        const level = REASONING_LEVELS[reasoningIdx];
        const s = useStore.getState();
        if (s.selectedWorktreePath) {
          void import('../ipc').then(({ api }) => {
            void api.session.sendToWorktree(s.selectedWorktreePath!, `/model reasoning ${level}\r`);
          });
        }
        s.showToast(`推理努力度: ${level}（${reasoningIdx + 1}/3）`, 'ok');
        return;
      }
    }

    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;
    const key = e.key.toLowerCase();
    if (key === 'k') {
      e.preventDefault();
      useCommandPalette.getState().toggle();
    } else if (key === 'n') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('kiln:new-worktree'));
    } else if (key === 'm') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('kiln:meeting'));
    } else if (key === ',') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('kiln:open-settings'));
    } else if (key === 'r' && e.shiftKey) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('kiln:refresh'));
    } else if (key === 'arrowright') {
      // ⌘→ 下一个 agent
      e.preventDefault();
      const s = useStore.getState();
      const idx = s.worktrees.findIndex((w) => w.path === s.selectedWorktreePath);
      const next = s.worktrees[(idx + 1) % s.worktrees.length];
      if (next) s.selectWorktree(next.path);
    } else if (key === 'arrowleft') {
      // ⌘← 上一个 agent
      e.preventDefault();
      const s = useStore.getState();
      const idx = s.worktrees.findIndex((w) => w.path === s.selectedWorktreePath);
      const prev = s.worktrees[(idx - 1 + s.worktrees.length) % s.worktrees.length];
      if (prev) s.selectWorktree(prev.path);
    }
  };
  window.addEventListener('keydown', handler);
  return () => window.removeEventListener('keydown', handler);
}
