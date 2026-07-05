import { describe, it, expect } from 'vitest';
import { PtyManager } from '../../../src/main/lib/pty-manager';

describe('PtyManager history', () => {
  it('getHistory returns empty string for unknown session', () => {
    const mgr = new PtyManager(() => {}, () => {});
    expect(mgr.getHistory('nope')).toBe('');
  });

  it('appendHistory is private but observable via getHistory after start', () => {
    // 我们无法直接调用 appendHistory（私有），但可验证 getHistory 默认空。
    // 历史在真实 spawn 时写入，由 e2e 覆盖。这里只验证 API 形状。
    const mgr = new PtyManager(() => {}, () => {});
    expect(typeof mgr.getHistory).toBe('function');
    expect(mgr.list()).toEqual([]);
    expect(mgr.has('x')).toBe(false);
  });
});
