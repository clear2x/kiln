import { describe, it, expect } from 'vitest';
import { BUILTIN_ACTIONS } from '../../../src/main/lib/toolkit';
import { parseNumstat } from '../../../src/main/lib/git';

describe('toolkit lib', () => {
  describe('BUILTIN_ACTIONS', () => {
    it('includes common dev actions', () => {
      const ids = BUILTIN_ACTIONS.map((a) => a.id);
      expect(ids).toContain('status');
      expect(ids).toContain('build');
      expect(ids).toContain('test');
      expect(ids).toContain('lint');
    });
    it('each action has command + args', () => {
      for (const a of BUILTIN_ACTIONS) {
        expect(a.command.length).toBeGreaterThan(0);
        expect(Array.isArray(a.args)).toBe(true);
        expect(a.label.length).toBeGreaterThan(0);
      }
    });
  });

  // parseNumstat re-export sanity (确保 git 库仍可导入)
  it('parseNumstat accessible', () => {
    expect(parseNumstat('1\t0\ta.txt').files).toHaveLength(1);
  });
});
