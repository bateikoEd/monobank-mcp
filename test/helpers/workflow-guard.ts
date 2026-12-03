// A small line-oriented scanner for GitHub Actions workflow files, shared by the ci.yml guard
// (test/unit/ci-workflow.test.ts) and the release.yml guard (plan 06-06). It reads the workflow as
// text, so no YAML dependency is needed, and it understands exactly what the guards need:
//
// - every expression opener, with the YAML key of its line, the parent key, the job, and whether it
//   sits inside run code (a run block scalar or a continuation line of a run value). GitHub
//   substitutes expressions into the whole run string before the shell sees it, so a comment line
//   inside a run block counts, while a YAML comment outside any block does not.
// - the top-level and the per-job permissions maps, the triggers under on:, every uses line, and a
//   slice of lines per job.
//
// It is not a YAML parser. It handles the block style this repository writes (two-space indents,
// "- key:" list items, block scalars, single-line flow lists and maps for permissions and triggers).

export interface ExpressionUse {
  /** The expression body between the delimiters, trimmed. */
  expr: string;
  /** The key of the line the expression sits on ('run' for any run code). */
  key: string;
  /** The nearest enclosing key with a smaller indent ('' at top level). */
  parentKey: string;
  /** The job id the line belongs to ('' outside jobs). */
  job: string;
  /** True inside a run block scalar or a continuation line of a run value. */
  inRunBlock: boolean;
  /** 1-based line number. */
  line: number;
  /** The raw line. */
  text: string;
}

export interface UsesLine {
  job: string;
  /** The raw value of the uses key, trimmed, including any trailing version comment. */
  ref: string;
  line: number;
}

export interface JobScan {
  permissions: Record<string, string>;
  /** Every line from the job header up to the next top-level key. */
  lines: string[];
}

export interface WorkflowScan {
  expressions: ExpressionUse[];
  topPermissions: Record<string, string>;
  jobs: Record<string, JobScan>;
  triggers: string[];
  uses: UsesLine[];
}

// An unterminated opener runs to the end of the line, so it is reported rather than dropped.
const EXPRESSION = /\$\{\{(.*?)(?:\}\}|$)/g;
const KEY_LINE = /^("[^"]*"|'[^']*'|[A-Za-z0-9_][A-Za-z0-9_.-]*):(?:\s+(.*))?$/;
const BLOCK_INDICATOR = /^[|>][+-]?\d*[+-]?(?:\s+#.*)?$/;

interface KeyFrame {
  indent: number;
  key: string;
}

interface OpenScalar {
  indent: number;
  key: string;
  parentKey: string;
}

function unquote(key: string): string {
  const first = key[0];
  return (first === '"' || first === "'") && key.endsWith(first) ? key.slice(1, -1) : key;
}

function stripComment(value: string): string {
  return value.replace(/\s+#.*$/, '').trim();
}

/** `[a, b]` to ['a', 'b']; a bare scalar to [scalar]. */
function parseFlowList(value: string): string[] {
  const text = stripComment(value);
  const inner = text.startsWith('[') && text.endsWith(']') ? text.slice(1, -1) : text;
  return inner
    .split(',')
    .map((item) => unquote(item.trim()))
    .filter((item) => item !== '');
}

/** `{ a: b, c: d }` to a map; any other scalar to { '*': scalar } (for example read-all). */
function parsePermissionsValue(value: string): Record<string, string> {
  const text = stripComment(value);
  if (!(text.startsWith('{') && text.endsWith('}'))) return { '*': text };
  const map: Record<string, string> = {};
  for (const pair of text.slice(1, -1).split(',')) {
    const separator = pair.indexOf(':');
    if (separator === -1) continue;
    map[unquote(pair.slice(0, separator).trim())] = pair.slice(separator + 1).trim();
  }
  return map;
}

export function scanWorkflow(text: string): WorkflowScan {
  const expressions: ExpressionUse[] = [];
  const jobs: Record<string, JobScan> = {};
  const uses: UsesLine[] = [];
  const triggers: string[] = [];
  let topPermissions: Record<string, string> = {};

  const stack: KeyFrame[] = [];
  let topKey = '';
  let job = '';
  let currentJob: JobScan | undefined;
  let scalar: OpenScalar | null = null;

  const record = (
    raw: string,
    lineNumber: number,
    key: string,
    parentKey: string,
    inRunBlock: boolean,
  ): void => {
    for (const match of raw.matchAll(EXPRESSION)) {
      expressions.push({
        expr: (match[1] ?? '').trim(),
        key,
        parentKey,
        job,
        inRunBlock,
        line: lineNumber,
        text: raw,
      });
    }
  };

  const handle = (raw: string, lineNumber: number): void => {
    const trimmed = raw.trim();
    const indent = raw.length - raw.trimStart().length;

    // Inside a block scalar or after a plain value: blank lines and deeper lines belong to it.
    if (scalar !== null) {
      if (trimmed === '') return;
      if (indent > scalar.indent) {
        record(raw, lineNumber, scalar.key, scalar.parentKey, scalar.key === 'run');
        return;
      }
      scalar = null;
    }
    if (trimmed === '' || trimmed.startsWith('#')) return;

    const body = trimmed.startsWith('- ') ? trimmed.slice(2).trimStart() : trimmed;
    const keyIndent = indent + (trimmed.length - body.length);
    const match = KEY_LINE.exec(body);

    if (match === null) {
      // A list scalar or a flow continuation: attribute it to the nearest key.
      record(raw, lineNumber, stack.at(-1)?.key ?? '', stack.at(-2)?.key ?? '', false);
      return;
    }

    const key = unquote(match[1] ?? '');
    const value = (match[2] ?? '').trim();
    while ((stack.at(-1)?.indent ?? -1) >= keyIndent) stack.pop();
    const parent = stack.at(-1);
    const parentKey = parent?.key ?? '';
    const parentIndent = parent?.indent ?? -1;
    stack.push({ indent: keyIndent, key });

    if (keyIndent === 0) {
      topKey = key;
      job = '';
      currentJob = undefined;
    } else if (topKey === 'jobs' && keyIndent === 2) {
      job = key;
      currentJob = { permissions: {}, lines: [] };
      jobs[key] = currentJob;
    }

    if (key === 'permissions' && value !== '') {
      if (keyIndent === 0) topPermissions = parsePermissionsValue(value);
      else if (currentJob !== undefined && keyIndent === 4) {
        currentJob.permissions = parsePermissionsValue(value);
      }
    } else if (parentKey === 'permissions' && value !== '') {
      if (parentIndent === 0) topPermissions[key] = stripComment(value);
      else if (currentJob !== undefined && parentIndent === 4) {
        currentJob.permissions[key] = stripComment(value);
      }
    }

    if (key === 'on' && keyIndent === 0 && value !== '') triggers.push(...parseFlowList(value));
    else if (parentKey === 'on' && parentIndent === 0 && keyIndent === 2) triggers.push(key);

    if (key === 'uses') uses.push({ job, ref: value, line: lineNumber });

    record(raw, lineNumber, key, parentKey, false);

    if (BLOCK_INDICATOR.test(value) || (value !== '' && !value.startsWith('#'))) {
      scalar = { indent: keyIndent, key, parentKey };
    }
  };

  const lines = text.split('\n');
  // A trailing newline yields one empty last element, which is not a line of the file.
  if (lines.at(-1) === '') lines.pop();
  lines.forEach((raw, index) => {
    handle(raw, index + 1);
    if (currentJob !== undefined) currentJob.lines.push(raw);
  });

  return { expressions, topPermissions, jobs, triggers, uses };
}
