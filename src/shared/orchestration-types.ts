// src/shared/orchestration-types.ts
// 团队编排类型定义：任务模型、团队模型、阶段、产出物。
// 对照人类团队：lead 拆解任务 → 分派成员 → 成员独立开发 → 自测 → 评审 → 合并 → 集成测试 → 下一轮。

/** 任务状态机（每个子 agent 独立循环） */
export type TaskStatus =
  | 'pending'          // 待派发
  | 'developing'       // 开发中
  | 'testing'          // 自测中
  | 'fixing'           // 修复中（自测/review/集成测试失败后）
  | 'review'           // 等 lead review
  | 'merged'           // 已合并
  | 'blocked'          // 达 maxAttempts，需人类介入
  | 'failed'           // 彻底失败（人类终止）
  | 'crashed'          // 进程意外退出，等待重试
  | 'interrupted';     // 网络/限额中断，退避重试中

/** 任务规格：自包含、可验证（不是一句话 prompt） */
export interface TaskSpec {
  /** 明确目标 */
  goal: string;
  /** 可验证的验收标准 */
  acceptanceCriteria: string[];
  /** 约束（不动其他分支、独立完成等） */
  constraints: string;
  /** 父任务/团队上下文 */
  context: string;
  /** 自主权声明 */
  autonomousHint: string;
}

/** 产出物 */
export interface TaskOutput {
  kind: 'code' | 'test' | 'doc' | 'report';
  summary: string;
  filesChanged: string[];
  testResult?: { passed: number; failed: number };
  selfNotes: string;
  reportedAt: number;
}

/** 一轮尝试的历史记录（用于上下文记忆） */
export interface AttemptRecord {
  round: number;
  startedAt: number;
  endedAt: number;
  outcome: 'success' | 'test_failed' | 'review_rejected' | 'integration_failed' | 'crashed' | 'interrupted';
  feedback?: string;    // lead 的 review 反馈 / 中断原因
  output?: TaskOutput;  // 该轮的产出
}

/** 任务 = 一个有完整规格的工作单元 */
export interface Task {
  id: string;
  parentTaskId: string | null;
  title: string;
  spec: TaskSpec;
  worktreePath: string;
  branch: string;
  status: TaskStatus;
  /** 当前第几轮尝试（从 1 开始） */
  attempts: number;
  /** 最大尝试次数（达上限 → blocked，通知人类） */
  maxAttempts: number;
  /** 产出物清单 */
  outputs: TaskOutput[];
  /** 每轮历史（上下文记忆：下轮 prompt 自动带上上轮反馈） */
  history: AttemptRecord[];
  /** 待处理的子 agent 问题（request_decision 时填充） */
  pendingQuestion?: string;
  createdAt: number;
  updatedAt: number;
}

/** 团队阶段 */
export type TeamPhase =
  | 'planning'      // lead 拆解任务
  | 'executing'     // 子 agent 并行开发
  | 'reviewing'     // lead review 产出
  | 'integrating'   // 合并 + 集成测试
  | 'done'          // 全部完成
  | 'paused';       // 人类暂停

/** 团队 = 整个编排的状态 */
export interface Team {
  id: string;
  /** 团队总目标 */
  goal: string;
  /** main agent (lead) 的 worktree */
  leadWorktreePath: string;
  /** repo 根路径（merge 操作的目标） */
  repoPath: string;
  /** 所有子任务 */
  tasks: Task[];
  /** 当前第几轮（全局） */
  round: number;
  phase: TeamPhase;
  /** lead 决策日志（review/approve/reject 记录） */
  decisionLog: DecisionEntry[];
  createdAt: number;
  updatedAt: number;
}

/** lead 决策记录 */
export interface DecisionEntry {
  ts: number;
  taskId: string;
  decision: 'approve' | 'reject' | 'merge' | 'retry' | 'block';
  reason: string;
}

/** 持久化的 pipeline 状态（存 <repo>/.kiln/pipeline.json） */
export interface PipelineState {
  team: Team | null;
  version: number;
}

/** MCP report_done 工具的输入 */
export interface ReportDoneInput {
  summary: string;
  filesChanged?: string[];
  testPassed?: number;
  testFailed?: number;
  selfNotes?: string;
}

/** MCP request_decision 工具的输入 */
export interface RequestDecisionInput {
  question: string;
}
