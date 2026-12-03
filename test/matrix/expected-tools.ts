import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// D-08: test/matrix/expected-tools.json is the single tool-list source. The live tools/list of the
// built server and the matrix TOOLS tuple are both compared with it.
export function readExpectedTools(): string[] {
  const raw = readFileSync(
    fileURLToPath(new URL('./expected-tools.json', import.meta.url)),
    'utf8',
  );
  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    !parsed.every((entry): entry is string => typeof entry === 'string')
  ) {
    throw new Error('expected-tools.json must be a JSON array of strings');
  }
  return parsed;
}
