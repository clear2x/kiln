// src/main/lib/orchestrator.ts
// 编排引擎：团队状态机 + pipeline.json 持久化 + 信号文件处理。
// 这是多 agent 编排的核心——管理 task 生命周期、lead review 触发、合并、重试。
//
// 信号协议（与 kiln-mcp.mjs 对接）：
//   spawn-*.json    → 子 agent 派生请求（已有）
//   report-*.json   → 子 agent report_done（开发+自测完成）
//   decision-*.json → 子 agent request_decision（需要 lead 决策）
//   progress-*.json → 子 agent report_progress（进度汇报，非阻塞）
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  Team, Task, TaskSpec, PipelineState, TaskOutput, AttemptRecord,
  ReportDoneInput, RequestDecisionInput,
} from '../../shared/orchestration-types';

const PIPELINE_VERSION = 1;

/** pipeline.json 路径：<repo>/.kiln/pipeline.json */
function pipelinePath(repoPath: string): string {
  return join(repoPath, '.kiln', 'pipeline.json');
}

/** 读取持久化的 pipeline 状态 */
export async function loadPipeline(repoPath: string): Promise<PipelineState | null> {
  try {
    const raw = await readFile(pipelinePath(repoPath), 'utf8');
    return JSON.parse(raw) as PipelineState;
  } catch {
    return null;
  }
}

/** 保存 pipeline 状态（原子写） */
export async function savePipeline(repoPath: string, state: PipelineState): Promise<void> {
  try {
    await mkdir(join(repoPath, '.kiln'), { recursive: true });
    await writeFile(pipelinePath(repoPath), JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // 持久化失败不阻断运行（内存状态仍有效）
  }
}

/** 创建新团队 */
export function createTeam(goal: string, leadWorktreePath: string, repoPath: string): Team {
  const now = Date.now();
  return {
    id: `team-${now.toString(36)}`,
    goal,
    leadWorktreePath,
    repoPath,
    tasks: [],
    round: 1,
    phase: 'planning',
    decisionLog: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** 创建任务 */
export function createTask(
  parentTaskId: string | null,
  title: string,
  spec: TaskSpec,
  worktreePath: string,
  branch: string,
): Task {
  const now = Date.now();
  return {
    id: `task-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    parentTaskId,
    title,
    spec,
    worktreePath,
    branch,
    status: 'pending',
    attempts: 0,
    maxAttempts: 5,
    outputs: [],
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** 处理子 agent 的 report_done 信号 */
export function handleReportDone(
  team: Team,
  worktreePath: string,
  input: ReportDoneInput,
): { team: Team; task: Task | null } {
  const task = team.tasks.find((t) => t.worktreePath === worktreePath);
  if (!task) return { team, task: null };

  const output: TaskOutput = {
    kind: 'code',
    summary: input.summary,
    filesChanged: input.filesChanged ?? [],
    testResult: input.testPassed != null ? { passed: input.testPassed, failed: input.testFailed ?? 0 } : undefined,
    selfNotes: input.selfNotes ?? '',
    reportedAt: Date.now(),
  };
  task.outputs.push(output);
  task.status = 'review'; // 进入 lead review
  task.updatedAt = Date.now();
  team.phase = 'reviewing';
  team.updatedAt = Date.now();
  return { team: { ...team }, task };
}

/** 处理子 agent 的 request_decision 信号 */
export function handleRequestDecision(
  team: Team,
  worktreePath: string,
  input: RequestDecisionInput,
): { team: Team; task: Task | null } {
  const task = team.tasks.find((t) => t.worktreePath === worktreePath);
  if (!task) return { team, task: null };
  task.pendingQuestion = input.question;
  task.updatedAt = Date.now();
  return { team: { ...team }, task };
}

/** lead approve 一个 task → 合并 */
export function approveTask(team: Team, taskId: string, reason: string): Team {
  const task = team.tasks.find((t) => t.id === taskId);
  if (!task) return team;
  task.status = 'merged';
  team.decisionLog.push({ ts: Date.now(), taskId, decision: 'approve', reason });
  team.updatedAt = Date.now();
  return { ...team };
}

/** lead reject 一个 task → 回到 fixing（下一轮） */
export function rejectTask(team: Team, taskId: string, reason: string): Team {
  const task = team.tasks.find((t) => t.id === taskId);
  if (!task) return team;
  task.attempts += 1;
  if (task.attempts >= task.maxAttempts) {
    task.status = 'blocked';
  } else {
    task.status = 'fixing';
  }
  task.history.push({
    round: team.round,
    startedAt: task.updatedAt,
    endedAt: Date.now(),
    outcome: 'review_rejected',
    feedback: reason,
  });
  team.decisionLog.push({ ts: Date.now(), taskId, decision: 'reject', reason });
  team.updatedAt = Date.now();
  return { ...team };
}

/** 标记 task 中断（网络/限额/崩溃）→ 记录 + 等待重试 */
export function markInterrupted(
  team: Team,
  worktreePath: string,
  reason: string,
): Team {
  const task = team.tasks.find((t) => t.worktreePath === worktreePath);
  if (!task) return team;
  const wasCrash = /crash|exit|signal|killed/i.test(reason);
  task.status = wasCrash ? 'crashed' : 'interrupted';
  task.history.push({
    round: team.round,
    startedAt: task.updatedAt,
    endedAt: Date.now(),
    outcome: wasCrash ? 'crashed' : 'interrupted',
    feedback: reason,
  });
  task.updatedAt = Date.now();
  return { ...team };
}

/** 重试一个中断/失败的 task（交还给原 agent，不抢活） */
export function retryTask(team: Team, taskId: string): { team: Team; task: Task | null } {
  const task = team.tasks.find((t) => t.id === taskId);
  if (!task) return { team, task: null };
  task.attempts += 1;
  if (task.attempts >= task.maxAttempts) {
    task.status = 'blocked';
  } else {
    task.status = 'developing';
  }
  task.updatedAt = Date.now();
  return { team: { ...team }, task };
}

/** 获取 task 的恢复 prompt（带上下文记忆：上轮做了什么、为什么失败、lead 反馈） */
export function buildRecoveryPrompt(task: Task): string {
  const lastAttempt = task.history[task.history.length - 1];
  const lines = [
    `## 恢复任务：${task.title}`,
    ``,
    `你之前在做这个任务，但因 ${lastAttempt?.outcome ?? '未知原因'} 中断了。`,
    ``,
    `### 任务目标`,
    task.spec.goal,
  ];
  if (lastAttempt?.feedback) {
    lines.push(``, `### 上次中断原因`, lastAttempt.feedback);
  }
  if (task.outputs.length > 0) {
    const lastOutput = task.outputs[task.outputs.length - 1];
    lines.push(``, `### 上次的进展`, lastOutput.summary);
    if (lastOutput.filesChanged.length > 0) {
      lines.push(`已修改文件：${lastOutput.filesChanged.join(', ')}`);
    }
  }
  lines.push(
    ``,
    `### 继续工作`,
    `请从中断处继续。检查已有改动的状态，完成未完成的部分。`,
    `如果之前的改动有问题，直接修复。完成后汇报。`,
  );
  return lines.join('\n');
}

/** 检查团队是否所有 task 都已终态（merged/blocked/failed） */
export function isTeamDone(team: Team): boolean {
  return team.tasks.length > 0 && team.tasks.every((t) => t.status === 'merged' || t.status === 'blocked' || t.status === 'failed');
}

export { PIPELINE_VERSION };
