import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import SearchResponse from '../../src/common/SearchResponse.ts';

describe('SearchResponse', () => {
	describe('constructor', () => {
		it('exposes the results and next-page URL it was constructed with', () => {
			// Given a result list and a next-page URL
			const results: string[] = ['a', 'b'];
			const nextUrl: string = 'https://duckduckgo.com/i.js?q=test&s=100';

			// When a response is constructed from them
			const response = new SearchResponse(results, nextUrl);

			// Then both are exposed unchanged
			assert.equal(response.results, results);
			assert.equal(response.nextUrl, nextUrl);
		});

		it('exposes an undefined next-page URL when there is no further page', () => {
			// Given a result list and no next-page URL
			const results: string[] = [];

			// When a response is constructed without a next page
			const response = new SearchResponse(results, undefined);

			// Then the next-page URL is undefined
			assert.equal(response.results, results);
			assert.equal(response.nextUrl, undefined);
		});
	});
});
