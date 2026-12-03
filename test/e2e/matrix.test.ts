import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { BodySpec, RouteSpec } from '../matrix/cells.js';
import { coveredRuns } from '../matrix/manifest.js';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import {
  INITIALIZED_NOTIFICATION,
  assertStdoutIsJsonRpc,
  initializeRequest,
  toolsCallRequest,
  type JsonRpcMessage,
} from '../helpers/json-rpc.js';
import { runRawSession } from '../helpers/spawn.js';

// D-02, D-03: every covered cell of the TEST-03 matrix runs through the shipped dist/index.js over
// stdio against the loopback fake, with a fresh made-up canary token per run. Nothing here may send
// a token anywhere else: the env comes from childEnv and runRawSession re-checks it.

// A planted marker, a sentinel or a PII-looking value in any output is a leak or an echo.
const LEAK_PATTERN = /sentinel|9876543210|31415926|3141592\.65/i;
// Control, format, private-use, surrogate and line or paragraph separator characters.
const FORBIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/u;

interface ToolResult {
  text: string;
  isError: boolean;
}

function resultOf(messages: readonly JsonRpcMessage[], id: number): ToolResult {
  const message = messages.find((m) => m.id === id);
  if (message === undefined) throw new Error(`no response with id ${String(id)}`);
  const result = message.result as
    { content?: { type: string; text?: string }[]; isError?: boolean } | undefined;
  if (result === undefined) throw new Error(`response ${String(id)} has no result`);
  return {
    text: (result.content ?? []).map((part) => part.text ?? '').join('\n'),
    isError: result.isError === true,
  };
}

function resolveBody(body: BodySpec, canary: string): string {
  switch (body.kind) {
    case 'fixture':
      return readFixture(body.name, body.dir);
    case 'text':
      return body.text;
    case 'built':
      return body.build({ canary });
  }
}

function pathOf(url: string): string {
  const query = url.indexOf('?');
  return query === -1 ? url : url.slice(0, query);
}

function declares(route: RouteSpec, path: string): boolean {
  return route.prefix === true ? path.startsWith(route.path) : path === route.path;
}

describe('matrix', () => {
  it('has covered runs to execute', () => {
    expect(coveredRuns().length).toBeGreaterThan(0);
  });

  for (const { tool, scenario, run } of coveredRuns()) {
    it(`${tool} / ${scenario} / ${run.name}`, async () => {
      const fake = await startFakeMonobank({ status: 404, body: '{}' });
      try {
        const canary = `canary-${randomUUID()}`;
        for (const route of run.routes) {
          const mode = {
            status: route.status,
            body: resolveBody(route.body, canary),
            ...(route.headers === undefined ? {} : { headers: { ...route.headers } }),
          };
          if (route.prefix === true) fake.setPrefixRoute(route.path, mode);
          else fake.setRoute(route.path, mode);
        }

        const { stdout, stderr } = await runRawSession({
          env: childEnv({ token: canary, baseUrl: fake.baseUrl }),
          messages: [
            initializeRequest(1),
            INITIALIZED_NOTIFICATION,
            toolsCallRequest(2, tool, { ...run.args }),
          ],
          waitForIds: [1, 2],
        });

        // Every stdout line is JSON-RPC.
        const messages = assertStdoutIsJsonRpc(stdout, 2);
        const result = resultOf(messages, 2);

        // The scenario outcome and its derived fragments.
        expect(result.isError, result.text).toBe(run.isError);
        for (const fragment of run.contains) expect(result.text).toContain(fragment);
        for (const fragment of run.absent ?? []) expect(result.text).not.toContain(fragment);

        // Uniform leak assertions on every channel.
        for (const [channel, value] of [
          ['stdout', stdout],
          ['stderr', stderr],
          ['result text', result.text],
        ] as const) {
          expect(value.includes(canary), `${channel} contains the canary`).toBe(false);
          expect(value.includes('MARKER'), `${channel} contains MARKER`).toBe(false);
          expect(LEAK_PATTERN.test(value), `${channel} matches the leak pattern`).toBe(false);
        }
        for (const line of result.text.split('\n')) {
          expect(
            FORBIDDEN_CHARACTERS.test(line),
            `a result line contains a control, format or separator character: ${JSON.stringify(line)}`,
          ).toBe(false);
        }

        // The fake saw requests, and none fell through to the default 404.
        expect(fake.seen.length).toBeGreaterThan(0);
        for (const request of fake.seen) {
          const path = pathOf(request.url);
          expect(
            run.routes.some((route) => declares(route, path)),
            `request to an undeclared path ${path}`,
          ).toBe(true);
        }
      } finally {
        await fake.close();
      }
    });
  }
});
