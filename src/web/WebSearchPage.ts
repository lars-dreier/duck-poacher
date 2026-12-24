import type SearchResponse from '../common/SearchResponse.ts';
import type WebSearchClient from './WebSearchClient.ts';
import type WebSearchResult from './WebSearchResult.ts';

/**
 * One page of a web search. Immutable: `fetchNextPage` returns a new page and leaves this one unchanged, so a failed
 * request can be repeated by calling it again. Pages come strictly in order: each next URL arrives signed in the
 * previous response, so the query and safe search level cannot change. Not part of the public API while DDG gates
 * every page after the first with its browser check.
 */
export default class WebSearchPage {
	public constructor(
		private readonly _client: WebSearchClient,
		/** The results of this page, in DuckDuckGo's order. */
		public readonly results: WebSearchResult[],
		private readonly _nextUrl: string | undefined,
	) {}

	/**
	 * Whether DuckDuckGo offers a further page. Answered without a request.
	 */
	public get hasNextPage(): boolean {
		return this._nextUrl != null;
	}

	/**
	 * Fetches the next page with one `d.js` request, following the signed URL from this page's response.
	 *
	 * @returns The next page; this page is unchanged.
	 * @throws If there is no further page (`hasNextPage` is false). `BotChallengeError` (`reason` `browser-check`) if
	 * DuckDuckGo answers with its browser check instead of results. Also throws if the results cannot be read from the
	 * response (`Unable to read results from DuckDuckGo response.`). HTTP errors are propagated. A failed call can be
	 * repeated.
	 */
	public async fetchNextPage(): Promise<WebSearchPage> {
		if (this._nextUrl == null) {
			throw new Error('DuckDuckGo offers no further page for this search.');
		}

		const response: SearchResponse<WebSearchResult> = await this._client.webSearch(this._nextUrl);

		return new WebSearchPage(
			this._client,
			response.results,
			response.nextUrl
		);
	}
}
