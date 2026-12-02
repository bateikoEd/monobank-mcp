import { randomUUID } from 'node:crypto';
import * as z from 'zod/v4';
import { describe, expect, it, vi } from 'vitest';
import {
  CONFIG_ERROR_TEXT,
  ConfigError,
  INTERNAL_ERROR_TEXT,
  NotImplementedError,
} from '../../src/errors.js';
import { defineTool, toToolHandler } from '../../src/tools/define-tool.js';
import { unusedStatementSource } from '../helpers/statement-factory.js';

const CANARY = `canary-${randomUUID()}`;
const inputSchema = z.object({});

function handlerFor(run: () => string | Promise<string>) {
  const logError = vi.fn<(message: string) => void>();
  const def = defineTool({
    name: 'probe_tool',
    title: 'Probe',
    description: 'Test-only tool.',
    inputSchema,
    run,
  });
  // These tests never call rates; the stub fails loudly if one ever does.
  const rates = {
    getRates: () => Promise.reject(new Error('rates must not be called in define-tool tests')),
  };
  const clientInfo = {
    getClientInfo: () =>
      Promise.reject(new Error('clientInfo must not be called in define-tool tests')),
  };
  return {
    handler: toToolHandler(def, {
      token: CANARY,
      logError,
      rates,
      clientInfo,
      statements: unusedStatementSource(),
      now: () => Date.now(),
    }),
    logError,
  };
}

describe('defineTool catch-all (D-07, Pitfall 6)', () => {
  it('maps a canary-carrying Error to static text and keeps the canary out of the log', async () => {
    const { handler, logError } = handlerFor(() => {
      throw new Error(`upstream said ${CANARY}`);
    });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: INTERNAL_ERROR_TEXT }]);
    expect(JSON.stringify(result)).not.toContain(CANARY);
    expect(logError).toHaveBeenCalledTimes(1);
    const logged = logError.mock.calls[0]?.[0] ?? '';
    expect(logged).toContain('probe_tool');
    expect(logged).not.toContain(CANARY);
  });

  it('maps a ConfigError to CONFIG_ERROR_TEXT', async () => {
    const { handler } = handlerFor(() => {
      throw new ConfigError();
    });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: CONFIG_ERROR_TEXT }]);
  });

  it('maps a NotImplementedError to text naming the tool', async () => {
    const { handler } = handlerFor(() => {
      throw new NotImplementedError('x');
    });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('x is not implemented yet');
  });

  it('maps a thrown non-Error value carrying the canary to INTERNAL_ERROR_TEXT', async () => {
    const { handler, logError } = handlerFor(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the point of the test
      throw { token: CANARY };
    });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: INTERNAL_ERROR_TEXT }]);
    expect(JSON.stringify(result)).not.toContain(CANARY);
    expect(logError).toHaveBeenCalledTimes(1);
    const logged = logError.mock.calls[0]?.[0] ?? '';
    expect(logged).toContain('non-error value');
    expect(logged).not.toContain(CANARY);
  });

  it('returns the text of a successful run with no isError', async () => {
    const { handler, logError } = handlerFor(() => 'ok');
    const result = await handler({});
    expect(result.content).toEqual([{ type: 'text', text: 'ok' }]);
    expect(result.isError).toBeUndefined();
    expect(logError).not.toHaveBeenCalled();
  });
});
