# Quick task 261203-ahv: Fix Phase 4 security audit findings F1-F4 and F6

User request (verbatim intent): Fix the Phase 4 security audit follow-ups from `.planning/phases/04-statements/04-SECURITY.md` (F1 to F4 and F6; F5 was already handled by the Nyquist audit in `test/unit/dates-lazy.test.ts`).

## Tasks

1. **F1 (T-04-02), ISO-instant calendar validation in `src/domain/dates.ts`.** ISO-instant and offset date-time inputs must get strict calendar and time-component validation (year, month, day-of-month, leap years, hour 00 to 23) BEFORE `Date.parse`. These must be rejected immediately, without rolling over, without spending a 60 s limiter slot and without any request: `2026-02-30T00:00:00Z`, `2026-02-30T00:00:00+02:00`, `2026-04-31T10:00Z`, `2026-01-01T24:00:00Z`. Add unit tests for at least those four rejected cases (and valid-case regressions, for example a real leap day). Preserve the lazy Kyiv `Intl.DateTimeFormat` behaviour (`test/unit/dates-lazy.test.ts` must keep passing).
2. **F4, path validation before limiter acquire.** In `src/monobank/client.ts` the statement loader calls `acquire` before `statementPath` validates the path. Reorder so the path is built and validated first. Add or update a unit test proving `acquire` is not called (no slot spent, no fetch) on an invalid path.
3. **F3, wrong "Nothing was sent" text.** On a runtime without time-zone data, a range given as Unix seconds or a Z instant passes `planRange` without the formatter, the request IS sent, and the renderer then throws; the error text says "Nothing was sent to Monobank", which is untrue on that path. Fix either by touching the formatter in `run()` (for example `formatKyivDate(nowMs)`) before `getStatement` so the failure happens before anything is sent (preferred, keeps the text true), or by correcting the text. Add a test with a stub that proves the chosen behaviour.
4. **F6, `runNodeScript` environment.** In `test/helpers/spawn.ts`, `runNodeScript` spawns with the inherited `process.env`. Pass an explicit minimal env (for example `{ PATH }` only) so no parent secrets leak by default. Keep its callers passing.
5. **F2 and audit artifacts.** Fix row S8 in `.planning/phases/04-statements/04-LIVE-VERIFICATION.md` (it says the server's own limiter will normally answer "nothing was sent" for `get_statement` right after `get_client_info`; the buckets are separate, so that call does send one statement request). Update `.planning/phases/04-statements/04-SECURITY.md`: mark T-04-02 closed, mark follow-ups F1 to F4 and F6 resolved (keep F5 as resolved by the Nyquist audit), update the audit trail row and counts (30 threats, 30 closed). Update `.planning/phases/04-statements/04-VALIDATION.md` audit-additions note so F1 to F4 and F6 read as resolved.

## Acceptance criteria

- The four ISO inputs are rejected in `src/domain/dates.ts` before `Date.parse`, before any limiter acquire or network call, with automated tests.
- Path validation runs strictly before `acquire`.
- The missing-time-zone-data path no longer falsely claims nothing was sent.
- `runNodeScript` does not pass the raw inherited environment.
- S8 wording fixed, 04-SECURITY.md and 04-VALIDATION.md updated.
- With `MONOBANK_TOKEN` unset: typecheck, lint, format:check, build, `npm run smoke` and all tests pass (894 existing plus the new regression tests).

## Safety rules

- NEVER use a real Monobank token; no test or command may send a token to the real api.monobank.ua; run every command with `env -u MONOBANK_TOKEN`; every e2e spawn goes through `createServerTransport` or `runRawSession`.
- Do not edit `.claude/CLAUDE.md`, `.planning/config.json`, `.planning/state.json`. Do not run `claude mcp add`.
- Do not write the literal phrase used in prompt-injection examples into any file (a write hook flags it); do not edit `test/unit/text.test.ts`.
- Modifying `src/` touches verified Phase 4 code: the orchestrator will re-run Phase 4 verification after this task, so do NOT edit 04-VERIFICATION.md.
