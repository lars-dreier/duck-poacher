---
title: "Testing Guide"
description: "How the test suite is structured and run: the node:test runner via tsx, live integration tests against the real DuckDuckGo API (image search and pages, image search sessions, web search), offline specs for parsers, value objects, errors, options, request headers, sessions, pagination and HTTP decoding using HttpClient test doubles or a loopback server, shared fixtures, and conventions."
category: "guide"
tags: ["testing", "node-test", "tsx", "integration", "live-api", "conventions"]
last_updated: "2026-12-25T11:30:21Z"
related_docs: ["development.md", "architecture.md", "ddg-protocol.md", "code-style.md", "overview.md"]
---

# Testing Guide

## Table of Contents
1. [Runner and Setup](#runner-and-setup)
2. [Running Tests](#running-tests)
3. [Live Integration Tests](#live-integration-tests)
4. [Test Layout](#test-layout)
5. [Shared Fixtures](#shared-fixtures)
6. [Conventions](#conventions)
7. [Type-Checking the Test Tree](#type-checking-the-test-tree)

---

## Runner and Setup

Tests use the built-in `node:test` runner with `node:assert/strict`, executed through tsx so
TypeScript runs without a separate compile step.

## Running Tests

| Command | Purpose |
|---------|---------|
| `npm test` | Run the offline specs once (`test/**/!(*.live).test.ts`); no external network |
| `npm run test:live` | Run the live specs once (`test/**/*.live.test.ts`), one file at a time |
| `npm run test:coverage` | Run all specs, offline and live, with `--experimental-test-coverage`, one file at a time |
| `npm run test:watch` | Re-run the offline specs on change |

All four scripts invoke `node --import tsx --test`, not the `tsx` CLI: `tsx --test` opens an IPC pipe in
the temp directory and fails with `listen EPERM` where that is not allowed, as in Claude Code's Bash
sandbox. Live specs still fail inside that sandbox with `ENOTFOUND`, because Node's `https` ignores its
proxy before Node 22.21. The offline glob relies on the test runner's extglob support.

## Live Integration Tests

This package scrapes DuckDuckGo's undocumented image and web search endpoints, so the
`*.live.test.ts` specs hit the real API. They never run in `npm test` or `test:watch`. Live
specs deliberately don't mock, stub or record the network: a double would only prove the code
calls itself, not that it still works against a live, drifting target. A double is fine in an
offline spec that tests the client's own logic: what it sends (header order, session and
next-page URLs), how a page advances (retry after failure, concurrent calls), or how it maps a
failure DDG can't be made to produce on demand (the 403 and 202 mappings).

- **DDG can break them.** A failure usually means DDG changed, not that the test is flaky:
  investigate the real response before "fixing" the test. What drifts is in
  [architecture.md](architecture.md#duckduckgo-protocol-quirks).
- **Bot challenges fail the run.** No spec tolerates one: `BotChallengeError` rejects any live
  image or web spec that meets one ([ddg-protocol.md](ddg-protocol.md#bot-detection)). The one
  skip is the `webSearchPage` block in `DuckDuckGo.live.test.ts`: DDG answers `d.js` page 2
  with its browser check for this client, so web paging stays private, and the spec reaches it
  by element access (`client['webSearchPage']`). Remove the skip when web paging is made public.
- **DDG rate-limits repeated runs.** A few back-to-back `test:live` runs get `i.js` blocked
  for a while. That is why live specs are kept out of `npm test` and run one file at a time.
  Run them deliberately, not in a loop.

## Test Layout

`test/` mirrors the `src/` folder structure:

```
test/
  TestHelper.ts                    shared fixtures (not a spec)
  DuckDuckGo.live.test.ts          live: public facade, imageSearch, imageSearchPage, createImageSearchSession,
                                   webSearch; webSearchPage (skipped)
  common/
    BotChallengeError.test.ts      offline: error name, reason, message, cause
    DdgHttpClient.test.ts          offline, loopback server: decoded 200 body; 202 → HttpError with status,
                                   headers and decoded body
    GlobalSearchOptions.test.ts    offline: safe search cookie headers, safeSearchParam values
    SearchResponse.test.ts         offline: value object (results, nextUrl)
    UnreadableResponseError.test.ts offline: error name, message, responseText
  image/
    ImageSearchClient.live.test.ts live: image token generation + search, per safe search level (incl. next URL `p`)
    ImageSearchClient.test.ts      offline: header order of token page and i.js requests
                                   (ddg-protocol.md#browser-request-profiles); i.js 403 and 202 challenge →
                                   BotChallengeError, other HTTP errors pass through
    ImageSearchPage.test.ts        offline: hasNextPage; fetchNextPage URL, token and options, no-page rejection,
                                   retry after failure, concurrent calls, options snapshot, 403 on a next page
    ImageSearchParser.test.ts      offline: JSON string to SearchResponse (results, nextUrl), bot challenges,
                                   readChallengeReason
    ImageSearchResult.test.ts      offline: value object
    ImageSearchSession.test.ts     offline: token and query reused across searches with different filters / safe
                                   search; searchPage sends one i.js request
  web/
    WebSearchClient.live.test.ts   live: web search-URL generation + search
    WebSearchClient.test.ts        offline: d.js 202 → BotChallengeError('browser-check'), other HTTP errors
                                   pass through
    WebSearchPage.test.ts          offline: hasNextPage; fetchNextPage follows the signed relative next URL
                                   unencoded, no-page rejection, retry after failure, concurrent calls
    WebSearchParser.test.ts        offline: d.js string to SearchResponse (results, nextUrl), UnreadableResponseError
```

Support files don't end in `.test.ts`, so the globs skip them; the `.live.test.ts` suffix
([code-style.md](code-style.md#naming)) is all that routes a spec to `test:live`.

## Shared Fixtures

`test/TestHelper.ts` exports the fixtures the live specs share:

- `TEST_QUERY`: `'mountain landscape'`, a stable, result-rich query.
- `NETWORK_TIMEOUT_MS`: `30_000`, passed as the `it` timeout option.
- `assertHttpUrl(value, label)`: asserts a non-empty string matching `/^https?:\/\//`.

Offline specs build inputs inline: `ImageSearchParser.test.ts` uses a `JSON.stringify`'d
`{ results, next }` or `{ challenge }` body, and `WebSearchParser.test.ts` uses a string
embedding the `DDG.pageLayout.load('d',[...])` marker the parser scans for, with an `n` entry
for the next-page URL. The page specs declare `FIRST_PAGE` (with a next URL) and `LAST_PAGE`
(without) bodies of the same shapes.

Offline client, session and page specs define their own `DdgHttpClient` subclass overriding
`get`, local to the file:

| Double | File | Records | Answers |
|---|---|---|---|
| `StubHttpClient` | `ImageSearchClient.test.ts` | headers | rejects with an optional constructor error, else `vqd=4-123&` (token page) or `{"results":[]}` (`i.js`) |
| `FailingHttpClient` | `WebSearchClient.test.ts` | nothing | rejects with the constructor error |
| `RecordingHttpClient` | `ImageSearchSession.test.ts` | URLs (as `URL`), options | `{"results":[]}` |
| `RecordingHttpClient` | `ImageSearchPage.test.ts`, `WebSearchPage.test.ts` | URLs, options | constructor-given bodies or errors in order, repeating the last |

`DdgHttpClient.test.ts` runs the real client against `withServer` instead, which serves one
canned response (status, headers, gzip body) on a loopback port.

## Conventions

- **Structure:** `describe` per class, nested `describe` per member (method, getter or
  `constructor`), `it` per behavior.
- **Given/When/Then:** each `it` body carries `// Given`, `// When`, `// Then` comments
  narrating the scenario; `// And` extends the preceding step, and a spec may repeat When/Then
  for a second action. Where `assert.throws` or `assert.rejects` both acts and asserts,
  `// When` and `// Then` sit together above it.
- **Construction:** build the graph by hand ([code-style.md](code-style.md#dependency-injection));
  offline specs inject one of the doubles above, which avoids casts. `ImageSearchPage.test.ts`
  gets its first page from `ImageSearchSession.searchPage`. `DuckDuckGo` takes no injected client,
  so `WebSearchPage.test.ts` builds the first page the way the facade does (`fetchFirstPage`:
  `webSearch`, then `new WebSearchPage(...)`).
- **Network timeout:** pass `{ timeout: NETWORK_TIMEOUT_MS }` as the `it` options argument on
  every live spec; omit it on offline specs. All requests of one spec share that budget: a
  search mints a token first, the session spec runs a token and two searches, and the image
  page spec a token and two pages.
- **Live assertions:** assert on shape, never on specific results, which change constantly.
  Use `assert.match` for tokens and URLs (`/^[\d-]+$/` for the image vqd;
  `/^https:\/\/links\.duckduckgo\.com\/d\.js\?/` and `/[&?]dp=/` for the web search URL;
  `ex=-1`, `ex=-2` and `p=1` parameters for its safe search levels), `assertHttpUrl` for
  result URLs, `assert.ok(results.length > 0, ...)` for non-empty lists, and `assert.equal` for
  `hasNextPage` and the next URL's `p` (`new URL(nextUrl).searchParams`).
- **Offline assertions:** `assert.equal` for field mappings, recorded URL parameters
  (`url.searchParams.get(...)`) and the identity of a `cause` or rethrown error; `assert.notEqual`
  for distinct pages from concurrent calls; `assert.deepEqual` for header objects, header order
  (`Object.keys(headers)`) and recorded options; `assert.throws` with a validator function or
  `{ name, reason }` object for parser errors (`BotChallengeError`, `UnreadableResponseError`);
  `assert.rejects` with a validator function, or a `{ message }` object, for async methods.

## Type-Checking the Test Tree

`npm run typecheck` covers only `src/`; `tsconfig.test.json` adds `test/`
([development.md](development.md#type-checking)). `eslint.config.mjs` turns off
`@typescript-eslint/no-floating-promises` for `test/**/*.ts`, because `node:test`'s
`describe`/`it` return promises that must not be awaited at the call site.
