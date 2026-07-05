// src/main/ipc/tool-guide.ts
// 引导 AI 优先使用 kiln 的 spawn_subagents MCP 工具（而非引擎内置 Agent/Task）。
//
// 之前用「文本协议」（KILN_SPAWN::）已被证明脆弱（终端渲染打散），已删。
// 现在用 MCP 工具（可靠）+ 项目指令（引导 AI 选择用工具）。本文件只负责写指令，
// 指令内容是「教育性」的——告诉 AI 它有 kiln 工具、何时用、为什么优于内置工具。
// 不要求 AI 输出任何特定格式。
//
// 引擎兼容：Claude Code 读 CLAUDE.md，Codex/OpenCode 读 AGENTS.md，两份都写（内容相同）。
import { ipcMain } from 'electron';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { KilnChannels } from '../../shared/ipc-channels';

/** 工具引导段（写入 AGENTS.md/CLAUDE.md 末尾，不覆盖已有内容）。 */
const KILN_GUIDE_SECTION = `

## Kiln 团队编排（重要）

本项目运行在 **Kiln**（终端原生 AI agent 工作区）中。Kiln 提供以下 MCP 工具，构成了团队编排协议：

### 工具

- **\`spawn_subagents(tasks)\`** — 派生 N 个独立并行子 agent（各跑在独立 git worktree）。
- **\`report_done(summary, filesChanged?, testPassed?, selfNotes?)\`** — 子 agent 完成开发+自测后汇报，触发 lead review。
- **\`report_progress(note)\`** — 向 lead 汇报进度/卡点（非阻塞）。
- **\`request_decision(question)\`** — 遇到根本性阻塞时向 lead 请示（阻塞等待回复）。

### 规则

**作为 lead（main agent）**：当需要并行执行多个独立任务时，调用 \`spawn_subagents\`。不要用引擎内置 Agent/Task 工具（那是单进程伪并行）。拆分任务时给出清晰、自包含的任务标签。子 agent 完成后（report_done）会通知你 review。

**作为子 agent**：你有完全自主决策权（技术选型、实现方案等自行决定）。完成开发+自测后调用 \`report_done\` 汇报。只有在真正的根本性阻塞时才用 \`request_decision\`。遇到报错自主修复，反复尝试。

### 为什么用 spawn_subagents 而非内置工具
- \`spawn_subagents\` 为每个子任务创建**独立 git worktree + 独立终端**，真正并行、互不干扰、各自可出 PR。
- 引擎内置 Agent/Task 工具在单进程内运行（共享上下文、非真并行），在本项目中**不要用于多任务并行**。

### 团队共享记忆
项目根目录有 \`.kiln/team-memory.md\`——团队级共享记忆（决策记录、架构选择、已知坑）。所有 agent 共享此文件。完成重要决策或发现关键约束时，可在此文件追加记录。
`;

/** 该段的唯一标识，用于判断是否已写入（幂等）。 */
const MARKER = 'Kiln 团队编排';

/**
 * 确保 worktree 有工具引导。写 AGENTS.md + CLAUDE.md（不存在则创建，存在且无引导段则追加，已有则幂等）。
 */
async function ensureToolGuide(worktreePath: string): Promise<{ ok: true }> {
  await Promise.all(['AGENTS.md', 'CLAUDE.md'].map((n) => writeIfMissingOrAppend(join(worktreePath, n))));
  return { ok: true };
}

async function writeIfMissingOrAppend(filePath: string): Promise<void> {
  try {
    if (!existsSync(filePath)) {
      await writeFile(filePath, `# 项目指令\n${KILN_GUIDE_SECTION}`, 'utf8');
      return;
    }
    const existing = await readFile(filePath, 'utf8');
    if (existing.includes(MARKER)) return; // 已含引导段，幂等
    await writeFile(filePath, existing + KILN_GUIDE_SECTION, 'utf8');
  } catch {
    /* 写失败静默——引导是增强，不阻断 */
  }
}

export function registerToolGuideIpc(): void {
  ipcMain.handle(
    KilnChannels.ENSURE_TOOL_GUIDE,
    async (_e, worktreePath: string): Promise<{ ok: true }> => ensureToolGuide(worktreePath),
  );

  // lead 回复子 agent 的决策请求：写 decision-*.done（含 reply）
  ipcMain.handle(
    'kiln:replyDecision',
    async (_e, { worktreePath, ts, reply }: { worktreePath: string; ts: string; reply: string }) => {
      const { replyDecision } = await import('../lib/mcp-manager');
      await replyDecision(worktreePath, ts, reply);
      return { ok: true };
    },
  );

  // 读取 repo 的 pipeline.json（编排状态重启恢复）
  ipcMain.handle(
    'kiln:loadPipeline',
    async (_e, repoPath: string) => {
      try {
        const { loadPipeline } = await import('../lib/orchestrator');
        return await loadPipeline(repoPath);
      } catch {
        return null;
      }
    },
  );
}
