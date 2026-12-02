import * as z from 'zod/v4';
import { formatClientInfoText } from '../domain/client-info.js';
import { ConfigError } from '../errors.js';
import { DOCUMENTED_LIMITS } from '../limits.js';
import { defineTool } from './define-tool.js';

const { requests, perSeconds } = DOCUMENTED_LIMITS.clientInfo;

// D-05: the name and the `refresh` input are a published contract from Phase 6. F-2: with the
// cache TTL equal to the documented interval, `refresh` can only change the label, so its
// description says exactly that and never promises a bypass.
export const getClientInfo = defineTool({
  name: 'get_client_info',
  title: 'Get client info',
  description:
    'Read-only. Requires the MONOBANK_TOKEN environment variable (a personal Monobank token). ' +
    "Returns the user's own accounts and jars with balances as exact decimal strings plus integer minor units, " +
    'grouped per currency and never summed across currencies. Credit limits are shown separately and are not own funds. ' +
    'IBAN, card numbers and other identifiers are never returned. ' +
    `Documented Monobank limit: ${String(requests)} request per ${String(perSeconds)} seconds, possibly shared with other apps that use the same token. ` +
    `Results are cached for ${String(perSeconds)} seconds and shared by every tool that reads client info. ` +
    'If a call returns retryAfterSeconds, wait that long and do not retry in a loop.',
  inputSchema: z.object({
    refresh: z
      .boolean()
      .optional()
      .describe(
        `Ask for fresh data. Monobank documents ${String(requests)} request per ${String(perSeconds)} seconds for client info and this server caches the result for ${String(perSeconds)} seconds, ` +
          'so inside that window the cached result is returned, labelled with its age; this never bypasses the limit.',
      ),
  }),
  async run(args, deps) {
    // Before any client call: without a token nothing is sent.
    if (deps.token === undefined) throw new ConfigError();
    const result = await deps.clientInfo.getClientInfo();
    return formatClientInfoText(result, {
      refreshRequested: args.refresh === true,
      minIntervalSeconds: perSeconds,
    });
  },
});
