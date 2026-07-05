// src/renderer/src/store/useSessionStates.ts
// 全局会话状态视图：按 worktreePath 聚合每个 agent 的细粒度状态 + context%。
// SessionsPanel 订阅它来渲染卡片（无需为每个 agent mount 终端）。
// 数据由 TerminalPane（当前激活终端）通过 setSnapshot 推送。
import { create } from 'zustand';
import type { AgentState, Activity } from '@shared/types';

export interface SessionSnapshot {
  state: AgentState;
  contextPercent: number;
  tokens: number;
  cost: number;
  activity: Activity | null;
  /** 最后更新时间，用于 idle 判定兜底 */
  updatedAt: number;
}

type SessionStatesState = {
  snapshots: Record<string, SessionSnapshot>;
  setSnapshot: (worktreePath: string, snap: Omit<SessionSnapshot, 'updatedAt'>) => void;
  clearSnapshot: (worktreePath: string) => void;
};

export const useSessionStates = create<SessionStatesState>((set) => ({
  snapshots: {},
  setSnapshot: (worktreePath, snap) =>
    set((s) => ({
      snapshots: { ...s.snapshots, [worktreePath]: { ...snap, updatedAt: Date.now() } },
    })),
  clearSnapshot: (worktreePath) =>
    set((s) => {
      const next = { ...s.snapshots };
      delete next[worktreePath];
      return { snapshots: next };
    }),
}));

/** 非反应式读取（供 TerminalPane 定时推送用）。 */
export const getSessionSnapshots = () => useSessionStates.getState().snapshots;
