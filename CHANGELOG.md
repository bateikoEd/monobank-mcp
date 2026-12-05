# Changelog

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
