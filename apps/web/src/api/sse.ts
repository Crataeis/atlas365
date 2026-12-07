/** One dispatched Server-Sent Event. */
export interface SseMessage {
  event: string;
  data: string;
  id: string | null;
}

/**
 * Incremental parser for the `text/event-stream` format (WHATWG HTML §9.2).
 * Handles arbitrary chunk boundaries, multi-line `data:` fields, comments and
 * `\n`, `\r\n` and `\r` line endings (including a CRLF split across chunks).
 */
export class SseParser {
  private buffer = '';
  private eventType = '';
  private dataLines: string[] = [];
  private lastEventId: string | null = null;

  /** Feeds a decoded text chunk and returns the events completed by it. */
  push(chunk: string): SseMessage[] {
    this.buffer += chunk;
    const out: SseMessage[] = [];
    for (;;) {
      const lf = this.buffer.indexOf('\n');
      const cr = this.buffer.indexOf('\r');
      let end: number;
      if (lf === -1 && cr === -1) break;
      if (cr === -1 || (lf !== -1 && lf < cr)) {
        end = lf;
        this.consumeLine(this.buffer.slice(0, end), out);
        this.buffer = this.buffer.slice(end + 1);
        continue;
      }
      end = cr;
      // A trailing CR may be the first half of a CRLF pair: wait for the next chunk.
      if (end === this.buffer.length - 1) break;
      const width = this.buffer[end + 1] === '\n' ? 2 : 1;
      this.consumeLine(this.buffer.slice(0, end), out);
      this.buffer = this.buffer.slice(end + width);
    }
    return out;
  }

  /** Call when the stream ends; dispatches a final event that lacked a trailing blank line. */
  flush(): SseMessage[] {
    const out: SseMessage[] = [];
    if (this.buffer.length > 0) {
      const rest = this.buffer.endsWith('\r') ? this.buffer.slice(0, -1) : this.buffer;
      this.buffer = '';
      this.consumeLine(rest, out);
    }
    this.dispatch(out);
    return out;
  }

  private consumeLine(line: string, out: SseMessage[]): void {
    if (line === '') {
      this.dispatch(out);
      return;
    }
    if (line.startsWith(':')) return; // comment / keep-alive
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    switch (field) {
      case 'event':
        this.eventType = value;
        break;
      case 'data':
        this.dataLines.push(value);
        break;
      case 'id':
        if (!value.includes('\0')) this.lastEventId = value;
        break;
      default:
        break; // `retry` and unknown fields are ignored
    }
  }

  private dispatch(out: SseMessage[]): void {
    if (this.dataLines.length > 0) {
      out.push({
        event: this.eventType || 'message',
        data: this.dataLines.join('\n'),
        id: this.lastEventId,
      });
    }
    this.eventType = '';
    this.dataLines = [];
  }
}
