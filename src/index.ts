#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createServer } from './server.js';

// SDK seam #1 (D-02). The environment is read exactly once, here, through loadConfig.
const config = loadConfig(process.env);
const logger = createLogger(config.token);

if (config.token === undefined) {
  logger.warn(
    'MONOBANK_TOKEN is not set; token-requiring tools such as get_client_info return a configuration error until it is set.',
  );
}

const deps = {
  token: config.token,
  logError: (message: string): void => {
    logger.error(message);
  },
};

const handle = serveStdio(() => createServer(deps), {
  onerror: (error) => {
    logger.error(`stdio transport error: ${error.name}: ${error.message}`);
  },
});

let closing = false;
const shutdown = (): void => {
  if (closing) return;
  closing = true;
  handle
    .close()
    .catch((error: unknown) => {
      logger.error(`shutdown failed: ${error instanceof Error ? error.name : 'non-error value'}`);
    })
    .finally(() => {
      process.exit(0);
    });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
