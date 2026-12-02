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

// D-03: a custom base URL receives the token, so say so once. URL.host excludes any credentials.
if (config.apiBaseUrl !== undefined) {
  logger.warn(
    `Custom MONOBANK_API_BASE_URL in use (host ${new URL(config.apiBaseUrl).host}): MONOBANK_TOKEN, if set, is sent to that host instead of api.monobank.ua.`,
  );
}

// D-16, resolution 3: one client per process, built here so createServer stays side-effect free.
// It serves both rates and client info; the token is used only for the endpoint that needs it.
const monobank = new MonobankClient({
  fetch: (input, init) => fetch(input, init),
  now: () => Date.now(),
  baseUrl: config.apiBaseUrl ?? DEFAULT_BASE_URL,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  userAgent: `${SERVER_NAME}/${SERVER_VERSION}`,
  logger,
  token: config.token,
});

const deps = {
  token: config.token,
  logError: (message: string): void => {
    logger.error(message);
  },
  rates: monobank,
  clientInfo: monobank,
  statements: monobank,
  now: () => Date.now(),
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
