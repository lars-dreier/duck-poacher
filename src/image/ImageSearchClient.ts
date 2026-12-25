import { HttpError } from 'node-http-toolkit';
import type * as http from 'node:http';
import BotChallengeError from '../common/BotChallengeError.ts';
import type DdgHttpClient from '../common/DdgHttpClient.ts';
import type { DdgSearchOptions } from '../common/DdgSearchOptions.ts';
import GlobalSearchOptions from '../common/GlobalSearchOptions.ts';
import SearchResponse from '../common/SearchResponse.ts';
import type { DdgImageSearchOptions } from './DdgImageSearchOptions.ts';
import type ImageSearchParser from './ImageSearchParser.ts';
import type ImageSearchResult from './ImageSearchResult.ts';

/**
 * Talks to DuckDuckGo's image endpoint: scrapes a per-query `vqd` token from the search page, then fetches `i.js`
 * with the token, the positional `f` filter string and the safe search level. Further pages follow DDG's `next` URL
 * with the same vqd. A 403 or 202 from `i.js` is DDG blocking the client, so it is reported as a `BotChallengeError`
 * like a `challenge` body.
 */
export default class ImageSearchClient {
	// Order is important
	private static readonly OPTION_NAMES: Exclude<keyof DdgImageSearchOptions, keyof DdgSearchOptions>[] = [
		'time',
		'size',
		'color',
		'type',
		'layout',
		'license'
	];

	private static readonly USER_AGENT: string =
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0';

	// The header sets below are Firefox on macOS as captured from the browser, in its sending order. host and connection
	// are set explicitly, because Node would otherwise append them after the given headers. accept-encoding omits zstd
	// because HttpResponseReader cannot decode it.

	// A top-level page load.
	private static readonly TOKEN_HEADERS: http.OutgoingHttpHeaders = {
		host: 'duckduckgo.com',
		'user-agent': ImageSearchClient.USER_AGENT,
		accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
		'accept-language': 'en-US,en;q=0.9',
		'accept-encoding': 'gzip, deflate, br',
		dnt: '1',
		'sec-gpc': '1',
		connection: 'keep-alive',
		'upgrade-insecure-requests': '1',
		'sec-fetch-dest': 'document',
		'sec-fetch-mode': 'navigate',
		'sec-fetch-site': 'none',
		'sec-fetch-user': '?1'
	};

	// The page's fetch of i.js.
	private static readonly SEARCH_HEADERS: http.OutgoingHttpHeaders = {
		host: 'duckduckgo.com',
		'user-agent': ImageSearchClient.USER_AGENT,
		accept: '*/*',
		'accept-language': 'en-US,en;q=0.9',
		'accept-encoding': 'gzip, deflate, br',
		referer: 'https://duckduckgo.com/',
		dnt: '1',
		'sec-gpc': '1',
		connection: 'keep-alive',
		'sec-fetch-dest': 'empty',
		'sec-fetch-mode': 'cors',
		'sec-fetch-site': 'same-origin'
	};

	private static readonly TOKEN_REGEX: RegExp = /vqd=(?<vqd>[\d-]+)/;

	private static readonly FORBIDDEN_STATUS: number = 403;

	private static readonly FORBIDDEN_REASON: string = 'forbidden';

	private static readonly ACCEPTED_STATUS: number = 202;

	public constructor(
		private readonly _parser: ImageSearchParser,
		private readonly _httpClient: DdgHttpClient,
	) {}

	public async generateToken(query: string, options?: DdgSearchOptions): Promise<string> {
		const params = new URLSearchParams();
		params.append('q', query);
		params.append('atb', 'v299-1');
		params.append('iar', 'images');
		params.append('iax', 'images');
		params.append('ia', 'images');

		const url: string = `https://duckduckgo.com/?${params.toString()}`;
		const data: string = await this._httpClient.get(
			url,
			ImageSearchClient.TOKEN_HEADERS,
			options
		);
		const match: RegExpMatchArray | null = data.match(ImageSearchClient.TOKEN_REGEX);
		const vqd: string | undefined = match?.groups?.['vqd'];

		if (vqd == null) {
			throw new Error('Unable to read token from DuckDuckGo response.');
		}

		return vqd;
	}

	public async imageSearch(
		query: string,
		token: string,
		options?: DdgImageSearchOptions,
	): Promise<SearchResponse<ImageSearchResult>> {
		const searchOptions: DdgImageSearchOptions = options ?? {};
		const url: string = this.createSearchUrl(
			query,
			token,
			searchOptions
		);

		return this.fetchPage(
			url,
			token,
			searchOptions
		);
	}

	// Fetches one i.js page. `options` must be the ones of the search's first page: they set the safe search cookie,
	// which DDG does not carry in `next`.
	public async fetchPage(
		url: string,
		token: string,
		options: DdgImageSearchOptions,
	): Promise<SearchResponse<ImageSearchResult>> {
		const responseText: string = await this.fetchResults(url, options);
		const response: SearchResponse<ImageSearchResult> = this._parser.parse(responseText);
		const nextUrl: string | undefined = this.createNextPageUrl(
			response.nextUrl,
			url,
			token
		);

		return new SearchResponse(response.results, nextUrl);
	}

	// DDG blocks i.js with a `challenge` body (HTTP 200), a plain-text 403, or the same `challenge` body with HTTP 202;
	// callers get the same error for all three. DdgHttpClient rejects the 202, so its category is read from the error.
	private async fetchResults(url: string, options: DdgImageSearchOptions): Promise<string> {
		try {
			return await this._httpClient.get(
				url,
				ImageSearchClient.SEARCH_HEADERS,
				options
			);
		}
		catch (error: unknown) {
			if (error instanceof HttpError && error.statusCode === ImageSearchClient.FORBIDDEN_STATUS) {
				throw new BotChallengeError(ImageSearchClient.FORBIDDEN_REASON, { cause: error });
			}

			if (error instanceof HttpError && error.statusCode === ImageSearchClient.ACCEPTED_STATUS) {
				const reason: string = this._parser.readChallengeReason(error.body?.toString() ?? '');

				throw new BotChallengeError(reason, { cause: error });
			}

			throw error;
		}
	}

	private createSearchUrl(query: string, token: string, options: DdgImageSearchOptions): string {
		const params = new URLSearchParams();
		params.append('l', 'us-en');
		params.append('o', 'json');
		params.append('q', query);
		params.append('vqd', token);
		params.append('f', this.createImageSearchOptionsHeader(options));
		// i.js also carries the level as its `p` parameter, alongside the `p` cookie GlobalSearchOptions sets.
		params.append('p', new GlobalSearchOptions(options).safeSearchParam);

		return `https://duckduckgo.com/i.js?${params.toString()}`;
	}

	// DDG's `next` is relative to the i.js URL and omits the vqd; the browser appends the same vqd to every page.
	private createNextPageUrl(next: string | undefined, pageUrl: string, token: string): string | undefined {
		if (next == null) {
			return undefined;
		}

		const url = new URL(next, pageUrl);
		url.searchParams.set('vqd', token);

		return url.toString();
	}

	private createImageSearchOptionsHeader(options: DdgImageSearchOptions): string {
		const optionValues: string[] = [];

		for (const optionName of ImageSearchClient.OPTION_NAMES) {
			const optionValue: string | undefined = options[optionName];

			if (optionValue == null) {
				optionValues.push('');
			}
			else {
				optionValues.push(`${optionName}:${optionValue}`);
			}
		}

		return optionValues.join(',');
	}
}
