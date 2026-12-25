# duck-poacher

A Node.js library for image and web search via DuckDuckGo.

## The Basics

### Web Search
Returns the title, URL, and description of each result.

### Image Search
Returns image and thumbnail URLs for a query, with optional filters for size, color, type, etc.

### Note
As this is a scraper using a basically undocumented API, it can theoretically break any moment DDG change their structure.
This project was embedded in another project of mine (before I turned it into a package) where it has been working since ~2022.
Currently, I will manually run tests irregularly and in case something breaks, I will try to fix it ASAP.

## Install

```sh
npm install duck-poacher
```

Requires Node.js 18 or newer. The package ships dual ESM/CJS.

## Usage

`DuckDuckGo` is the client. Construct one to get started. Token generation is automatically handled per request meaning
each call makes two live requests (mint the token, then search). To run several image searches for the same query on
one token, use an [image search session](#image-search-session); to fetch more than the first page of image results,
see [Image Search Pagination](#image-search-pagination). There is no built-in dedupe or cap.

### Web Search

`webSearch` returns a parsed `WebSearchResult[]` (objects with `title` / `url` / `description`).
It optionally takes `DdgSearchOptions`, the options every search accepts (see [Safe Search](#safe-search)).
Web search returns the first page of results only: DuckDuckGo answers requests for further pages with a browser check
that this library does not answer.

```ts
import { DuckDuckGo, type WebSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();

const results: WebSearchResult[] = await ddg.webSearch('how to stop using node', { safeSearch: 'Strict' });

for (const result of results) {
  console.log(result.title, result.url, result.description);
}
```

### Image Search

For image search, call `imageSearch` which will then return a parsed `ImageSearchResult[]` (objects with `imageUrl` and `thumbnailUrl`).

```ts
import { DuckDuckGo, type DdgImageSearchOptions, type ImageSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();

const options: DdgImageSearchOptions = {
  size: 'Large',
  layout: 'Square',
  safeSearch: 'Strict',
};
const results: ImageSearchResult[] = await ddg.imageSearch('ducks with human feet', options);

for (const result of results) {
  console.log(result.imageUrl, result.thumbnailUrl);
}
```

### Image Search Session

DuckDuckGo issues one token per query, valid for any filters and safe search level. `createImageSearchSession` mints it
once and returns an `ImageSearchSession` whose `search` takes the same `DdgImageSearchOptions` as `imageSearch`. Each
search then costs one request instead of two: four searches send five requests instead of eight.

```ts
import { DuckDuckGo, type ImageSearchResult, type ImageSearchSession } from 'duck-poacher';

const ddg = new DuckDuckGo();

const session: ImageSearchSession = await ddg.createImageSearchSession('ducks with human feet');

const squares: ImageSearchResult[] = await session.search({ size: 'Large', layout: 'Square' });
const everything: ImageSearchResult[] = await session.search({ safeSearch: 'Off' });
```

A session is bound to its query; create a new one for a different query. Use it for searches that run close together:
how long DuckDuckGo keeps a token valid is undocumented.

### Image Search Pagination

`imageSearchPage` takes the same arguments as `imageSearch` but returns the first `ImageSearchPage` instead of a bare
list. A page holds its `results`, tells you through `hasNextPage` whether DuckDuckGo offers another page (answered
without a request), and fetches that page with `fetchNextPage()`. Every page reuses the first page's token, filters and
safe search level, so each further page costs one request.

```ts
import { DuckDuckGo, type ImageSearchPage, type ImageSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();
const results: ImageSearchResult[] = [];

let page: ImageSearchPage = await ddg.imageSearchPage('ducks with human feet', { size: 'Large' });
results.push(...page.results);

// Stop at the last page, on an empty page or after a few pages: each page is a request to the guarded image endpoint.
for (let pages = 1; page.hasNextPage && page.results.length > 0 && pages < 5; pages++) {
  page = await page.fetchNextPage();
  results.push(...page.results);
}
```

On a session, `searchPage` does the same for the session's query: `await session.searchPage({ safeSearch: 'Off' })`.

Pages are immutable. `fetchNextPage()` returns a new page and leaves the current one unchanged, so after a failure you
can call it again on the same page. Calling it when `hasNextPage` is `false` throws without sending a request. Page
through a search in one go rather than keeping a page around: like a session, it relies on a token whose lifetime is
undocumented.

### Safe Search

Safe search is a DuckDuckGo-wide setting, so `webSearch`, `imageSearch`, `imageSearchPage`,
`ImageSearchSession.search` and `ImageSearchSession.searchPage` accept it through `DdgSearchOptions`
(`DdgImageSearchOptions` extends it with the image filters). `safeSearch` is `'Off'`, `'Moderate'` or `'Strict'`; when
omitted, DuckDuckGo's own default (`'Moderate'`) applies.

## Error Handling

The client will throw errors in case parsing fails at any stage (Token generation, search results).
HTTP errors are also propagated.

### Bot Challenges and Blocking

DuckDuckGo protects its image search with a browser-side challenge that this library does not answer. DDG tolerates
that for a burst of requests, then blocks image search for your IP for a while. Every image search and every further
page counts towards that burst. Light use works fine; dozens of image searches or pages in quick succession will get
blocked. The first page of a web search has not been affected so far.

When DDG blocks an image search, `imageSearch`, `imageSearchPage`, `fetchNextPage` and the session's `search` and
`searchPage` throw a `BotChallengeError`. Its `reason` is DDG's category for the challenge (e.g. `'botnet'`),
`'unknown'` if DDG sent none, or `'forbidden'` if DDG rejected the request with HTTP 403. If DDG answers a web search
with its browser check, `webSearch` throws a `BotChallengeError` with `reason` `'browser-check'`. When the block came
with HTTP 403 or 202, the original `HttpError` is available as `cause`.

```ts
import { DuckDuckGo, type ImageSearchResult } from 'duck-poacher';

const ddg = new DuckDuckGo();

try {
  const results: ImageSearchResult[] = await ddg.imageSearch('ducks with human feet');
}
catch (error) {
  // Compare by name: `instanceof` fails if your app loads both the ESM and CJS builds.
  if (error instanceof Error && error.name === 'BotChallengeError') {
    // Blocked: back off for a while before searching again.
  }
  throw error;
}
```

A block is usually temporary. Don't retry in a tight loop, as that tends to keep it in place. Wait, and spread out
your searches. An [image search session](#image-search-session) saves the token requests when you search one query
several times, but each search still hits the guarded image endpoint. If you need search results at volume, use an
official search API instead of a scraper.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup and commands.

## License

ISC © Lars Dreier