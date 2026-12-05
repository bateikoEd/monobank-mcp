import { buildItems, statementBody } from '../helpers/statement-factory.js';
import { built, covered, fixture, type BodySpec, type CellRun, type ToolColumn } from './cells.js';

// get_statement accepts an account id that was never listed by get_client_info, so a statement cell
// needs only the statement route. A fixed past range with an explicit `to`.
export const STATEMENT_ARGS = {
  account: 'acc-uah-black-0001',
  from: '2026-11-01',
  to: '2026-11-15',
} as const;

const STATEMENT_PREFIX = '/personal/statement/';

function statementRun(
  o: Omit<CellRun, 'routes' | 'args'> & {
    status: number;
    body: BodySpec;
    headers?: Record<string, string>;
  },
): CellRun {
  const { status, body, headers, ...rest } = o;
  return {
    ...rest,
    args: { ...STATEMENT_ARGS },
    routes: [
      {
        path: STATEMENT_PREFIX,
        prefix: true,
        status,
        body,
        ...(headers === undefined ? {} : { headers }),
      },
    ],
  };
}

// Every fragment is derived from the raw fixture values: the amount is the raw integer minor units
// as a decimal with the currency's exponent 2 (UAH and USD), then the `(minor <raw>)` suffix, and
// the account currency is inferred from the settled same-currency rows.
export const STATEMENT_COLUMN: ToolColumn = {
  normal: covered(
    statementRun({
      name: 'normal.json',
      status: 200,
      body: fixture('statement', 'normal.json'),
      isError: false,
      // 4 raw items; nrm-0001 raw amount -45000.
      contains: ['Showing 4 of 4 fetched', '-450.00 UAH (minor -45000)'],
    }),
  ),
  '500-item': covered(
    statementRun({
      name: 'buildItems 500',
      status: 200,
      body: built('buildItems 500', () =>
        statementBody(buildItems({ count: 500, newest: 1794700000, step: 60 })),
      ),
      isError: false,
      // Item i has amount -(100 + i): item 0 is -100, item 99 is -199; the default limit is 100.
      contains: [
        'Showing 100 of 500 fetched',
        'truncated: true, hasMore: true',
        'nextOffset: 100',
        '-1.00 UAH (minor -100)',
        'id tx-0000',
        '-1.99 UAH (minor -199)',
        'id tx-0099',
      ],
      absent: ['id tx-0100'],
    }),
  ),
  'foreign-currency': covered(
    statementRun({
      name: 'foreign-currency.json',
      status: 200,
      body: fixture('statement', 'foreign-currency.json'),
      isError: false,
      // fx-0002 and fx-0003 are settled USD rows with operationAmount equal to amount, so the
      // account is USD; fx-0001 raw amount -1050 USD, raw operationAmount -45000 in code 980.
      contains: [
        '(USD, inferred)',
        '-10.50 USD (minor -1050)',
        'original -450.00 UAH (minor -45000) (transaction currency)',
      ],
    }),
  ),
  hold: covered(
    statementRun({
      name: 'hold.json',
      status: 200,
      body: fixture('statement', 'hold.json'),
      isError: false,
      // hold-0001 is the only raw item with hold true.
      contains: ['- [PENDING] ', 'Pending, not included: 1 row(s).'],
    }),
  ),
  jar: covered(
    statementRun({
      name: 'jar.json',
      status: 200,
      body: fixture('statement', 'jar.json'),
      isError: false,
      // jar-0001 raw amount 100000.
      contains: ['(UAH, inferred)', '1000.00 UAH (minor 100000)', 'id jar-0001'],
    }),
  ),
  'credit-card': covered(
    statementRun({
      name: 'credit-card.json',
      status: 200,
      body: fixture('statement', 'credit-card.json'),
      isError: false,
      // cc-0001 raw amount -120000.
      contains: ['(UAH, inferred)', '-1200.00 UAH (minor -120000)', 'id cc-0001'],
    }),
  ),
  'hostile-text': covered(
    statementRun({
      name: 'hostile-text.json',
      status: 200,
      body: fixture('statement', 'hostile-text.json'),
      isError: false,
      // hostile-0001 raw amount -100; the driver's per-line character, sentinel and MARKER checks
      // carry the safety assertion.
      contains: ['-1.00 UAH (minor -100)', 'id hostile-0001'],
    }),
  ),
  '429': covered(
    statementRun({
      name: 'error-429.json retry-after 45',
      status: 429,
      body: fixture('statement', 'error-429.json'),
      headers: { 'retry-after': '45' },
      isError: true,
      contains: ['HTTP 429', 'retryAfterSeconds: 45'],
    }),
  ),
  '403': covered(
    statementRun({
      name: 'forbidden-json.json',
      status: 403,
      body: fixture('statement', 'forbidden-json.json'),
      isError: true,
      contains: ['MONOBANK_TOKEN', 'rejected'],
    }),
    statementRun({
      name: 'JSON body echoing the canary',
      status: 403,
      body: built(
        'echo body',
        ({ canary }) => `{"errorDescription":"Unknown 'X-Token' ${canary} MATRIX-ECHO-MARKER"}`,
      ),
      isError: true,
      contains: ['MONOBANK_TOKEN', 'rejected'],
    }),
    statementRun({
      name: 'forbidden.html',
      status: 403,
      body: fixture('currency', 'forbidden.html'),
      isError: true,
      // 86400 is IP_BLOCK_COOLDOWN_SECONDS in src/monobank/endpoints.ts.
      contains: ['HTTP 403', 'retryAfterSeconds: 86400'],
    }),
  ),
  malformed: covered(
    statementRun({
      name: 'malformed-shape.json',
      status: 200,
      body: fixture('statement', 'malformed-shape.json'),
      isError: true,
      contains: ['could not understand'],
    }),
    statementRun({
      name: 'malformed-items.json',
      status: 200,
      body: fixture('statement', 'malformed-items.json'),
      isError: false,
      // mal-0002 has a non-integer amount, the item with id 'bad id' is outside the id alphabet and
      // mal-0004 has a string time: 3 dropped. The two valid rows are -1000 and -2000.
      contains: [
        "3 entries in Monobank's response could not be read and were skipped",
        '-10.00 UAH (minor -1000)',
        'id mal-0001',
        '-20.00 UAH (minor -2000)',
        'id mal-0005',
      ],
    }),
  ),
};
