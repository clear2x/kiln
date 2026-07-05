import { describe, it, expect } from 'vitest';
import { parseTokenUsage } from '../../src/renderer/src/lib/session-state';

describe('parseTokenUsage', () => {
  it('parses Claude-style "Token usage: N input, M output"', () => {
    expect(parseTokenUsage('Token usage: 1234 input, 567 output')).toEqual({ input: 1234, output: 567 });
  });

  it('parses "input: N tokens, output: M tokens"', () => {
    expect(parseTokenUsage('input: 100 tokens, output: 50 tokens')).toEqual({ input: 100, output: 50 });
  });

  it('parses tokens {in: N, out: M}', () => {
    expect(parseTokenUsage('tokens: {in: 800, out: 200}')).toEqual({ input: 800, output: 200 });
  });

  it('parses JSON usage block', () => {
    expect(parseTokenUsage('{"usage":{"input_tokens":5000,"output_tokens":1500}}')).toEqual({
      input: 5000,
      output: 1500,
    });
  });

  it('parses "N in / M out" form', () => {
    expect(parseTokenUsage('used 3000 in / 900 out')).toEqual({ input: 3000, output: 900 });
  });

  it('takes the largest when multiple matches', () => {
    const r = parseTokenUsage('Token usage: 100 input, 50 output\nToken usage: 2000 input, 800 output');
    expect(r).toEqual({ input: 2000, output: 800 });
  });

  it('returns null when no token-usage line', () => {
    expect(parseTokenUsage('just some regular agent output, no numbers here')).toBeNull();
  });

  it('ignores plain numbers that are not token usage', () => {
    expect(parseTokenUsage('ran 5 tests in 3.2s, exit 0')).toBeNull();
  });
});
