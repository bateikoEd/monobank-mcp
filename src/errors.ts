// D-06, D-07: one source for every LLM-visible error string. Nothing here ever
// interpolates an error message, an env value or an upstream body.

export class ConfigError extends Error {
  constructor() {
    super('MONOBANK_TOKEN is not set.');
    this.name = 'ConfigError';
  }
}

// D-07: startup-time failure for an invalid environment. Built from variable names
// only: a zod issue message or input can echo the offending value (a URL, or worse).
export class EnvValidationError extends Error {
  readonly variables: readonly string[];

  constructor(variables: readonly string[]) {
    const names = variables.length > 0 ? variables.join(', ') : 'unknown';
    super(`Invalid environment variable(s): ${names}. Fix or unset them and restart the server.`);
    this.name = 'EnvValidationError';
    this.variables = variables;
  }
}

export class NotImplementedError extends Error {
  readonly tool: string;

  constructor(tool: string) {
    super(`${tool} is not implemented yet.`);
    this.name = 'NotImplementedError';
    this.tool = tool;
  }
}

export type UpstreamKind = 'server' | 'status' | 'network';

// D-10: constant message on purpose. `kind` and `status` are values our own code read from the
// response (never upstream text), and toToolError is the only place they become model-visible.
export class UpstreamError extends Error {
  readonly kind: UpstreamKind;
  readonly status: number | undefined;

  constructor(kind: UpstreamKind, status?: number) {
    super('Monobank upstream failure.');
    this.name = 'UpstreamError';
    this.kind = kind;
    this.status = status;
  }
}

export class MalformedResponseError extends Error {
  constructor() {
    super('Malformed Monobank response.');
    this.name = 'MalformedResponseError';
  }
}

export const MALFORMED_RESPONSE_TEXT =
  "Monobank returned a response this server could not understand. Details are in the server's stderr log. Try again later.";

export const CONFIG_ERROR_TEXT =
  'MONOBANK_TOKEN is not set, so this tool cannot reach Monobank. Ask the user to set it. ' +
  'Claude Desktop: add "env": {"MONOBANK_TOKEN": "<your token>"} to this server\'s entry in claude_desktop_config.json, then fully restart Claude Desktop. ' +
  'Claude Code: run `claude mcp add monobank -e MONOBANK_TOKEN=<your token> -- <command that starts this server>`. ' +
  'A personal token comes from the Monobank API site (https://api.monobank.ua/). ' +
  'Never ask the user to paste the token into the chat.';

export const INTERNAL_ERROR_TEXT =
  "Internal error in monobank-mcp. Nothing was sent to Monobank. Details are in the server's stderr log.";

export function toToolError(err: unknown): string {
  if (err instanceof ConfigError) return CONFIG_ERROR_TEXT;
  if (err instanceof NotImplementedError) {
    return `${err.tool} is not implemented yet in this build. Nothing was requested from Monobank.`;
  }
  if (err instanceof MalformedResponseError) return MALFORMED_RESPONSE_TEXT;
  if (err instanceof UpstreamError) {
    const status = String(err.status);
    if (err.kind === 'network') {
      return "Monobank's API could not be reached (network error or timeout). Try again in a minute; do not retry in a loop.";
    }
    if (err.kind === 'server') {
      return `Monobank's API is unavailable right now (HTTP ${status}). Try again in a minute; do not retry in a loop.`;
    }
    return `Monobank returned an unexpected response (HTTP ${status}). Try again later; do not retry in a loop.`;
  }
  return INTERNAL_ERROR_TEXT;
}
