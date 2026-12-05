import type { StatementSource } from '../../src/monobank/statement-schema.js';

// D-23: a deterministic factory for statement pages that would be too large for a fixture file
// (a 500-row JSON file is about 100 KB). Everything here is made up.
export type RawStatementItem = Record<string, unknown>;

// A valid upstream-shaped record, `balance` included (the schema must drop it).
export function buildItem(overrides: RawStatementItem = {}): RawStatementItem {
  return {
    id: 'tx-0000',
    time: 1794700000,
    description: 'Test merchant',
    mcc: 5411,
    hold: false,
    amount: -100,
    operationAmount: -100,
    currencyCode: 980,
    commissionRate: 0,
    cashbackAmount: 0,
    balance: 1000000,
    ...overrides,
  };
}

export interface BuildItemsOptions {
  readonly count: number;
  // Unix seconds of the first (newest) item.
  readonly newest: number;
  // Seconds between consecutive items, newest first.
  readonly step?: number;
  // Id prefix; the id is the prefix plus the zero-padded index (4 digits).
  readonly prefix?: string;
  // Per-index overrides, merged over the generated record.
  readonly overrides?: (index: number) => RawStatementItem;
}

export function buildItems(options: BuildItemsOptions): RawStatementItem[] {
  const { count, newest, step = 60, prefix = 'tx-', overrides } = options;
  const items: RawStatementItem[] = [];
  for (let index = 0; index < count; index += 1) {
    const amount = -(100 + index);
    items.push(
      buildItem({
        id: `${prefix}${String(index).padStart(4, '0')}`,
        time: newest - index * step,
        amount,
        operationAmount: amount,
        ...overrides?.(index),
      }),
    );
  }
  return items;
}

export function statementBody(items: readonly unknown[]): string {
  return JSON.stringify(items);
}

// For tests that build ToolDeps but never read statements: any use is a test bug.
export function unusedStatementSource(): StatementSource {
  return {
    getStatement: () => Promise.reject(new Error('The statement source is not used in this test.')),
    cachedAccountIds: () => undefined,
    accountCurrency: () => undefined,
  };
}
