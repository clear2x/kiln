// src/main/lib/pr.ts
// 一键 PR 流程：把 worktree 的分支 push 到 origin 并用 gh 创建 PR。
// 设计：纯函数（buildPrBody/parsePrUrl/parsePrView/summarizeCommit）可单测；
// 实际 git/gh 调用集中在 createPullRequest，依赖注入的 shell runner 便于测试与替换。
import { execa, type ResultPromise } from 'execa';
import type { DiffStatEntry } from './git';

const TIMEOUT = 60_000;

/** gh pr view 解析出的 PR 信息 */
export type PrInfo = {
  number: number;
  title: string;
  state: string;
  url: string;
  isDraft: boolean;
};

/** 从 gh pr create 的输出里提取 PR url */
export function parsePrUrl(output: string): string | null {
  const m = output.match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/);
  return m ? m[0] : null;
}

/** 解析 `gh pr view --json ...` 输出 */
export function parsePrView(jsonText: string): PrInfo | null {
  try {
    const j = JSON.parse(jsonText);
    return {
      number: j.number,
      title: j.title ?? '',
      state: j.state ?? 'UNKNOWN',
      url: j.url ?? '',
      isDraft: !!j.isDraft,
    };
  } catch {
    return null;
  }
}

/** 从提交信息提炼 PR 标题（截断到 72 字符） */
export function summarizeCommit(message: string): string {
  const firstLine = message.split('\n')[0]?.trim() ?? '';
  return firstLine.length > 72 ? firstLine.slice(0, 71) + '…' : firstLine;
}

/** 构建 PR 正文 markdown */
export function buildPrBody(input: {
  summary: string;
  files: DiffStatEntry[];
  commits: string[];
}): string {
  const lines: string[] = [];
  lines.push(`## ${input.summary}`, '');
  if (input.files.length > 0) {
    lines.push('### Changed files', '');
    for (const f of input.files) {
      const badge = badgeFor(f.status);
      lines.push(`- \`${f.path}\` ${badge} +${f.additions} -${f.deletions}`);
    }
    lines.push('');
  }
  if (input.commits.length > 0) {
    lines.push('### Commits', '');
    for (const c of input.commits) lines.push(`- ${c}`);
    lines.push('');
  }
  lines.push('---', '_Created with Kiln_');
  return lines.join('\n');
}

function badgeFor(status: DiffStatEntry['status']): string {
  switch (status) {
    case 'added':
      return '🟢';
    case 'modified':
      return '🟡';
    case 'deleted':
      return '🔴';
    case 'renamed':
      return '🔵';
  }
}

/** 可注入的 shell runner（默认用 execa；测试可替换） */
export type ShellRunner = (args: { cwd: string; cmd: string; args: string[] }) => Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
}>;

const defaultRunner: ShellRunner = async ({ cwd, cmd, args }) => {
  const r: ResultPromise = execa(cmd, args, { cwd, reject: false, timeout: TIMEOUT, encoding: 'utf8' });
  const res = await r;
  return {
    exitCode: res.exitCode ?? 0,
    stdout: typeof res.stdout === 'string' ? res.stdout : String(res.stdout ?? ''),
    stderr: typeof res.stderr === 'string' ? res.stderr : String(res.stderr ?? ''),
  };
};

export type CreatePrInput = {
  worktreePath: string;
  branch: string;
  baseBranch: string;
  title: string;
  body: string;
  draft?: boolean;
};

export type CreatePrResult =
  | { ok: true; url: string }
  | { ok: false; error: string; hint?: string };

/** 获取当前分支最近 N 条提交信息（每条首行） */
export async function recentCommits(worktreePath: string, limit = 20): Promise<string[]> {
  const r = await execa(
    'git',
    ['-C', worktreePath, 'log', `-${limit}`, '--pretty=%s'],
    { reject: false, timeout: TIMEOUT, encoding: 'utf8' },
  );
  const stdout = typeof r.stdout === 'string' ? r.stdout : String(r.stdout ?? '');
  return stdout.split('\n').map((s) => s.trim()).filter(Boolean);
}

/**
 * 一键 PR：push 当前分支到 origin，然后用 gh pr create。
 * 失败时返回结构化错误（含可读 hint）。
 */
export async function createPullRequest(
  input: CreatePrInput,
  runner: ShellRunner = defaultRunner,
): Promise<CreatePrResult> {
  // 1. push
  const push = await runner({
    cwd: input.worktreePath,
    cmd: 'git',
    args: ['push', '-u', 'origin', input.branch],
  });
  if (push.exitCode !== 0) {
    return {
      ok: false,
      error: `git push failed: ${push.stderr.trim() || push.stdout.trim()}`,
      hint: 'Ensure the branch has a remote and you have push access.',
    };
  }

  // 2. gh pr create
  const ghArgs = [
    'pr',
    'create',
    '--base',
    input.baseBranch,
    '--head',
    input.branch,
    '--title',
    input.title,
    '--body',
    input.body,
  ];
  if (input.draft) ghArgs.push('--draft');

  const gh = await runner({
    cwd: input.worktreePath,
    cmd: 'gh',
    args: ghArgs,
  });
  if (gh.exitCode !== 0) {
    const err = gh.stderr.trim() || gh.stdout.trim();
    return {
      ok: false,
      error: `gh pr create failed: ${err}`,
      hint: err.includes('not found')
        ? 'Is the GitHub CLI (gh) installed and authenticated? Run `gh auth login`.'
        : undefined,
    };
  }

  const url = parsePrUrl(gh.stdout);
  if (!url) {
    return { ok: false, error: 'PR created but could not parse its URL', hint: gh.stdout.trim() };
  }
  return { ok: true, url };
}

/** 查看当前分支关联的 PR（gh pr view） */
export async function viewPullRequest(
  worktreePath: string,
  runner: ShellRunner = defaultRunner,
): Promise<PrInfo | null> {
  const r = await runner({
    cwd: worktreePath,
    cmd: 'gh',
    args: ['pr', 'view', '--json', 'number,title,state,url,isDraft'],
  });
  if (r.exitCode !== 0) return null;
  return parsePrView(r.stdout);
}
