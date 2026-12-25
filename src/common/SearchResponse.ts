/**
 * One page of search results as read from a DuckDuckGo response, with the URL of the page after it. Immutable.
 */
export default class SearchResponse<TResult> {
	public constructor(
		/** The results of this page, in DuckDuckGo's order. */
		public readonly results: TResult[],
		/**
		 * URL of the next page, or `undefined` when there is none. From a parser: as DDG sent it (relative). From a
		 * client: absolute, ready to fetch.
		 */
		public readonly nextUrl: string | undefined,
	) {}
}
