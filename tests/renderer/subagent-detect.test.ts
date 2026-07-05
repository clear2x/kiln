import { describe, it, expect } from 'vitest';
import { detectSubagentSpawn } from '../../src/renderer/src/lib/subagent-detect';

describe('detectSubagentSpawn', () => {
  it('detects "Spawning sub-agent for X"', () => {
    const r = detectSubagentSpawn('Spawning sub-agent for feat/auth');
    expect(r).not.toBeNull();
    expect(r!.childId).toBe('feat/auth');
  });

  it('detects Task() form', () => {
    const r = detectSubagentSpawn('Task("refactor-login") started');
    expect(r).not.toBeNull();
    expect(r!.childId).toBe('refactor-login');
  });

  it('detects delegating to sub-agent', () => {
    const r = detectSubagentSpawn('delegating to sub-agent helper-3');
    expect(r).not.toBeNull();
    expect(r!.childId).toBe('helper-3');
  });

  it('detects fork: branch', () => {
    const r = detectSubagentSpawn('fork: feat/search-ui');
    expect(r).not.toBeNull();
    expect(r!.childId).toBe('feat/search-ui');
  });

  it('detects new worktree: path', () => {
    const r = detectSubagentSpawn('new worktree: /tmp/repo-wt-x');
    expect(r).not.toBeNull();
    expect(r!.childId).toContain('repo-wt-x');
  });

  it('returns null for unrelated output', () => {
    expect(detectSubagentSpawn('reading file src/index.ts')).toBeNull();
    expect(detectSubagentSpawn('running tests...')).toBeNull();
  });
});
