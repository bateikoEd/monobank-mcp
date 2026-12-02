import * as z from 'zod/v4';
import { ConfigError, NotImplementedError } from '../errors.js';
import { DOCUMENTED_LIMITS } from '../limits.js';
import { defineTool } from './define-tool.js';

const { requests, perSeconds } = DOCUMENTED_LIMITS.clientInfo;

export const getClientInfo = defineTool({
  name: 'get_client_info',
  title: 'Get client info',
  description:
    'Read-only. Requires the MONOBANK_TOKEN environment variable (a personal Monobank token). ' +
    `Documented Monobank limit: ${String(requests)} request per ${String(perSeconds)} seconds; do not retry in a loop. ` +
    'Not implemented yet in this build.',
  inputSchema: z.object({
    refresh: z.boolean().optional().describe('Reserved. This build ignores it.'),
  }),
  run(_args, deps) {
    if (deps.token === undefined) throw new ConfigError();
    throw new NotImplementedError('get_client_info');
  },
});
