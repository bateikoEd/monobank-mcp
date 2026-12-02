import * as z from 'zod/v4';
import { ownFundsByCurrency } from '../domain/client-info.js';
import {
  formatNetWorthText,
  needsRates,
  ratesUnavailableReason,
  type RatesOutcome,
} from '../domain/net-worth.js';
import { ConfigError } from '../errors.js';
import { DOCUMENTED_LIMITS } from '../limits.js';
import { defineTool } from './define-tool.js';

const { requests, perSeconds } = DOCUMENTED_LIMITS.clientInfo;

// D-06: the name and the `includeJars` input are a published contract from Phase 6.
export const getNetWorth = defineTool({
  name: 'get_net_worth',
  title: 'Get net worth',
  description:
    'Read-only. Requires the MONOBANK_TOKEN environment variable (a personal Monobank token). ' +
    "Returns the user's total net worth in UAH: own funds per currency across accounts and jars (credit limits are not own funds), " +
    "each foreign currency converted to UAH once with Monobank's public rate (the buy rate when published, otherwise the indicative cross rate, always labelled), " +
    'with the per-currency subtotals and the rate used for each. ' +
    'Uses the same cached client info as get_client_info and never requests a statement. ' +
    `Documented Monobank limit for client info: ${String(requests)} request per ${String(perSeconds)} seconds, possibly shared with other apps that use the same token. ` +
    'If a call returns retryAfterSeconds, wait that long and do not retry in a loop.',
  inputSchema: z.object({
    includeJars: z
      .boolean()
      .optional()
      .describe('Include jars in own funds and in the total. Default true.'),
  }),
  async run(args, deps) {
    // Before any client call: without a token nothing is sent.
    if (deps.token === undefined) throw new ConfigError();
    const includeJars = args.includeJars !== false;
    // D-14: a client-info failure propagates to the static error.
    const clientInfo = await deps.clientInfo.getClientInfo();
    let rates: RatesOutcome = { kind: 'not-needed' };
    // Rates are fetched only when some foreign currency could be converted.
    if (needsRates(ownFundsByCurrency(clientInfo.info, includeJars))) {
      try {
        rates = { kind: 'ok', result: await deps.rates.getRates() };
      } catch (err) {
        const reason = ratesUnavailableReason(err);
        if (reason === undefined) throw err;
        rates = { kind: 'unavailable', reason };
      }
    }
    return formatNetWorthText({
      clientInfo,
      includeJars,
      rates,
      minIntervalSeconds: perSeconds,
    });
  },
});
