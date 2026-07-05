// src/renderer/src/components/StatusTransitionNotifier.tsx
// Agent 状态变化实时通知：当 agent 的状态发生转换时（如 idle→generating，
// generating→finished, →needsAttention），触发一个短暂的视觉通知。
// 超越 Codex：Codex 不显示 agent 状态变化的实时通知。
//
// 实现：订阅 useSessionStates，跟踪每个 agent 的上一个状态，
// 检测转换 → 推送到 store 的 agentMessages（已在消息流中可视化）
// + 发送 toast 通知（重要转换才通知，避免噪音）。
import { useEffect, useRef } from 'react';
import { useSessionStates } from '../store/useSessionStates';
import { useStore } from '../store/useStore';
import type { AgentState } from '@shared/types';

/** 重要状态转换（值得 toast 通知的） */
const IMPORTANT_TRANSITIONS: Record<string, string[]> = {
  finished: ['generating', 'thinking', 'idle'], // 完成时通知
  ended: ['generating', 'thinking', 'idle'],    // 异常结束时通知
  needsAttention: ['generating', 'thinking', 'idle', 'userInput'], // 需要关注时通知
};

/** 状态转换的人类可读描述 */
const TRANSITION_LABELS: Record<string, string> = {
  generating: '开始生成',
  thinking: '开始思考',
  needsAttention: '需要关注',
  userInput: '等待输入',
  idle: '进入空闲',
  ready: '已就绪',
  finished: '✅ 已完成',
  ended: '❌ 已结束',
};

export function StatusTransitionNotifier() {
  const prevStatesRef = useRef<Record<string, AgentState>>({});
  const subagents = useStore((s) => s.subagents);
  const labels = useStore((s) => s.labels);

  useEffect(() => {
    const unsub = useSessionStates.subscribe((s) => {
      const snaps = s.snapshots;
      const showToast = useStore.getState().showToast;
      const addAgentMessage = useStore.getState().addAgentMessage;
      const nameFor = (p: string) => labels?.[p] ?? p.split('/').pop() ?? p;

      for (const [wtPath, snap] of Object.entries(snaps)) {
        const cur = snap.state as AgentState;
        const prev = prevStatesRef.current[wtPath];
        prevStatesRef.current[wtPath] = cur;

        if (!prev || prev === cur) continue;

        // 记录到 agent 消息流（所有转换都记录）
        addAgentMessage({
          kind: 'patrol',
          fromPath: wtPath,
          fromName: nameFor(wtPath),
          text: `状态变更: ${TRANSITION_LABELS[prev] ?? prev} → ${TRANSITION_LABELS[cur] ?? cur}`,
        });

        // 重要转换才发 toast（避免噪音）
        const importantFrom = IMPORTANT_TRANSITIONS[cur];
        if (importantFrom && importantFrom.includes(prev)) {
          const name = nameFor(wtPath);
          const isChild = !!subagents[wtPath];
          const label = TRANSITION_LABELS[cur] ?? cur;
          const kind = cur === 'finished' ? 'ok' : cur === 'ended' ? 'err' : 'warn';
          showToast(`${isChild ? '子 agent' : 'Agent'}「${name}」${label}`, kind);
        }
      }
    });
    return () => unsub();
  }, [subagents, labels]);

  return null;
}
