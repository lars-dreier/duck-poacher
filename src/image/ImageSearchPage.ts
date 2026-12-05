import type SearchResponse from '../common/SearchResponse.ts';
import type { DdgImageSearchOptions } from './DdgImageSearchOptions.ts';
import type ImageSearchClient from './ImageSearchClient.ts';
import type ImageSearchResult from './ImageSearchResult.ts';

/**
 * One page of an image search. Immutable: `fetchNextPage` returns a new page and leaves this one unchanged, so a
 * failed request can be repeated by calling it again. Every page reuses the first page's `vqd` token, filters and
 * safe search level.
 */
export default class ImageSearchPage {
	public constructor(
		private readonly _client: ImageSearchClient,
		private readonly _token: string,
		private readonly _options: DdgImageSearchOptions,
		/** The results of this page, in DuckDuckGo's order. */
		public readonly results: ImageSearchResult[],
		private readonly _nextUrl: string | undefined,
	) {}

	/**
	 * Whether DuckDuckGo offers a further page. Answered without a request.
	 */
	public get hasNextPage(): boolean {
		return this._nextUrl != null;
	}

	/**
	 * Fetches the next page with one `i.js` request, reusing this search's token, filters and safe search level.
	 *
	 * @returns The next page; this page is unchanged.
	 * @throws If there is no further page (`hasNextPage` is false). `BotChallengeError` if DuckDuckGo answers with a
	 * bot challenge or HTTP 403 (`reason` `forbidden`). Also throws if the response body cannot be parsed. HTTP errors
	 * are propagated. A failed call can be repeated.
	 */
	public async fetchNextPage(): Promise<ImageSearchPage> {
		if (this._nextUrl == null) {
			throw new Error('DuckDuckGo offers no further page for this search.');
		}

		const response: SearchResponse<ImageSearchResult> = await this._client.fetchPage(
			this._nextUrl,
			this._token,
			this._options
		);

		return new ImageSearchPage(
			this._client,
			this._token,
			this._options,
			response.results,
			response.nextUrl
		);
	}
}
