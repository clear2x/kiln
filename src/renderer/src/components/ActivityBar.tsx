// src/renderer/src/components/ActivityBar.tsx
// 显示某个会话当前"正在做什么"——agent 输出提炼出的最新动作。
// 对照截图：一条细状态行，左侧脉冲圆点 + 动作文本，与终端头部紧邻。
import { describeActivity, activityColor } from '../lib/activity';
import type { Activity } from '@shared/types';

export function ActivityBar({ activity, running }: { activity: Activity | null; running: boolean }) {
  const color = activityColor(activity);
  const text = describeActivity(activity);
  return (
    <div className="flex h-5 shrink-0 items-center gap-1.5 border-b border-line bg-black/30 px-2.5">
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${color} ${running ? 'animate-pulse-dot' : ''}`}
      />
      <span className="truncate font-mono text-2xs text-ink-dim transition-base">{text}</span>
    </div>
  );
}
