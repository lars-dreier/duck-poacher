# Documentation Index

## [architecture.md](architecture.md)

How the package implements the protocol: the `DuckDuckGo` composition root, clients, `ImageSearchSession`, `DdgHttpClient`, the token→search→parse flow, pagination (`SearchResponse`, `ImageSearchPage`, private `WebSearchPage`), filter encoding, safe search, parsers, what DDG changes would break, and the error table.

**Use when:**

- Changing image or web search behavior, paging, request headers, option encoding, safe search, or response parsing
- Deciding what a failure throws (`BotChallengeError`, `UnreadableResponseError`, `HttpError`) or where it comes from

## [code-style.md](code-style.md)

How code is written: naming, files and classes, error classes, member order, access modifiers, dependency injection, types, const-object enums, imports, formatting and comments, with markers for what lint and dprint enforce.

**Use when:**

- Writing new code or reviewing for consistency
- Deciding naming, member order, constructor injection, or import style
- Resolving an ESLint or dprint issue, or looking up the `code-style:*` commands

## [ddg-protocol.md](ddg-protocol.md)

DuckDuckGo's undocumented search protocol as observed from browsers and this package's client: the vqd token and its hourly rotation, the results page, `i.js` and `d.js` parameters, responses and pagination, safe search, region, bot detection (incl. the `d.js` page-2 browser check), browser header profiles and open questions, each claim labelled with its evidence.

**Use when:**

- Debugging DuckDuckGo protocol quirks (vqd token, signed `d.js` URL, next-page URLs, bot challenges) or a broken scraper
- Deciding what can be reused, cached or built client-side (tokens, page URLs, safe search values)
- Matching request headers to a real browser, or planning a new browser recording

## [development.md](development.md)

How to build, type-check and publish: required Node version, dual tsconfig setup, dual ESM/CJS build, the typical command loops, and common pitfalls.

**Use when:**

- Running or debugging the build, typecheck, or publish flow
- Configuring tsdown or hitting a build/export-validation pitfall

## [overview.md](overview.md)

What duck-poacher is: its stack, the public API surface (`DuckDuckGo`, `ImageSearchSession`, `ImageSearchPage`, `BotChallengeError`, result classes, option types and values), runnable usage examples including image pagination, and the project layout.

**Use when:**

- Getting oriented or onboarding to the project
- Looking up the public API, an option value, or a usage example
- Finding where something lives in the project structure

## [testing.md](testing.md)

How the test suite is structured and run: the node:test runner via tsx, the live specs (and the skipped web-paging spec), offline client, page, parser, value-object and error specs, the `DdgHttpClient` test doubles and loopback server, shared fixtures, and conventions.

**Use when:**

- Writing or running tests, or diagnosing a failing live-API spec
- Adding a fixture or test double, or deciding what to assert against DDG's drifting responses
