// src/renderer/src/components/WatchdogMonitor.tsx
// Watchdog 自动看护（无 UI，后台运行）：监控所有会话状态，
// 当某 worktree 的会话**持续**处于 needsAttention 且有启用的规则时，
// 自动把规则里的 response 发给该 agent（sendToWorktree），并记 backchannel。
//
// 关键修复：原来在「进入 needsAttention 的边沿」即触发（瞬时误判风险高——
// 正常输出里 error/failed/cannot 到处都是）。现在仿 Patrol 加 sustained 检查：
// needsAttention 必须持续 SUSTAINED_MS 才触发，避免误响应。
import { useEffect, useRef } from 'react';
import { useSessionStates } from '../store/useSessionStates';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { AgentState } from '@shared/types';

const SUSTAINED_MS = 10000; // 比 Patrol 短（10s）—— watchdog 有具体规则，可以更快响应

export function WatchdogMonitor() {
  const watchdogs = useStore((s) => s.watchdogs);
  const sendChat = useStore((s) => s.sendChat);
  const triggeredRef = useRef<Record<string, number>>({});
  const lastStateRef = useRef<Record<string, AgentState>>({});
  const pendingRef = useRef<Set<string>>(new Set());
  /** needsAttention 开始时间（持续检测） */
  const attnSinceRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const unsub = useSessionStates.subscribe((s) => {
      const snaps = s.snapshots;
      const now = Date.now();
      for (const [wtPath, snap] of Object.entries(snaps)) {
        const rule = watchdogs[wtPath];
        const prev = lastStateRef.current[wtPath];
        lastStateRef.current[wtPath] = snap.state;

        // 持续检测：追踪 needsAttention 从何时开始
        if (snap.state === 'needsAttention') {
          if (!attnSinceRef.current[wtPath]) attnSinceRef.current[wtPath] = now;
        } else {
          delete attnSinceRef.current[wtPath];
          continue;
        }

        if (!rule?.enabled) continue;
        if (pendingRef.current.has(wtPath)) continue;

        // 持续 needsAttention 未满 SUSTAINED_MS → 还不算真卡住
        const since = attnSinceRef.current[wtPath];
        if (!since || now - since < SUSTAINED_MS) continue;

        const count = triggeredRef.current[wtPath] ?? 0;
        if (count >= rule.maxTriggers) continue;

        pendingRef.current.add(wtPath);
        triggeredRef.current[wtPath] = count + 1;
        attnSinceRef.current[wtPath] = now; // 重置计时避免重复触发

        setTimeout(async () => {
          pendingRef.current.delete(wtPath);
          const res = await api.session.sendToWorktree(wtPath, `${rule.response}\r`);
          await sendChat(
            'system',
            'Watchdog',
            `🐶 自动回应了 ${wtPath.split('/').pop()}: "${rule.response}" (${res.ok ? '已投递' : '无 agent'}) [${count + 1}/${rule.maxTriggers}]`,
          );
        }, rule.delayMs);
      }
    });
    return unsub;
  }, [watchdogs, sendChat]);

  return null;
}
