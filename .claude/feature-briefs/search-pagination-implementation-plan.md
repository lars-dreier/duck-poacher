# Implementation plan: Search pagination — page through image and web results

- Overview: `.claude/feature-briefs/search-pagination-technical-overview.md`
- Branch / base commit: `feature/search-pagination` / `62a212d`
- Build: `npm run typecheck && npx tsc --noEmit -p tsconfig.test.json` (docs: development.md, testing.md)
- Test: `npm test` (docs); live: `npm run test:live`, run once by me after chunk 4 (asked)
- Lint/format: `npm run code-style:lint && npm run code-style:format:check`; fix with `npm run code-style:apply` (docs: code-style.md)
- Commit convention: plain imperative English subject, no prefix, no body (detected)
- Implementation plan file: `.claude/feature-briefs/search-pagination-implementation-plan.md` (not ignored by the repo `.gitignore`; your global ignore is unreadable from the sandbox, so it may or may not show up in `git status`)
- Baseline (62a212d, 2026-11-30): `npm run typecheck` exit 0; `npx tsc --noEmit -p tsconfig.test.json` exit 0; `npm run code-style:lint` exit 0; `npm run code-style:format:check` exit 0; `npm test` (developer changed it to `node --import tsx --test "test/**/!(*.live).test.ts"` for the sandbox) exit 1: 24 tests, 22 pass, 2 fail, the known header-order specs `ImageSearchClient > generateToken > sends Firefox's page load headers in Firefox's order` and `ImageSearchClient > imageSearch > sends Firefox's i.js headers in Firefox's order`. "Green" = no failures beyond these two.

## Assumptions
- `.claude/settings.local.json` shows as untracked only inside the sandbox (global git ignore unreadable there); the developer's `git status` is clean, so the tree counts as clean.
- Baseline: the two header-order specs in `test/image/ImageSearchClient.test.ts` fail before this work (overview status note). They count as baseline failures and are not touched.
- Live specs run once, after chunk 4 (developer's choice). If the `p`-for-`Off` VERIFY (overview §10) fails then, the fix (`createNextPageUrl` sets `p` from `GlobalSearchOptions(options).safeSearchParam`) goes into chunk 4 as a listed deviation rather than into chunk 2. Chunks 1–3 report live specs as "not run: deferred to chunk 4 by decision".

## Chunk 1: Drop unused query parameter from WebSearchClient.webSearch
- Status: committed 6385c6f
- Kind: mechanical
- Overview items: M5 (signature part only), M12 (call-site part only), §3 "query parameter is unused", §8.9
- Files: MODIFY `src/web/WebSearchClient.ts`, `src/DuckDuckGo.ts` (call site), `test/web/WebSearchClient.live.test.ts` (call site)
- Proof: existing suite stays green; test-tree typecheck covers the live spec call site

## Chunk 2: Add image search pages that follow DDG's next URL
- Status: committed 240ff5c
- Kind: behaviour
- Overview items: C1, C4, C2, C5, M1, M8, M3, M4, M10, M11; §7.1, §7.3, §7.4; required behaviour rows for image (next page, no next page, failure/retry, concurrency via immutability, options copy)
- Files: CREATE `src/common/SearchResponse.ts`, `src/image/ImageSearchPage.ts`, `test/common/SearchResponse.test.ts`, `test/image/ImageSearchPage.test.ts`; MODIFY `src/image/ImageSearchParser.ts`, `src/image/ImageSearchClient.ts`, `src/image/ImageSearchSession.ts`, `test/image/ImageSearchParser.test.ts`, `test/image/ImageSearchSession.test.ts`, `test/image/ImageSearchClient.live.test.ts`
- Proof: SearchResponse keeps `results`/`nextUrl` (incl. `undefined`); parser `next` present → verbatim, absent / `''` → undefined, challenge still throws; ImageSearchPage specs from §11 (next request URL on `duckduckgo.com/i.js` with session `vqd`, `s=100`, `u=bing`, `f`, first-page options passed to `get`; last page rejects without a request; HttpError(500) then retry with identical URL, original page unchanged; caller option mutation doesn't leak; 403 → `BotChallengeError('forbidden')`); session `search` still one request. Live `p` assertion added to M11, run in chunk 4.
- Split note: could split after `SearchResponse` + parser + client (next URL resolution) and before `ImageSearchPage` + `searchPage`, but the client's next-URL resolution is only tested through the page specs (§11), so the first half would ship untested resolution code.

## Chunk 3: Add web search pages that follow DDG's signed next URL
- Status: committed 3033bbf
- Kind: behaviour
- Overview items: C3, C6, M2, M9, M5 (return type + next URL resolution, leading comment), M12 (`.results` assertions), §7.2, §7.5; required behaviour rows for web
- Files: CREATE `src/web/WebSearchPage.ts`, `test/web/WebSearchPage.test.ts`; MODIFY `src/web/WebSearchParser.ts`, `src/web/WebSearchClient.ts`, `test/web/WebSearchParser.test.ts`, `test/web/WebSearchClient.live.test.ts`, `src/DuckDuckGo.ts` (interim: `webSearch` reads `.results` of the `SearchResponse`; replaced in chunk 4)
- Proof: parser: existing fixture → 2 results and `nextUrl === '/d.js?q=lm%20studio&s=10'`; no `n` → undefined; `n` on a `t`/`u` entry → result and nextUrl; empty array → none. WebSearchPage specs from §11: next request URL exactly `https://links.duckduckgo.com/d.js?q=x&s=10&dp=abc%3D`, no options to `get`; no `n` → `hasNextPage` false and rejection without request; failure then retry.

## Chunk 4: Expose search pagination on DuckDuckGo
- Status: blocked (base 3033bbf)
- Kind: behaviour
- Overview items: M6, M7, M13, §7.6, acceptance criteria 3, 6, 7; live VERIFY items in §10
- Files: MODIFY `src/DuckDuckGo.ts`, `src/index.ts`, `test/DuckDuckGo.live.test.ts`
- Proof: live specs `imageSearchPage` / `webSearchPage` → non-empty first page, `hasNextPage` true, `fetchNextPage()` non-empty with valid URLs; then one `npm run test:live` run covering all live files (incl. chunk 2's `p` assertion and chunk 3's adapted web live spec); offline suite and typecheck green. Barrel exports proven by typecheck; `npm run build` run once to confirm the type-only exports build.
- Live run (developer, `npm run test:live`, 2026-12-05): exit 1, 17 tests, 12 pass, 5 fail.
  - `DuckDuckGo > imageSearchPage` passed: §10 VERIFY "i.js page 2 with searchParams re-encoding" settled (DDG serves it).
  - `DuckDuckGo > webSearchPage` failed in `fetchNextPage()`: `Unable to read results from DuckDuckGo response.` (WebSearchParser.extractResults, marker not found in the page-2 body). §10 VERIFY "d.js page 2 via new URL(n, searchUrl).href" FAILED; cause unknown (d.js bot gate HTTP 202 `window.execDeep`, wrong URL, or different page-2 format). Mismatch with the overview that changes behaviour → asked the developer.
  - `ImageSearchClient > imageSearch` 4 of 5 failed with `BotChallengeError('forbidden')` (i.js 403 block after the burst from DuckDuckGo.live). §10 VERIFY "p in next for Off" still open.

- Page-2 diagnostic (developer, 2026-12-17 12:26 UTC, fresh state, 3 requests, no i.js): token page OK; d.js page 1 HTTP 200, 10 results, `n` present; d.js page 2 (`new URL(n, searchUrl)`, 43 ms later) HTTP 202 with no results marker. The body is an obfuscated `jsa` browser check (v2: hashed browser-API probes plus timing), ending in `DDG.deep.initialize('/d.js?...s=10...&dp=<new>&jsa_hash=...&jsa=' + encodeURIComponent(jsa))`. Wrong URL and format change ruled out: DDG gated page 2 for this client. Not settled: whether the gate is unconditional or depends on timing/reputation, and whether browsers get it too. Not planned: solving the check (would mean emulating a browser fingerprint; architecture.md: the package does not solve challenges).

## Chunk 4a: Keep status and body of DDG responses that hold no results
- Status: done, uncommitted (independent of the staged chunk 4: no shared files)
- Kind: behaviour
- Why: the chunk 4 live failure could not be diagnosed. `DdgHttpClient` passed every status below 400 to the parser, and `WebSearchParser` threw without context, so a d.js gate (202), a wrong URL and a page-2 format change all ended in the same message.
- Files: CREATE `src/common/UnreadableResponseError.ts`, `test/common/UnreadableResponseError.test.ts`, `test/common/DdgHttpClient.test.ts`; MODIFY `src/common/DdgHttpClient.ts`, `src/web/WebSearchParser.ts`, `test/web/WebSearchParser.test.ts`
- Behaviour: `DdgHttpClient.get` rejects any final status other than 200 with `HttpError` (status, headers, content-decoded body). `WebSearchParser` throws `UnreadableResponseError` (same message, `responseText` = body) for a missing marker or an unbalanced array.
- Proof: loopback-server specs (200 gzip → decoded body; 202 gzip → `HttpError` 202 with headers and decoded body); parser specs for missing marker and unbalanced array; offline suite 51 tests, only the 2 baseline failures; typecheck (src + test), lint, format green.
- Status note: the user committed chunk 4 as 98a29c0 and this chunk as 8741925.
- Side effect: the i.js "challenge JSON with HTTP 202" block form (seen only from curl through a proxy) surfaced as `HttpError(202)` instead of `BotChallengeError('sre')`. Resolved in chunk 4b.

## Chunk 4b: Report an i.js 202 challenge as BotChallengeError
- Status: done, uncommitted
- Kind: behaviour
- Files: MODIFY `src/image/ImageSearchClient.ts`, `src/image/ImageSearchParser.ts`, `src/common/BotChallengeError.ts` (JSDoc), `test/image/ImageSearchClient.test.ts`, `test/image/ImageSearchParser.test.ts`
- Behaviour: `ImageSearchClient.fetchResults` maps `HttpError(202)` to `BotChallengeError(reason, { cause })`; `reason` is DDG's `cc` read by the new `ImageSearchParser.readChallengeReason` (`unknown` for non-JSON, `null` or a body without a category).
- Proof: client spec 202 + `{challenge:{cc:'sre'}}` → reason `sre`, cause the HttpError; four parser specs; offline suite 56 tests, only the 2 baseline failures; typecheck, lint, format green.

## Chunk 4c: Report a d.js 202 browser check as BotChallengeError
- Status: done, uncommitted (chunk 4b committed as 4449063)
- Kind: behaviour
- Files: CREATE `test/web/WebSearchClient.test.ts`; MODIFY `src/web/WebSearchClient.ts`, `src/web/WebSearchPage.ts` (JSDoc), `src/DuckDuckGo.ts` (JSDoc of `webSearch`, `webSearchPage`), `src/common/BotChallengeError.ts` (JSDoc)
- Behaviour: `WebSearchClient.webSearch` maps `HttpError(202)` from `d.js` (first or later page) to `BotChallengeError('browser-check', { cause })`; other HTTP errors pass through.
- Proof: offline specs 202 → reason `browser-check`, cause the HttpError; 500 passes through unchanged. Offline suite 58 tests, only the 2 baseline failures; typecheck, lint, format green.
- Diagnostic script: `.claude/scripts/ddg-page2-diagnostic.mts` (recreated 2026-12-24 after the scratchpad copy and the first run's page1.js/page2.js were lost to a reboot; `.claude/` added to ESLint ignores so its type-aware rules don't crash on it).
- Diagnostic `--delay 10` (developer, 2026-12-24 14:49 UTC, fresh state): page 1 HTTP 200, 10 results, `n` present; page 2 after 10 s: HTTP 202, same `jsa` browser check (18 ms backend). Same URL shape as on 2026-12-17 (`s=10`, `p=` added, telemetry params dropped). Two fresh-state runs a week apart, with 0 s and 10 s gaps, both gated: rapid paging is not the trigger.
- Next (superseded in part): developer runs the diagnostic with `--delay` (e.g. 10 and 60 s) and checks the browser's page-2 d.js; then the scope decision for web paging.

## Chunk 4d: Hide web paging from the public API
- Status: done, uncommitted (developer's decision 2026-12-24: disable web paging, keep the code, hide it from the API, disable its test)
- Kind: behaviour
- Files: MODIFY `src/DuckDuckGo.ts` (`webSearchPage` private, class JSDoc), `src/index.ts` (drop `WebSearchPage` type export), `src/web/WebSearchPage.ts` (JSDoc), `test/DuckDuckGo.live.test.ts` (`webSearchPage` describe skipped with reason; calls the private method by element access)
- Kept: `WebSearchPage`, parser `n` handling, client next-URL resolution and their offline specs (they pass and cover code that stays).
- Proof: typecheck (src + test), lint, format green; offline suite 58 tests, only the 2 baseline failures; `--test-name-pattern=webSearchPage` on the live file reports `# SKIP` without a request; `npm run build` OK, built declarations show only `private webSearchPage;` and no `WebSearchPage` export.
- Chunk 5 impact: README documents image paging only and states that web results are limited to the first page.

## Chunk 5: Document search pagination in the README
- Status: done, uncommitted (chunk 4d committed as 326a3ee). Scope per chunk 4d: image paging only; web search documented as first page only.
- Done: new "Image Search Pagination" section (imageSearchPage, hasNextPage/fetchNextPage loop that stops on last page, empty page or a page cap, session.searchPage, immutability/retry, token lifetime); Usage intro links it; Web Search notes first page only; Safe Search lists the paged methods; Bot Challenges counts pages towards the burst and documents `sre`-style 202, `browser-check` and `cause` for 403/202.
- Proof: example code type-checked against `src/index.ts` (scratch file, strict + exactOptionalPropertyTypes); new README lines ≤ 120 chars; no code change.
- Kind: behaviour (docs)
- Overview items: M14, §8.8 (loop also stops on an empty page)
- Files: MODIFY `README.md`
- Proof: no code change; existing suite stays green. Example code checked against the chunk 4 API by reading.

## Not planned
- Manual check (§11: Strict image paging cookie in a scratch script, few-results query to the last page): a script with network side effects; listed for the developer in the final summary instead.
- `.claude/documentation/` updates: out of scope per overview; inaccurate files are listed in the final summary.
