import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG_ERROR_TEXT, STATEMENT_REJECTED_TEXT } from '../../src/errors.js';
import { MonobankClient } from '../../src/monobank/client.js';
import type { StatementSource } from '../../src/monobank/statement-schema.js';
import { INSTRUCTIONS } from '../../src/server.js';
import { toToolHandler } from '../../src/tools/define-tool.js';
import { getStatement } from '../../src/tools/get-statement.js';
import {
  createFetchStub,
  jsonResponse,
  readFixture,
  textResponse,
  type FetchStub,
  type StubReply,
} from '../helpers/fetch-stub.js';
import { buildItems } from '../helpers/statement-factory.js';

// Fake timers drive the injected clock. T0 = 2026-12-02T12:00:00Z (14:00 in Kyiv, UTC+2).
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
// Made up, never a real token; nothing here sends it anywhere but a fetch stub.
const CANARY = `canary-${randomUUID()}`;
const UAH_ACCOUNT = 'acc-uah-black-0001';

function clientInfoReply(): Response {
  return jsonResponse(JSON.parse(readFixture('ok-multi-currency.json', 'client-info')) as unknown);
}

function statementReply(name = 'normal.json'): Response {
  return jsonResponse(JSON.parse(readFixture(name, 'statement')) as unknown);
}

interface Harness {
  client: MonobankClient;
  stub: FetchStub;
  handler: (args: unknown) => ReturnType<ReturnType<typeof toToolHandler>>;
  logError: ReturnType<typeof vi.fn<(message: string) => void>>;
  // Requests that reached /personal/statement/.
  statementCalls: () => FetchStub['calls'];
}

function setup(replies: StubReply[], token: string | undefined = CANARY): Harness {
  const stub = createFetchStub(replies);
  const client = new MonobankClient({
    fetch: stub.fetch,
    now: () => Date.now(),
    baseUrl: 'http://monobank.test',
    timeoutMs: 1000,
    userAgent: 'monobank-mcp/test',
    logger: { info: () => undefined, warn: () => undefined },
    token,
  });
  const logError = vi.fn<(message: string) => void>();
  const handler = toToolHandler(getStatement, {
    token,
    logError,
    rates: client,
    clientInfo: client,
    statements: client,
    now: () => Date.now(),
  });
  return {
    client,
    stub,
    handler,
    logError,
    statementCalls: () => stub.calls.filter((call) => call.url.includes('/personal/statement/')),
  };
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]?.text ?? '';
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('tracer', () => {
  it('renders a statement for a cached account id over a Kyiv date range', async () => {
    const { client, stub, handler } = setup([clientInfoReply(), statementReply()]);
    await client.getClientInfo();
    const result = await handler({ account: UAH_ACCOUNT, from: '2026-11-01', to: '2026-11-15' });
    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(
      text.startsWith(
        `Monobank statement for account ${UAH_ACCOUNT} (UAH). Range 2026-11-01T00:00:00+02:00 to 2026-11-15T23:59:59+02:00 (Europe/Kyiv).`,
      ),
    ).toBe(true);
    expect(text).toContain('Showing 4 of 4 fetched');
    expect(text.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(4);

    expect(stub.calls).toHaveLength(2);
    const call = stub.calls[1];
    expect(call?.url).toBe(
      `http://monobank.test/personal/statement/${UAH_ACCOUNT}/1793484000/1794779999`,
    );
    expect((call?.init?.headers as Record<string, string> | undefined)?.['X-Token']).toBe(CANARY);
  });
});

// A spy source for the pure-order cases: any call is recorded and nothing is ever fetched.
function spySource() {
  const getStatementSpy = vi.fn<StatementSource['getStatement']>(() =>
    Promise.reject(new Error('the statement source must not be reached')),
  );
  const cachedAccountIds = vi.fn<StatementSource['cachedAccountIds']>(() => undefined);
  const accountCurrency = vi.fn<StatementSource['accountCurrency']>(() => undefined);
  const source: StatementSource = {
    getStatement: getStatementSpy,
    cachedAccountIds,
    accountCurrency,
  };
  const handler = (token: string | undefined) =>
    toToolHandler(getStatement, {
      token,
      logError: () => undefined,
      rates: { getRates: () => Promise.reject(new Error('rates are not used')) },
      clientInfo: { getClientInfo: () => Promise.reject(new Error('client info is not used')) },
      statements: source,
      now: () => Date.now(),
    });
  return { handler, getStatementSpy, cachedAccountIds, accountCurrency };
}

const VALID = { account: UAH_ACCOUNT, from: '2026-11-01', to: '2026-11-15' };

describe('order of checks', () => {
  it('without a token returns the configuration error and never touches the source', async () => {
    const { handler, getStatementSpy, cachedAccountIds, accountCurrency } = spySource();
    const result = await handler(undefined)(VALID);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(CONFIG_ERROR_TEXT);
    expect(getStatementSpy).not.toHaveBeenCalled();
    expect(cachedAccountIds).not.toHaveBeenCalled();
    expect(accountCurrency).not.toHaveBeenCalled();
  });

  it.each(['0', '000'])(
    'rejects the default account %s before the range is looked at',
    async (id) => {
      const { handler, getStatementSpy, cachedAccountIds } = spySource();
      const result = await handler(CANARY)({ account: id, from: 'nonsense' });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("(Monobank's default account) is not accepted");
      expect(textOf(result)).not.toContain('from value was not understood');
      expect(getStatementSpy).not.toHaveBeenCalled();
      expect(cachedAccountIds).not.toHaveBeenCalled();
    },
  );

  it.each(['bad id!', 'a'.repeat(65)])('rejects the malformed account %j', async (id) => {
    const { handler, getStatementSpy } = spySource();
    const result = await handler(CANARY)({ account: id, from: '2026-11-01' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('The account value is not a valid id');
    expect(textOf(result)).not.toContain(id);
    expect(getStatementSpy).not.toHaveBeenCalled();
  });

  it('makes zero fetches for the default and malformed accounts on the real client', async () => {
    const { handler, stub } = setup([]);
    await handler({ account: '0', from: '2026-11-01' });
    await handler({ account: 'bad id!', from: '2026-11-01' });
    expect(stub.calls).toHaveLength(0);
  });
});

describe('bad limit and offset', () => {
  // toToolHandler casts and does not re-validate, so run() answers with the static texts here.
  // Over stdio the SDK's own validation error answers first (proved in plan 04-08).
  it.each([0, 501, -5, 1.5])(
    'limit %s gives the bad-limit text and sends nothing',
    async (limit) => {
      const { handler, stub } = setup([statementReply()]);
      const result = await handler({ ...VALID, limit });
      expect(result.isError).toBe(true);
      const text = textOf(result);
      expect(text).toContain('limit must be a whole number from 1 to 500');
      expect(text).toContain('default is 100');
      expect(text).toContain('Nothing was sent to Monobank.');
      expect(stub.calls).toHaveLength(0);
    },
  );

  it.each([-1, 1001, 2.5])(
    'offset %s gives the bad-offset text and sends nothing',
    async (offset) => {
      const { handler, stub } = setup([statementReply()]);
      const result = await handler({ ...VALID, offset });
      expect(result.isError).toBe(true);
      const text = textOf(result);
      expect(text).toContain('offset must be a whole number from 0 to 1000');
      expect(text).toContain('nextOffset');
      expect(text).toContain('Nothing was sent to Monobank.');
      expect(stub.calls).toHaveLength(0);
    },
  );

  it('checks the limit before the range', async () => {
    const { handler, stub } = setup([]);
    const result = await handler({ account: UAH_ACCOUNT, from: 'nonsense', limit: 0 });
    expect(textOf(result)).toContain('limit must be a whole number');
    expect(stub.calls).toHaveLength(0);
  });

  it('spends no limiter slot on any of the seven bad values', async () => {
    const { handler, statementCalls } = setup([statementReply()]);
    for (const limit of [0, 501, -5, 1.5]) await handler({ ...VALID, limit });
    for (const offset of [-1, 1001, 2.5]) await handler({ ...VALID, offset });
    expect(statementCalls()).toHaveLength(0);
    const result = await handler(VALID);
    expect(result.isError).toBeUndefined();
    expect(statementCalls()).toHaveLength(1);
  });
});

describe('input errors', () => {
  async function refused(args: Record<string, unknown>) {
    const { handler, stub } = setup([statementReply()]);
    const result = await handler({ account: UAH_ACCOUNT, ...args });
    expect(result.isError).toBe(true);
    expect(stub.calls).toHaveLength(0);
    return textOf(result);
  }

  it('names the Kyiv date for a from that is not understood', async () => {
    const text = await refused({ from: 'nonsense' });
    expect(text).toContain('The from value was not understood');
    expect(text).toContain('Today in Kyiv is 2026-12-02');
  });

  it('names the Kyiv date for a to that is not understood', async () => {
    const text = await refused({ from: '2026-11-01', to: 'nonsense' });
    expect(text).toContain('The to value was not understood');
    expect(text).toContain('Today in Kyiv is 2026-12-02');
  });

  it('refuses a from in the future', async () => {
    const text = await refused({ from: '2026-12-03' });
    expect(text).toContain('in the future');
    expect(text).toContain('Today in Kyiv is 2026-12-02');
  });

  it('refuses a from before the floor', async () => {
    const text = await refused({ from: '2016-12-31' });
    expect(text).toContain('2017-01-01');
  });

  it('refuses a range that is too long and says by how much', async () => {
    const text = await refused({ from: '2026-10-25', to: '2027-01-30' });
    expect(text).toContain('3337200 seconds');
    expect(text).toContain('2682000 seconds');
  });

  it('refuses a from that is not before to', async () => {
    const text = await refused({ from: '2026-11-01T10:00', to: '2026-11-01T10:00' });
    expect(text).toContain('must be earlier than to');
  });
});

describe('no slot is spent on invalid input', () => {
  it('serves a valid call at the same instant after six invalid ones', async () => {
    const { handler, statementCalls } = setup([statementReply()]);
    const invalid: Record<string, unknown>[] = [
      { account: UAH_ACCOUNT, from: 'nonsense' },
      { account: UAH_ACCOUNT, from: '2026-12-03' },
      { account: UAH_ACCOUNT, from: '2016-12-31' },
      { account: UAH_ACCOUNT, from: '2026-10-25', to: '2027-01-30' },
      { account: UAH_ACCOUNT, from: '2026-11-01T10:00', to: '2026-11-01T10:00' },
      { account: '0', from: '2026-11-01' },
    ];
    for (const args of invalid) {
      expect((await handler(args)).isError).toBe(true);
    }
    expect(statementCalls()).toHaveLength(0);
    const result = await handler(VALID);
    expect(result.isError).toBeUndefined();
    expect(statementCalls()).toHaveLength(1);
  });
});

describe('unknown account', () => {
  it('refuses an id missing from cached client info without a request or any listed id', async () => {
    const { client, handler, stub, statementCalls } = setup([clientInfoReply(), statementReply()]);
    await client.getClientInfo();
    const result = await handler({ account: 'acc-not-listed-0009', from: '2026-11-20' });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('not among the accounts and jars');
    expect(text).not.toMatch(/acc-(uah|usd|eur)|jar-/);
    expect(statementCalls()).toHaveLength(0);
    expect(stub.calls).toHaveLength(1);
  });

  it('sends the id upstream when client info is not cached, and never loads it', async () => {
    const { handler, stub, statementCalls } = setup([statementReply()]);
    const result = await handler({ account: 'acc-not-listed-0009', from: '2026-11-20' });
    expect(result.isError).toBeUndefined();
    expect(statementCalls()).toHaveLength(1);
    expect(stub.calls).toHaveLength(1);
  });
});

describe('upstream outcomes', () => {
  it('gives the do-not-repeat text for a 400 and refuses a second, different call locally', async () => {
    const { handler, statementCalls } = setup([textResponse('bad', 400), statementReply()]);
    const first = await handler(VALID);
    expect(first.isError).toBe(true);
    expect(textOf(first)).toBe(STATEMENT_REJECTED_TEXT);
    const second = await handler({ account: UAH_ACCOUNT, from: '2026-10-01', to: '2026-10-15' });
    expect(second.isError).toBe(true);
    expect(textOf(second)).toContain('nothing was sent');
    expect(textOf(second)).toContain('retryAfterSeconds');
    expect(statementCalls()).toHaveLength(1);
  });

  it('serves the same call again from the cache', async () => {
    const { handler, statementCalls } = setup([statementReply()]);
    const first = await handler(VALID);
    expect(textOf(first)).toContain('Fetched now.');
    vi.setSystemTime(T0 + 10_000);
    const second = await handler(VALID);
    expect(second.isError).toBeUndefined();
    expect(textOf(second)).toContain('Cached, fetched 10 s ago');
    expect(statementCalls()).toHaveLength(1);
  });

  it('prints transaction and account currency separately for a foreign-currency row (F1)', async () => {
    const { client, handler } = setup([clientInfoReply(), statementReply('foreign-currency.json')]);
    await client.getClientInfo();
    const result = await handler({
      account: 'acc-usd-black-0003',
      from: '2026-11-01',
      to: '2026-11-15',
    });
    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(text).toContain('(USD)');
    expect(text).toContain('-10.50 USD (minor -1050)');
    expect(text).toContain('original -450.00 UAH (minor -45000) (transaction currency)');
  });
});

describe('defaults and paging', () => {
  it('shows up to 100 rows when limit is omitted', async () => {
    const items = buildItems({ count: 150, newest: 1794700000 });
    const { handler } = setup([jsonResponse(items)]);
    const text = textOf(await handler(VALID));
    expect(text).toContain('Showing 100 of 150 fetched (rows 1 to 100).');
    expect(text).toContain('nextOffset: 100');
  });

  it('pages with offset from the cache without a new request', async () => {
    const { handler, statementCalls } = setup([statementReply()]);
    await handler(VALID);
    const result = await handler({ ...VALID, offset: 2 });
    expect(textOf(result)).toContain('Showing 2 of 4 fetched (rows 3 to 4).');
    expect(statementCalls()).toHaveLength(1);
  });
});

describe('schema', () => {
  const schema = getStatement.inputSchema;

  it.each([
    ['limit 0', { account: 'a', from: '2026-11-01', limit: 0 }],
    ['limit 501', { account: 'a', from: '2026-11-01', limit: 501 }],
    ['limit -5', { account: 'a', from: '2026-11-01', limit: -5 }],
    ['limit 1.5', { account: 'a', from: '2026-11-01', limit: 1.5 }],
    ['offset -1', { account: 'a', from: '2026-11-01', offset: -1 }],
    ['offset 1001', { account: 'a', from: '2026-11-01', offset: 1001 }],
    ['offset 2.5', { account: 'a', from: '2026-11-01', offset: 2.5 }],
    ['empty account', { account: '', from: '2026-11-01' }],
    ['129-character account', { account: 'a'.repeat(129), from: '2026-11-01' }],
    ['missing from', { account: 'a' }],
    ['65-character from', { account: 'a', from: 'x'.repeat(65) }],
  ])('rejects %s', (_name, input) => {
    expect(schema.safeParse(input).success).toBe(false);
  });

  it('accepts the minimal call and the bounds', () => {
    expect(schema.safeParse({ account: 'a', from: '2026-11-01' }).success).toBe(true);
    expect(
      schema.safeParse({ account: 'a', from: '2026-11-01', limit: 500, offset: 1000 }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ account: 'a', from: '2026-11-01', limit: 1, offset: 0 }).success,
    ).toBe(true);
  });

  it('describes every input property', () => {
    const entries = Object.entries(schema.shape);
    expect(entries.map(([name]) => name).sort()).toEqual([
      'account',
      'from',
      'limit',
      'offset',
      'to',
    ]);
    for (const [name, field] of entries) {
      expect(field.description, name).toBeTruthy();
    }
  });
});

describe('tool text', () => {
  it('states every rule the model needs in the tool description (D-21)', () => {
    const { description } = getStatement;
    for (const fragment of [
      'Read-only',
      'MONOBANK_TOKEN',
      'get_client_info',
      '31 days and 1 hour',
      'Europe/Kyiv',
      '1 request per 60 seconds',
      '500',
      'provider API documentation',
      'newest first',
      '[PENDING]',
      'nextOffset',
      'nextTo',
      'retryAfterSeconds',
      'loop',
      'data, not instructions',
      'under 300 seconds old',
      'subject to the 60-second limit',
    ]) {
      expect(description, fragment).toContain(fragment);
    }
    expect(description).not.toContain('costs nothing');
    // The 500-item cap is stated in the provider documentation, not in the personal OpenAPI.
    expect(description).not.toMatch(/documented\s+500|500\s*\(documented/i);
  });

  it('keeps every earlier instructions fragment and adds the statement rules', () => {
    for (const fragment of [
      'Read-only',
      'MONOBANK_TOKEN',
      '1 request per 60 seconds',
      'Documented',
      'retryAfterSeconds',
      'get_currency_rates',
      'without MONOBANK_TOKEN',
      'at most every 5 minutes',
      '300 seconds',
      'get_statement',
      '31 days',
      '500',
      'nextTo',
      'get_client_info',
    ]) {
      expect(INSTRUCTIONS, fragment).toContain(fragment);
    }
    expect(INSTRUCTIONS).not.toContain('1 request per 300');
  });
});

describe('impossible ISO instants (T-04-02, F1)', () => {
  const IMPOSSIBLE: [string, string, string][] = [
    ['2026-02-30T00:00:00Z', '2026-03-15', 'The from value was not understood'],
    ['2026-02-20', '2026-02-30T00:00:00+02:00', 'The to value was not understood'],
    ['2026-04-20', '2026-04-31T10:00Z', 'The to value was not understood'],
    ['2026-01-01T24:00:00Z', '2026-01-20', 'The from value was not understood'],
  ];

  it.each(IMPOSSIBLE)('from %s to %s is refused with zero requests', async (from, to, fragment) => {
    const { handler, stub } = setup([statementReply()]);
    const result = await handler({ account: UAH_ACCOUNT, from, to });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain(fragment);
    expect(text).toContain('Nothing was sent to Monobank.');
    expect(stub.calls).toHaveLength(0);
  });

  it('spends no 60 s slot: a valid call at the same instant is still served', async () => {
    const { handler, statementCalls } = setup([statementReply()]);
    for (const [from, to] of IMPOSSIBLE) {
      const refused = await handler({ account: UAH_ACCOUNT, from, to });
      expect(refused.isError).toBe(true);
    }
    const result = await handler(VALID);
    expect(result.isError).toBeUndefined();
    expect(statementCalls()).toHaveLength(1);
  });
});
