import BotChallengeError from '../common/BotChallengeError.ts';
import SearchResponse from '../common/SearchResponse.ts';
import UnreadableResponseError from '../common/UnreadableResponseError.ts';
import ImageSearchResult from './ImageSearchResult.ts';

/**
 * Parses an `i.js` JSON body into `ImageSearchResult`s and DDG's relative next-page URL.
 */
export default class ImageSearchParser {
	private static readonly UNKNOWN_REASON: string = 'unknown';

	/**
	 * @returns The results and DDG's relative next-page URL (`undefined` when DDG sent none).
	 * @throws `BotChallengeError` if DuckDuckGo sent a bot challenge in place of results. `UnreadableResponseError` if
	 * the body is not a JSON object with a `results` array.
	 */
	public parse(responseText: string): SearchResponse<ImageSearchResult> {
		const response: IDdgResponse | null = this.readJson(responseText);

		if (response?.challenge != null) {
			throw new BotChallengeError(response.challenge.cc ?? ImageSearchParser.UNKNOWN_REASON);
		}

		if (response == null || !Array.isArray(response.results)) {
			throw new UnreadableResponseError(responseText);
		}

		const parsedResults: IDdgResult[] = response.results;
		const searchResults: ImageSearchResult[] = [];

		for (const result of parsedResults) {
			searchResults.push(new ImageSearchResult(result.thumbnail, result.image));
		}

		const nextUrl: string | undefined = response.next == null || response.next === '' ? undefined : response.next;

		return new SearchResponse(searchResults, nextUrl);
	}

	/**
	 * Reads DDG's challenge category from a body that came with a blocking status rather than results.
	 *
	 * @returns The challenge's `cc`, or `unknown` if the body is not JSON or carries no category.
	 */
	public readChallengeReason(responseText: string): string {
		try {
			const response: IDdgResponse | null = JSON.parse(responseText) as IDdgResponse | null;

			return response?.challenge?.cc ?? ImageSearchParser.UNKNOWN_REASON;
		}
		catch {
			return ImageSearchParser.UNKNOWN_REASON;
		}
	}

	private readJson(responseText: string): IDdgResponse | null {
		try {
			return JSON.parse(responseText) as IDdgResponse | null;
		}
		catch {
			throw new UnreadableResponseError(responseText);
		}
	}
}

interface IDdgResponse {
	results: IDdgResult[];
	// Relative URL of the next page, without vqd; absent when DDG has no further page.
	next?: string;
	// Sent in place of `results` when DDG suspects a bot.
	challenge?: IDdgChallenge;
}

interface IDdgChallenge {
	cc?: string;
}

interface IDdgResult {
	image: string;
	thumbnail: string;
}
