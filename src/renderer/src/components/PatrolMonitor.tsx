// src/renderer/src/components/PatrolMonitor.tsx
// 巡视器（无 UI，后台运行）：团队编排的「巡查」角色。
//
// 两个职责：
// 1. 监听子 agent 的 request_decision MCP 信号 → 把问题原文发给 lead（main agent）→
//    监听 lead 回复（[回复:子agent名] 前缀）→ 路由回子 agent。
//    这是真正的决策闭环：子问 → patrol 截取 → lead 答 → patrol 转发 → 子继续。
// 2. 兜底巡查：子 agent 持续 needsAttention 超过 15s（没用 request_decision）→
//    截取它的最后几行输出（实际问题）→ 同样发给 lead 走决策回路。
//
// 对照人类团队：成员卡住时 lead 介入指导（不是抢活干）—— lead 只做决策，活还是成员干。
import { useEffect, useRef } from 'react';
import { useSessionStates } from '../store/useSessionStates';
import { useStore } from '../store/useStore';
import { api } from '../ipc';
import type { AgentState } from '@shared/types';

const SUSTAINED_MS = 15000;
const COOLDOWN_MS = 60000;

export function PatrolMonitor() {
  const subagents = useStore((s) => s.subagents);
  const labels = useStore((s) => s.labels);
  const snapshots = useSessionStates((s) => s.snapshots);
  const attnSinceRef = useRef<Record<string, number>>({});
  const lastStateRef = useRef<Record<string, AgentState>>({});
  const cooldownRef = useRef<Record<string, number>>({});
  const pendingRef = useRef<Set<string>>(new Set());
  /** 记录每个子 agent 的问题被转发时的时间戳（用于通知去重） */
  const pendingQuestionsRef = useRef<Record<string, { ts: number; childName: string; childPath: string }>>({});

  const nameFor = (path: string): string => labels?.[path] ?? path.split('/').pop() ?? path;

  // === 职责 1：监听 request_decision 信号 → 转发给 lead ===
  useEffect(() => {
    const off = api.kiln.onRequestDecision((payload) => {
      const { worktreePath, question, ts } = payload;
      const parentPath = useStore.getState().subagents[worktreePath];
      if (!parentPath) return;
      const childName = nameFor(worktreePath);
      // 记录到 agent 消息流（编排可视化）
      useStore.getState().addAgentMessage({
        kind: 'request_decision', fromPath: worktreePath, fromName: childName,
        toPath: parentPath, text: question,
      });
      // 记录待回复
      pendingQuestionsRef.current[worktreePath] = { ts: Date.now(), childName, childPath: worktreePath };
      const message =
        `[巡视] 子 agent「${childName}」在问你：\n${question}\n\n` +
        `请给出明确指令。回复时请以 [回复:${childName}] 开头，我会自动转发给它。\r`;
      void api.session.sendToWorktree(parentPath, message).then((res) => {
        if (res.ok) {
          useStore.getState().showToast(`子 agent「${childName}」有问题待你决策`, 'warn');
        } else {
          useStore.getState().showToast(`子 agent「${childName}」需要决策，但 lead 无活跃会话`, 'warn');
        }
      }).catch(() => {});
    });
    return () => off();
  }, []);

  // === 职责 2：lead 回复路由 ===
  // 监听 lead 的 PTY 输出，检测 [回复:子agent名] 前缀 → 路由回子 agent。
  // 实现方式：订阅 session data 流，过滤 lead 的输出，匹配 [回复:X] 模式。
  useEffect(() => {
    let leadBuffer = '';
    const off = api.session.onData(({ data }) => {
      // 只在有 pending 问题时才检测
      const pending = pendingQuestionsRef.current;
      if (Object.keys(pending).length === 0) return;
      // 累积 lead 输出（只保留最后 500 字符）
      leadBuffer = (leadBuffer + data).slice(-500);
      // 检测 [回复:子agent名] 指令
      const match = leadBuffer.match(/\[回复:([^\]]+)\]\s*(.+)/);
      if (!match) return;
      const [, targetName, reply] = match;
      // 找到对应的子 agent
      const subagentsMap = useStore.getState().subagents;
      const labelsMap = useStore.getState().labels;
      for (const [childPath, info] of Object.entries(pending)) {
        const childName = labelsMap?.[childPath] ?? childPath.split('/').pop() ?? '';
        // 模糊匹配名字（去除后缀）
        if (childName.includes(targetName) || targetName.includes(childName.slice(0, 10))) {
          // 路由回复到子 agent
          void api.session.sendToWorktree(childPath, `${reply.trim()}\r`).then((res) => {
            if (res.ok) {
              useStore.getState().addAgentMessage({
                kind: 'patrol', fromPath: info.childPath, fromName: 'lead',
                toPath: childPath, text: `→ ${reply.trim().slice(0, 60)}`,
              });
              useStore.getState().showToast(`已将回复转发给「${childName}」`, 'ok');
              delete pendingQuestionsRef.current[childPath];
            }
          }).catch(() => {});
          // 清空 buffer 避免重复匹配
          leadBuffer = '';
          break;
        }
      }
    });
    return () => off();
  }, []);

  // === 职责 3：兜底巡查（持续 needsAttention 的子 agent）===
  useEffect(() => {
    const unsub = useSessionStates.subscribe((s) => {
      const snaps = s.snapshots;
      for (const [childPath, snap] of Object.entries(snaps)) {
        const parentPath = subagents[childPath];
        if (!parentPath) continue;

        const now = Date.now();
        const prev = lastStateRef.current[childPath];
        lastStateRef.current[childPath] = snap.state;

        // 完成通知
        if ((snap.state === 'finished' || snap.state === 'ready') && prev !== snap.state && prev !== undefined) {
          const childName = nameFor(childPath);
          void api.session.sendToWorktree(parentPath,
            `[巡视] 子 agent「${childName}」已完成任务。\r`).then((ok) => {
            if (ok) useStore.getState().showToast(`子 agent「${childName}」已完成`, 'ok');
          }).catch(() => {});
        }

        if (snap.state !== 'needsAttention') {
          delete attnSinceRef.current[childPath];
          continue;
        }
        if (!attnSinceRef.current[childPath]) attnSinceRef.current[childPath] = now;
        const since = attnSinceRef.current[childPath];
        if (!since || now - since < SUSTAINED_MS) continue;
        const lastSent = cooldownRef.current[childPath] ?? 0;
        if (now - lastSent < COOLDOWN_MS) continue;
        if (pendingRef.current.has(childPath)) continue;

        pendingRef.current.add(childPath);
        cooldownRef.current[childPath] = now;
        attnSinceRef.current[childPath] = now;

        const childName = nameFor(childPath);
        void (async () => {
          try {
            // 截取子 agent 的实际问题（从快照的 pendingQuestion 或 activity 推断）
            const question = snap.activity?.target
              ? `（检测到活动：${snap.activity.target}）`
              : '可能需要确认或决策';
            const message =
              `[巡视] 子 agent「${childName}」已持续等待 ${Math.round(SUSTAINED_MS / 1000)}s，${question}。\n` +
              `请查看它的终端，或回复 [回复:${childName}] 你的指令，我会转发。\r`;
            const res = await api.session.sendToWorktree(parentPath, message);
            if (!res.ok) {
              useStore.getState().showToast(`子 agent「${childName}」卡住，但 lead 无活跃会话`, 'warn');
            } else {
              useStore.getState().showToast(`巡视：已通知 lead —— 「${childName}」需要关注`, 'warn');
              pendingQuestionsRef.current[childPath] = { ts: Date.now(), childName, childPath };
            }
          } catch {
            useStore.getState().showToast(`巡视异常：${childName}`, 'err');
          } finally {
            pendingRef.current.delete(childPath);
          }
        })();
      }
    });
    return () => unsub();
  }, [subagents, labels]);

  // === 监听 report_done / report_progress ===
  useEffect(() => {
    const offDone = api.kiln.onReportDone((payload) => {
      const { worktreePath, summary, testPassed, testFailed } = payload;
      const parentPath = useStore.getState().subagents[worktreePath];
      const childName = nameFor(worktreePath);
      const testInfo = testPassed != null ? `（测试 ${testPassed} 通过${testFailed ? `/${testFailed} 失败` : ''}）` : '';
      // 记录到 agent 消息流（编排可视化）
      useStore.getState().addAgentMessage({
        kind: 'report_done', fromPath: worktreePath, fromName: childName,
        toPath: parentPath, text: `${summary}${testInfo}`,
      });
      useStore.getState().showToast(`子 agent「${childName}」报告完成${testInfo}`, 'ok');
      if (parentPath) {
        void api.session.sendToWorktree(parentPath,
          `[巡视] 子 agent「${childName}」报告完成：${summary}${testInfo}\n请 review 并决定是否合并。\r`
        ).catch(() => {});
      }
    });
    const offProgress = api.kiln.onReportProgress((payload) => {
      const { worktreePath, note } = payload;
      const parentPath = useStore.getState().subagents[worktreePath];
      const childName = nameFor(worktreePath);
      if (parentPath) {
        void api.session.sendToWorktree(parentPath,
          `[巡视] 子 agent「${childName}」进度：${note}\r`
        ).catch(() => {});
      }
    });
    return () => { offDone(); offProgress(); };
  }, [labels]);

  return null;
}
