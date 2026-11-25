// Follows events.jsonl and passes each new, complete event line to the host. The Bridge_Script
// appends the lines. A directory watch is only a hint (it is unreliable on Windows), so a timer
// also polls the file every 650 ms.

import * as fs from 'node:fs';
import { dirname } from 'node:path';
import { parseEventLine } from '../../shared/hookEvents';
import type { BridgeEvent } from '../../shared/hookEvents';

const POLL_MS = 650;
const LINE_BREAK = 0x0a;

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

export class EventWatcher {
  /** Bytes of the file that have been read. */
  private pos = 0;
  /** Bytes after the last line break: the start of a line that is not complete yet. */
  private rest: Buffer = Buffer.alloc(0);
  private timer: NodeJS.Timeout | undefined;
  private dirWatch: fs.FSWatcher | undefined;
  private busy = false;

  constructor(
    private readonly file: string,
    private readonly onEvent: (e: BridgeEvent) => void,
  ) {}

  /** Starts at the current end of the file, or at the start when the file does not exist yet. */
  start(): void {
    if (this.timer) return;

    try {
      this.pos = this.sizeOf() ?? 0;
    } catch {
      this.pos = 0;
    }
    this.rest = Buffer.alloc(0);

    this.watchDirectory();
    this.timer = setInterval(() => this.poll(), POLL_MS);
  }

  /** Stops the directory watch and the timer. Safe to call more than once. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.dirWatch) {
      this.dirWatch.close();
      this.dirWatch = undefined;
    }
  }

  private watchDirectory(): void {
    try {
      const watcher = fs.watch(dirname(this.file), () => this.poll());
      watcher.on('error', () => {
        watcher.close();
        if (this.dirWatch === watcher) this.dirWatch = undefined;
      });
      this.dirWatch = watcher;
    } catch {
      // The directory may not exist, or the platform may refuse the watch. The timer still polls.
    }
  }

  /** Runs one read at a time. Errors are caught here so that the timer keeps running. */
  private poll(): void {
    if (this.busy) return;
    this.busy = true;
    try {
      this.read();
    } catch {
      // A failed read is retried on the next poll.
    } finally {
      this.busy = false;
    }
  }

  private read(): void {
    const size = this.sizeOf();
    if (size === undefined) return;

    if (size < this.pos) {
      // The file was truncated, so it is read again from the start.
      this.pos = 0;
      this.rest = Buffer.alloc(0);
    }
    if (size === this.pos) return;

    const chunk = this.readBytes(this.pos, size);
    this.pos += chunk.length;

    const data = this.rest.length > 0 ? Buffer.concat([this.rest, chunk]) : chunk;
    const events: BridgeEvent[] = [];
    let start = 0;
    let lineEnd = data.indexOf(LINE_BREAK, start);
    while (lineEnd !== -1) {
      const event = parseEventLine(data.subarray(start, lineEnd).toString('utf8'));
      if (event) events.push(event);
      start = lineEnd + 1;
      lineEnd = data.indexOf(LINE_BREAK, start);
    }
    this.rest = Buffer.from(data.subarray(start));

    for (const event of events) this.onEvent(event);
  }

  /** The size of the file, or undefined when it does not exist. */
  private sizeOf(): number | undefined {
    try {
      return fs.statSync(this.file).size;
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }

  /** Reads the bytes from `start` up to `end`. Returns fewer bytes if the file shrank meanwhile. */
  private readBytes(start: number, end: number): Buffer {
    const length = end - start;
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(this.file, 'r');
    try {
      let offset = 0;
      while (offset < length) {
        const count = fs.readSync(fd, buffer, offset, length - offset, start + offset);
        if (count === 0) break;
        offset += count;
      }
      return buffer.subarray(0, offset);
    } finally {
      fs.closeSync(fd);
    }
  }
}
