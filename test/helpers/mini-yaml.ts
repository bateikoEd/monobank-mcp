// A parser for the small YAML subset this repository writes in configuration files (a map tree,
// block sequences of maps or scalars, single-line flow lists, plain and quoted scalars, comments).
// It exists so a test can read .github/dependabot.yml as data instead of matching its text, without
// adding a YAML dependency. Anything outside the subset (anchors, block scalars, multi-document
// files, flow maps) throws rather than being guessed at.

export type YamlValue = string | YamlValue[] | { [key: string]: YamlValue };

interface Line {
  indent: number;
  text: string;
  number: number;
}

function unquote(value: string): string {
  const first = value[0];
  if ((first === '"' || first === "'") && value.endsWith(first) && value.length >= 2) {
    return value.slice(1, -1);
  }
  return value;
}

function scalar(raw: string, number: number): YamlValue {
  const value = raw.trim();
  if (/^[&*!|>{]/.test(value) && !/^\*$/.test(value)) {
    throw new Error(`line ${String(number)}: unsupported YAML ${value}`);
  }
  if (value.startsWith('[')) {
    if (!value.endsWith(']')) throw new Error(`line ${String(number)}: unterminated flow list`);
    const inner = value.slice(1, -1).trim();
    return inner === '' ? [] : inner.split(',').map((item) => unquote(item.trim()));
  }
  return unquote(value);
}

function tokenize(text: string): Line[] {
  const lines: Line[] = [];
  text.split('\n').forEach((raw, index) => {
    const withoutComment = raw.replace(/(^|\s)#.*$/, '');
    if (withoutComment.trim() === '') return;
    if (
      withoutComment
        .slice(0, withoutComment.length - withoutComment.trimStart().length)
        .includes('\t')
    ) {
      throw new Error(`line ${String(index + 1)}: tab indentation`);
    }
    lines.push({
      indent: withoutComment.length - withoutComment.trimStart().length,
      text: withoutComment.trim(),
      number: index + 1,
    });
  });
  return lines;
}

function parseBlock(lines: Line[], start: number, indent: number): [YamlValue, number] {
  const first = lines[start];
  if (first === undefined) throw new Error('unexpected end of input');
  return first.text.startsWith('- ') || first.text === '-'
    ? parseSequence(lines, start, indent)
    : parseMap(lines, start, indent);
}

function parseSequence(lines: Line[], start: number, indent: number): [YamlValue, number] {
  const items: YamlValue[] = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (line?.indent !== indent || !(line.text.startsWith('- ') || line.text === '-')) break;
    const rest = line.text.slice(1).trim();
    if (rest === '') {
      const [value, next] = parseBlock(lines, index + 1, lines[index + 1]?.indent ?? indent + 2);
      items.push(value);
      index = next;
    } else if (/^[^\s'"[][^:]*:(\s|$)/.test(rest)) {
      // A map item: its first key sits two columns in, and so do the keys that follow.
      const virtual: Line[] = [
        { indent: indent + 2, text: rest, number: line.number },
        ...lines.slice(index + 1),
      ];
      const [value, consumed] = parseMap(virtual, 0, indent + 2);
      items.push(value);
      index = index + consumed;
    } else {
      items.push(scalar(rest, line.number));
      index += 1;
    }
  }
  return [items, index];
}

function parseMap(lines: Line[], start: number, indent: number): [YamlValue, number] {
  const map: Record<string, YamlValue> = {};
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (line === undefined || line.indent < indent) break;
    if (line.indent > indent) throw new Error(`line ${String(line.number)}: unexpected indent`);
    if (line.text.startsWith('- ')) break;
    const match = /^("[^"]*"|'[^']*'|[^\s:'"][^:]*?):(?:\s+(.*))?$/.exec(line.text);
    if (match === null) throw new Error(`line ${String(line.number)}: not a key: ${line.text}`);
    const key = unquote(match[1] ?? '');
    const value = (match[2] ?? '').trim();
    if (key in map) throw new Error(`line ${String(line.number)}: duplicate key ${key}`);
    if (value !== '') {
      map[key] = scalar(value, line.number);
      index += 1;
    } else {
      const next = lines[index + 1];
      if (next !== undefined && next.indent > indent) {
        const [child, after] = parseBlock(lines, index + 1, next.indent);
        map[key] = child;
        index = after;
      } else {
        map[key] = '';
        index += 1;
      }
    }
  }
  return [map, index];
}

export function parseYaml(text: string): YamlValue {
  const lines = tokenize(text);
  const first = lines[0];
  if (first === undefined) return {};
  const [value, end] = parseBlock(lines, 0, first.indent);
  if (end !== lines.length) {
    throw new Error(`line ${String(lines[end]?.number ?? 0)}: could not parse the rest`);
  }
  return value;
}
