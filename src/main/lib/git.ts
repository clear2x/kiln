// src/main/lib/git.ts
// 通过系统 git CLI 执行所有 git 操作。纯函数，不持有状态，便于测试。
import { execa, type ResultPromise } from 'execa';
import { stat, realpath, rm } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import type { Worktree, FileStatus, AddWorktreeInput } from '../../shared/types';

const TIMEOUT = 30_000;

/** 执行 git 命令，非零退出时抛出（含 stderr）。 */
function git(cwd: string, args: string[]): ResultPromise {
  return execa('git', ['-C', cwd, ...args], {
    cwd,
    reject: true,
    timeout: TIMEOUT,
    encoding: 'utf8',
  });
}

/** execa v9 的 stdout 是联合类型，这里强转为 string（我们总是用 utf8 编码）。 */
function out(r: { stdout: unknown }): string {
  return typeof r.stdout === 'string' ? r.stdout : String(r.stdout ?? '');
}

/** 判断目录是否为 git 仓库 */
export async function isGitRepo(path: string): Promise<boolean> {
  try {
    const r = await execa('git', ['-C', path, 'rev-parse', '--is-inside-work-tree'], {
      reject: false,
      timeout: TIMEOUT,
      encoding: 'utf8',
    });
    return r.exitCode === 0 && out(r).trim() === 'true';
  } catch {
    return false;
  }
}

/**
 * 确保目录是 git 仓库：若非 git 仓库则自动 `git init` + 初始提交，
 * 让 worktree/diff/PR 等功能可用。对已是 git 仓库的目录无副作用。
 * 返回是否执行了初始化。
 */
export async function ensureGitRepo(path: string): Promise<{ initialized: boolean }> {
  if (await isGitRepo(path)) return { initialized: false };
  // git init（新版用 -b 指定初始分支；老版不支持则退回默认）
  try {
    await execa('git', ['init', '-b', 'main', path], { reject: true, timeout: TIMEOUT, encoding: 'utf8' });
  } catch {
    // 老版 git 不支持 -b，退回默认分支后改名
    await execa('git', ['init', path], { reject: true, timeout: TIMEOUT, encoding: 'utf8' }).catch(() => {});
    await execa('git', ['-C', path, 'branch', '-M', 'main'], { reject: false, timeout: TIMEOUT, encoding: 'utf8' });
  }
  // 确保有可用的提交身份（仓库级覆盖全局缺失的情况）
  await execa('git', ['-C', path, 'config', 'user.email'], { reject: false, encoding: 'utf8' }).then(async (r) => {
    if (!out(r).trim()) {
      await execa('git', ['-C', path, 'config', 'user.email', 'kiln@local'], { reject: false });
      await execa('git', ['-C', path, 'config', 'user.name', 'Kiln'], { reject: false });
    }
  });
  // 把现有文件作为初始提交（即使空目录也提交一次，让 worktree 有基点 / main 分支诞生）
  await execa('git', ['-C', path, 'add', '-A'], { reject: false, timeout: TIMEOUT, encoding: 'utf8' });
  let committed = false;
  try {
    const r = await execa('git', ['-C', path, 'commit', '-m', 'Initial commit'], {
      reject: false,
      timeout: TIMEOUT,
      encoding: 'utf8',
    });
    committed = r.exitCode === 0;
  } catch {
    committed = false;
  }
  // 空目录：commit 会因 "nothing to commit" 失败，分支不会诞生。
  // 此时用一个允许空提交的方式强制建基点。
  if (!committed) {
    await execa('git', ['-C', path, 'commit', '--allow-empty', '-m', 'Initial commit'], {
      reject: false,
      timeout: TIMEOUT,
      encoding: 'utf8',
    });
  }
  return { initialized: true };
}

/** 仓库信息 */
export async function initRepo(
  path: string,
): Promise<{ isRepo: boolean; defaultBranch?: string }> {
  if (!(await isGitRepo(path))) return { isRepo: false };
  const branch = await getDefaultBranch(path).catch(() => undefined);
  return { isRepo: true, defaultBranch: branch };
}

/** 获取默认分支名（main 或 master，否则取当前分支） */
export async function getDefaultBranch(cwd: string): Promise<string> {
  const branches = await git(cwd, ['branch', '--list', '--format=%(refname:short)']);
  const list = out(branches)
    .split('\n')
    .map((s: string) => s.trim())
    .filter(Boolean);
  if (list.includes('main')) return 'main';
  if (list.includes('master')) return 'master';
  if (list.length > 0) return list[0];
  throw new Error('No branches found');
}

/** 解析 git status --porcelain=v1 输出为 FileStatus[] */
export function parsePorcelain(output: string): FileStatus[] {
  const lines = output.split('\n').filter((l) => l.length > 0);
  return lines.map((line) => ({
    x: line[0] ?? ' ',
    y: line[1] ?? ' ',
    path: line.slice(3),
  }));
}

/** git status --porcelain */
export async function getStatus(cwd: string): Promise<FileStatus[]> {
  const r = await git(cwd, ['status', '--porcelain=v1', '-z']);
  // -z 用 NUL 分隔；每个条目前两个字符是 XY，空格，然后路径
  const parts = out(r).split('\0').filter((p: string) => p.length > 0);
  return parts.map((part) => ({
    x: part[0] ?? ' ',
    y: part[1] ?? ' ',
    path: part.slice(3),
  }));
}

/** 列出所有 worktree */
export async function listWorktrees(cwd: string): Promise<Worktree[]> {
  const r = await git(cwd, ['worktree', 'list', '--porcelain']);
  const blocks = out(r).split('\n\n').map((b: string) => b.trim()).filter(Boolean);

  const trees: Worktree[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    let path = '';
    let head = '';
    let branch = '';
    for (const line of lines) {
      if (line.startsWith('worktree ')) path = line.slice('worktree '.length);
      else if (line.startsWith('HEAD ')) head = line.slice('HEAD '.length);
      else if (line.startsWith('branch '))
        branch = line.slice('branch '.length).replace('refs/heads/', '');
    }
    if (!path) continue;
    const exists = await stat(path)
      .then(() => true)
      .catch(() => false);
    // 主 worktree 的 .git 是真实目录（共享仓库），链接 worktree 的 .git 是文件。
    const dotGit = await stat(`${path}/.git`).catch(() => null);
    const isMain = !!dotGit?.isDirectory();
    trees.push({
      path,
      branch: branch || '(detached)',
      head: head.slice(0, 7),
      isMain,
      exists,
    });
  }
  return trees;
}

/** 创建新 worktree + 新分支 */
export async function addWorktree(input: AddWorktreeInput): Promise<Worktree> {
  const { repoPath, branch, baseRef } = input;
  // realpath 保证返回的路径与 git worktree list 输出一致（macOS 上 /var -> /private/var）
  const realRepo = await realpath(repoPath);
  const defaultBranch = baseRef ?? (await getDefaultBranch(realRepo));
  const wtPath = joinSib(realRepo, branch);
  await git(realRepo, ['worktree', 'add', '-b', branch, wtPath, defaultBranch]);
  const head = out(await git(wtPath, ['rev-parse', 'HEAD'])).slice(0, 7);
  return { path: wtPath, branch, head, isMain: false, exists: true };
}

/** 删除 worktree */
export async function removeWorktree(input: {
  repoPath: string;
  path: string;
  force?: boolean;
}): Promise<void> {
  const args = ['worktree', 'remove'];
  if (input.force) args.push('--force');
  args.push(input.path);
  await git(input.repoPath, args);
}

/** 剪枝：清理已从文件系统删除的 worktree 引用（git worktree prune）。 */
export async function pruneWorktrees(repoPath: string): Promise<void> {
  await git(repoPath, ['worktree', 'prune', '-v']);
}

/**
 * 强制、鲁棒地移除一个 worktree（清场专用）。
 *
 * 为什么不直接用 `git worktree remove --force`？因为它在以下场景会挂起 30s 然后超时：
 *   - worktree 里有活跃进程占用（agent / watcher / 编辑器）
 *   - 目录被外部半删（git 注册表还在，但文件系统已残缺）
 *   - 文件权限/锁问题
 * 用户点「清除所有 agent」时，任何一个卡住都会让整个清场操作假死。
 *
 * 因此采用三段式，逐步加力：
 *   1. 先试 `git worktree remove --force`（短超时 8s，干净场景秒过）
 *   2. 失败/超时 → 直接 rm -rf 回收目录文件系统
 *   3. 再 `git worktree prune` 清掉注册表里的残留引用
 * 全程不抛错（个别失败由调用方统计），保证清场不会卡死。
 */
export async function forceRemoveWorktree(repoPath: string, path: string): Promise<boolean> {
  // 1. 先试标准 remove（短超时，避免脏目录挂起）
  const removed = await execa('git', ['-C', repoPath, 'worktree', 'remove', '--force', path], {
    cwd: repoPath,
    reject: false,
    timeout: 8_000,
    encoding: 'utf8',
  }).then((r) => r.exitCode === 0).catch(() => false);
  if (removed) return true;

  // 2. remove 失败/超时：强制回收文件系统
  try {
    await rm(path, { recursive: true, force: true });
  } catch {
    /* 尽力删，权限问题不阻断 */
  }

  // 3. 清理 git 注册表残留（目录已删，prune 会移除悬空引用）
  try {
    await pruneWorktrees(repoPath);
  } catch {
    /* ignore */
  }
  return true;
}

/** diff 统计：相对 base 的文件变更摘要（路径 + 增删行数） */
export type DiffStatEntry = {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
};

export type DiffStat = {
  files: DiffStatEntry[];
  totalAdditions: number;
  totalDeletions: number;
};

/** 解析 git diff --numstat 输出 */
export function parseNumstat(output: string): DiffStat {
  const files: DiffStatEntry[] = [];
  let totalAdditions = 0;
  let totalDeletions = 0;
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    // 格式: <add>\t<del>\t<path>  （二进制文件 add/del 为 "-"）
    const m = line.match(/^(-|\d+)\t(-|\d+)\t(.+)$/);
    if (!m) continue;
    const additions = m[1] === '-' ? 0 : parseInt(m[1], 10);
    const deletions = m[2] === '-' ? 0 : parseInt(m[2], 10);
    const path = m[3];
    let status: DiffStatEntry['status'] = 'modified';
    if (additions > 0 && deletions === 0) status = 'added';
    else if (deletions > 0 && additions === 0) status = 'deleted';
    files.push({ path, status, additions, deletions });
    totalAdditions += additions;
    totalDeletions += deletions;
  }
  return { files, totalAdditions, totalDeletions };
}

/** 获取 worktree 相对 base 的 diff 统计（含未追踪的新文件） */
export async function diffStat(worktreePath: string, baseRef?: string): Promise<DiffStat> {
  const args = ['diff', '--numstat'];
  if (baseRef) {
    args.push(baseRef);
  } else {
    args.push('HEAD');
  }
  const r = await git(worktreePath, args);
  const stat = parseNumstat(out(r));

  // 未追踪的新文件不在 diff HEAD 里，用 status 补上
  const trackedPaths = new Set(stat.files.map((f) => f.path));
  const status = await getStatus(worktreePath);
  for (const f of status) {
    const isUntracked = f.x === '?' && f.y === '?';
    if (isUntracked && !trackedPaths.has(f.path)) {
      stat.files.push({ path: f.path, status: 'added', additions: 0, deletions: 0 });
      stat.totalAdditions += 0;
    }
  }
  return stat;
}

/** 获取某文件（或整体）的 diff 文本 */
export async function diffText(worktreePath: string, opts?: { file?: string; baseRef?: string }): Promise<string> {
  const args = ['diff'];
  if (opts?.baseRef) {
    args.push(opts.baseRef);
  } else {
    args.push('HEAD');
  }
  if (opts?.file) args.push('--', opts.file);
  const r = await git(worktreePath, args);
  return out(r);
}

/** 当前分支相对 upstream 领先/落后的提交数 */
export type BranchAhead = { ahead: number; behind: number; upstream?: string };

export async function branchAhead(worktreePath: string): Promise<BranchAhead> {
  // 取 @{upstream} 的 ahead/behind
  const r = await execa(
    'git',
    ['-C', worktreePath, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD'],
    { reject: false, timeout: TIMEOUT, encoding: 'utf8' },
  );
  if (r.exitCode !== 0) {
    // 无 upstream
    return { ahead: 0, behind: 0 };
  }
  const parts = out(r).trim().split(/\s+/);
  const behind = parseInt(parts[0] ?? '0', 10) || 0;
  const ahead = parseInt(parts[1] ?? '0', 10) || 0;
  return { ahead, behind };
}

/** 合并分支到当前分支（或指定目标）。用于子 agent 完成后 lead 合并其产出。
 *  - `--no-ff` 保留 merge commit（清晰记录「这是合并的子分支」）
 *  - 冲突时 reject（不自动解决——交给 lead 决策：修或弃） */
export async function mergeBranch(
  repoPath: string,
  branch: string,
  opts?: { noFf?: boolean; message?: string },
): Promise<{ ok: boolean; conflict?: boolean; message: string }> {
  const args = ['-C', repoPath, 'merge'];
  if (opts?.noFf !== false) args.push('--no-ff');
  if (opts?.message) args.push('-m', opts.message);
  args.push(branch);
  const r = await execa('git', args, { reject: false, timeout: TIMEOUT, encoding: 'utf8' });
  const output = out(r);
  if (r.exitCode === 0) return { ok: true, message: output };
  // 冲突特征：CONFLICT / merge conflict / Automatic merge failed
  if (/conflict|automatic merge failed/i.test(output)) {
    // 合并冲突 → abort，保持工作区干净
    await execa('git', ['-C', repoPath, 'merge', '--abort'], { reject: false, timeout: TIMEOUT });
    return { ok: false, conflict: true, message: `合并冲突：${branch} → 已 abort，工作区保持干净` };
  }
  return { ok: false, message: output || `git merge ${branch} 失败 (exit ${r.exitCode})` };
}

/** 在 repoPath 的父目录下生成 worktree 路径：<repoParent>/<repoName>-<branch> */
function joinSib(repoPath: string, branch: string): string {
  const parent = dirname(repoPath);
  const name = basename(repoPath);
  const safe = branch.replace(/[^a-zA-Z0-9._-]/g, '-');
  return `${parent}/${name}-${safe}`;
}
