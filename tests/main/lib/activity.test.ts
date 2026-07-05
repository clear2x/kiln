import { describe, it, expect } from 'vitest';
import { stripAnsi, parseActivity, ActivityClassifier } from '../../../src/main/lib/activity';

describe('activity parser', () => {
  describe('stripAnsi', () => {
    it('removes ANSI escape sequences', () => {
      const s = '\u001b[32mhello\u001b[0m \u001b[1mworld\u001b[0m';
      expect(stripAnsi(s)).toBe('hello world');
    });
    it('removes cursor/erase controls', () => {
      const s = '\u001b[2K\u001b[1A\r\u001b[?25lclear';
      expect(stripAnsi(s)).toBe('clear');
    });
    it('handles empty string', () => {
      expect(stripAnsi('')).toBe('');
    });
  });

  describe('parseActivity', () => {
    it('detects file edits (Edit/Write/Update patterns)', () => {
      const out = parseActivity('Now editing src/foo.ts');
      expect(out[0]?.kind).toBe('edit');
      expect(out[0]?.target).toBe('src/foo.ts');
    });
    it('detects file creation', () => {
      const out = parseActivity('Created file: src/new.ts');
      expect(out[0]?.kind).toBe('create');
      expect(out[0]?.target).toBe('src/new.ts');
    });
    it('detects running a command', () => {
      const out = parseActivity('Running: npm test');
      expect(out[0]?.kind).toBe('command');
      expect(out[0]?.target).toBe('npm test');
    });
    it('detects bash/shell execution', () => {
      const out = parseActivity('Executing bash: git status');
      expect(out[0]?.kind).toBe('command');
      expect(out[0]?.target).toBe('git status');
    });
    it('detects searching', () => {
      const out = parseActivity('Searching for "useStore"');
      expect(out[0]?.kind).toBe('search');
    });
    it('detects thinking/planning', () => {
      const out = parseActivity('Let me think about the approach');
      expect(out[0]?.kind).toBe('thinking');
    });
    it('detects reading a file', () => {
      const out = parseActivity('Reading src/index.ts');
      expect(out[0]?.kind).toBe('read');
      expect(out[0]?.target).toBe('src/index.ts');
    });
    it('detects commit', () => {
      const out = parseActivity('Committed: feat: add login');
      expect(out[0]?.kind).toBe('commit');
    });
    it('returns empty for noise lines', () => {
      expect(parseActivity('')).toEqual([]);
      expect(parseActivity('   ')).toEqual([]);
      expect(parseActivity('\u001b[2K')).toEqual([]);
    });
    it('extracts multiple activities from a block', () => {
      const block = 'Reading a.ts\nNow editing b.ts\nRunning: npm build';
      const out = parseActivity(block);
      expect(out).toHaveLength(3);
      expect(out.map((a) => a.kind)).toEqual(['read', 'edit', 'command']);
    });
  });

  describe('ActivityClassifier (streaming)', () => {
    it('tracks the latest activity from a stream', () => {
      const c = new ActivityClassifier();
      c.feed('Reading a.ts');
      expect(c.current?.kind).toBe('read');
      c.feed('some noise\n');
      expect(c.current?.kind).toBe('read'); // unchanged
      c.feed('Now editing b.ts');
      expect(c.current?.kind).toBe('edit');
      expect(c.current?.target).toBe('b.ts');
    });
    it('resets', () => {
      const c = new ActivityClassifier();
      c.feed('Running: x');
      c.reset();
      expect(c.current).toBeNull();
    });
  });
});
