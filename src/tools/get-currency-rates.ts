import * as z from 'zod/v4';
import { formatRatesText, parsePairRequests, selectForQuery } from '../domain/rates.js';
import { defineTool } from './define-tool.js';

// D-01: the name and the `pairs` shape are a published contract from Phase 6. Only bounds that
// do not change the shape are added (at most 20 items of at most 32 characters, ASVS V5).
export const getCurrencyRates = defineTool({
  name: 'get_currency_rates',
  title: 'Get currency rates',
  description:
    'Read-only. Current Monobank exchange rates for currency pairs, quoted as BASE/QUOTE ' +
    '(USD/UAH is hryvnias per 1 US dollar). Public data that works without MONOBANK_TOKEN. ' +
    'Rates are cached for up to 300 seconds and Monobank refreshes them at most every 5 minutes, ' +
    'so do not call this in a loop. Without `pairs` it returns USD/UAH, EUR/UAH and EUR/USD.',
  inputSchema: z.object({
    pairs: z
      .array(z.string().max(32))
      .max(20)
      .optional()
      .describe(
        'Optional list of currency pairs as BASE/QUOTE alpha codes, for example ["USD/UAH", "EUR/USD"]. ' +
          'A bare code such as "EUR" means EUR/UAH. ["ALL"] returns every pair Monobank publishes (about 100). ' +
          'Omit it for USD/UAH, EUR/UAH and EUR/USD.',
      ),
  }),
  // D-04: never checks deps.token. Client errors propagate to the defineTool catch-all.
  async run(args, deps) {
    const query = parsePairRequests(args.pairs);
    // Fetched even when every entry is invalid, so the available pairs can be listed (D-02).
    const result = await deps.rates.getRates();
    return formatRatesText(result, selectForQuery(result.rates, query));
  },
});
