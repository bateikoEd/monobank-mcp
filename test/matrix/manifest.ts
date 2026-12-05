import {
  SCENARIOS,
  TOOLS,
  type CellRun,
  type Scenario,
  type Tool,
  type ToolColumn,
} from './cells.js';
import { CLIENT_INFO_COLUMN } from './get-client-info.cells.js';
import { CURRENCY_RATES_COLUMN } from './get-currency-rates.cells.js';
import { NET_WORTH_COLUMN } from './get-net-worth.cells.js';
import { STATEMENT_COLUMN } from './get-statement.cells.js';

// D-01: the single source of truth for the TEST-03 matrix. A full Record<Tool, ToolColumn>, so a
// missing tool column is a compile error.
export const MANIFEST: Readonly<Record<Tool, ToolColumn>> = {
  get_client_info: CLIENT_INFO_COLUMN,
  get_currency_rates: CURRENCY_RATES_COLUMN,
  get_net_worth: NET_WORTH_COLUMN,
  get_statement: STATEMENT_COLUMN,
};

export function coveredRuns(): { tool: Tool; scenario: Scenario; run: CellRun }[] {
  const out: { tool: Tool; scenario: Scenario; run: CellRun }[] = [];
  for (const tool of TOOLS) {
    const column = MANIFEST[tool];
    for (const scenario of SCENARIOS) {
      const cell = column[scenario];
      if (cell.kind !== 'covered') continue;
      for (const run of cell.runs) out.push({ tool, scenario, run });
    }
  }
  return out;
}
