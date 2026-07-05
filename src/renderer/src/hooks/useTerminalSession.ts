// src/renderer/src/hooks/useTerminalSession.ts
// 管理单个终端面板的会话生命周期：
// - start: 在指定 worktree spawn agent，拿到 sessionId
// - onData: 订阅 PTY 输出，写入 xterm（由调用方提供 writeTerm 回调）
// - onKey: 用户输入转发到 PTY
// - resize: 同步 PTY 尺寸
// - exit: 跟踪进程退出状态
import { useEffect, useRef, useState, useCallback } from 'react';
import { api } from '../ipc';
import type { SessionStatus, AgentCheck } from '@shared/types';

export type TerminalSessionState = {
  status: SessionStatus;
  exitCode: number | null;
  sessionId: string | null;
  /** 启动时立即失败（agent 命令不可用）的检测结果 */
  agentMissing: AgentCheck | null;
};

export type TerminalSessionApi = {
  /** 在 worktree 启动 agent 会话。返回是否成功。 */
  start: (worktreePath: string, label: string) => Promise<boolean>;
  /** 重启会话（用原 worktree）。 */
  restart: () => Promise<boolean>;
  /** 停止会话。 */
  stop: () => Promise<void>;
  /** 把一段数据写入 PTY（用户输入）。 */
  writeInput: (data: string) => Promise<void>;
  /** 同步 PTY 尺寸。 */
  resize: (cols: number, rows: number) => Promise<void>;
  /** 重新检测 agent 可用性（用于引导面板的"重试"）。 */
  recheckAgent: () => Promise<AgentCheck | null>;
  state: TerminalSessionState;
};

/**
 * @param writeTerm 把 PTY 输出写入 xterm 实例的回调（由 TerminalPane 提供）。
 */
export function useTerminalSession(
  writeTerm: (data: string) => void,
): TerminalSessionApi {
  const [state, setState] = useState<TerminalSessionState>({
    status: 'starting',
    exitCode: null,
    sessionId: null,
    agentMissing: null,
  });
  const sessionRef = useRef<{ id: string; worktreePath: string; label: string } | null>(null);
  /** 记录最后一次会话的 worktreePath/label（即使 sessionRef 被 stop 清空，restart 仍能恢复） */
  const lastSessionRef = useRef<{ worktreePath: string; label: string } | null>(null);
  /** 记录启动时刻，用于判断是否"秒退"（很可能是命令不存在） */
  const startedAtRef = useRef<number>(0);

  // 订阅全局输出/退出流，按 id 过滤
  useEffect(() => {
    const offData = api.session.onData(({ id, data }) => {
      if (id === sessionRef.current?.id) writeTerm(data);
    });
    const offExit = api.session.onExit(({ id, exitCode }) => {
      if (id === sessionRef.current?.id) {
        const fastFail = Date.now() - startedAtRef.current < 1500;
        setState((s) => ({ ...s, status: 'exited', exitCode }));
        // 秒退 + 非零 → 很可能是 agent 命令不存在，主动检测给引导
        if (fastFail && exitCode !== 0) {
          api.session
            .checkAgent()
            .then((check) => {
              if (!check.available) setState((s) => ({ ...s, agentMissing: check }));
            })
            .catch(() => {});
        }
      }
    });
    return () => {
      offData();
      offExit();
    };
  }, [writeTerm]);

  const start = useCallback(
    async (worktreePath: string, label: string, opts?: { autonomous?: boolean }): Promise<boolean> => {
      try {
        startedAtRef.current = Date.now();
        const handle = await api.session.start({ worktreePath, label, autonomous: opts?.autonomous });
        sessionRef.current = { id: handle.id, worktreePath, label };
        lastSessionRef.current = { worktreePath, label };
        setState({ status: 'running', exitCode: null, sessionId: handle.id, agentMissing: null });
        return true;
      } catch {
        setState({ status: 'exited', exitCode: -1, sessionId: null, agentMissing: null });
        return false;
      }
    },
    [],
  );

  const restart = useCallback(async (): Promise<boolean> => {
    // restart 有两种情况：
    // 1. sessionRef 还在（进程被外部 kill 但 UI 未 stop）→ 用 restart(id) 原地重启
    // 2. sessionRef 已被 stop() 置 null（UI 主动停止后）→ restart(id) 找不到 session
    //    → 回退到 start() 重新创建一个全新 session
    const cur = sessionRef.current;
    try {
      startedAtRef.current = Date.now();
      if (cur) {
        // 情况 1：有活跃 session ref，尝试原地重启
        const handle = await api.session.restart(cur.id);
        sessionRef.current = { id: handle.id, worktreePath: cur.worktreePath, label: cur.label };
        setState({ status: 'running', exitCode: null, sessionId: handle.id, agentMissing: null });
        return true;
      }
      // 情况 2：sessionRef 已 null（被 stop 清空），但 lastSessionRef 仍记着 worktree/label
      // → 重新 start 一个全新 session（restart 在已 stop 的 session 上会失败）
      const last = lastSessionRef.current;
      if (!last) return false;
      const handle = await api.session.start({ worktreePath: last.worktreePath, label: last.label });
      sessionRef.current = { id: handle.id, worktreePath: last.worktreePath, label: last.label };
      setState({ status: 'running', exitCode: null, sessionId: handle.id, agentMissing: null });
      return true;
    } catch {
      return false;
    }
  }, []);

  const stop = useCallback(async (): Promise<void> => {
    const cur = sessionRef.current;
    if (!cur) return;
    try {
      await api.session.stop(cur.id);
    } catch {
      // ignore
    }
    sessionRef.current = null;
    setState({ status: 'exited', exitCode: null, sessionId: null, agentMissing: null });
  }, []);

  const writeInput = useCallback(async (data: string): Promise<void> => {
    const cur = sessionRef.current;
    if (!cur) return;
    await api.session.input(cur.id, data);
  }, []);

  const resize = useCallback(async (cols: number, rows: number): Promise<void> => {
    const cur = sessionRef.current;
    if (!cur) return;
    await api.session.resize(cur.id, cols, rows);
  }, []);

  const recheckAgent = useCallback(async (): Promise<AgentCheck | null> => {
    try {
      const check = await api.session.checkAgent();
      setState((s) => ({ ...s, agentMissing: check.available ? null : check }));
      return check;
    } catch {
      return null;
    }
  }, []);

  // 不在卸载时停止会话！PTY 生命周期独立于 UI 组件。
  // 切视图/点文件/卸载终端窗格时 agent 应继续后台跑。
  // 显式停止只能通过 session.stop()（由右键菜单「End Session」调用）。
  // —— 原来这里和 TerminalPane cleanup 都会 stop，导致切视图即杀进程。

  return { start, restart, stop, writeInput, resize, recheckAgent, state };
}
