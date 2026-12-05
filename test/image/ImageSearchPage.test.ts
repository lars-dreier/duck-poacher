import { HttpError } from 'node-http-toolkit';
import assert from 'node:assert/strict';
import type * as http from 'node:http';
import { describe, it } from 'node:test';
import BotChallengeError from '../../src/common/BotChallengeError.ts';
import DdgHttpClient from '../../src/common/DdgHttpClient.ts';
import type { DdgSearchOptions } from '../../src/common/DdgSearchOptions.ts';
import type { DdgImageSearchOptions } from '../../src/image/DdgImageSearchOptions.ts';
import ImageSearchClient from '../../src/image/ImageSearchClient.ts';
import type ImageSearchPage from '../../src/image/ImageSearchPage.ts';
import ImageSearchParser from '../../src/image/ImageSearchParser.ts';
import ImageSearchSession from '../../src/image/ImageSearchSession.ts';

const NEXT: string = 'i.js?q=test&o=json&p=1&s=100&u=bing&f=,size:Large,,,,&l=us-en';

const FIRST_PAGE: string = JSON.stringify({
	results: [{ image: 'https://example.com/1.jpg', thumbnail: 'https://example.com/1-thumb.jpg' }],
	next: NEXT
});

const LAST_PAGE: string = JSON.stringify({
	results: [{ image: 'https://example.com/2.jpg', thumbnail: 'https://example.com/2-thumb.jpg' }]
});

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

function createSession(httpClient: RecordingHttpClient): ImageSearchSession {
	return new ImageSearchSession(new ImageSearchClient(new ImageSearchParser(), httpClient), 'test', '4-123');
}

describe('ImageSearchPage', () => {
	describe('hasNextPage', () => {
		it('is true when DDG sent a next-page URL', async () => {
			// Given a first page whose response carries `next`
			const httpClient = new RecordingHttpClient([FIRST_PAGE]);

			// When the first page is fetched
			const page: ImageSearchPage = await createSession(httpClient).searchPage();

			// Then it offers a further page
			assert.equal(page.hasNextPage, true);
		});

		it('is false when DDG sent no next-page URL', async () => {
			// Given a first page whose response carries no `next`
			const httpClient = new RecordingHttpClient([LAST_PAGE]);

			// When the first page is fetched
			const page: ImageSearchPage = await createSession(httpClient).searchPage();

			// Then it offers no further page
			assert.equal(page.hasNextPage, false);
		});
	});

	describe('fetchNextPage', () => {
		it("follows DDG's next URL with the session token and the first page's options", async () => {
			// Given a first page searched with filters and a safe search level
			const httpClient = new RecordingHttpClient([FIRST_PAGE, LAST_PAGE]);
			const options: DdgImageSearchOptions = { size: 'Large', safeSearch: 'Strict' };
			const page: ImageSearchPage = await createSession(httpClient).searchPage(options);

			// When the next page is fetched
			const nextPage: ImageSearchPage = await page.fetchNextPage();

			// Then it requests the absolute i.js URL from `next` plus the token, with the first page's options
			const url = new URL(httpClient.urls[1] ?? '');
			assert.equal(httpClient.urls.length, 2);
			assert.equal(url.origin, 'https://duckduckgo.com');
			assert.equal(url.pathname, '/i.js');
			assert.equal(url.searchParams.get('q'), 'test');
			assert.equal(url.searchParams.get('vqd'), '4-123');
			assert.equal(url.searchParams.get('s'), '100');
			assert.equal(url.searchParams.get('u'), 'bing');
			assert.equal(url.searchParams.get('f'), ',size:Large,,,,');
			assert.deepEqual(httpClient.options[1], options);
			// And it returns the next page's results
			assert.equal(nextPage.results.length, 1);
			assert.equal(nextPage.results[0]?.imageUrl, 'https://example.com/2.jpg');
			assert.equal(nextPage.hasNextPage, false);
		});

		it('rejects without a request when there is no further page', async () => {
			// Given a page without a next page
			const httpClient = new RecordingHttpClient([LAST_PAGE]);
			const page: ImageSearchPage = await createSession(httpClient).searchPage();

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
			const page: ImageSearchPage = await createSession(httpClient).searchPage();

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
			const nextPage: ImageSearchPage = await page.fetchNextPage();

			// Then the identical request is sent and resolves
			assert.equal(httpClient.urls[2], httpClient.urls[1]);
			assert.equal(nextPage.results.length, 1);
		});

		it('sends two identical requests for two concurrent calls', async () => {
			// Given a first page with a next page
			const httpClient = new RecordingHttpClient([FIRST_PAGE, LAST_PAGE]);
			const page: ImageSearchPage = await createSession(httpClient).searchPage();

			// When the next page is requested twice at once
			const nextPages: ImageSearchPage[] = await Promise.all([page.fetchNextPage(), page.fetchNextPage()]);

			// Then both requests are identical and resolve independently
			assert.equal(httpClient.urls.length, 3);
			assert.equal(httpClient.urls[2], httpClient.urls[1]);
			assert.notEqual(nextPages[0], nextPages[1]);
		});

		it("is not affected by changes to the caller's options after the first page", async () => {
			// Given a first page searched with an options object the caller changes afterwards
			const httpClient = new RecordingHttpClient([FIRST_PAGE, LAST_PAGE]);
			const options: DdgImageSearchOptions = { safeSearch: 'Strict' };
			const page: ImageSearchPage = await createSession(httpClient).searchPage(options);
			options.safeSearch = 'Off';

			// When the next page is fetched
			await page.fetchNextPage();

			// Then it is sent with the first page's safe search level
			assert.equal(httpClient.options[1]?.safeSearch, 'Strict');
		});

		it('reports a 403 on a next page as a bot challenge', async () => {
			// Given a first page whose next page is rejected with HTTP 403
			const forbidden = new HttpError(403, 'Forbidden');
			const httpClient = new RecordingHttpClient([FIRST_PAGE, forbidden]);
			const page: ImageSearchPage = await createSession(httpClient).searchPage();

			// When the next page is requested
			// Then it fails with a BotChallengeError that keeps the 403 as its cause
			await assert.rejects(page.fetchNextPage(), (error: unknown) => {
				assert.ok(error instanceof BotChallengeError);
				assert.equal(error.reason, 'forbidden');
				assert.equal(error.cause, forbidden);

				return true;
			});
		});
	});
});
