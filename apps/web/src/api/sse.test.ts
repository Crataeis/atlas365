import { describe, expect, it } from 'vitest';
import { SseParser } from './sse';

describe('SseParser', () => {
  it('parses a complete event', () => {
    const parser = new SseParser();
    expect(parser.push('event: delta\ndata: {"a":1}\n\n')).toEqual([
      { event: 'delta', data: '{"a":1}', id: null },
    ]);
  });

  it('handles arbitrary chunk boundaries', () => {
    const parser = new SseParser();
    const input = 'event: delta\ndata: {"text":"hel';
    const rest = 'lo"}\n\nevent: completed\ndata: {}\n\n';
    const out = [
      ...parser.push(input.slice(0, 3)),
      ...parser.push(input.slice(3)),
      ...parser.push(rest),
    ];
    expect(out).toEqual([
      { event: 'delta', data: '{"text":"hello"}', id: null },
      { event: 'completed', data: '{}', id: null },
    ]);
  });

  it('splits one character at a time', () => {
    const parser = new SseParser();
    const text = 'event: a\ndata: 1\n\nevent: b\ndata: 2\n\n';
    const out = [...text].flatMap((ch) => parser.push(ch));
    expect(out.map((e) => [e.event, e.data])).toEqual([
      ['a', '1'],
      ['b', '2'],
    ]);
  });

  it('joins multi-line data with newlines', () => {
    const parser = new SseParser();
    expect(parser.push('data: line one\ndata: line two\ndata:\n\n')).toEqual([
      { event: 'message', data: 'line one\nline two\n', id: null },
    ]);
  });

  it('supports CRLF line endings, including a CRLF split across chunks', () => {
    const parser = new SseParser();
    const out = [
      ...parser.push('event: delta\r\ndata: x\r'),
      ...parser.push('\n\r'),
      ...parser.push('\nevent: completed\r\ndata: y\r\n\r\n'),
    ];
    expect(out).toEqual([
      { event: 'delta', data: 'x', id: null },
      { event: 'completed', data: 'y', id: null },
    ]);
  });

  it('supports bare CR line endings', () => {
    const parser = new SseParser();
    const out = [...parser.push('event: a\rdata: 1\r\r'), ...parser.flush()];
    expect(out).toEqual([{ event: 'a', data: '1', id: null }]);
  });

  it('ignores comments, unknown fields and events without data', () => {
    const parser = new SseParser();
    expect(
      parser.push(': keep-alive\n\nretry: 1000\nfoo: bar\n\nevent: x\n\nid: 7\ndata: ok\n\n'),
    ).toEqual([{ event: 'message', data: 'ok', id: '7' }]);
  });

  it('only strips a single leading space from values', () => {
    const parser = new SseParser();
    expect(parser.push('data:  two spaces\ndata:none\n\n')[0]?.data).toBe(' two spaces\nnone');
  });

  it('flushes a final event without a trailing blank line', () => {
    const parser = new SseParser();
    expect(parser.push('event: completed\ndata: {}')).toEqual([]);
    expect(parser.flush()).toEqual([{ event: 'completed', data: '{}', id: null }]);
  });
});
