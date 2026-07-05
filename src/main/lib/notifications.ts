// src/main/lib/notifications.ts
// 会话通知：会话完成/出错时发系统通知（macOS Notification）。
import { Notification } from 'electron';

export function notifySessionExit(label: string, exitCode: number): void {
  const ok = exitCode === 0;
  const title = ok ? `Session completed: ${label}` : `Session failed: ${label}`;
  const body = ok
    ? 'The agent finished its work.'
    : `Exited with code ${exitCode}. Check the terminal.`;
  if (Notification.isSupported()) {
    const n = new Notification({ title, body });
    n.show();
  }
}

/** 通知：新会话已启动（可选，弱提示）。 */
export function notifySessionStarted(label: string): void {
  if (Notification.isSupported()) {
    new Notification({ title: `Session started: ${label}`, body: 'Agent is now running.', silent: true }).show();
  }
}
