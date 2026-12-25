---
title: "Architecture & Internals"
description: "How duck-poacher works inside: the DuckDuckGo composition root, ImageSearchClient and ImageSearchSession (vqd token reuse), WebSearchClient and the shared DdgHttpClient, the token→search→parse flow, image filter encoding, pagination (SearchResponse, ImageSearchPage, the private WebSearchPage), safe search handling, parsers, bot-challenge detection, DuckDuckGo protocol quirks and error handling."
category: "architecture"
tags: ["architecture", "design", "ddg", "search-strategy", "data-flow", "internals", "safe-search", "bot-challenge", "session", "pagination"]
last_updated: "2026-12-25T11:17:51Z"
related_docs: ["ddg-protocol.md", "overview.md", "code-style.md", "testing.md"]
---

# Architecture & Internals

## Table of Contents

1. [Client Layers and Parsers](#client-layers-and-parsers)
2. [End-to-End Flow](#end-to-end-flow)
3. [The Facade: DuckDuckGo](#the-facade-duckduckgo)
4. [Image Search: ImageSearchClient](#image-search-imagesearchclient)
5. [Web Search: WebSearchClient](#web-search-websearchclient)
6. [Pagination](#pagination)
7. [Safe Search](#safe-search)
8. [Parsers](#parsers)
9. [Data Models](#data-models)
10. [DuckDuckGo Protocol Quirks](#duckduckgo-protocol-quirks)
11. [Error Handling](#error-handling)

---

How the package implements DuckDuckGo's protocol. The protocol itself (tokens, parameters, safe search values, bot
detection, browser headers) is described in [ddg-protocol.md](ddg-protocol.md).

## Client Layers and Parsers

Image and web search each have their own client, parser, page and result class, because DuckDuckGo's two endpoints authenticate and respond differently.

- **Facade**: `src/DuckDuckGo.ts` hides the two-step token and search sequence and is the composition root.
- **Client**: `src/image/ImageSearchClient.ts`, `src/web/WebSearchClient.ts` own token generation, header sets, URL construction, next-page URL resolution and the mapping of blocking statuses to `BotChallengeError`.
- **Session**: `src/image/ImageSearchSession.ts` holds one image query and its vqd token and runs searches on it.
- **Page**: `src/image/ImageSearchPage.ts`, `src/web/WebSearchPage.ts` hold one page of results and fetch the next ([Pagination](#pagination)).
- **HTTP**: `src/common/DdgHttpClient.ts` performs every GET through `get(url, headers, options?)`, applying the shared options to the headers and returning the decoded body. Any status other than 200 rejects with an `HttpError`.
- **Parser**: `src/image/ImageSearchParser.ts`, `src/web/WebSearchParser.ts` extract results and DDG's relative next-page URL from DDG's response formats.
- **Result**: `src/image/ImageSearchResult.ts`, `src/web/WebSearchResult.ts` are immutable value objects.
- **Shared**: `src/common/` also holds `DdgSearchOptions.ts` (shared option types), `GlobalSearchOptions` (translates shared options into headers and URL values), `SafeSearchCookie` and `SafeSearchParam` (DDG's level values), `SearchResponse` (one parsed page plus its next URL), `BotChallengeError` and `UnreadableResponseError`.

Each client receives its parser and a `DdgHttpClient` as the constructor parameters `_parser` and `_httpClient`. `DuckDuckGo` builds the graph in its field initializers: `new ImageSearchClient(new ImageSearchParser(), new DdgHttpClient())` and `new WebSearchClient(new WebSearchParser(), new DdgHttpClient())`. Sessions and pages receive the client as `_client`. Rules are in [code-style.md](code-style.md#dependency-injection).

## End-to-End Flow

### Image Search Flow

```
DuckDuckGo.imageSearch / imageSearchPage(query, options?)
  ↓ createImageSearchSession(query)
ImageSearchClient.generateToken(query)
  ↓ (GET duckduckgo.com without options, so no safe search cookie; scrape vqd)
ImageSearchSession.search / searchPage(options) → ImageSearchClient.imageSearch(query, token, options)
  ↓ createSearchUrl → fetchPage(url, token, options)
fetchResults: GET duckduckgo.com/i.js with f and p params and safe search cookie
  ↓ (HTTP 403 or 202 → BotChallengeError)
ImageSearchParser.parse(responseText)
  ↓ (JSON body; throws BotChallengeError on a challenge; SearchResponse with relative next)
createNextPageUrl → SearchResponse with absolute nextUrl
  ↓
ImageSearchPage (imageSearchPage, searchPage) or its results (imageSearch, search)
```

### Web Search Flow

```
DuckDuckGo.webSearch(query, options?) → private webSearchPage(query, options)
  ↓
WebSearchClient.generateToken(query, options)
  ↓ (GET duckduckgo.com with safe search cookie, scrape signed d.js URL)
WebSearchClient.webSearch(searchUrl)
  ↓ (GET links.duckduckgo.com/d.js?... without a cookie; HTTP 202 → BotChallengeError('browser-check'))
WebSearchParser.parse(responseText)
  ↓ (extract array from DDG.pageLayout.load('d', [...]); SearchResponse with relative n)
WebSearchPage with absolute nextUrl
  ↓
page.results: Promise<WebSearchResult[]>
```

## The Facade: DuckDuckGo

Holds no state between calls. `imageSearch`, `imageSearchPage` and `webSearch` each mint a fresh token and make two live HTTP requests. The image methods run a one-off session: `createImageSearchSession(query)` then `session.search(options)` or `session.searchPage(options)`. `createImageSearchSession` calls `generateToken(query)` without options, because the vqd does not depend on them ([ddg-protocol.md](ddg-protocol.md#the-vqd-token)). `webSearch` passes `options` to `generateToken` only, then returns the `results` of the private `webSearchPage`.

`ImageSearchSession` is exported as a type only, so instances come from `createImageSearchSession`. It keeps `query` (public) and the token (private). `search(options?)` returns `searchPage(options)`'s `results`, and `searchPage` calls `ImageSearchClient.imageSearch(query, token, options)`. Each search is therefore one `i.js` request, and filters and safe search level may differ per search. The session never re-mints its token, so a session or page used past a full UTC hour sends the previous hour's vqd ([ddg-protocol.md](ddg-protocol.md#the-vqd-token)).

## Image Search: ImageSearchClient

`generateToken(query, options?: DdgSearchOptions): Promise<string>`

1. GETs `https://duckduckgo.com/?q=...&atb=v299-1&iar=images&iax=images&ia=images` with `TOKEN_HEADERS` plus any safe search cookie (the facade passes no options).
2. Extracts the token with `TOKEN_REGEX`, `/vqd=(?<vqd>[\d-]+)/`.

`imageSearch(query, token, options?: DdgImageSearchOptions): Promise<SearchResponse<ImageSearchResult>>`

Builds the first-page URL with `createSearchUrl` and calls `fetchPage`. URL parameters:

- `l`: `us-en` (hardcoded)
- `o`: `json`
- `q`: query
- `vqd`: token
- `f`: positional filter string
- `p`: safe search level ([Safe Search](#safe-search))

`fetchPage(url, token, options): Promise<SearchResponse<ImageSearchResult>>` fetches any `i.js` page, first or later. `fetchResults` GETs `url` with `SEARCH_HEADERS` plus any safe search cookie and maps a 403 to `BotChallengeError('forbidden')` and a 202 to `BotChallengeError` with the `cc` that `_parser.readChallengeReason` reads from the error body. Both carry the `HttpError` as `cause`. The body goes to `_parser.parse`, and `createNextPageUrl` makes the parsed `next` absolute ([Pagination](#pagination)).

`TOKEN_HEADERS` and `SEARCH_HEADERS` are Firefox on macOS's headers for a top-level page load and for the page's fetch of `i.js`, written out in Firefox's sending order with explicit `host` and `connection`; they share `USER_AGENT`.

**Filter encoding (`createImageSearchOptionsHeader`).** `f` is comma-joined in the fixed order of `OPTION_NAMES` (`time`, `size`, `color`, `type`, `layout`, `license`). A set option contributes `name:value`, an unset one an empty slot. `{ size: 'Large', layout: 'Square' }` encodes to `,size:Large,,,layout:Square,`. The order is load-bearing: reordering `OPTION_NAMES` mis-maps filters. `safeSearch` is not part of `f`.

Option types and values are listed in [overview.md](overview.md#public-api).

## Web Search: WebSearchClient

`generateToken(query, options?: DdgSearchOptions): Promise<string>`

1. GETs `https://duckduckgo.com/?q=...&ia=web&t=h_` with `TOKEN_HEADERS` (`dnt: 1`) plus any safe search cookie.
2. Extracts the full URL with `SEARCH_URL_REGEX`, `/https:\/\/links\.duckduckgo\.com\/d\.js\?[^"']+/`, and returns it.

The "token" is a complete, ready-to-fetch URL, not a bare value. It carries a signed `dp` parameter that only DuckDuckGo's page JavaScript can mint, so the scraped URL must be used as is.

`webSearch(searchUrl): Promise<SearchResponse<WebSearchResult>>`

`fetchResults` GETs `searchUrl` with `SEARCH_HEADERS` and maps a 202, DDG's `jsa` browser check, to `BotChallengeError('browser-check')` with the `HttpError` as `cause`. The body carries no category, so the reason is fixed. The body goes to `_parser.parse`, and the parsed `n` is resolved against `searchUrl` with `new URL(n, searchUrl).href`, leaving its signed query as is.

`SEARCH_HEADERS` imitate Chrome on Windows making a script request, because the browser loads `d.js` through a `<script>` tag: `sec-fetch-dest: script` and no `x-requested-with`. The `sec-ch-ua` versions must track the user-agent.

## Pagination

Clients return `SearchResponse` (`results`, `nextUrl`). From a parser `nextUrl` is relative, as DDG sent it; from a client it is absolute. `ImageSearchPage` and `WebSearchPage` wrap one response: public `results`, `hasNextPage` (no request) and `fetchNextPage()`, which makes one request and returns a new page. Pages are immutable, so a failed `fetchNextPage` can be called again. Without a next URL it throws `Error('DuckDuckGo offers no further page for this search.')`. The DDG side is in [ddg-protocol.md](ddg-protocol.md#image-search-ijs) and [ddg-protocol.md](ddg-protocol.md#web-search-djs).

**Image.** `ImageSearchSession.searchPage` copies `options` (`{ ...options }`), so later changes to the caller's object cannot alter later pages. `ImageSearchPage` keeps the client, token and that copy, and `fetchNextPage` calls `ImageSearchClient.fetchPage(nextUrl, token, options)`. `createNextPageUrl` resolves DDG's relative `next` against the fetched `i.js` URL and sets `vqd` to the session token, since `next` omits it. Nothing else is added: later pages carry whatever `f` and `p` DDG put in `next`. The stored options supply the safe search cookie, which `next` cannot carry.

**Web.** `WebSearchPage` keeps the client and the absolute next URL, and `fetchNextPage` calls `WebSearchClient.webSearch(nextUrl)`. Every next URL is signed, so pages come strictly in order with the first page's query and safe search level. Web paging is not public: `DuckDuckGo.webSearchPage` is private and `src/index.ts` does not export `WebSearchPage`. DDG answers every `d.js` page after the first with its browser check (HTTP 202) for this client, which sends no `jsa` answer there, so `fetchNextPage` would always throw `BotChallengeError('browser-check')`.

## Safe Search

`GlobalSearchOptions` resolves an omitted `safeSearch` to `'Moderate'`, DDG's own default. `SafeSearchCookie` holds DDG's `p` cookie values and `SafeSearchParam` its `i.js` `p` URL values; the two differ for `Off`. The values per level are in [ddg-protocol.md](ddg-protocol.md#safe-search).

- **Cookie.** `DdgHttpClient.get` runs `new GlobalSearchOptions(options).apply(headers)` on every request. `apply` returns a copy, so the shared static header constants never pick up a cookie. Every `i.js` request (first and later pages) and the web token request pass `options` to it; the image token request, as called by the facade, passes none.
- **Image.** The first `i.js` request carries the level twice: the `p` URL parameter, always sent, and the cookie. `Moderate` and `Strict` share a URL value, so only the cookie tells them apart.
- **Web.** DDG bakes the level into the signed URL when the page is fetched, so the cookie on `generateToken` is what takes effect and the level cannot be changed on a scraped URL. `d.js` requests pass no options and so carry no cookie, as a browser sends none to `links.duckduckgo.com`. The level markers in the scraped URL (`ex=-2`, `ex=-1`, `p=1`) are asserted by the live tests in `test/web/WebSearchClient.live.test.ts`.

## Parsers

### ImageSearchParser

`parse(responseText): SearchResponse<ImageSearchResult>`

1. `JSON.parse`s the body as `IDdgResponse`.
2. If `response.challenge` is present, throws `BotChallengeError(response.challenge.cc ?? 'unknown')`. DDG sends `challenge` in place of `results` when it suspects a bot.
3. Maps each `results` entry (`image`, `thumbnail`) to `new ImageSearchResult(result.thumbnail, result.image)`.
4. Returns them with `next` as `nextUrl`, or `undefined` when `next` is missing or empty.

`readChallengeReason(responseText): string` reads `challenge.cc` from the body of a blocked (202) response and returns `unknown` when the body is not JSON or has no `cc`. It never throws.

### WebSearchParser

`parse(responseText): SearchResponse<WebSearchResult>`

1. Locates `RESULTS_MARKER`, `DDG.pageLayout.load('d',`, then the first `[` after it.
2. `findMatchingBracket` finds the closing `]`, tracking `depth` and `isInString` (with backslash escapes) so brackets inside JSON strings are not counted.
3. `JSON.parse`s the slice as `IDdgWebResult[]`.
4. Takes `nextUrl` from the last non-empty `n` of any entry. It reads `n` before filtering results, because `n` comes on a standalone entry or on the last result.
5. Maps entries to `WebSearchResult`, skipping any without `t` (title) or `u` (URL). `a` (snippet) defaults to `''`.

## Data Models

`ImageSearchResult(thumbnailUrl, imageUrl)`: the constructor order is thumbnail first, while DDG's objects name the fields `image` and `thumbnail`.

`WebSearchResult(title, url, description)`: from `t`, `u` and `a`.

`SearchResponse<TResult>(results, nextUrl)`: immutable; `nextUrl` is `undefined` when there is no further page.

## DuckDuckGo Protocol Quirks

What the package depends on, and so where a DDG change breaks it first. The protocol details are in
[ddg-protocol.md](ddg-protocol.md); these are why the tests hit the live API
([testing.md](testing.md#live-integration-tests)).

1. **Scraped tokens.** `TOKEN_REGEX` reads the vqd from page HTML and `SEARCH_URL_REGEX` reads the signed `d.js` URL;
   a markup change breaks either. `SEARCH_URL_REGEX` only matches an absolute URL, which only the web tab's
   `deep_preload_link` and `deep_preload_script` carry; `DDG.deep.initialize` holds a relative one
   ([embedded values](ddg-protocol.md#results-page)). The scraped URL includes the experiment flags.
2. **Positional filters.** `f` is positional; see [Image Search](#image-search-imagesearchclient).
3. **Web response format.** Results and `n` are embedded in a `DDG.pageLayout.load('d', [...])` call, which
   `WebSearchParser` extracts by marker and bracket matching.
4. **Next-page URLs.** Paging relies on `i.js` `next` staying relative and vqd-free, and on `d.js` `n` staying a
   signed relative URL ([Pagination](#pagination)).
5. **Browser imitation.** Image search sends Firefox on macOS's headers in Firefox's order on both requests; it sets
   `host` and `connection` itself, because Node appends them after the given headers otherwise. Web search sends a
   Windows Chrome user-agent with `sec-ch-ua` and `sec-fetch-*` headers on `d.js`, and only `dnt` on the page fetch, so
   Node appends `Host` and `Connection` there. Node sends HTTP/1.1, browsers HTTP/2
   ([profiles](ddg-protocol.md#browser-request-profiles)).
6. **Content encoding.** `node-http-toolkit`'s `HttpResponseReader` decompresses gzip, deflate and brotli and throws on
   anything else, including `zstd`, so the clients' `accept-encoding` headers omit `zstd`.
7. **Bot challenges.** The package sends none of the challenge values (`jsa`, `jsa_hash`, `dp`) browsers add to `i.js`
   and to `d.js` pages after the first, and solves neither the `i.js` challenge nor the `d.js` browser check, so DDG blocks `i.js` after a burst of
   requests. Token pages and first-page web search kept working during such blocks. All three `i.js` block forms (a
   `challenge` body with HTTP 200 or 202, and an HTTP 403) and the `d.js` 202 become `BotChallengeError`
   ([forms](ddg-protocol.md#bot-detection)). `i.js` blocks are usually temporary: waiting, or a search on the real
   website, clears them.

## Error Handling

Clients, parsers and pages throw rather than log or swallow; everything propagates through `DuckDuckGo`, `ImageSearchSession` and the page classes.

| Failure | Thrown |
|---|---|
| Image token not found | `Error('Unable to read token from DuckDuckGo response.')` |
| Web search URL not found | `Error('Unable to read search URL from DuckDuckGo response.')` |
| `i.js` HTTP 200 body has `challenge` | `BotChallengeError` (`cc` or `unknown`), no `cause` |
| `i.js` HTTP 202 | `BotChallengeError` (`cc` from the body, or `unknown`), with the `HttpError` (decoded body) as `cause` |
| `i.js` HTTP 403 | `BotChallengeError('forbidden')`, with the `HttpError` (headers and raw body) as `cause` |
| `i.js` body not JSON or lacks `results` | `SyntaxError` from `JSON.parse`, or `TypeError` from iterating `undefined` |
| `d.js` HTTP 202 | `BotChallengeError('browser-check')`, with the `HttpError` as `cause` |
| `d.js` marker missing or array unbalanced | `UnreadableResponseError` (message `Unable to read results from DuckDuckGo response.`) |
| `d.js` array is not valid JSON | `SyntaxError` from `JSON.parse` |
| `fetchNextPage` without a next page | `Error('DuckDuckGo offers no further page for this search.')` |
| Any other HTTP status >= 400 | `HttpError` from `node-http-toolkit`, raw body |
| Any other 2xx than 200 | `HttpError` from `DdgHttpClient`, content-decoded body |
| Network error, more than 10 redirects, other unexpected status | Rejection from `AsyncResolvingHttpRequest` |

No request timeout is configured, so a stalled connection can hang indefinitely.

`BotChallengeError` (`src/common/BotChallengeError.ts`) exposes `reason` (DDG's `cc` such as `botnet` or `sre`, `unknown`, `forbidden` for a 403, `browser-check` for the `d.js` check), an optional standard `cause`, and a fixed `name` of `'BotChallengeError'`. The fixed `name` lets callers identify it where `instanceof` fails because an app loaded both the ESM and CJS builds. The token steps have no challenge detection, so a challenge there surfaces as the generic errors above.

`UnreadableResponseError` (`src/common/UnreadableResponseError.ts`) keeps the content-decoded body as `responseText` and has a fixed `name` of `'UnreadableResponseError'`. `src/index.ts` does not export it, so callers can identify it only by `name`.
