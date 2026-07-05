import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execa } from 'execa';
import {
  isGitRepo,
  initRepo,
  ensureGitRepo,
  listWorktrees,
  addWorktree,
  removeWorktree,
  getStatus,
  getDefaultBranch,
  parsePorcelain,
  diffStat,
  diffText,
  parseNumstat,
  branchAhead,
} from '../../../src/main/lib/git';

async function makeRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'kiln-test-'));
  await execa('git', ['init', '-b', 'main', dir]);
  await execa('git', ['-C', dir, 'config', 'user.email', 't@t.t']);
  await execa('git', ['-C', dir, 'config', 'user.name', 'Test']);
  await writeFile(join(dir, 'README.md'), '# hi\n');
  await execa('git', ['-C', dir, 'add', '.']);
  await execa('git', ['-C', dir, 'commit', '-m', 'init']);
  return dir;
}

describe('git lib', () => {
  let repo: string;
  beforeEach(async () => {
    repo = await makeRepo();
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  describe('isGitRepo', () => {
    it('returns true for a git repo', async () => {
      expect(await isGitRepo(repo)).toBe(true);
    });
    it('returns false for a plain dir', async () => {
      const plain = await mkdtemp(join(tmpdir(), 'plain-'));
      expect(await isGitRepo(plain)).toBe(false);
      await rm(plain, { recursive: true, force: true });
    });
  });

  describe('initRepo', () => {
    it('returns repo info with main branch', async () => {
      const info = await initRepo(repo);
      expect(info.isRepo).toBe(true);
      expect(info.defaultBranch).toBe('main');
    });
    it('returns isRepo=false for a plain dir', async () => {
      const plain = await mkdtemp(join(tmpdir(), 'plain-'));
      const info = await initRepo(plain);
      expect(info.isRepo).toBe(false);
      await rm(plain, { recursive: true, force: true });
    });
  });

  describe('ensureGitRepo', () => {
    it('initializes a plain directory into a git repo with a main branch', async () => {
      const plain = await mkdtemp(join(tmpdir(), 'plain-'));
      await writeFile(join(plain, 'hello.txt'), 'hi\n');
      // 初始：不是 git 仓库
      expect(await isGitRepo(plain)).toBe(false);
      const res = await ensureGitRepo(plain);
      expect(res.initialized).toBe(true);
      // 初始化后：是 git 仓库，默认分支 main，且现有文件已提交
      expect(await isGitRepo(plain)).toBe(true);
      expect(await getDefaultBranch(plain)).toBe('main');
      const status = await getStatus(plain);
      expect(status.some((f) => f.path === 'hello.txt')).toBe(false); // 已提交 → 干净
      await rm(plain, { recursive: true, force: true });
    });
    it('is a no-op for an existing git repo', async () => {
      // repo（来自 beforeEach）已是 git 仓库
      const res = await ensureGitRepo(repo);
      expect(res.initialized).toBe(false);
      expect(await isGitRepo(repo)).toBe(true);
    });
    it('makes a non-git dir usable for worktrees', async () => {
      const plain = await mkdtemp(join(tmpdir(), 'plain-'));
      await ensureGitRepo(plain);
      // 初始化后应能正常 add worktree（这是 addRepo 后的核心流程）
      await addWorktree({ repoPath: plain, branch: 'feat', baseRef: 'main' });
      const trees = await listWorktrees(plain);
      expect(trees.length).toBeGreaterThanOrEqual(2);
      await rm(plain, { recursive: true, force: true });
    });
  });

  describe('listWorktrees', () => {
    it('lists the main worktree', async () => {
      const trees = await listWorktrees(repo);
      expect(trees).toHaveLength(1);
      expect(trees[0].isMain).toBe(true);
      expect(trees[0].branch).toBe('main');
      expect(trees[0].exists).toBe(true);
    });
    it('includes added worktrees', async () => {
      await addWorktree({ repoPath: repo, branch: 'feat-a', baseRef: 'main' });
      const trees = await listWorktrees(repo);
      expect(trees.find((t) => t.branch === 'feat-a')).toBeTruthy();
    });
  });

  describe('addWorktree', () => {
    it('creates a new branch + worktree', async () => {
      const wt = await addWorktree({ repoPath: repo, branch: 'feat-b', baseRef: 'main' });
      expect(wt.branch).toBe('feat-b');
      expect(wt.isMain).toBe(false);
      expect(wt.exists).toBe(true);
      const { stat } = await import('node:fs/promises');
      const s = await stat(wt.path);
      expect(s.isDirectory()).toBe(true);
    });
    it('throws when branch already exists', async () => {
      await addWorktree({ repoPath: repo, branch: 'dup', baseRef: 'main' });
      await expect(
        addWorktree({ repoPath: repo, branch: 'dup', baseRef: 'main' }),
      ).rejects.toThrow();
    });
  });

  describe('removeWorktree', () => {
    it('removes a worktree', async () => {
      const wt = await addWorktree({ repoPath: repo, branch: 'feat-c', baseRef: 'main' });
      await removeWorktree({ repoPath: repo, path: wt.path });
      const trees = await listWorktrees(repo);
      expect(trees.find((t) => t.path === wt.path)).toBeUndefined();
    });
    it('marks missing worktree as exists=false instead of throwing when path gone', async () => {
      const wt = await addWorktree({ repoPath: repo, branch: 'feat-d', baseRef: 'main' });
      await rm(wt.path, { recursive: true, force: true });
      const trees = await listWorktrees(repo);
      const entry = trees.find((t) => t.path === wt.path);
      expect(entry?.exists).toBe(false);
    });
  });

  describe('getStatus', () => {
    it('returns changed files', async () => {
      await writeFile(join(repo, 'new.txt'), 'x');
      const status = await getStatus(repo);
      expect(status.find((f) => f.path === 'new.txt')).toBeTruthy();
    });
  });

  describe('getDefaultBranch', () => {
    it('returns main', async () => {
      expect(await getDefaultBranch(repo)).toBe('main');
    });
  });

  describe('parsePorcelain', () => {
    it('parses XY + path', () => {
      const out = parsePorcelain(' M src/foo.ts\nA  bar.txt\n?? baz.ts');
      expect(out).toEqual([
        { path: 'src/foo.ts', x: ' ', y: 'M' },
        { path: 'bar.txt', x: 'A', y: ' ' },
        { path: 'baz.ts', x: '?', y: '?' },
      ]);
    });
  });

  describe('parseNumstat', () => {
    it('parses additions/deletions/path', () => {
      const stat = parseNumstat('10\t2\tsrc/a.ts\n0\t5\told.txt\n3\t0\tnew.txt');
      expect(stat.files).toHaveLength(3);
      expect(stat.files[0]).toEqual({ path: 'src/a.ts', status: 'modified', additions: 10, deletions: 2 });
      expect(stat.files[1].status).toBe('deleted');
      expect(stat.files[2].status).toBe('added');
      expect(stat.totalAdditions).toBe(13);
      expect(stat.totalDeletions).toBe(7);
    });
    it('handles binary files (dash)', () => {
      const stat = parseNumstat('-\t-\timage.png');
      expect(stat.files[0]).toEqual({ path: 'image.png', status: 'modified', additions: 0, deletions: 0 });
    });
    it('returns empty for no output', () => {
      expect(parseNumstat('')).toEqual({ files: [], totalAdditions: 0, totalDeletions: 0 });
    });
  });

  describe('diffStat / diffText', () => {
    it('reports working-tree changes relative to HEAD', async () => {
      await writeFile(join(repo, 'README.md'), '# changed\n');
      await writeFile(join(repo, 'added.txt'), 'new\n');
      const stat = await diffStat(repo);
      expect(stat.files.some((f) => f.path === 'README.md')).toBe(true);
      expect(stat.files.some((f) => f.path === 'added.txt')).toBe(true);
      expect(stat.totalAdditions).toBeGreaterThan(0);
    });
    it('reports changes relative to a base ref', async () => {
      // 在 main 上做一个改动并提交，再回到 base（init 提交）做 diff
      await writeFile(join(repo, 'c.txt'), 'c');
      await execa('git', ['-C', repo, 'add', '.']);
      await execa('git', ['-C', repo, 'commit', '-qm', 'second']);
      const stat = await diffStat(repo, 'HEAD~1');
      expect(stat.files.some((f) => f.path === 'c.txt')).toBe(true);
    });
    it('returns diff text for a specific file', async () => {
      await writeFile(join(repo, 'README.md'), '# changed again\n');
      const txt = await diffText(repo, { file: 'README.md' });
      expect(txt).toContain('diff --git');
      expect(txt).toContain('README.md');
    });
  });

  describe('branchAhead', () => {
    it('returns zeros when no upstream', async () => {
      const r = await branchAhead(repo);
      expect(r.ahead).toBe(0);
      expect(r.behind).toBe(0);
    });
  });
});
