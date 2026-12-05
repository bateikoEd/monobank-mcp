# Changelog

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
