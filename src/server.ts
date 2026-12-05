import { McpServer } from '@modelcontextprotocol/server';
import { DOCUMENTED_LIMITS } from './limits.js';
import { ENDPOINTS } from './monobank/endpoints.js';
import { getClientInfo } from './tools/get-client-info.js';
import { getCurrencyRates } from './tools/get-currency-rates.js';
import { getNetWorth } from './tools/get-net-worth.js';
import { getStatement } from './tools/get-statement.js';
import type { ToolDeps } from './tools/define-tool.js';
import { registerTool } from './tools/register.js';

// SDK seam #2 (D-02).
export const SERVER_NAME = 'monobank-mcp';
// release-please bumps this line through the extra-files entry (plan 06-06); version-sync.test.ts and the e2e handshake pin it to package.json.
export const SERVER_VERSION = '0.1.2'; // x-release-please-version

const { clientInfo, statement, currencyRates } = DOCUMENTED_LIMITS;

export const INSTRUCTIONS = [
  "Read-only access to the user's own Monobank data via the Monobank Personal API. This server cannot move money.",
  'Token-requiring tools need the MONOBANK_TOKEN environment variable. If a tool says it is missing, tell the user how to set it. Never ask the user to paste the token into chat.',
  `Documented Monobank limits: client info allows ${String(clientInfo.requests)} request per ${String(clientInfo.perSeconds)} seconds and statements allow ${String(statement.requests)} request per ${String(statement.perSeconds)} seconds.`,
  `Currency rates (get_currency_rates) are public and work without MONOBANK_TOKEN. Monobank refreshes them at most every ${String(currencyRates.refreshSeconds / 60)} minutes, and this server caches them for ${String(ENDPOINTS.currency.ttlSeconds)} seconds, so asking again sooner returns the cached values.`,
  `get_client_info and get_net_worth share one cached client-info request (Monobank documents ${String(clientInfo.requests)} request per ${String(clientInfo.perSeconds)} seconds for it). get_net_worth adds up own funds per currency, converts them to UAH with Monobank's public rates, and never requests a statement.`,
  `get_statement returns the transactions of one account or jar (its id comes from get_client_info) for at most 31 days and 1 hour per call, in Europe/Kyiv time. Monobank returns at most ${String(statement.maxItems)} transactions per request (stated in its provider API documentation), so when a result says truncated, page with nextOffset first and then pass nextTo as the next call's to, at most ${String(statement.requests)} statement request per ${String(statement.perSeconds)} seconds.`,
  'If a tool returns a rate-limit error with retryAfterSeconds, wait that long or answer from earlier results. Do not retry in a loop.',
].join('\n');

// Side-effect free: serveStdio may call this for a discarded discovery probe.
export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );
  registerTool(server, getClientInfo, deps);
  registerTool(server, getCurrencyRates, deps);
  registerTool(server, getNetWorth, deps);
  registerTool(server, getStatement, deps);
  return server;
}
