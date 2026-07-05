import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorktreeStore } from '../../../src/main/lib/store';

describe('WorktreeStore', () => {
  let dir: string;
  let store: WorktreeStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'store-'));
    store = new WorktreeStore(join(dir, 'store.json'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('starts with default state', async () => {
    const state = await store.read();
    expect(state.repos).toEqual([]);
    expect(state.settings.agent).toEqual({ command: 'claude', args: [] });
  });

  it('persists addRepo across instances', async () => {
    await store.addRepo('/some/repo', 'repo');
    const state2 = await new WorktreeStore(join(dir, 'store.json')).read();
    expect(state2.repos).toEqual([
      { path: '/some/repo', name: 'repo', addedAt: expect.any(Number) },
    ]);
  });

  it('removeRepo drops matching path', async () => {
    await store.addRepo('/a', 'a');
    await store.addRepo('/b', 'b');
    await store.removeRepo('/a');
    const state = await store.read();
    expect(state.repos.map((r) => r.path)).toEqual(['/b']);
  });

  it('setAgentConfig persists', async () => {
    await store.setAgentConfig({ command: 'codex', args: ['--foo'] });
    const state = await new WorktreeStore(join(dir, 'store.json')).read();
    expect(state.settings.agent).toEqual({ command: 'codex', args: ['--foo'] });
  });

  it('does not add duplicate repo path', async () => {
    await store.addRepo('/dup', 'dup');
    await store.addRepo('/dup', 'dup');
    const state = await store.read();
    expect(state.repos).toHaveLength(1);
  });

  it('recovers from corrupt file by resetting', async () => {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(join(dir, 'store.json'), '{ not valid json');
    const state = await store.read();
    expect(state.repos).toEqual([]);
  });

  it('backs up corrupt file before reset', async () => {
    const { writeFile, readdir } = await import('node:fs/promises');
    await writeFile(join(dir, 'store.json'), 'garbage');
    await store.read();
    const files = await readdir(dir);
    expect(files.some((f) => f.startsWith('store.json.bak'))).toBe(true);
  });

  it('setLabel persists custom worktree name', async () => {
    await store.setLabel('/wt/feat-a', 'My Feature');
    const state = await new WorktreeStore(join(dir, 'store.json')).read();
    expect(state.labels?.['/wt/feat-a']).toBe('My Feature');
  });

  it('removeLabel drops the entry', async () => {
    await store.setLabel('/wt/feat-a', 'A');
    await store.setLabel('/wt/feat-b', 'B');
    await store.removeLabel('/wt/feat-a');
    const state = await store.read();
    expect(state.labels?.['/wt/feat-a']).toBeUndefined();
    expect(state.labels?.['/wt/feat-b']).toBe('B');
  });

  it('removeLabel is a no-op when label absent', async () => {
    const before = await store.read();
    await store.removeLabel('/does/not/exist');
    const after = await store.read();
    expect(after.labels).toEqual(before.labels);
  });
});
