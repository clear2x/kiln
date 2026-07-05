import { describe, it, expect } from 'vitest';
import { buildPrBody, parsePrUrl, parsePrView, summarizeCommit } from '../../../src/main/lib/pr';

describe('pr lib', () => {
  describe('buildPrBody', () => {
    it('includes summary and changed files', () => {
      const body = buildPrBody({
        summary: 'feat: add login',
        files: [
          { path: 'src/login.ts', status: 'added', additions: 20, deletions: 0 },
          { path: 'src/app.ts', status: 'modified', additions: 3, deletions: 1 },
        ],
        commits: ['feat: add login', 'chore: lint'],
      });
      expect(body).toContain('feat: add login');
      expect(body).toContain('src/login.ts');
      expect(body).toContain('src/app.ts');
      expect(body).toContain('+20');
      expect(body).toContain('-1');
      expect(body).toContain('chore: lint');
    });
    it('handles empty files', () => {
      const body = buildPrBody({ summary: 'x', files: [], commits: [] });
      expect(body).toContain('x');
    });
  });

  describe('parsePrUrl', () => {
    it('extracts url from gh pr create output', () => {
      const out = 'Creating pull request for feat into main in owner/repo\n\nhttps://github.com/owner/repo/pull/42\n';
      expect(parsePrUrl(out)).toBe('https://github.com/owner/repo/pull/42');
    });
    it('returns null when no url', () => {
      expect(parsePrUrl('no url here')).toBeNull();
    });
  });

  describe('parsePrView', () => {
    it('parses gh pr view --json output', () => {
      const json = JSON.stringify({
        url: 'https://github.com/o/r/pull/7',
        number: 7,
        title: 'Add x',
        state: 'OPEN',
        isDraft: false,
      });
      const pr = parsePrView(json);
      expect(pr?.number).toBe(7);
      expect(pr?.title).toBe('Add x');
      expect(pr?.state).toBe('OPEN');
      expect(pr?.url).toBe('https://github.com/o/r/pull/7');
      expect(pr?.isDraft).toBe(false);
    });
    it('returns null on invalid json', () => {
      expect(parsePrView('not json')).toBeNull();
    });
  });

  describe('summarizeCommit', () => {
    it('derives a title from a conventional commit', () => {
      expect(summarizeCommit('feat: add login page')).toBe('feat: add login page');
    });
    it('truncates long titles', () => {
      const long = 'a'.repeat(100);
      const s = summarizeCommit(long);
      expect(s.length).toBeLessThanOrEqual(72);
    });
  });
});
