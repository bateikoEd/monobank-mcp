---
phase: "1"
slug: "walking-skeleton-and-handshake"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-02"
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 (+ `@vitest/coverage-v8` 5.1.2) |
| **Config file** | `vitest.config.ts` — Wave 0 creates it (`globalSetup` runs `npm run build` once) |
| **Quick run command** | `npx vitest run test/unit` |
| **Full suite command** | `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` |
| **Estimated runtime** | ~10 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run test/unit`
- **After every plan wave:** Run the full suite command
- **Before `/gsd-verify-work`:** Full suite green, `npm run smoke` green, `SPIKE.md` written
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Req | Behavior | Test Type | Automated Command | File Exists | Status |
|-----|----------|-----------|-------------------|-------------|--------|
| FOUND-01 | Built server handshakes (legacy and modern era), lists tool | e2e | `npx vitest run test/e2e/stdio.test.ts -t handshake` | ❌ W0 | ⬜ pending |
| FOUND-01 | Inspector CLI lists `get_client_info` | smoke | `npm run smoke` | ❌ W0 | ⬜ pending |
| FOUND-02 | Every raw stdout line is JSON-RPC (negative control included) | e2e | `npx vitest run test/e2e/stdio.test.ts -t stdout` | ❌ W0 | ⬜ pending |
| FOUND-02 | No `console.log` in `src/`; process exits on stdin close | lint / e2e | `npm run lint`; `npx vitest run test/e2e/stdio.test.ts -t "stdin close"` | ❌ W0 | ⬜ pending |
| FOUND-03 | No token: handshake OK, stderr warning, actionable `isError` | e2e | `npx vitest run test/e2e/stdio.test.ts -t "no token"` | ❌ W0 | ⬜ pending |
| FOUND-03 | `loadConfig` trims, strips quotes, empty is unset | unit | `npx vitest run test/unit/config.test.ts` | ❌ W0 | ⬜ pending |
| FOUND-04 | `instructions` non-empty with read-only, token, 60 s, `retryAfterSeconds` | e2e | `npx vitest run test/e2e/stdio.test.ts -t instructions` | ❌ W0 | ⬜ pending |
| FOUND-05 | `readOnlyHint`, object schema, described fields | e2e | `npx vitest run test/e2e/stdio.test.ts -t "tools/list"` | ❌ W0 | ⬜ pending |
| SEC-01 | Canary absent from stdout, stderr, all results | e2e | `npx vitest run test/e2e/stdio.test.ts -t canary` | ❌ W0 | ⬜ pending |
| SEC-01 | `redact()`, fatal handlers, `defineTool` catch-all, Config masking | unit | `npx vitest run test/unit` | ❌ W0 | ⬜ pending |
| TEST-02 | E2E spawns built `dist/index.js` | e2e | `npx vitest run test/e2e` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `.gitignore` additions (`node_modules/`, `coverage/`, `*.tgz`, `*.tsbuildinfo`)
- [ ] `package.json` (`"type": "module"`), `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`, lockfile
- [ ] `test/global-setup.ts`, `test/helpers/` (spawn + JSON-RPC checker with negative control), `test/e2e/stdio.test.ts`
- [ ] `test/unit/{logger,config,errors,define-tool,lifecycle}.test.ts`
- [ ] `npm install` of dev tooling (after the human-verify checkpoint)
- [ ] `SPIKE.md` template

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real Claude Desktop and Claude Code connect and list the stub | FOUND-01 | Desktop cannot be automated | Register the built `dist/index.js` with absolute `node` and `dist` paths, fully quit and relaunch Desktop, confirm the tool is listed; for Claude Code use `claude mcp add`; record versions and result in `SPIKE.md` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
