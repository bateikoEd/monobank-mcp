---
phase: 05-hardening-and-ci-gate
reviewed: 2026-12-03T00:00:00Z
depth: standard
files_reviewed: 17
files_reviewed_list:
  - .github/workflows/ci.yml
  - package.json
  - scripts/pack-check.mjs
  - scripts/smoke.mjs
  - test/e2e/expected-tools.test.ts
  - test/e2e/matrix.test.ts
  - test/matrix/cells.ts
  - test/matrix/expected-tools.json
  - test/matrix/expected-tools.ts
  - test/matrix/get-client-info.cells.ts
  - test/matrix/get-currency-rates.cells.ts
  - test/matrix/get-net-worth.cells.ts
  - test/matrix/get-statement.cells.ts
  - test/matrix/manifest.test.ts
  - test/matrix/manifest.ts
  - test/unit/ci-workflow.test.ts
  - test/unit/currency.test.ts
findings:
  critical: 0
  warning: 4
  info: 4
  total: 8
  necessity: 0
status: issues_found
---

# Phase 5: Code Review Report

**Reviewed:** 2026-12-03
**Depth:** standard
**Files Reviewed:** 17
**Status:** issues_found

## Summary

I reviewed the CI workflow, both gate scripts, the fixture matrix and its drivers, the workflow guard test and the currency test. I read the necessity rubric and found no necessity findings. The `smoke.mjs` refusal of `MONOBANK_TOKEN` duplicates the PATH-and-HOME-only child env. That is deliberate defense in depth, so it is not a finding.

Token handling is sound:
- Neither script passes `process.env` to a child.
- `ci.yml` has no secrets and no token.
- The workflow is `contents: read` with `persist-credentials: false`.
- Expressions are routed through `env`.
- Test spawns go through `assertSafeChildEnv`.

I found no token leak path.

The defects are reliability and vacuity problems:
- A stream-truncation race in how the scripts and test spawner collect child output. It can make the smoke gate flaky and weaken the matrix leak assertions.
- A process-cleanup gap from `detached: true` combined with timeout-only killing.
- A pack-check path that can pass vacuously.
- Holes in the workflow guard test.

## Warnings

### WR-01: Child output is collected on `exit`, not `close`, so trailing stdout and stderr can be lost

**File:** `scripts/smoke.mjs:129` (also `test/helpers/spawn.ts:97` and `:138`, which the matrix tests depend on)
**Issue:** Node emits `exit` when the process ends, but the stdio pipes can still hold unread data. `smoke.mjs` resolves its promise in the `exit` handler and then parses `stdout` as JSON, so a late chunk gives a truncated document. That surfaces as a spurious "stdout is not JSON" failure that depends on timing. This is a flaky CI gate.

`runRawSession` has the same race on `stderr`. `matrix.test.ts` asserts the canary and `MARKER` are absent from `stderr`, so a stderr write that lands after `exit` is silently not checked. The no-leak assertion can pass vacuously in exactly the case it exists to catch.

`pack-check.mjs` already does this correctly with `child.on('close', ...)`.
**Fix:** Use `close` in all three places.
```js
child.on('close', (code) => {
  clearTimeout(timer);
  // ...same body
  resolve({ code, stdout, stderr });
});
```

### WR-02: Detached process groups are only reaped on timeout, so signals and early exits leak processes and temp directories

**File:** `scripts/pack-check.mjs:75-119`, `:287-290`, `:293-303`; `scripts/smoke.mjs:108-124`
**Issue:** Both scripts spawn children with `detached: true`, so the children leave the script's process group. They kill the group only in the timeout branch. Three consequences:
- **Signals.** If the script gets SIGINT or SIGTERM (a local Ctrl-C, or a CI cancel under `cancel-in-progress`), Node dies without running `finally`. The npm, npx and Inspector groups keep running until their own timeouts (up to 120-180 s). pack-check also leaves three `monobank-pack-check-*` directories in the temp dir.
- **Normal or failed exit.** After a normal or failed exit, grandchildren are never reaped. In the pack-check handshake child, the failure path calls `process.exit(1)` without closing the transport, so the npx and server grandchildren depend on stdin EOF to stop.
- **`child.pid`.** `process.kill(-child.pid)` is not guarded when `pid` is undefined. The `try/catch` swallows the resulting TypeError, so this is only noise.

**Fix:**
- Register `SIGINT` and `SIGTERM` handlers that kill every tracked group, remove the temp directories, and then exit.
- Track live groups in a `Set`.
- Kill the group in the `close` handler as well.
```js
const groups = new Set();
// on spawn: groups.add(child.pid); on close: kill(-pid) in try/catch, then groups.delete(pid)
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    for (const pid of groups) try { process.kill(-pid, 'SIGKILL'); } catch {}
    // rm temp dirs synchronously, then:
    process.exit(130);
  });
}
```

### WR-03: pack-check can pass vacuously on an empty or malformed expected-tools file

**File:** `scripts/pack-check.mjs:278-282` (compare `scripts/smoke.mjs:151-157`)
**Issue:** The expected list is `JSON.parse(...).sort()` with no shape validation. If the file is `[]` (via `--expected` or a bad edit) and the installed bin lists no tools, `JSON.stringify([]) === JSON.stringify([])` and the check prints "passed". A non-array value crashes with an opaque TypeError reported as "unexpected error". `smoke.mjs` validates strings but also accepts `[]`. There the later per-tool calls would still fail, so it is not vacuous, but the empty-list case should be rejected explicitly.
**Fix:**
```js
const parsed = JSON.parse(readFileSync(EXPECTED_TOOLS_PATH, 'utf8'));
if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every((n) => typeof n === 'string')) {
  fail('bad expected tools file', `${EXPECTED_TOOLS_PATH} must be a non-empty JSON array of strings`);
}
const expected = [...parsed].sort();
```
Apply the same non-empty requirement in `smoke.mjs` `loadExpectedTools`.

### WR-04: The workflow guard test does not cover block-scalar `run:` steps

**File:** `test/unit/ci-workflow.test.ts:54-65`
**Issue:** Two gaps let the guard be bypassed.
- **Block scalars.** The "no interpolation into the shell" check examines only lines that start with `run:`. A multi-line `run: |` step whose body contains `${{ ... }}` is not inspected.
- **Allowlist.** The expression allowlist contains `github.ref`, which is attacker-controlled (the branch name). It is safe inside the concurrency group today, but the allowlist does not restrict where an allowlisted expression may appear. A future `run: |` block containing `echo ${{ github.ref }}` would pass this guard and be a script-injection hole.

**Fix:** Parse step bodies, not only `run:` lines. Fail on any `${{` that is not inside an `env:` value, `with:`, `if:`, `name:`, `concurrency` or `group:` line.
```ts
const lines = workflow.split('\n');
let inRun = false, runIndent = 0;
for (const line of lines) {
  const indent = line.length - line.trimStart().length;
  if (/^\s*(- )?run:/.test(line)) { inRun = true; runIndent = indent; }
  else if (inRun && line.trim() !== '' && indent <= runIndent) inRun = false;
  if ((inRun || /^\s*(- )?run:/.test(line)) && line.includes('${{')) throw new Error(line);
}
```

## Info

### IN-01: Runtime tools are fetched unlocked in CI, and actions use mutable tags

**File:** `.github/workflows/ci.yml:25,29,47`; `scripts/smoke.mjs:19`
**Issue:**
- **Unlocked fetches.** `npx --yes publint@^0.3.25` and `npx --yes @modelcontextprotocol/inspector@^2` pull whatever the newest matching release is at run time. A compromised release would execute in the job.
- **Mutable action tags.** The actions are pinned to mutable major tags (`@v7`).

The blast radius is limited today: `contents: read`, no secrets, and `persist-credentials: false`. CLAUDE.md prescribes these ranges and tags.

`ci-workflow.test.ts:74-75` asserts the literal substrings `actions/checkout@v7` and `actions/setup-node@v7`. Moving to full-SHA pins with a `# v7` comment would therefore fail the test, so the test blocks that hardening. Phase 6 will add a publish job to the same workflow. Keep that job's `id-token: write` strictly job-level and make sure it does not depend on these unlocked fetches.
**Fix:**
- Add `publint` to `devDependencies` (CLAUDE.md already lists it there).
- Pin the Inspector to an exact version or add it as a devDependency.
- Relax the test to a regex such as `/uses: actions\/checkout@(v7|[0-9a-f]{40})/`.

### IN-02: The smoke `get_statement` call has an unpinned `from` with an open `to`

**File:** `scripts/smoke.mjs:29`
**Issue:** `from: '2026-11-01'` with no `to` now spans more than the 31-day-and-1-hour cap (today is 2026-12-03). The smoke assertions pass only because `get_statement` checks the token before it validates the range (`src/tools/get-statement.ts`, step 1 versus step 4). If that order changes, the smoke would fail with a range error and the failure text would not name `MONOBANK_TOKEN`. The comment says the arguments must be valid, but they are valid only by ordering.
**Fix:** Pass an explicit short window (`from: '2026-11-01', to: '2026-11-02'`) so the arguments stay valid on any run date.

### IN-03: The tool count is hard-coded in a third place

**File:** `test/e2e/expected-tools.test.ts:28`
**Issue:** `expect(live).toHaveLength(4)` duplicates what `expected-tools.json` (D-08, the single source) and the matrix `TOOLS` tuple already pin. Adding a tool requires touching this assertion on top of the real sources. The line adds no coverage, because `toEqual` against the JSON already fixes the length.
**Fix:** Drop the `toHaveLength(4)` line.

### IN-04: One currency test compares the implementation with its own expression

**File:** `test/unit/currency.test.ts:99-106`
**Issue:** For the allowlisted alpha codes the test computes `display.of(alpha) ?? alpha`. That is the same logic `currencyName` is expected to implement, so it cannot fail unless ICU behaviour and the fallback diverge. It also asserts nothing when `XAD` is absent from `CURRENCIES`. Combined with `check-latest: true`, which makes the ICU data vary by Node patch, the allowlist gives weak signal.
**Fix:** Assert the invariant directly. The name is a non-empty string, and it equals the alpha code exactly when `display.of` returns `undefined`. Keep the independent `XQZ` fallback test, which is the meaningful one.

---

_Reviewed: 2026-12-03_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
