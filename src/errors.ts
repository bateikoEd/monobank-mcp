import { DOCUMENTED_LIMITS, STATEMENT_FLOOR, STATEMENT_INPUT } from './limits.js';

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

// D-11: Monobank answered 429. `retryAfterSeconds` is a number our own code derived and clamped
// (never the raw header text). The message is constant; toToolError builds the model-facing text.
// F-5: `origin` says who limited the call. 'local' is this server's own limiter (nothing was sent
// to Monobank); 'upstream' (the default) is a real HTTP 429 from Monobank.
export type RateLimitOrigin = 'local' | 'upstream';

export class RateLimitedError extends Error {
  readonly retryAfterSeconds: number;
  readonly origin: RateLimitOrigin;

  constructor(retryAfterSeconds: number, origin: RateLimitOrigin = 'upstream') {
    super('Monobank rate limit.');
    this.name = 'RateLimitedError';
    this.retryAfterSeconds = retryAfterSeconds;
    this.origin = origin;
  }
}

// D-12, F-4: Monobank answered 403 with something other than a JSON error object, which most likely
// signals an IP block (not certain: the live bodies are unverified). The seconds are the locally
// configured cooldown, not a claim about how long Monobank's block lasts.
export class IpBlockedError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('Monobank IP block.');
    this.name = 'IpBlockedError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// D-21, F-10: Monobank rejected the personal token (HTTP 401, or HTTP 403 with a JSON object body).
// The message is constant: nothing from the response or the token ever goes into it.
export class AuthError extends Error {
  constructor() {
    super('Monobank rejected the token.');
    this.name = 'AuthError';
  }
}

export class MalformedResponseError extends Error {
  constructor() {
    super('Malformed Monobank response.');
    this.name = 'MalformedResponseError';
  }
}

// D-20: an invalid get_statement input, found before anything was sent to Monobank. The message is
// constant; toToolError builds the model-facing text from the kind alone. `todayKyiv` is kept only
// when it looks like a locally computed YYYY-MM-DD date and `requestedSeconds` only when it is a safe
// non-negative integer, so nothing else (an input string, an upstream body) can ever reach a text.
export type StatementInputKind =
  | 'bad-from'
  | 'bad-to'
  | 'from-in-future'
  | 'from-not-before-to'
  | 'before-floor'
  | 'range-too-long'
  | 'account-default'
  | 'account-format'
  | 'account-unknown'
  | 'bad-limit'
  | 'bad-offset';

export interface StatementInputDetails {
  readonly todayKyiv?: string;
  readonly requestedSeconds?: number;
}

export class StatementInputError extends Error {
  readonly kind: StatementInputKind;
  readonly todayKyiv: string | undefined;
  readonly requestedSeconds: number | undefined;

  constructor(kind: StatementInputKind, details: StatementInputDetails = {}) {
    super('Invalid statement input.');
    this.name = 'StatementInputError';
    this.kind = kind;
    const { todayKyiv, requestedSeconds } = details;
    this.todayKyiv =
      typeof todayKyiv === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayKyiv)
        ? todayKyiv
        : undefined;
    this.requestedSeconds =
      typeof requestedSeconds === 'number' &&
      Number.isSafeInteger(requestedSeconds) &&
      requestedSeconds >= 0
        ? requestedSeconds
        : undefined;
  }
}

// F4: Monobank answered HTTP 400 on the statement endpoint. A separate class that does NOT extend
// UpstreamError, so the client's stale fallback (which matches UpstreamError) can never serve stale
// data for a request Monobank will never accept.
export class StatementRejectedError extends Error {
  constructor() {
    super('Monobank rejected the statement request.');
    this.name = 'StatementRejectedError';
  }
}

export const MALFORMED_RESPONSE_TEXT =
  "Monobank returned a response this server could not understand. Details are in the server's stderr log. Try again later.";

export const AUTH_ERROR_TEXT =
  'Monobank rejected the personal token (HTTP 401, or HTTP 403 with an error body). ' +
  "Ask the user to check MONOBANK_TOKEN: it must be a valid personal token from https://api.monobank.ua/ set in this server's configuration, then restart the server. " +
  'Do not retry, and never ask the user to paste the token into the chat.';

export const STATEMENT_REJECTED_TEXT =
  'Monobank rejected this statement request (HTTP 400): it did not accept the account id or the date range, ' +
  "for example an id that is not one of this user's accounts or jars, or a range that starts before the account was opened. " +
  'Do not repeat the same call. Check the id with get_client_info and the dates, then try once with corrected values ' +
  `(Monobank documents ${String(DOCUMENTED_LIMITS.statement.requests)} request per ${String(DOCUMENTED_LIMITS.statement.perSeconds)} seconds for statements).`;

export const CONFIG_ERROR_TEXT =
  'MONOBANK_TOKEN is not set, so this tool cannot reach Monobank. Ask the user to set it. ' +
  'Claude Desktop: add a "env" entry named MONOBANK_TOKEN to this server\'s entry in claude_desktop_config.json, then fully restart Claude Desktop. ' +
  "Claude Code: export MONOBANK_TOKEN in the shell first, then run `claude mcp add monobank -e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}' -- npx -y @bateikoed/monobank-mcp` " +
  'with the single quotes so the token is read from the shell and never typed into the command. ' +
  'A personal token comes from the Monobank API site (https://api.monobank.ua/). ' +
  'Never ask the user to paste the token into the chat.';

export const INTERNAL_ERROR_TEXT =
  "Internal error in monobank-mcp. Nothing was sent to Monobank. Details are in the server's stderr log.";

function plural(count: number, unit: string): string {
  return `${String(count)} ${unit}${count === 1 ? '' : 's'}`;
}

// Splits a non-negative integer of seconds into days, hours, minutes and seconds with integer
// division (no floating point), naming only the non-zero parts: "31 days, 1 hour and 1 second".
function spanText(totalSeconds: number): string {
  const days = Math.trunc(totalSeconds / 86_400);
  const hours = Math.trunc((totalSeconds % 86_400) / 3_600);
  const minutes = Math.trunc((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(plural(days, 'day'));
  if (hours > 0) parts.push(plural(hours, 'hour'));
  if (minutes > 0) parts.push(plural(minutes, 'minute'));
  if (seconds > 0) parts.push(plural(seconds, 'second'));
  if (parts.length === 0) return '0 seconds';
  const last = parts.pop();
  return parts.length > 0 ? `${parts.join(', ')} and ${String(last)}` : String(last);
}

// D-20: static, fix-oriented text per kind. Only numbers our own code computed and the locally
// computed Kyiv date are interpolated; err.message is never read.
function statementInputText(err: StatementInputError): string {
  const { requests, perSeconds, maxRangeSeconds } = DOCUMENTED_LIMITS.statement;
  const today = err.todayKyiv === undefined ? '' : ` Today in Kyiv is ${err.todayKyiv}.`;
  const sent = ' Nothing was sent to Monobank.';
  switch (err.kind) {
    case 'range-too-long': {
      const requested =
        err.requestedSeconds === undefined
          ? 'The requested range is too long.'
          : `The requested range is ${String(err.requestedSeconds)} seconds (${spanText(err.requestedSeconds)}), which is too long.`;
      return (
        `${requested} Monobank allows at most ${String(maxRangeSeconds)} seconds (${spanText(maxRangeSeconds)}) per statement request. ` +
        'Split it into ranges of at most 31 days and call get_statement once per range, ' +
        `waiting ${String(perSeconds)} seconds between calls (Monobank documents ${String(requests)} request per ${String(perSeconds)} seconds for statements); never call it in a loop.` +
        today +
        sent
      );
    }
    case 'bad-from':
      return (
        'The from value was not understood. Pass from as a Kyiv date (YYYY-MM-DD), a Kyiv local time (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss), ' +
        'an ISO instant with Z or an offset (for example 2026-11-20T09:15:42Z), or Unix seconds. ' +
        'A date alone means the start of that day in Kyiv.' +
        today +
        sent
      );
    case 'bad-to':
      return (
        'The to value was not understood. Pass to as a Kyiv date (YYYY-MM-DD), a Kyiv local time (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss), ' +
        'an ISO instant with Z or an offset (for example 2026-11-20T09:15:42Z), or Unix seconds. ' +
        'A date alone means the end of that day in Kyiv. Omit to to mean now.' +
        today +
        sent
      );
    case 'from-in-future':
      return (
        'The from value is in the future, and Monobank only has past transactions. Use a past date or time for from.' +
        today +
        sent
      );
    case 'from-not-before-to':
      return (
        'The from value must be earlier than to (a to in the future counts as now). Swap them or pick a wider range.' +
        today +
        sent
      );
    case 'before-floor':
      return (
        `The from value is before ${STATEMENT_FLOOR.kyivDate}, the earliest Kyiv date this server accepts. ` +
        `Use a from on or after ${STATEMENT_FLOOR.kyivDate}.` +
        today +
        sent
      );
    case 'account-default':
      return (
        'The account value "0" (Monobank\'s default account) is not accepted: for users with several accounts it can silently return only part of their transactions. ' +
        'Call get_client_info and pass the id of one account or jar.' +
        sent
      );
    case 'account-format':
      return (
        'The account value is not a valid id. Pass an id exactly as get_client_info lists it ' +
        "(letters, digits, '-' and '_', at most 64 characters)." +
        sent
      );
    case 'account-unknown':
      return (
        'That account id is not among the accounts and jars in the client info this server already has. ' +
        'Call get_client_info and use an id from its output.' +
        sent
      );
    case 'bad-limit':
      return (
        `limit must be a whole number from 1 to ${String(STATEMENT_INPUT.maxLimit)}; the default is ${String(STATEMENT_INPUT.defaultLimit)}. ` +
        'It only chooses how many of the already-fetched rows are shown.' +
        sent
      );
    case 'bad-offset':
      return (
        `offset must be a whole number from 0 to ${String(STATEMENT_INPUT.maxOffset)}. ` +
        'Pass the nextOffset value from the previous result, or omit offset for 0.' +
        sent
      );
  }
}

export function toToolError(err: unknown): string {
  if (err instanceof StatementInputError) return statementInputText(err);
  if (err instanceof StatementRejectedError) return STATEMENT_REJECTED_TEXT;
  if (err instanceof ConfigError) return CONFIG_ERROR_TEXT;
  if (err instanceof NotImplementedError) {
    return `${err.tool} is not implemented yet in this build. Nothing was requested from Monobank.`;
  }
  if (err instanceof MalformedResponseError) return MALFORMED_RESPONSE_TEXT;
  if (err instanceof AuthError) return AUTH_ERROR_TEXT;
  if (err instanceof RateLimitedError && err.origin === 'local') {
    // F-5, D-25: only numbers our own code computed are interpolated.
    const { requests, perSeconds } = DOCUMENTED_LIMITS.clientInfo;
    return (
      "This server's own rate limiter stopped the call before anything reached Monobank (nothing was sent). " +
      `Monobank documents ${String(requests)} request per ${String(perSeconds)} seconds for client info and for statements. ` +
      `retryAfterSeconds: ${String(err.retryAfterSeconds)}. ` +
      'Do not call this tool again before then and never in a loop; tell the user or answer from earlier results.'
    );
  }
  if (err instanceof RateLimitedError) {
    return (
      'Monobank is rate limiting requests (HTTP 429). ' +
      `retryAfterSeconds: ${String(err.retryAfterSeconds)}. ` +
      'Do not call this tool again before then and never in a loop; tell the user or answer from earlier results.'
    );
  }
  if (err instanceof IpBlockedError) {
    const seconds = String(err.retryAfterSeconds);
    return (
      "Monobank answered HTTP 403, which usually means it is blocking requests from this machine's IP address. " +
      `This server will not call Monobank again for ${seconds} seconds (retryAfterSeconds: ${seconds}). ` +
      'If MONOBANK_TOKEN was just changed, restarting the server clears this local pause. ' +
      'Do not retry; tell the user.'
    );
  }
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
