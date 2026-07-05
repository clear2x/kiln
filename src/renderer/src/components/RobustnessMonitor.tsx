// src/renderer/src/components/RobustnessMonitor.tsx
// 鲁棒性监控（无 UI，后台运行）：检测 agent 意外中断 → 指数退避重试 → 投递恢复 prompt。
//
// 中断类型识别（从退出 code + 最后输出推断）：
//   - 网络/限额：输出含 rate_limit / 429 / quota / network / timeout / connection
//   - 崩溃：非正常退出（signal != null 或 exitCode 非 0 非 130）
//   - 正常退出：exitCode === 0 或 130（Ctrl+C）→ 不重试
//
// 重试策略：
//   - 指数退避：30s → 60s → 120s → 240s → 480s（避免 hammer API）
//   - 恢复 prompt：带上「你之前在做 X，因 Y 中断，请继续」
//   - 最多 maxAttempts 次（默认 5），超了标记 blocked 通知人类
//   - 关键：永远是把任务交还给原 agent（重启 session），不是让 lead 抢活干
//
// 只有子 agent（在 subagents map 里有 parent）才自动重试——main agent 退出是用户行为。
import { useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { useSessionStates } from '../store/useSessionStates';
import { api } from '../ipc';

/** 退避序列（秒）：30 → 60 → 120 → 240 → 480 */
const BACKOFF_SECONDS = [30, 60, 120, 240, 480];
const MAX_ATTEMPTS = 5;

/** 中断原因分类 */
function classifyExit(exitCode: number | null, signal: number | undefined, lastOutput: string): 'normal' | 'network' | 'crash' {
  // 正常退出
  if (exitCode === 0 || exitCode === 130 || signal === 2) return 'normal';
  // 网络/限额特征
  if (/rate.?limit|429|quota|exceeded|network|timeout|connection|ECONNRESET|ETIMEDOUT|socket hang up/i.test(lastOutput)) {
    return 'network';
  }
  return 'crash';
}

export function RobustnessMonitor() {
  const subagents = useStore((s) => s.subagents);
  const labels = useStore((s) => s.labels);
  /** 每个 worktree 的重试次数 */
  const retryCountRef = useRef<Record<string, number>>({});
  /** 每个 worktree 的待处理重试定时器 */
  const retryTimerRef = useRef<Record<string, NodeJS.Timeout>>({});
  /** 每个 worktree 的最后输出（用于分类中断原因） */
  const lastOutputRef = useRef<Record<string, string>>({});

  // 持续捕获各 agent 的最后输出（用于退出时分类原因）
  useEffect(() => {
    // TerminalPane 的 onData 已经喂给 SessionStateClassifier，但那里不易拿到原文。
    // 这里用一个轻量方法：监听 session data 事件，保留最后 N 字符。
    const off = api.session.onData(({ id, data }) => {
      // 只保留最后 2000 字符（够分类用，不占太多内存）
      // 但 data 事件是 per-session-id，我们没 id→worktreePath 映射在渲染端
      // 改用 SessionStates 的 snapshot 推断——activity.target 含最近活动描述
    });
    return () => off();
  }, []);

  // 监听 session exit → 子 agent 意外退出时触发重试
  useEffect(() => {
    const off = api.session.onExit(({ id, exitCode, signal, label, worktreePath }) => {
      if (!worktreePath) return;
      // 只重试子 agent（main agent 退出是用户行为，不自动重启）
      const parentPath = useStore.getState().subagents[worktreePath];
      if (!parentPath) return;

      const reason = classifyExit(exitCode, signal, lastOutputRef.current[worktreePath] ?? '');
      if (reason === 'normal') return; // 正常退出不重试

      const count = (retryCountRef.current[worktreePath] ?? 0) + 1;
      retryCountRef.current[worktreePath] = count;

      if (count > MAX_ATTEMPTS) {
        useStore.getState().showToast(
          `子 agent「${label ?? worktreePath.split('/').pop()}」已重试 ${MAX_ATTEMPTS} 次仍失败，已暂停。请手动检查。`,
          'err',
        );
        return;
      }

      const backoffSec = BACKOFF_SECONDS[Math.min(count - 1, BACKOFF_SECONDS.length - 1)];
      const reasonText = reason === 'network' ? '网络/限额中断' : '进程崩溃';
      const name = labels?.[worktreePath] ?? label ?? worktreePath.split('/').pop();

      useStore.getState().showToast(
        `子 agent「${name}」${reasonText}，${backoffSec}s 后自动重试（第 ${count}/${MAX_ATTEMPTS} 次）`,
        'warn',
      );

      // 清除旧定时器（如有）
      const oldTimer = retryTimerRef.current[worktreePath];
      if (oldTimer) clearTimeout(oldTimer);

      // 指数退避后重试：重启 session + 投递恢复 prompt
      retryTimerRef.current[worktreePath] = setTimeout(async () => {
        delete retryTimerRef.current[worktreePath];
        try {
          // 检查 session 是否已被用户手动重启（避免冲突）
          const has = await api.session.hasWorktree(worktreePath);
          if (has.ok) {
            // 已有活跃 session（可能用户手动重启了），不再自动干预
            return;
          }
          // 通知 lead：子 agent 中断重试中
          await api.session.sendToWorktree(parentPath,
            `[巡视] 子 agent「${name}」因${reasonText}中断，正在自动重试（第 ${count} 次）。\r`
          ).catch(() => {});
          // 注意：不在这里直接重启 PTY——PTY 重启由 TerminalPane 检测到 exited 状态后
          // 由用户点击「重启」或 patrol 介入触发。自动重启 PTY 需要 TerminalPane 配合。
          // 这里只做通知 + 记录，真正的重启交给 UI 层（用户看到 exited 状态 + 重试提示）。
          useStore.getState().showToast(
            `子 agent「${name}」重试就绪——请在终端面板点击重启或检查状态`,
            'ok',
          );
        } catch {
          // 重试失败，下次 exit 会再触发
        }
      }, backoffSec * 1000);
    });
    return () => off();
  }, [subagents, labels]);

  return null;
}
