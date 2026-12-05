import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { installFatalHandlers, createShutdown } from '../../src/lifecycle.js';
import { createLogger } from '../../src/logger.js';

const CANARY = `canary-${randomUUID()}`;

function setup() {
  const lines: string[] = [];
  const logger = createLogger(CANARY, (line) => {
    lines.push(line);
  });
  const exit = vi.fn<(code: number) => void>();
  return { lines, logger, exit };
}

describe('installFatalHandlers', () => {
  it('logs one redacted line for an uncaughtException and exits 1', () => {
    const { lines, logger, exit } = setup();
    const proc = new EventEmitter();
    installFatalHandlers({ proc, logger, exit });
    proc.emit('uncaughtException', new Error(`boom ${CANARY}`));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('uncaughtException');
    expect(lines[0]).toContain('boom [REDACTED]');
    expect(lines[0]).not.toContain(CANARY);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('logs a fixed line for a non-error unhandledRejection and exits 1', () => {
    const { lines, logger, exit } = setup();
    const proc = new EventEmitter();
    installFatalHandlers({ proc, logger, exit });
    proc.emit('unhandledRejection', { secret: CANARY });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('unhandledRejection: non-error value');
    expect(lines[0]).not.toContain(CANARY);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('never logs a stack', () => {
    const { lines, logger, exit } = setup();
    const proc = new EventEmitter();
    installFatalHandlers({ proc, logger, exit });
    proc.emit('uncaughtException', new Error('with stack'));
    expect(lines[0]).not.toMatch(/\n\s+at /);
    expect(lines[0]?.match(/\n/g)).toHaveLength(1);
  });
});

describe('createShutdown', () => {
  it('closes once and exits 0 once, even when called twice', async () => {
    const { logger, exit } = setup();
    const close = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const shutdown = createShutdown({ close, logger, exit });
    shutdown();
    shutdown();
    expect(exit).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('writes one redacted error line when close rejects and still exits 0', async () => {
    const { lines, logger, exit } = setup();
    const close = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new Error(`close failed ${CANARY}`));
    createShutdown({ close, logger, exit })();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
    });
    expect(exit).toHaveBeenCalledWith(0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('shutdown close failed');
    expect(lines[0]).toContain('close failed [REDACTED]');
    expect(lines[0]).not.toContain(CANARY);
  });
});
