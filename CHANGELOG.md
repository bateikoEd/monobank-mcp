# Changelog

## [0.1.5](https://github.com/bateikoEd/monobank-mcp/compare/v0.1.4...v0.1.5) (2026-12-05)


### Bug Fixes

* stop suggesting a literal token in the missing-token message ([d31d769](https://github.com/bateikoEd/monobank-mcp/commit/d31d769d52bcf1cf9b73d830d4028b3238c6f5fb6c7c37c75b3439f9705445d1))
* stop suggesting a literal token in the missing-token message ([7ae7c21](https://github.com/bateikoEd/monobank-mcp/commit/7ae7c21f671a56717517a15112dff6a67e828e428fad7d2c7be0c74062ee80cf))

## [0.1.4](https://github.com/bateikoEd/monobank-mcp/compare/v0.1.3...v0.1.4) (2026-12-05)


### Bug Fixes

* **docker:** install runtime dependencies from the lockfile (WR-04) ([aea5d71](https://github.com/bateikoEd/monobank-mcp/commit/aea5d71f8ee31c1111a601a0322b3d9df3d4857d7e9cc7c866f1b1923d40362e))
* **release:** harden the release path from the Phase 6 review ([2d0a50b](https://github.com/bateikoEd/monobank-mcp/commit/2d0a50b054a9662520e388d4be20ecfe07940622f7661b73e3ae7531fb573a73))
* **release:** let pack-check verify a named tarball (CR-01) ([2d182f3](https://github.com/bateikoEd/monobank-mcp/commit/2d182f38554677c3204925381ea82cf990e9990724136937f2f2e29831466bba))
* **release:** publish the tarball verify packed, from the release tag (CR-01, WR-01, WR-02, WR-03) ([07a493c](https://github.com/bateikoEd/monobank-mcp/commit/07a493c2832b8a366ff234078dad7f6ff3e4ace38f0bbda62e944a2840c7c65a))
* **release:** verify the pushed image before moving latest (WR-05) ([0dab416](https://github.com/bateikoEd/monobank-mcp/commit/0dab4168685975c9ec0aafcabc431a8cb74f0e1d3941eced13ec24f444dd9a7e))
* **release:** wire and test the server.json sync check (WR-07) ([e78c679](https://github.com/bateikoEd/monobank-mcp/commit/e78c679688f37059c34a86a348f4e6f3b647333c6fd0e7fd65444f9479ebde75))

## [0.1.3](https://github.com/bateikoEd/monobank-mcp/compare/v0.1.2...v0.1.3) (2026-12-05)


### Bug Fixes

* publish the tarball by an explicit relative path ([59710ae](https://github.com/bateikoEd/monobank-mcp/commit/59710ae72ff20b8606aa8025753909a25796394d35f48ad01738bd4426dd40dc))
* publish the tarball by an explicit relative path ([1e6445e](https://github.com/bateikoEd/monobank-mcp/commit/1e6445e6bfc277ca04e34613a8b407729e451c49aec653d57b8efe57de2ccdef))

## [0.1.2](https://github.com/bateikoEd/monobank-mcp/compare/v0.1.1...v0.1.2) (2026-12-05)


### Bug Fixes

* let the CHANGELOG seed test survive the first release ([800103b](https://github.com/bateikoEd/monobank-mcp/commit/800103b3d4ad09e47037232b51657d7e7f2ae66296bbb480bd0c5e0393dc32c0))
* let the CHANGELOG seed test survive the first release ([5e2d1d0](https://github.com/bateikoEd/monobank-mcp/commit/5e2d1d08c76cb7e2464a3911f950e5400ee79d22a2cb83d8bdeec109aea3305b))

## [0.1.1](https://github.com/bateikoEd/monobank-mcp/compare/v0.1.0...v0.1.1) (2026-12-05)


### Miscellaneous Chores

* release 0.1.1 ([986f5ba](https://github.com/bateikoEd/monobank-mcp/commit/986f5ba202842a85486ccc4bbc85b532ae44cea1dc174792a1e5956f61f0de8f))

## 0.1.0

First public release.

### Features

* read-only stdio MCP server for the Monobank Personal API
* get_currency_rates returns public exchange rates and works without a token
* get_client_info returns accounts and jars
* get_net_worth adds up own funds and converts them to UAH
* get_statement reads at most 31 days and 1 hour in Europe/Kyiv time, marks pending transactions and returns a continuation cursor
* the token is read only from the environment
