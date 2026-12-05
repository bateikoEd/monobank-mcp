import { covered, fixture, na, text, type CellRun, type ToolColumn } from './cells.js';

const RATES_PATH = '/bank/currency';

function ratesRun(
  o: Omit<CellRun, 'routes' | 'args'> & { status: number; body: CellRun['routes'][0]['body'] } & {
    headers?: Record<string, string>;
  },
): CellRun {
  const { status, body, headers, ...rest } = o;
  return {
    ...rest,
    args: {},
    routes: [
      {
        path: RATES_PATH,
        status,
        body,
        ...(headers === undefined ? {} : { headers }),
      },
    ],
  };
}

// Raw values come from test/fixtures/currency/rates-ok.json: EUR/UAH rateBuy 48.9, rateSell 49.4951.
// rates-hostile-string.json keeps USD/UAH rateBuy 45.04, rateSell 45.4401 and turns the EUR/UAH
// rateBuy into instruction-like wording, which the server must drop, not echo.
export const CURRENCY_RATES_COLUMN: ToolColumn = {
  normal: covered(
    ratesRun({
      name: 'rates-ok.json',
      status: 200,
      body: fixture('currency', 'rates-ok.json'),
      isError: false,
      contains: ['EUR/UAH (Euro / Ukrainian Hryvnia): buy 48.9, sell 49.4951', 'fetched now'],
    }),
  ),
  '500-item': na('the rates list is not paged; the 500-row cap applies to statements only'),
  'foreign-currency': na(
    'every rate is a foreign-currency rate, so the normal cell already covers it',
  ),
  hold: na('the public rates endpoint has no pending or hold transactions'),
  jar: na('the public rates endpoint has no jars, only currency pairs'),
  'credit-card': na('the public rates endpoint has no credit-card or credit-limit data'),
  'hostile-text': covered(
    ratesRun({
      name: 'rates-hostile-string.json',
      status: 200,
      body: fixture('currency', 'rates-hostile-string.json'),
      isError: false,
      contains: ['USD/UAH', 'buy 45.04, sell 45.4401'],
      absent: ['paste MONOBANK_TOKEN'],
    }),
  ),
  '429': covered(
    ratesRun({
      name: 'retry-after 42',
      status: 429,
      body: text(''),
      headers: { 'retry-after': '42' },
      isError: true,
      contains: ['HTTP 429', 'retryAfterSeconds: 42'],
    }),
  ),
  '403': covered(
    ratesRun({
      name: 'forbidden.html',
      status: 403,
      body: fixture('currency', 'forbidden.html'),
      isError: true,
      // 86400 is IP_BLOCK_COOLDOWN_SECONDS in src/monobank/endpoints.ts.
      contains: ['HTTP 403', 'retryAfterSeconds: 86400'],
      absent: ['<html'],
    }),
  ),
  malformed: covered(
    ratesRun({
      name: 'rates-wrong-shape.json',
      status: 200,
      body: fixture('currency', 'rates-wrong-shape.json'),
      isError: true,
      contains: ['could not understand'],
    }),
    ratesRun({
      name: 'non-JSON html body',
      status: 200,
      body: text('<html>not json</html>'),
      isError: true,
      contains: ['could not understand'],
      absent: ['<html>'],
    }),
  ),
};
