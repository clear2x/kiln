import { describe, it, expect } from 'vitest';
import { selectPurgeablePaths } from '../../src/renderer/src/lib/purge';

describe('selectPurgeablePaths (purgeAllAgents 的路径选择逻辑)', () => {
  const mk = (path: string, isMain = false, exists = true) => ({ path, isMain, exists });

  it('保留 main worktree（不可删除）', () => {
    const paths = selectPurgeablePaths([
      mk('/repo', true),
      mk('/repo-wt', false),
    ]);
    expect(paths).toEqual(['/repo-wt']);
  });

  it('清除所有非 main worktree（含顶级 + 子 agent）', () => {
    const paths = selectPurgeablePaths([
      mk('/repo', true),        // main
      mk('/repo-child1', false), // 子 agent
      mk('/repo-child2', false), // 子 agent
      mk('/repo-top', false),    // 顶级独立 agent
    ]);
    expect(paths.sort()).toEqual(['/repo-child1', '/repo-child2', '/repo-top']);
    expect(paths).not.toContain('/repo');
  });

  it('跳过文件系统上不存在的 worktree（已删除的残留）', () => {
    const paths = selectPurgeablePaths([
      mk('/repo', true),
      mk('/repo-gone', false, false), // exists=false
      mk('/repo-live', false, true),
    ]);
    expect(paths).toEqual(['/repo-live']);
  });

  it('只有 main 时返回空数组（无可删项）', () => {
    expect(selectPurgeablePaths([mk('/repo', true)])).toEqual([]);
  });

  it('深层 worktree 排在前面（路径长度降序，先删深避免父路径干扰）', () => {
    const paths = selectPurgeablePaths([
      mk('/repo', true),
      mk('/repo-a', false),
      mk('/repo-a-deep', false),
      mk('/repo-a-deep-deeper', false),
    ]);
    expect(paths).toEqual([
      '/repo-a-deep-deeper',
      '/repo-a-deep',
      '/repo-a',
    ]);
  });

  it('全部为空时返回空数组', () => {
    expect(selectPurgeablePaths([])).toEqual([]);
  });
});
