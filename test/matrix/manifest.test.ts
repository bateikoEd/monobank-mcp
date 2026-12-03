import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCENARIOS, TOOLS, type BodySpec, type Scenario, type Tool } from './cells.js';
import { readExpectedTools } from './expected-tools.js';
import { MANIFEST } from './manifest.js';

// D-01: the completeness gate. Pure data checks, no spawn. A missing scenario, an empty N/A reason,
// a covered cell with no run, a run with no expected fragment or a fixture path that does not exist
// fails `npm test`.

// From the research gap audit: the only N/A cells, pinned so one cannot be added quietly.
const EXPECTED_NA: Record<Tool, readonly Scenario[]> = {
  get_client_info: ['500-item', 'hold'],
  get_currency_rates: ['500-item', 'foreign-currency', 'hold', 'jar', 'credit-card'],
  get_net_worth: ['500-item', 'hold'],
  get_statement: [],
};

function fixtureBodies(body: BodySpec): { dir: string; name: string }[] {
  return body.kind === 'fixture' ? [{ dir: body.dir, name: body.name }] : [];
}

const present = TOOLS.map((tool) => ({ tool, column: MANIFEST[tool] }));

describe('matrix manifest', () => {
  it('names the ten TEST-03 scenarios in order', () => {
    expect([...SCENARIOS]).toEqual([
      'normal',
      '500-item',
      'foreign-currency',
      'hold',
      'jar',
      'credit-card',
      'hostile-text',
      '429',
      '403',
      'malformed',
    ]);
  });

  it('lists the same tools as expected-tools.json', () => {
    expect([...TOOLS].sort()).toEqual([...readExpectedTools()].sort());
  });

  it('has exactly one column per tool in expected-tools.json (D-01, D-08)', () => {
    expect(Object.keys(MANIFEST).sort()).toEqual([...TOOLS].sort());
    expect(Object.keys(MANIFEST).sort()).toEqual([...readExpectedTools()].sort());
  });

  it('has exactly 31 covered cells and 9 N/A cells out of 40 (D-01)', () => {
    const cells = present.flatMap(({ column }) => SCENARIOS.map((scenario) => column[scenario]));
    expect(cells.length).toBe(40);
    expect(cells.filter((cell) => cell.kind === 'covered').length).toBe(31);
    expect(cells.filter((cell) => cell.kind === 'na').length).toBe(9);
  });

  describe.each(present)('$tool', ({ tool, column }) => {
    it('has exactly the ten scenario keys', () => {
      expect(Object.keys(column).sort()).toEqual([...SCENARIOS].sort());
    });

    it('gives every N/A cell a reason of at least 10 characters', () => {
      for (const scenario of SCENARIOS) {
        const cell = column[scenario];
        if (cell.kind === 'na') {
          expect(cell.reason.trim().length, `${tool} / ${scenario}`).toBeGreaterThanOrEqual(10);
        }
      }
    });

    it('gives every covered cell runs with unique names and expected fragments', () => {
      for (const scenario of SCENARIOS) {
        const cell = column[scenario];
        if (cell.kind !== 'covered') continue;
        const label = `${tool} / ${scenario}`;
        expect(cell.runs.length, label).toBeGreaterThan(0);
        const names = cell.runs.map((run) => run.name);
        expect(new Set(names).size, `${label}: run names are unique`).toBe(names.length);
        for (const run of cell.runs) {
          expect(run.contains.length, `${label} / ${run.name}`).toBeGreaterThan(0);
          for (const fragment of run.contains) {
            expect(
              fragment.trim().length,
              `${label} / ${run.name}: empty fragment`,
            ).toBeGreaterThan(0);
          }
          expect(run.routes.length, `${label} / ${run.name}: routes`).toBeGreaterThan(0);
        }
      }
    });

    it('points every fixture body at a file that exists', () => {
      for (const scenario of SCENARIOS) {
        const cell = column[scenario];
        if (cell.kind !== 'covered') continue;
        for (const run of cell.runs) {
          for (const route of run.routes) {
            for (const { dir, name } of fixtureBodies(route.body)) {
              const path = fileURLToPath(new URL(`../fixtures/${dir}/${name}`, import.meta.url));
              expect(existsSync(path), `missing fixture ${dir}/${name}`).toBe(true);
            }
          }
        }
      }
    });

    it('has exactly the N/A cells from the research audit', () => {
      const naScenarios = SCENARIOS.filter((scenario) => column[scenario].kind === 'na');
      expect(naScenarios).toEqual([...EXPECTED_NA[tool]]);
    });
  });
});
