// D-09: fatal-error handlers and an idempotent shutdown. No SDK import (D-02): the
// process object, logger and exit function are injected so tests never kill vitest.
import type { Logger } from './logger.js';

export interface FatalEventSource {
  on(
    event: 'uncaughtException' | 'unhandledRejection',
    listener: (value: unknown) => void,
  ): unknown;
}

export interface FatalHandlerOptions {
  proc: FatalEventSource;
  logger: Logger;
  exit: (code: number) => void;
}

// Name and message only: never a stack or a raw object, which could carry the token.
// The injected logger redacts the result.
function describeError(value: unknown): string {
  return value instanceof Error ? `${value.name}: ${value.message}` : 'non-error value';
}

export function installFatalHandlers({ proc, logger, exit }: FatalHandlerOptions): void {
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    proc.on(event, (value) => {
      logger.error(`${event}: ${describeError(value)}`);
      exit(1);
    });
  }
}

export interface ShutdownOptions {
  close: () => Promise<void>;
  logger: Logger;
  exit: (code: number) => void;
}

export function createShutdown({ close, logger, exit }: ShutdownOptions): () => void {
  let closing = false;
  return () => {
    if (closing) return;
    closing = true;
    close()
      .catch((error: unknown) => {
        logger.error(`shutdown close failed: ${describeError(error)}`);
      })
      .finally(() => {
        exit(0);
      });
  };
}
