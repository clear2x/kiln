// src/renderer/src/lib/purge.ts
// 清除 agent 相关的纯函数（不依赖 IPC / window，便于在 node 环境单测）。

/**
 * 计算清除所有 agent 时，哪些 worktree 路径应该被删除（纯函数，便于单测）。
 * 规则：删除所有「存在的、非 main」的 worktree；main（仓库主工作目录）不可删。
 * 删除顺序：按路径长度降序（先删深的子 worktree，避免父路径干扰）。
 */
export function selectPurgeablePaths(
  worktrees: { path: string; isMain: boolean; exists: boolean }[],
): string[] {
  return worktrees
    .filter((w) => w.exists && !w.isMain)
    .map((w) => w.path)
    .sort((a, b) => b.length - a.length);
}
