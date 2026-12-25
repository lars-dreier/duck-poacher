import { HttpError } from 'node-http-toolkit';
import assert from 'node:assert/strict';
import type * as http from 'node:http';
import { describe, it } from 'node:test';
import DdgHttpClient from '../../src/common/DdgHttpClient.ts';
import type { DdgSearchOptions } from '../../src/common/DdgSearchOptions.ts';
import type SearchResponse from '../../src/common/SearchResponse.ts';
import WebSearchClient from '../../src/web/WebSearchClient.ts';
import WebSearchPage from '../../src/web/WebSearchPage.ts';
import WebSearchParser from '../../src/web/WebSearchParser.ts';
import type WebSearchResult from '../../src/web/WebSearchResult.ts';

const FIRST_PAGE_URL: string = 'https://links.duckduckgo.com/d.js?q=x&s=0&dp=xyz';

const FIRST_PAGE: string = `window.execDeep = function() {DDG.pageLayout.load('d',[`
	+ `{"a":"First snippet","t":"First","u":"https://example.com/1"},`
	+ `{"n":"/d.js?q=x&s=10&dp=abc%3D"}`
	+ `]);};`;

const LAST_PAGE: string = `window.execDeep = function() {DDG.pageLayout.load('d',[`
	+ `{"a":"Second snippet","t":"Second","u":"https://example.com/2"}`
	+ `]);};`;

/**
 * Stands in for the network: records every request and answers with the given bodies or errors in order, repeating the
 * last one when they run out.
 */
class RecordingHttpClient extends DdgHttpClient {
	public readonly urls: string[] = [];
	public readonly options: (DdgSearchOptions | undefined)[] = [];

	public constructor(private readonly _answers: (string | Error)[]) {
		super();
	}

	public override get(
		url: string,
		_headers: http.OutgoingHttpHeaders,
		options?: DdgSearchOptions,
	): Promise<string> {
		const index: number = Math.min(this.urls.length, this._answers.length - 1);
		const answer: string | Error | undefined = this._answers[index];

		this.urls.push(url);
		this.options.push(options);

		return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer ?? '');
	}
}

// DuckDuckGo takes no injected HTTP client, so the first page is built the way it builds one.
async function fetchFirstPage(client: WebSearchClient): Promise<WebSearchPage> {
	const response: SearchResponse<WebSearchResult> = await client.webSearch(FIRST_PAGE_URL);

	return new WebSearchPage(client, response.results, response.nextUrl);
}

describe('WebSearchPage', () => {
	describe('hasNextPage', () => {
		it('is true when DDG sent a next-page URL', async () => {
			// Given a first page whose response carries `n`
			const client = new WebSearchClient(new WebSearchParser(), new RecordingHttpClient([FIRST_PAGE]));

			// When the first page is fetched
			const page: WebSearchPage = await fetchFirstPage(client);

			// Then it offers a further page
			assert.equal(page.hasNextPage, true);
		});

		it('is false when DDG sent no next-page URL', async () => {
			// Given a first page whose response carries no `n`
			const client = new WebSearchClient(new WebSearchParser(), new RecordingHttpClient([LAST_PAGE]));

			// When the first page is fetched
			const page: WebSearchPage = await fetchFirstPage(client);

			// Then it offers no further page
			assert.equal(page.hasNextPage, false);
		});
	});

	describe('fetchNextPage', () => {
		it("follows DDG's signed next URL on links.duckduckgo.com without re-encoding it", async () => {
			// Given a first page with a relative, signed next-page URL
			const httpClient = new RecordingHttpClient([FIRST_PAGE, LAST_PAGE]);
			const client = new WebSearchClient(new WebSearchParser(), httpClient);
			const page: WebSearchPage = await fetchFirstPage(client);

			// When the next page is fetched
			const nextPage: WebSearchPage = await page.fetchNextPage();

			// Then the URL is resolved against the first page's host, its encoding untouched, and sent without options
			assert.equal(httpClient.urls.length, 2);
			assert.equal(httpClient.urls[1], 'https://links.duckduckgo.com/d.js?q=x&s=10&dp=abc%3D');
			assert.equal(httpClient.options[1], undefined);
			// And it returns the next page's results
			assert.equal(nextPage.results.length, 1);
			assert.equal(nextPage.results[0]?.title, 'Second');
			assert.equal(nextPage.hasNextPage, false);
		});

		it('rejects without a request when there is no further page', async () => {
			// Given a page without a next page
			const httpClient = new RecordingHttpClient([LAST_PAGE]);
			const page: WebSearchPage = await fetchFirstPage(new WebSearchClient(new WebSearchParser(), httpClient));

			// When the next page is requested
			// Then it rejects and sends nothing
			await assert.rejects(page.fetchNextPage(), {
				message: 'DuckDuckGo offers no further page for this search.'
			});
			assert.equal(httpClient.urls.length, 1);
		});

		it('leaves the page unchanged on failure so the same request can be repeated', async () => {
			// Given a first page whose next page fails once, then succeeds
			const serverError = new HttpError(500, 'Internal Server Error');
			const httpClient = new RecordingHttpClient([FIRST_PAGE, serverError, LAST_PAGE]);
			const page: WebSearchPage = await fetchFirstPage(new WebSearchClient(new WebSearchParser(), httpClient));

			// When the next page is requested
			// Then the first attempt rejects with the HTTP error
			await assert.rejects(page.fetchNextPage(), (error: unknown) => {
				assert.equal(error, serverError);

				return true;
			});
			// And the page still has its results and its next page
			assert.equal(page.results.length, 1);
			assert.equal(page.hasNextPage, true);

			// When the next page is requested again
			const nextPage: WebSearchPage = await page.fetchNextPage();

			// Then the identical request is sent and resolves
			assert.equal(httpClient.urls[2], httpClient.urls[1]);
			assert.equal(nextPage.results.length, 1);
		});

		it('sends two identical requests for two concurrent calls', async () => {
			// Given a first page with a next page
			const httpClient = new RecordingHttpClient([FIRST_PAGE, LAST_PAGE]);
			const page: WebSearchPage = await fetchFirstPage(new WebSearchClient(new WebSearchParser(), httpClient));

			// When the next page is requested twice at once
			const nextPages: WebSearchPage[] = await Promise.all([page.fetchNextPage(), page.fetchNextPage()]);

			// Then both requests are identical and resolve independently
			assert.equal(httpClient.urls.length, 3);
			assert.equal(httpClient.urls[2], httpClient.urls[1]);
			assert.notEqual(nextPages[0], nextPages[1]);
		});
	});
});
