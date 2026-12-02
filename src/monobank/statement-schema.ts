import * as z from 'zod/v4';
import { MalformedResponseError } from '../errors.js';

// D-14, D-16: only the fields below survive. z.object strips every other key, so the counterparty
// IBAN and EDRPOU, receipt and invoice ids, originalMcc, balance and unknown fields never enter a
// StatementItem, and there is no option to reveal them. F1: `currencyCode` is the currency of
// `operationAmount` (the transaction currency), never the account currency; `amount` is in the
// account currency, which the renderer resolves from client info.

// Base64-like ids contain `=`, `+` and `/`, so this is wider than the client-info opaque-id regex.
// Anything outside the class (space, newline, quote, angle bracket) drops the entry.
export const STATEMENT_ID_PATTERN = /^[A-Za-z0-9+/=_-]{1,128}$/;

// Safe integers only: a float, a string or a value beyond 2^53 fails the entry, so precision can
// never be lost silently.
const minor = z.int();
const currencyCode = z.int().min(0).max(9999);

export const StatementItemSchema = z.object({
  id: z.string().regex(STATEMENT_ID_PATTERN),
  // Unix seconds.
  time: z.int().min(0),
  // Third-party free text: sanitised by the renderer, never here (assumption A4: absent -> '').
  description: z.string().default(''),
  mcc: z.int().min(0).max(9999).optional(),
  hold: z.boolean().default(false),
  // Minor units of the ACCOUNT currency.
  amount: minor,
  // Minor units of the transaction currency `currencyCode`.
  operationAmount: minor.optional(),
  currencyCode: currencyCode.optional(),
  // Basis points or minor units as Monobank sends them; 0 when absent.
  commissionRate: minor.default(0),
  // Minor units of the account's cashback currency; 0 when absent.
  cashbackAmount: minor.default(0),
  comment: z.string().optional(),
  counterName: z.string().optional(),
});

export type StatementItem = z.infer<typeof StatementItemSchema>;

export interface ParsedStatement {
  // Validated items in upstream order (newest first).
  readonly items: readonly StatementItem[];
  // Length of the upstream array before validation. Monobank caps a response at 500 items, so
  // rawCount at the cap means the range may hold more (the client decides, not this schema).
  readonly rawCount: number;
  // Entries that failed validation. A dropped entry can understate a total, so it is surfaced.
  readonly dropped: number;
}

// Never puts item contents in a message: MalformedResponseError carries a constant text.
export function parseStatement(input: unknown): ParsedStatement {
  if (!Array.isArray(input)) throw new MalformedResponseError();
  const entries = input as unknown[];
  const items: StatementItem[] = [];
  let dropped = 0;
  for (const entry of entries) {
    const parsed = StatementItemSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
    else dropped += 1;
  }
  return { items, rawCount: entries.length, dropped };
}

// What a caller asks for. Interface-first contract for plans 04-05, 04-06 and 04-07.
export interface StatementRequest {
  // Account or jar id.
  readonly account: string;
  // Inclusive start, Unix seconds.
  readonly fromSeconds: number;
  // Inclusive end, Unix seconds; undefined means open-ended (F3: the client resolves it to now).
  readonly toSeconds: number | undefined;
}

// One loaded page of a statement, after dedup and boundary handling in the client.
export interface StatementPage {
  // Validated, de-duplicated items, newest first.
  readonly items: readonly StatementItem[];
  // Upstream array length before validation.
  readonly rawCount: number;
  // Upstream entries that failed validation.
  readonly dropped: number;
  // Items removed because their id repeated across the boundary of a continuation page.
  readonly duplicatesDropped: number;
  // Boundary ids that matched nothing in the previous page (F2: continuation could not be verified).
  readonly unmatchedBoundaryCount: number;
  // Inclusive start of the range this page covers, Unix seconds.
  readonly fromSeconds: number;
  // Inclusive end of the range this page covers, Unix seconds (resolved when the request was open).
  readonly toSeconds: number;
  // True when the request had no explicit end (F3).
  readonly openEnded: boolean;
  // True when upstream returned its 500-item cap, so older items may exist (F8).
  readonly truncated: boolean;
  // Value to pass as the next page's end time when truncated; undefined otherwise.
  readonly nextTo: number | undefined;
}

// Why a stale page was served instead of a fresh one.
export type StatementStaleReason =
  'rate-limited' | 'limited-locally' | 'ip-blocked' | 'unavailable';

export interface FreshStatement {
  readonly page: StatementPage;
  // Seconds since the page was loaded.
  readonly ageSeconds: number;
  readonly stale: false;
}

export interface StaleStatement {
  readonly page: StatementPage;
  readonly ageSeconds: number;
  readonly stale: true;
  readonly reason: StatementStaleReason;
  // Seconds until a fresh load may be attempted, when known.
  readonly retryAfterSeconds: number | undefined;
}

export type StatementResult = FreshStatement | StaleStatement;

// The seam between the tool (plan 04-07) and the client (plan 04-06).
export interface StatementSource {
  getStatement(request: StatementRequest): Promise<StatementResult>;
  // D-02: ids from cached client info younger than the stale cap; never loads.
  cachedAccountIds(): ReadonlySet<string> | undefined;
  // F1: numeric account currency from the client-info memo; never loads.
  accountCurrency(account: string): number | undefined;
}
