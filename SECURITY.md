# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub private vulnerability reporting:
https://github.com/bateikoEd/monobank-mcp/security/advisories/new

Do not open a public issue for a vulnerability. In the report, include the version you ran and the
steps to reproduce. Never include a real Monobank token or real account data; describe the problem
with placeholder values instead.

## Supported versions

Only the latest published 0.x release receives security fixes.

## Security model

- The server is read-only. It only calls Monobank's client-info, statement and public currency
  endpoints, so it cannot move money.
- The token is read only from the `MONOBANK_TOKEN` environment variable. It is never accepted as a
  tool argument, and it is never written to stdout, stderr, logs or tool output. A canary-token test
  enforces this.
- The server runs locally over stdio and stores nothing on disk.
- The container image takes the token only at run time through `-e MONOBANK_TOKEN`, never in an
  image layer.

## Scope

In scope: this server, its published npm package and its container image.

Out of scope: the Monobank API itself, and how you store your own token.
