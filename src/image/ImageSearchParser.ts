import BotChallengeError from '../common/BotChallengeError.ts';
import SearchResponse from '../common/SearchResponse.ts';
import ImageSearchResult from './ImageSearchResult.ts';

/**
 * Parses an `i.js` JSON body into `ImageSearchResult`s and DDG's relative next-page URL.
 */
export default class ImageSearchParser {
	/**
	 * @returns The results and DDG's relative next-page URL (`undefined` when DDG sent none).
	 * @throws `BotChallengeError` if DuckDuckGo sent a bot challenge in place of results. Also throws if the body is
	 * not JSON or lacks `results`.
	 */
	public parse(responseText: string): SearchResponse<ImageSearchResult> {
		const response: IDdgResponse = JSON.parse(responseText) as IDdgResponse;

		if (response.challenge != null) {
			throw new BotChallengeError(response.challenge.cc ?? 'unknown');
		}

		const parsedResults: IDdgResult[] = response.results;
		const searchResults: ImageSearchResult[] = [];

		for (const result of parsedResults) {
			searchResults.push(new ImageSearchResult(result.thumbnail, result.image));
		}

		const nextUrl: string | undefined = response.next == null || response.next === '' ? undefined : response.next;

		return new SearchResponse(searchResults, nextUrl);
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
