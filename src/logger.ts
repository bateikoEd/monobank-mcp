// D-08, D-11: the only logging path. Writes to stderr, never stdout, and redacts the token.

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

const REDACTED = '[REDACTED]';

export function createRedactor(token: string | undefined): (text: string) => string {
  return (text) => {
    // An empty search string would insert the replacement between every character.
    if (token === undefined || token === '') return text;
    return text.replaceAll(token, REDACTED);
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
