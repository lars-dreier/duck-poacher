import SearchResponse from '../common/SearchResponse.ts';
import UnreadableResponseError from '../common/UnreadableResponseError.ts';
import WebSearchResult from './WebSearchResult.ts';

/**
 * Parses a `d.js` response into `WebSearchResult`s and DDG's relative next-page URL. The results are an array literal
 * embedded in a `DDG.pageLayout.load('d', [...])` call, found by its marker and a string-aware bracket scan. Entries
 * without a title or URL are skipped; a missing marker, an unbalanced array or an array that is not valid JSON throws
 * an `UnreadableResponseError` that keeps the body.
 */
export default class WebSearchParser {
	private static readonly RESULTS_MARKER: string = "DDG.pageLayout.load('d',";

	public parse(responseText: string): SearchResponse<WebSearchResult> {
		const entries: IDdgWebResult[] = this.extractResults(responseText);
		const searchResults: WebSearchResult[] = [];
		let nextUrl: string | undefined;

		for (const entry of entries) {
			// Read before the result filter: `n` comes on a standalone entry or on the last result.
			if (entry.n != null && entry.n !== '') {
				nextUrl = entry.n;
			}

			if (entry.t == null || entry.u == null) {
				continue;
			}

			searchResults.push(
				new WebSearchResult(
					entry.t,
					entry.u,
					entry.a ?? ''
				)
			);
		}

		return new SearchResponse(searchResults, nextUrl);
	}

	private extractResults(responseText: string): IDdgWebResult[] {
		const markerIndex: number = responseText.indexOf(WebSearchParser.RESULTS_MARKER);

		if (markerIndex < 0) {
			throw new UnreadableResponseError(responseText);
		}

		const arrayStart: number = responseText.indexOf('[', markerIndex);
		const arrayEnd: number = this.findMatchingBracket(responseText, arrayStart);
		const arrayLiteral: string = responseText.slice(arrayStart, arrayEnd + 1);

		try {
			return JSON.parse(arrayLiteral) as IDdgWebResult[];
		}
		catch {
			throw new UnreadableResponseError(responseText);
		}
	}

	private findMatchingBracket(text: string, openIndex: number): number {
		let depth: number = 0;
		let isInString: boolean = false;

		for (let i: number = openIndex; i < text.length; i++) {
			const char: string = text[i] as string;

			if (isInString) {
				if (char === '\\') {
					i++;
				}
				else if (char === '"') {
					isInString = false;
				}

				continue;
			}

			if (char === '"') {
				isInString = true;
			}
			else if (char === '[') {
				depth++;
			}
			else if (char === ']') {
				depth--;

				if (depth === 0) {
					return i;
				}
			}
		}

		throw new UnreadableResponseError(text);
	}
}

interface IDdgWebResult {
	t?: string;
	u?: string;
	a?: string;
	// Relative URL of the next page's d.js, with its own signature.
	n?: string;
}
