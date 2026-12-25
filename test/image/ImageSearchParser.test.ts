import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import BotChallengeError from '../../src/common/BotChallengeError.ts';
import type SearchResponse from '../../src/common/SearchResponse.ts';
import UnreadableResponseError from '../../src/common/UnreadableResponseError.ts';
import ImageSearchParser from '../../src/image/ImageSearchParser.ts';
import type ImageSearchResult from '../../src/image/ImageSearchResult.ts';

describe('ImageSearchParser', () => {
	describe('parse', () => {
		it('maps DDG image/thumbnail pairs to ImageSearchResult fields', () => {
			// Given a raw DDG response with two results
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({
				results: [
					{ image: 'https://example.com/a.jpg', thumbnail: 'https://example.com/a-thumb.jpg' },
					{ image: 'https://example.com/b.jpg', thumbnail: 'https://example.com/b-thumb.jpg' }
				]
			});

			// When the response is parsed
			const results: ImageSearchResult[] = parser.parse(responseText).results;

			// Then each result keeps DDG's image→imageUrl and thumbnail→thumbnailUrl mapping
			assert.equal(results.length, 2);
			assert.equal(results[0]?.imageUrl, 'https://example.com/a.jpg');
			assert.equal(results[0]?.thumbnailUrl, 'https://example.com/a-thumb.jpg');
			assert.equal(results[1]?.imageUrl, 'https://example.com/b.jpg');
			assert.equal(results[1]?.thumbnailUrl, 'https://example.com/b-thumb.jpg');
		});

		it('returns an empty list for a response with no results', () => {
			// Given a raw DDG response with an empty results array
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({ results: [] });

			// When the response is parsed
			const results: ImageSearchResult[] = parser.parse(responseText).results;

			// Then the parsed list is empty
			assert.equal(results.length, 0);
		});

		it("returns DDG's relative next-page URL verbatim", () => {
			// Given a raw DDG response with a next-page URL
			const parser = new ImageSearchParser();
			const next: string = 'i.js?q=mountain%20landscape&o=json&p=1&s=100&u=bing&f=,,,,,&l=us-en';
			const responseText: string = JSON.stringify({ results: [], next });

			// When the response is parsed
			const response: SearchResponse<ImageSearchResult> = parser.parse(responseText);

			// Then the next-page URL is returned as DDG sent it
			assert.equal(response.nextUrl, next);
		});

		it('returns no next-page URL when DDG sends none', () => {
			// Given a raw DDG response without a next-page URL
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({ results: [] });

			// When the response is parsed
			const response: SearchResponse<ImageSearchResult> = parser.parse(responseText);

			// Then there is no next-page URL
			assert.equal(response.nextUrl, undefined);
		});

		it('returns no next-page URL when DDG sends an empty one', () => {
			// Given a raw DDG response with an empty next-page URL
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({ results: [], next: '' });

			// When the response is parsed
			const response: SearchResponse<ImageSearchResult> = parser.parse(responseText);

			// Then there is no next-page URL
			assert.equal(response.nextUrl, undefined);
		});

		it("throws BotChallengeError with DDG's reason when DDG answers with a challenge", () => {
			// Given a raw DDG response carrying a bot challenge and no results
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({
				response_type: 'botnet_challenge',
				challenge: { cc: 'botnet', s: 'images' }
			});

			// When the response is parsed
			// Then it fails with a BotChallengeError carrying DDG's category
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof BotChallengeError);
				assert.equal(error.reason, 'botnet');

				return true;
			});
		});

		it('reports an unknown reason when the challenge carries no category', () => {
			// Given a raw DDG challenge without a cc field
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({ challenge: {} });

			// When the response is parsed
			// Then the reason falls back to unknown
			assert.throws(() => parser.parse(responseText), { name: 'BotChallengeError', reason: 'unknown' });
		});

		it('throws an UnreadableResponseError keeping the body when the body is not JSON', () => {
			// Given an HTML body in place of i.js JSON
			const parser = new ImageSearchParser();
			const responseText: string = '<!DOCTYPE html><html><body>Not results</body></html>';

			// When / Then parsing rejects it and keeps the body for diagnosis
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof UnreadableResponseError);
				assert.equal(error.responseText, responseText);
				return true;
			});
		});

		it('throws an UnreadableResponseError keeping the body when the results array is missing', () => {
			// Given a JSON body without results or a challenge
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({ next: 'i.js?q=duck&o=json&s=100' });

			// When / Then parsing rejects it and keeps the body for diagnosis
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof UnreadableResponseError);
				assert.equal(error.responseText, responseText);
				return true;
			});
		});

		it('throws an UnreadableResponseError keeping the body when the body is JSON null', () => {
			// Given a body that is JSON but not an object
			const parser = new ImageSearchParser();
			const responseText: string = 'null';

			// When / Then parsing rejects it and keeps the body for diagnosis
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof UnreadableResponseError);
				assert.equal(error.responseText, responseText);
				return true;
			});
		});
	});

	describe('readChallengeReason', () => {
		it("returns DDG's category from a challenge body", () => {
			// Given a challenge body as DDG sends it with HTTP 202
			const parser = new ImageSearchParser();
			const responseText: string = JSON.stringify({ challenge: { cc: 'sre' } });

			// When the reason is read
			const reason: string = parser.readChallengeReason(responseText);

			// Then it is DDG's category
			assert.equal(reason, 'sre');
		});

		it('returns unknown for a body without a challenge category', () => {
			// Given a JSON body without a challenge
			const parser = new ImageSearchParser();

			// When the reason is read
			const reason: string = parser.readChallengeReason(JSON.stringify({ results: [] }));

			// Then the reason falls back to unknown
			assert.equal(reason, 'unknown');
		});

		it('returns unknown for a body that is not JSON', () => {
			// Given a plain-text body
			const parser = new ImageSearchParser();

			// When the reason is read
			const reason: string = parser.readChallengeReason('Accepted');

			// Then the reason falls back to unknown
			assert.equal(reason, 'unknown');
		});

		it('returns unknown for a JSON null body', () => {
			// Given a body that is JSON but not an object
			const parser = new ImageSearchParser();

			// When the reason is read
			const reason: string = parser.readChallengeReason('null');

			// Then the reason falls back to unknown
			assert.equal(reason, 'unknown');
		});
	});
});
