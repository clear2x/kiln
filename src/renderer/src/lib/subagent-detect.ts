// src/renderer/src/lib/subagent-detect.ts
// 从 agent 输出流检测「派生子 agent」信号，用于自动建立父子关系。
// 覆盖 Claude Code / 通用 spawn 模式：
//   - "Spawning sub-agent" / "Launching subagent"
//   - "Task(" / "task:" 开头的派生
//   - "delegating to sub-agent"
//   - "fork: <branch>" / "new worktree: <path>"
// 返回检测到的子任务标识（branch 名或路径），便于建立关系。
const SPAWN_RES: RegExp[] = [
  /\b(?:spawn(?:ing)?|launch(?:ing)?)\s+(?:a\s+)?(?:sub[- ]?agent|child)\b[^\n]*?(?:for\s+|on\s+|:\s*)([A-Za-z0-9_][A-Za-z0-9_\-\/.]+)/i,
  /\bTask\(\s*['"]?([A-Za-z0-9_][A-Za-z0-9_\-\/.]+)['"]?/i,
  /\bdelegat(?:e|ing)\s+to\s+sub[- ]?agent\b[^\n]*?\s([A-Za-z0-9_][A-Za-z0-9_\-\/.]+)/i,
  /\bfork:\s*([A-Za-z0-9_][A-Za-z0-9_\-\/.]+)/i,
  /\bnew\s+worktree:\s*([^\n)]+)/i,
  /\bsub[- ]?agent[:\s]+([A-Za-z0-9_][A-Za-z0-9_\-\/.]+)/i,
];

export interface SubagentSignal {
  /** 检测到的子标识（分支名或路径） */
  childId: string;
  /** 原始匹配文本 */
  raw: string;
}

/** 扫描一段输出，返回最近的 subagent 派生信号（去重友好：取最后一个）。 */
export function detectSubagentSpawn(chunk: string): SubagentSignal | null {
  for (const re of SPAWN_RES) {
    const m = chunk.match(re);
    if (m && m[1]) {
      return { childId: m[1].trim().replace(/^['"]|['"]$/g, ''), raw: m[0] };
    }
  }
  return null;
}
