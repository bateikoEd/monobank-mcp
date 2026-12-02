// D-08, D-11: the only logging path. Writes to stderr, never stdout, and redacts the token.

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

const REDACTED = '[REDACTED]';

// D-11: header-shaped text (`X-Token: v`, `x-token=v`, `{"X-Token":"v"}`, `{ 'x-token': 'v' }`).
// Keeps the header name and the separator, replaces the value up to whitespace, a quote,
// a comma or a closing brace. Works even when the configured token is unknown.
const X_TOKEN_HEADER = /(x-token["']?\s*[:=]\s*["']?)[^\s"',}]+/gi;

export function createRedactor(token: string | undefined): (text: string) => string {
  return (text) => {
    const headerRedacted = text.replace(X_TOKEN_HEADER, `$1${REDACTED}`);
    // An empty search string would insert the replacement between every character.
    if (token === undefined || token === '') return headerRedacted;
    return headerRedacted.replaceAll(token, REDACTED);
  };
}

export function createLogger(
  token: string | undefined,
  write: (line: string) => void = (line) => {
    process.stderr.write(line);
  },
): Logger {
  const redact = createRedactor(token);
  const emit = (level: string, message: string): void => {
    write(`[monobank-mcp] ${level}: ${redact(message)}\n`);
  };
  return {
    info: (message) => {
      emit('info', message);
    },
    warn: (message) => {
      emit('warn', message);
    },
    error: (message) => {
      emit('error', message);
    },
  };
}
