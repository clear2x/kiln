// src/main/lib/toolkit.ts
// 内置 toolkit 动作：常见的非交互式开发命令，在 worktree 里一键执行。
import { execa } from 'execa';
import type { ToolkitAction, RunToolkitInput, ToolkitResult } from '../../shared/types';

const TIMEOUT = 120_000;

/** 内置动作清单（用户也可自定义命令，但这里提供常用预设）。 */
export const BUILTIN_ACTIONS: ToolkitAction[] = [
  { id: 'status', label: 'git status', command: 'git', args: ['status', '--short'] },
  { id: 'log', label: 'git log', command: 'git', args: ['log', '--oneline', '-15'] },
  { id: 'diff', label: 'git diff', command: 'git', args: ['diff', '--stat'] },
  { id: 'branch', label: 'git branch', command: 'git', args: ['branch', '-vv'] },
  { id: 'build', label: 'npm run build', command: 'npm', args: ['run', 'build'] },
  { id: 'test', label: 'npm test', command: 'npm', args: ['test'] },
  { id: 'lint', label: 'npm run lint', command: 'npm', args: ['run', 'lint'] },
  { id: 'install', label: 'npm install', command: 'npm', args: ['install'] },
];

/** 在 worktree 里执行一条命令，返回完整输出（非流式，适合短任务）。 */
export async function runToolkitAction(input: RunToolkitInput): Promise<ToolkitResult> {
  const r = await execa(input.command, input.args, {
    cwd: input.worktreePath,
    reject: false,
    timeout: TIMEOUT,
    encoding: 'utf8',
    env: process.env as Record<string, string>,
  });
  return {
    exitCode: r.exitCode ?? 0,
    stdout: typeof r.stdout === 'string' ? r.stdout : String(r.stdout ?? ''),
    stderr: typeof r.stderr === 'string' ? r.stderr : String(r.stderr ?? ''),
  };
}
