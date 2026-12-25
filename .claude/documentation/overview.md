---
title: "Project Overview"
description: "What duck-poacher is, its technology stack, the public API surface (image search, image search pagination and sessions, web search), runnable usage examples, and the project layout."
category: "overview"
tags: ["overview", "getting-started", "public-api", "usage", "stack", "pagination"]
last_updated: "2026-12-24T15:00:20Z"
related_docs: ["architecture.md", "ddg-protocol.md", "development.md", "testing.md", "code-style.md"]
---

# Project Overview

## Table of Contents
1. [What It Is](#what-it-is)
2. [Technology Stack](#technology-stack)
3. [Public API](#public-api)
4. [Usage](#usage)
5. [Project Structure](#project-structure)

---

## What It Is

`duck-poacher` is a small Node.js library that scrapes **DuckDuckGo's undocumented
search endpoints**. It offers two capabilities: **image search** (returns image +
thumbnail URLs) and **web search** (returns title + URL + description).

The public entry point is **`DuckDuckGo`**, the client. `imageSearch(query, options?)` and
`webSearch(query, options?)` return parsed result arrays. Each call makes two live HTTP
requests: it mints a per-request token (a `vqd` for image search, a signed `d.js` URL for
web search), then runs the search. `imageSearchPage(query, options?)` does the same but
returns the first `ImageSearchPage`, whose `fetchNextPage()` fetches the next page on the
same token and options, one request each. `createImageSearchSession(query)` mints the `vqd`
once and returns an `ImageSearchSession` whose `search(options?)` and `searchPage(options?)`
reuse it, so repeated image searches for one query (any filters or safe search level) cost
one request each. Web search returns the first page only
([architecture.md](architecture.md#pagination)).

Because it scrapes endpoints DuckDuckGo does not document or guarantee, the library is
brittle: DDG can change the token format, the response shape, or the accepted headers at
any time. The protocol is in [ddg-protocol.md](ddg-protocol.md); where the package depends
on it is in [architecture.md](architecture.md#duckduckgo-protocol-quirks).

## Technology Stack

| Concern | Choice |
|---------|--------|
| Language | TypeScript (strict; authored with `.ts` import extensions) |
| Runtime | Node.js `>=18` (build target `node18`) |
| Module system | ESM-first (`"type": "module"`); ships dual ESM + CJS |
| Build | [tsdown](https://tsdown.dev) (`tsdown.config.ts`) |
| Type-check | `tsc --noEmit` |
| Lint | ESLint flat config + `typescript-eslint` (`eslint.config.mjs`) |
| Format | [dprint](https://dprint.dev) (`dprint.json`) |
| Tests | built-in `node:test` runner via `tsx` |
| Runtime dependency | `node-http-toolkit` (HTTP layer) |

## Public API

Everything is re-exported from the `src/index.ts` barrel. Nothing else is public.

| Export | Kind | Purpose |
|--------|------|---------|
| `DuckDuckGo` | class | The client: `imageSearch(query, options?: DdgImageSearchOptions): Promise<ImageSearchResult[]>`, `imageSearchPage(query, options?: DdgImageSearchOptions): Promise<ImageSearchPage>`, `webSearch(query, options?: DdgSearchOptions): Promise<WebSearchResult[]>` (first page only), and `createImageSearchSession(query): Promise<ImageSearchSession>`; tokens managed internally |
| `ImageSearchSession` | type | One image query with its reused `vqd`: `query`, `search(options?: DdgImageSearchOptions): Promise<ImageSearchResult[]>` and `searchPage(options?: DdgImageSearchOptions): Promise<ImageSearchPage>`. Exported as a type only; obtain it from `createImageSearchSession` |
| `ImageSearchPage` | type | One immutable page of an image search: `results`, `hasNextPage` (answered without a request) and `fetchNextPage(): Promise<ImageSearchPage>` (one request on the same token, filters and safe search level; returns a new page; throws when `hasNextPage` is false). Exported as a type only; obtain it from `imageSearchPage` or `ImageSearchSession.searchPage` |
| `BotChallengeError` | class | `Error` thrown by the search methods and `fetchNextPage` when DDG blocks the search; carries `reason` (DDG's category, `unknown`, `forbidden` for an `i.js` 403, or `browser-check` for the `d.js` browser check) |
| `ImageSearchResult` | class | Value object: `{ thumbnailUrl, imageUrl }` |
| `WebSearchResult` | class | Value object: `{ title, url, description }` |
| `DdgSearchOptions` | type | Options shared by every search; the `webSearch` options |
| `DdgImageSearchOptions` | type | `DdgSearchOptions` plus the image filters; the options of every image search method |
| `DdgSafeSearch` | type | String-union value of `safeSearch` |
| `DdgTime` `DdgSize` `DdgColor` `DdgType` `DdgLayout` `DdgLicense` | type | String-union values of the image filters |

### Search Options

All fields are optional. `safeSearch` applies to both searches (`DdgSearchOptions`); the
rest are image filters (`DdgImageSearchOptions`).

| Option | Type | Values |
|--------|------|--------|
| `safeSearch` | `DdgSafeSearch` | `Off` `Moderate` `Strict` (`Moderate`, DDG's default, when omitted) |
| `time` | `DdgTime` | `Day` `Week` `Month` |
| `size` | `DdgSize` | `Small` `Medium` `Large` `Wallpaper` |
| `color` | `DdgColor` | `color` `Monochrome` |
| `type` | `DdgType` | `photo` `clipart` `gif` `transparent` `line` |
| `layout` | `DdgLayout` | `Square` `Tall` `Wide` |
| `license` | `DdgLicense` | `Any` `Public` |

## Usage

### Image Search

```ts
import { DuckDuckGo, type DdgImageSearchOptions, type ImageSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();

const options: DdgImageSearchOptions = {
  size: 'Large',
  layout: 'Square',
  safeSearch: 'Strict'
};
const results: ImageSearchResult[] = await ddg.imageSearch('mountain landscape', options);

for (const result of results) {
  console.log(result.imageUrl, result.thumbnailUrl);
}
```

### Image Search Pagination

```ts
import { DuckDuckGo, type ImageSearchPage, type ImageSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();

let page: ImageSearchPage = await ddg.imageSearchPage('mountain landscape', { size: 'Large' });
const results: ImageSearchResult[] = [...page.results];

for (let pages: number = 1; page.hasNextPage && pages < 5; pages++) {
  page = await page.fetchNextPage();
  results.push(...page.results);
}
```

### Image Search Session

```ts
import { DuckDuckGo, type ImageSearchResult, type ImageSearchSession } from 'duck-poacher';

const ddg = new DuckDuckGo();

const session: ImageSearchSession = await ddg.createImageSearchSession('mountain landscape');

const large: ImageSearchResult[] = await session.search({ size: 'Large' });
const strictGifs: ImageSearchResult[] = await session.search({ type: 'gif', safeSearch: 'Strict' });
```

### Web Search

```ts
import { DuckDuckGo, type WebSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();

const results: WebSearchResult[] = await ddg.webSearch('Node.js best practices', { safeSearch: 'Strict' });

for (const result of results) {
  console.log(result.title, result.url, result.description);
}
```

All methods reject on token-scrape, HTTP, or response-parse failures, and the search methods and `fetchNextPage` throw
`BotChallengeError` when DDG blocks a search; see [architecture.md](architecture.md#error-handling).

## Project Structure

```
src/
  index.ts                          public barrel (re-exports only)
  DuckDuckGo.ts                     the client wrapper (image + web search, image search pages and sessions)
  common/
    BotChallengeError.ts            error for a DDG bot challenge or block
    DdgHttpClient.ts                GET requests with shared options applied (internal)
    DdgSearchOptions.ts             DdgSearchOptions + DdgSafeSearch types
    GlobalSearchOptions.ts          turns shared options into headers and URL values (internal)
    SafeSearchCookie.ts             DDG's `p` cookie value per non-default safe search level (internal)
    SafeSearchParam.ts              DDG's i.js `p` URL value per safe search level (internal)
    SearchResponse.ts               one page of parsed results + its next-page URL (internal)
    UnreadableResponseError.ts      error for a response whose results cannot be read (reaches callers, not exported)
  image/
    DdgImageSearchOptions.ts        DdgImageSearchOptions + filter value types
    ImageSearchClient.ts            scrapes the vqd token, queries i.js and follows its next-page URL
    ImageSearchPage.ts              one image result page, fetches the next (type-only export)
    ImageSearchParser.ts            parses one i.js JSON body: results + next-page URL (internal)
    ImageSearchResult.ts            { thumbnailUrl, imageUrl } value object
    ImageSearchSession.ts           one query + its vqd, reused by every search and page (type-only export)
  web/
    WebSearchClient.ts              scrapes the signed d.js URL, queries it and its signed next-page URL
    WebSearchPage.ts                one web result page (internal; web paging is private)
    WebSearchParser.ts              parses the embedded d.js result array + next-page URL (internal)
    WebSearchResult.ts              { title, url, description } value object
test/                               mirrors src/ (see testing.md)
dist/                               generated by tsdown (gitignored, published)
```

How these fit together: [architecture.md](architecture.md). DuckDuckGo protocol: [ddg-protocol.md](ddg-protocol.md).
Commands and publishing: [development.md](development.md); testing model: [testing.md](testing.md).
