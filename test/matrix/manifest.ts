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
import { STATEMENT_COLUMN } from './get-statement.cells.js';

// D-01: the single source of truth for the TEST-03 matrix. Plan 05-02 turns this into a full
// Record<Tool, ToolColumn>.
export const MANIFEST: Readonly<Partial<Record<Tool, ToolColumn>>> = {
  get_client_info: CLIENT_INFO_COLUMN,
  get_currency_rates: CURRENCY_RATES_COLUMN,
  get_statement: STATEMENT_COLUMN,
};

export function coveredRuns(): { tool: Tool; scenario: Scenario; run: CellRun }[] {
  const out: { tool: Tool; scenario: Scenario; run: CellRun }[] = [];
  for (const tool of TOOLS) {
    const column = MANIFEST[tool];
    if (column === undefined) continue;
    for (const scenario of SCENARIOS) {
      const cell = column[scenario];
      if (cell.kind !== 'covered') continue;
      for (const run of cell.runs) out.push({ tool, scenario, run });
    }
  }
  return out;
}
