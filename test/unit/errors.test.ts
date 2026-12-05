import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUTH_ERROR_TEXT,
  AuthError,
  CONFIG_ERROR_TEXT,
  ConfigError,
  EnvValidationError,
  INTERNAL_ERROR_TEXT,
  IpBlockedError,
  MALFORMED_RESPONSE_TEXT,
  MalformedResponseError,
  RateLimitedError,
  STATEMENT_REJECTED_TEXT,
  StatementInputError,
  StatementRejectedError,
  type StatementInputKind,
  UpstreamError,
  toToolError,
} from '../../src/errors.js';
import { DOCUMENTED_LIMITS, STATEMENT_FLOOR, STATEMENT_INPUT } from '../../src/limits.js';
import { MonobankClient } from '../../src/monobank/client.js';
import { toToolHandler } from '../../src/tools/define-tool.js';
import { getCurrencyRates } from '../../src/tools/get-currency-rates.js';
import { createFetchStub, textResponse, type StubReply } from '../helpers/fetch-stub.js';

describe('static error text contract (D-06, D-07)', () => {
  it('CONFIG_ERROR_TEXT tells the user how to set the token and not to paste it in chat', () => {
    for (const fragment of [
      'MONOBANK_TOKEN',
      'claude_desktop_config.json',
      '"env"',
      'claude mcp add',
      "-e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}'",
      'Never ask the user to paste the token into the chat',
    ]) {
      expect(CONFIG_ERROR_TEXT).toContain(fragment);
    }
  });

  it('CONFIG_ERROR_TEXT never suggests typing a literal token', () => {
    expect(CONFIG_ERROR_TEXT).not.toMatch(/<your token>/i);
    expect(CONFIG_ERROR_TEXT).not.toMatch(/MONOBANK_TOKEN=[^'$\s]/);
  });

  it('maps ConfigError to CONFIG_ERROR_TEXT', () => {
    expect(toToolError(new ConfigError())).toBe(CONFIG_ERROR_TEXT);
  });

  it('maps any other error to INTERNAL_ERROR_TEXT without echoing its message', () => {
    const canary = `canary-${randomUUID()}`;
    const text = toToolError(new Error(`boom ${canary}`));
    expect(text).toBe(INTERNAL_ERROR_TEXT);
    expect(text).not.toContain(canary);
  });

  it('EnvValidationError names the variable', () => {
    expect(new EnvValidationError(['MONOBANK_API_BASE_URL']).message).toContain(
      'MONOBANK_API_BASE_URL',
    );
  });
});

describe('upstream error texts', () => {
  it('maps every upstream class to a fixed text', () => {
    expect(toToolError(new MalformedResponseError())).toBe(MALFORMED_RESPONSE_TEXT);
    expect(toToolError(new UpstreamError('network'))).toContain('could not be reached');
    expect(toToolError(new UpstreamError('server', 503))).toContain('HTTP 503');
    expect(toToolError(new UpstreamError('status', 404))).toContain('HTTP 404');
    expect(toToolError(new RateLimitedError(42))).toContain('HTTP 429');
    expect(toToolError(new IpBlockedError(86_400))).toContain('HTTP 403');
  });

  it('RateLimitedError states the seconds to wait', () => {
    expect(toToolError(new RateLimitedError(42))).toContain('retryAfterSeconds: 42');
  });

  it('IpBlockedError states the local cooldown and makes no claim about the block duration', () => {
    const text = toToolError(new IpBlockedError(86_400));
    expect(text).toContain('86400');
    expect(text).toContain('retryAfterSeconds: 86400');
    expect(text).not.toContain('day');
  });

  it('IpBlockedError says "usually" and that a restart clears the local pause', () => {
    const text = toToolError(new IpBlockedError(86_400));
    expect(text).toContain('HTTP 403');
    expect(text).toContain('usually');
    expect(text).toContain('clears this local pause');
    expect(text).toContain('MONOBANK_TOKEN was just changed');
  });

  it('maps AuthError to AUTH_ERROR_TEXT, which names the variable and never asks for the token', () => {
    expect(toToolError(new AuthError())).toBe(AUTH_ERROR_TEXT);
    for (const fragment of [
      'MONOBANK_TOKEN',
      'rejected',
      'restart',
      'never ask the user to paste',
    ]) {
      expect(AUTH_ERROR_TEXT.toLowerCase()).toContain(fragment.toLowerCase());
    }
  });

  it('never echoes an error message, whatever it was overwritten with', () => {
    const errors = [
      new AuthError(),
      new RateLimitedError(42),
      new IpBlockedError(86_400),
      new UpstreamError('server', 500),
      new MalformedResponseError(),
    ];
    for (const err of errors) {
      const canary = `canary-${randomUUID()}`;
      err.message = canary;
      expect(toToolError(err)).not.toContain(canary);
    }
  });
});

describe('through the tool handler', () => {
  function handlerFor(reply: StubReply) {
    const stub = createFetchStub([reply]);
    const client = new MonobankClient({
      fetch: stub.fetch,
      now: () => 0,
      baseUrl: 'http://monobank.test',
      timeoutMs: 1000,
      userAgent: 'monobank-mcp/test',
      logger: { info: () => undefined, warn: () => undefined },
    });
    const handler = toToolHandler(getCurrencyRates, {
      token: undefined,
      logError: () => undefined,
      rates: client,
      clientInfo: client,
      statements: client,
      now: () => Date.now(),
    });
    return { handler, stub };
  }

  it('reports a 429 with Retry-After 42 and never the body', async () => {
    const { handler, stub } = handlerFor(
      textResponse('HOSTILE-BODY-MARKER', 429, { 'retry-after': '42' }),
    );
    const result = await handler({});
    expect(result.isError).toBe(true);
    const text = result.content[0]?.text ?? '';
    expect(text).toContain('HTTP 429');
    expect(text).toContain('retryAfterSeconds: 42');
    expect(text).not.toContain('HOSTILE-BODY-MARKER');
    expect(stub.calls).toHaveLength(1);
  });

  it('falls back to 300 seconds when there is no Retry-After header', async () => {
    const { handler } = handlerFor(textResponse('HOSTILE-BODY-MARKER', 429));
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('retryAfterSeconds: 300');
  });

  it('reports a 403 HTML page as an IP block without any of the page', async () => {
    const { handler } = handlerFor(
      textResponse('<html><head><title>403 Forbidden</title></head></html>', 403),
    );
    const result = await handler({});
    expect(result.isError).toBe(true);
    const text = result.content[0]?.text ?? '';
    expect(text).toContain('HTTP 403');
    expect(text).toContain('retryAfterSeconds: 86400');
    expect(text).not.toContain('<title>');
    expect(text).not.toContain('Forbidden');
  });
});

describe('statement limits', () => {
  it('keeps the statement figures once, in src/limits.ts', () => {
    expect(DOCUMENTED_LIMITS.statement).toEqual({
      requests: 1,
      perSeconds: 60,
      maxRangeSeconds: 2_682_000,
      maxItems: 500,
    });
    expect(STATEMENT_FLOOR).toEqual({ epochSeconds: 1_483_221_600, kyivDate: '2017-01-01' });
    expect(STATEMENT_INPUT).toEqual({ defaultLimit: 100, maxLimit: 500, maxOffset: 1000 });
  });

  it('has a header that claims no live check and names its sources', () => {
    const source = readFileSync(new URL('../../src/limits.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('Verified against the live API');
    expect(source).toContain('v250818');
    expect(source).toContain('v261113');
  });
});

describe('statement input texts', () => {
  it('range-too-long gives the exact span, the maximum and how to split', () => {
    const text = toToolError(
      new StatementInputError('range-too-long', {
        requestedSeconds: 2_682_001,
        todayKyiv: '2026-12-02',
      }),
    );
    for (const fragment of [
      '2682001 seconds',
      '31 days, 1 hour and 1 second',
      '2682000 seconds (31 days and 1 hour)',
      'at most 31 days',
      '60 seconds',
      'never',
      'Today in Kyiv is 2026-12-02',
    ]) {
      expect(text).toContain(fragment);
    }
    expect(text.endsWith('Nothing was sent to Monobank.')).toBe(true);
    expect(text).not.toContain('HTTP');
  });

  it('spells the span in days and hours when minutes and seconds are zero', () => {
    const text = toToolError(
      new StatementInputError('range-too-long', { requestedSeconds: 3_337_200 }),
    );
    expect(text).toContain('38 days and 15 hours');
    expect(text).not.toContain('Today in Kyiv');
  });

  it('range-too-long without a span still reads as a complete text', () => {
    const text = toToolError(new StatementInputError('range-too-long'));
    expect(text).toContain('too long');
    expect(text).toContain('2682000 seconds (31 days and 1 hour)');
  });
});

const ALL_KINDS: readonly StatementInputKind[] = [
  'bad-from',
  'bad-to',
  'from-in-future',
  'from-not-before-to',
  'before-floor',
  'range-too-long',
  'account-default',
  'account-format',
  'account-unknown',
  'bad-limit',
  'bad-offset',
];

describe('statement input texts, every kind', () => {
  const text = (kind: StatementInputKind): string =>
    toToolError(
      new StatementInputError(kind, { todayKyiv: '2026-12-02', requestedSeconds: 2_682_001 }),
    );

  it('every kind ends with the nothing-was-sent sentence, stays short and names no HTTP status', () => {
    for (const kind of ALL_KINDS) {
      const value = text(kind);
      expect(value.endsWith('Nothing was sent to Monobank.'), kind).toBe(true);
      expect(value.length, kind).toBeLessThan(1000);
      expect(value, kind).not.toContain('HTTP');
    }
  });

  it('names the fix for each kind', () => {
    const expected: Record<StatementInputKind, readonly string[]> = {
      'bad-from': [
        'from',
        'YYYY-MM-DD',
        'Z',
        'Unix seconds',
        'start of that day',
        'Today in Kyiv is 2026-12-02',
      ],
      'bad-to': ['to', 'end of that day', 'Omit', 'Today in Kyiv is 2026-12-02'],
      'from-in-future': ['future', 'Today in Kyiv is 2026-12-02'],
      'from-not-before-to': ['earlier than', 'Today in Kyiv is 2026-12-02'],
      'before-floor': ['2017-01-01', 'Today in Kyiv is 2026-12-02'],
      'range-too-long': ['2682001 seconds', 'Today in Kyiv is 2026-12-02'],
      'account-default': ['"0"', 'get_client_info', 'part of'],
      'account-format': ['get_client_info', '64'],
      'account-unknown': ['get_client_info'],
      'bad-limit': ['limit must be a whole number from 1 to 500', 'default is 100'],
      'bad-offset': ['offset must be a whole number from 0 to 1000', 'nextOffset'],
    };
    for (const kind of ALL_KINDS) {
      for (const fragment of expected[kind]) expect(text(kind), kind).toContain(fragment);
    }
  });

  it('keeps the date out of the account, limit and offset kinds and numbers out of account-unknown', () => {
    for (const kind of [
      'account-default',
      'account-format',
      'account-unknown',
      'bad-limit',
      'bad-offset',
    ] as const) {
      expect(text(kind), kind).not.toContain('Today in Kyiv');
    }
    expect(text('account-unknown')).not.toMatch(/\d/u);
  });

  it('builds the bad-limit and bad-offset numbers from STATEMENT_INPUT', () => {
    expect(text('bad-limit')).toContain(
      `limit must be a whole number from 1 to ${String(STATEMENT_INPUT.maxLimit)}`,
    );
    expect(text('bad-limit')).toContain(`default is ${String(STATEMENT_INPUT.defaultLimit)}`);
    expect(text('bad-offset')).toContain(
      `offset must be a whole number from 0 to ${String(STATEMENT_INPUT.maxOffset)}`,
    );
  });

  it('names the floor from STATEMENT_FLOOR', () => {
    expect(text('before-floor')).toContain(STATEMENT_FLOOR.kyivDate);
  });

  it('prints no date when none was given and drops invalid details', () => {
    expect(toToolError(new StatementInputError('bad-from'))).not.toContain('Today in Kyiv');
    const canary = 'canary-xyz';
    const bad = toToolError(new StatementInputError('bad-from', { todayKyiv: canary }));
    expect(bad).not.toContain(canary);
    expect(bad).not.toContain('Today in Kyiv');
    for (const seconds of [1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const err = new StatementInputError('range-too-long', { requestedSeconds: seconds });
      expect(err.requestedSeconds).toBeUndefined();
      expect(toToolError(err)).not.toContain(String(seconds));
    }
  });

  it('never reads the error message', () => {
    for (const kind of ALL_KINDS) {
      const err = new StatementInputError(kind);
      const canary = `canary-${randomUUID()}`;
      err.message = canary;
      expect(toToolError(err)).not.toContain(canary);
    }
  });
});

describe('statement rejected', () => {
  it('maps StatementRejectedError to its own text, never the generic try-again-later one', () => {
    const text = toToolError(new StatementRejectedError());
    expect(text).toBe(STATEMENT_REJECTED_TEXT);
    for (const fragment of [
      'HTTP 400',
      'Do not repeat the same call',
      'get_client_info',
      '1 request per 60 seconds',
    ]) {
      expect(STATEMENT_REJECTED_TEXT).toContain(fragment);
    }
    expect(STATEMENT_REJECTED_TEXT).not.toContain('Try again later');
  });

  it('is not an UpstreamError, so the stale fallback can never serve it', () => {
    expect(new StatementRejectedError()).not.toBeInstanceOf(UpstreamError);
  });

  it('never echoes its message', () => {
    const err = new StatementRejectedError();
    const canary = `canary-${randomUUID()}`;
    err.message = canary;
    expect(toToolError(err)).not.toContain(canary);
  });

  it('leaves a plain HTTP 400 UpstreamError on the generic unexpected-response text', () => {
    const text = toToolError(new UpstreamError('status', 400));
    expect(text).toContain('unexpected response (HTTP 400)');
  });
});

describe('local rate limit text names statements', () => {
  it('says it covers client info and statements and keeps the contract fragments', () => {
    const text = toToolError(new RateLimitedError(59, 'local'));
    for (const fragment of [
      'nothing was sent',
      '1 request per 60 seconds',
      'for client info and for statements',
      'retryAfterSeconds: 59',
      'never in a loop',
    ]) {
      expect(text).toContain(fragment);
    }
    expect(text).not.toContain('HTTP 429');
  });

  it('leaves the upstream 429 text unchanged', () => {
    const text = toToolError(new RateLimitedError(42));
    expect(text).toContain('HTTP 429');
    expect(text).toContain('retryAfterSeconds: 42');
  });
});
