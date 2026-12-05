// D-01: the TEST-03 fixture matrix is data. One column per tool, one cell per scenario; a missing
// scenario key is a compile error and test/matrix/manifest.test.ts repeats the check at runtime.

export const SCENARIOS = [
  'normal',
  '500-item',
  'foreign-currency',
  'hold',
  'jar',
  'credit-card',
  'hostile-text',
  '429',
  '403',
  'malformed',
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const TOOLS = [
  'get_client_info',
  'get_currency_rates',
  'get_net_worth',
  'get_statement',
] as const;
export type Tool = (typeof TOOLS)[number];

export type FixtureDir = 'currency' | 'client-info' | 'statement';

export type BodySpec =
  | { readonly kind: 'fixture'; readonly dir: FixtureDir; readonly name: string }
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'built';
      readonly label: string;
      readonly build: (ctx: { readonly canary: string }) => string;
    };

export interface RouteSpec {
  // An exact path, or a prefix when `prefix` is true.
  readonly path: string;
  readonly prefix?: boolean;
  readonly status: number;
  readonly body: BodySpec;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface CellRun {
  // Unique within its cell, shown in the test title.
  readonly name: string;
  readonly routes: readonly [RouteSpec, ...RouteSpec[]];
  readonly args: Readonly<Record<string, unknown>>;
  readonly isError: boolean;
  // Scenario-specific fragments of the result text, derived from the fixture's raw values.
  readonly contains: readonly [string, ...string[]];
  // Fragments that must not appear in the result text.
  readonly absent?: readonly string[];
}

export type Cell =
  | { readonly kind: 'covered'; readonly runs: readonly [CellRun, ...CellRun[]] }
  | { readonly kind: 'na'; readonly reason: string };

export type ToolColumn = Readonly<Record<Scenario, Cell>>;

export function na(reason: string): Cell {
  if (reason.trim() === '') throw new Error('an N/A cell needs a reason');
  return { kind: 'na', reason };
}

export function covered(...runs: [CellRun, ...CellRun[]]): Cell {
  return { kind: 'covered', runs };
}

export function fixture(dir: FixtureDir, name: string): BodySpec {
  return { kind: 'fixture', dir, name };
}

export function text(body: string): BodySpec {
  return { kind: 'text', text: body };
}

export function built(
  label: string,
  build: (ctx: { readonly canary: string }) => string,
): BodySpec {
  return { kind: 'built', label, build };
}
