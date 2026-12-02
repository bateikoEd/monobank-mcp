#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig, type Config } from './config.js';
import { EnvValidationError } from './errors.js';
import { createShutdown, installFatalHandlers } from './lifecycle.js';
import { createLogger } from './logger.js';
import { DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS } from './monobank/endpoints.js';
import { MonobankClient } from './monobank/client.js';
import { SERVER_NAME, SERVER_VERSION, createServer } from './server.js';

// SDK seam #1 (D-02). The environment is read exactly once, here, through loadConfig.
function loadConfigOrExit(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof EnvValidationError) {
      // The message holds variable names only, never values (T-01-19).
      createLogger(undefined).error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const config = loadConfigOrExit();
const logger = createLogger(config.token);

installFatalHandlers({ proc: process, logger, exit: (code) => process.exit(code) });

if (config.token === undefined) {
  logger.warn(
    'MONOBANK_TOKEN is not set; token-requiring tools such as get_client_info return a configuration error until it is set.',
  );
}

// D-16, resolution 3: one client per process, built here so createServer stays side-effect free.
const rates = new MonobankClient({
  fetch: (input, init) => fetch(input, init),
  now: () => Date.now(),
  baseUrl: config.apiBaseUrl ?? DEFAULT_BASE_URL,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  userAgent: `${SERVER_NAME}/${SERVER_VERSION}`,
  logger,
});

const deps = {
  token: config.token,
  logError: (message: string): void => {
    logger.error(message);
  },
  rates,
};

const handle = serveStdio(() => createServer(deps), {
  onerror: (error) => {
    logger.error(`stdio transport error: ${error.name}: ${error.message}`);
  },
});

const shutdown = createShutdown({
  close: () => handle.close(),
  logger,
  exit: (code) => process.exit(code),
});
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.once('end', shutdown);
