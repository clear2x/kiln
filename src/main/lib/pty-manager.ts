// src/main/lib/pty-manager.ts
// 集中管理所有 agent 会话的伪终端（node-pty）。
// 职责：spawn/resize/write/kill，把 PTY 输出流式转发给订阅者（IPC 层）。
import * as pty from 'node-pty';
import { randomUUID } from 'node:crypto';
import type { SessionHandle } from '../../shared/types';

type Session = SessionHandle & {
  proc: pty.IPty;
  /** 启动时的入参（用于 restart） */
  startInput: {
    worktreePath: string;
    label: string;
    command: string;
    args: string[];
  };
};

export class PtyManager {
  private sessions = new Map<string, Session>();
  /** 每个 session 的输出历史（环形缓冲，上限 256KB） */
  private histories = new Map<string, string>();
  private static readonly HISTORY_MAX = 256 * 1024;

  constructor(
    private readonly emitData: (id: string, data: string) => void,
    private readonly emitExit: (id: string, exitCode: number, signal: number | undefined, label: string) => void,
  ) {}

  /** 启动一个 agent 会话，返回句柄。 */
  start(input: {
    worktreePath: string;
    label: string;
    command: string;
    args: string[];
    cols?: number;
    rows?: number;
  }): SessionHandle {
    const id = randomUUID();
    const proc = pty.spawn(input.command, input.args, {
      name: 'xterm-256color',
      cols: input.cols ?? 80,
      rows: input.rows ?? 24,
      cwd: input.worktreePath,
      env: process.env as Record<string, string>,
    });

    proc.onData((data) => {
      this.appendHistory(id, data);
      this.emitData(id, data);
    });
    proc.onExit(({ exitCode, signal }) => this.emitExit(id, exitCode, signal, input.label));

    const handle: Session = {
      id,
      worktreePath: input.worktreePath,
      label: input.label,
      command: input.command,
      args: input.args,
      proc,
      startInput: {
        worktreePath: input.worktreePath,
        label: input.label,
        command: input.command,
        args: input.args,
      },
    };
    this.sessions.set(id, handle);
    return this.toHandle(handle);
  }

  /** 从内部 Session 提取可序列化的句柄（剥离 proc/startInput，IPC 不能克隆它们）。 */
  private toHandle(s: Session): SessionHandle {
    return { id: s.id, worktreePath: s.worktreePath, label: s.label, command: s.command, args: s.args };
  }

  /** 重启会话：用原入参重新 spawn，返回新句柄。 */
  restart(id: string): SessionHandle {
    const old = this.sessions.get(id);
    if (!old) throw new Error(`Session ${id} not found`);
    const input = old.startInput;
    this.kill(id);
    return this.start(input);
  }

  /** 向会话写入（用户输入）。 */
  write(id: string, data: string): void {
    const s = this.sessions.get(id);
    if (!s) throw new Error(`Session ${id} not found`);
    s.proc.write(data);
  }

  /**
   * 按 worktree 路径找到其当前活跃会话并写入数据。
   * 用于编排（Playbook/Meeting/笔记 → 真正发给 agent）。
   * 返回是否成功投递（无活跃会话时返回 false，不抛错）。
   */
  sendToWorktree(worktreePath: string, data: string): boolean {
    for (const s of this.sessions.values()) {
      if (s.worktreePath === worktreePath) {
        try {
          s.proc.write(data);
          return true;
        } catch {
          return false;
        }
      }
    }
    return false;
  }

  /** 某 worktree 是否有活跃会话。 */
  hasWorktree(worktreePath: string): boolean {
    for (const s of this.sessions.values()) {
      if (s.worktreePath === worktreePath) return true;
    }
    return false;
  }

  /** 按 session id 查 worktree 路径（用于退出事件传递给鲁棒性逻辑）。 */
  getWorktreePath(id: string): string | undefined {
    return this.sessions.get(id)?.worktreePath;
  }

  /**
   * 按 worktree 路径停止会话进程（End Session 语义：杀进程、保留 worktree）。
   * 返回是否找到并停止了会话。
   */
  stopByWorktree(worktreePath: string): boolean {
    for (const [id, s] of this.sessions.entries()) {
      if (s.worktreePath === worktreePath) {
        this.kill(id);
        return true;
      }
    }
    return false;
  }

  /** 按 worktree 路径获取会话输出历史（用于 /fork 时提取父 agent 上下文摘要）。 */
  getHistoryByWorktree(worktreePath: string): string {
    for (const [id, s] of this.sessions.entries()) {
      if (s.worktreePath === worktreePath) return this.getHistory(id);
    }
    return '';
  }

  /** 调整终端尺寸。 */
  resize(id: string, cols: number, rows: number): void {
    const s = this.sessions.get(id);
    if (!s) return;
    try {
      s.proc.resize(cols, rows);
    } catch {
      // 进程可能刚退出，忽略
    }
  }

  /** 杀掉会话进程。 */
  kill(id: string): void {
    const s = this.sessions.get(id);
    if (!s) return;
    try {
      s.proc.kill();
    } catch {
      // 已退出
    }
    this.sessions.delete(id);
  }

  /** 进程退出后清理登记（保留数据由渲染端处理）。 */
  cleanup(id: string): void {
    this.sessions.delete(id);
  }

  /** 列出所有活跃会话句柄。 */
  list(): SessionHandle[] {
    return Array.from(this.sessions.values()).map(({ proc: _proc, startInput: _startInput, ...rest }) => rest);
  }

  /** 是否存在。 */
  has(id: string): boolean {
    return this.sessions.has(id);
  }

  /** 追加输出到历史缓冲（超限时丢弃前半部分）。 */
  private appendHistory(id: string, data: string): void {
    const cur = this.histories.get(id) ?? '';
    let next = cur + data;
    if (next.length > PtyManager.HISTORY_MAX) {
      next = next.slice(next.length - PtyManager.HISTORY_MAX);
    }
    this.histories.set(id, next);
  }

  /** 取某个 session 的完整输出历史（含已退出的会话，直到被清理）。 */
  getHistory(id: string): string {
    return this.histories.get(id) ?? '';
  }
}

// 单例（在 IPC 注册时注入 emit 回调）
let _instance: PtyManager | null = null;
export function getPtyManager(): PtyManager {
  if (!_instance) {
    // emit 回调由 session IPC handler 在 registerSessionIpc 时绑定
    throw new Error('PtyManager not initialized — call setPtyManager first');
  }
  return _instance;
}
export function setPtyManager(m: PtyManager): void {
  _instance = m;
}
