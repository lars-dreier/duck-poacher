import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type SearchResponse from '../../src/common/SearchResponse.ts';
import UnreadableResponseError from '../../src/common/UnreadableResponseError.ts';
import WebSearchParser from '../../src/web/WebSearchParser.ts';
import type WebSearchResult from '../../src/web/WebSearchResult.ts';

describe('WebSearchParser', () => {
	describe('parse', () => {
		it('maps DDG d.js result entries to WebSearchResult fields', () => {
			// Given a raw d.js body with two organic results and a trailing pagination entry.
			// The first result carries a nested `l` sublinks array to exercise bracket matching.
			const parser = new WebSearchParser();
			const responseText: string = `window.execDeep = function() {DDG.pageLayout.load('d',[`
				+ `{"a":"<b>LM</b> Studio runs models locally","c":"https://lmstudio.ai/","d":"lmstudio.ai",`
				+ `"t":"LM Studio","u":"https://lmstudio.ai/",`
				+ `"l":[{"text":"Download","targetUrl":"https://lmstudio.ai/download"}]},`
				+ `{"a":"Second result snippet","c":"https://example.com/","d":"example.com",`
				+ `"t":"Example","u":"https://example.com/"},`
				+ `{"n":"/d.js?q=lm%20studio&s=10"}`
				+ `]);DDG.duckbar.loadModule('related_searches', {});};`;

			// When the response is parsed
			const response: SearchResponse<WebSearchResult> = parser.parse(responseText);
			const results: WebSearchResult[] = response.results;

			// Then the trailing pagination entry is dropped and each result keeps DDG's t→title, u→url, a→description mapping
			assert.equal(results.length, 2);
			assert.equal(results[0]?.title, 'LM Studio');
			assert.equal(results[0]?.url, 'https://lmstudio.ai/');
			assert.equal(results[0]?.description, '<b>LM</b> Studio runs models locally');
			assert.equal(results[1]?.title, 'Example');
			assert.equal(results[1]?.url, 'https://example.com/');
			assert.equal(results[1]?.description, 'Second result snippet');
			// And the pagination entry supplies DDG's relative next-page URL
			assert.equal(response.nextUrl, '/d.js?q=lm%20studio&s=10');
		});

		it('returns no next-page URL when no entry carries one', () => {
			// Given a d.js body with one result and no pagination entry
			const parser = new WebSearchParser();
			const responseText: string = `window.execDeep = function() {DDG.pageLayout.load('d',[`
				+ `{"a":"Snippet","t":"Example","u":"https://example.com/"}`
				+ `]);};`;

			// When the response is parsed
			const response: SearchResponse<WebSearchResult> = parser.parse(responseText);

			// Then the result is kept and there is no next-page URL
			assert.equal(response.results.length, 1);
			assert.equal(response.nextUrl, undefined);
		});

		it('takes the next-page URL from a result entry that also carries it', () => {
			// Given a d.js body whose last result carries `n`
			const parser = new WebSearchParser();
			const responseText: string = `window.execDeep = function() {DDG.pageLayout.load('d',[`
				+ `{"a":"Snippet","t":"Example","u":"https://example.com/","n":"/d.js?q=x&s=10&dp=abc"}`
				+ `]);};`;

			// When the response is parsed
			const response: SearchResponse<WebSearchResult> = parser.parse(responseText);

			// Then the entry is a result and also supplies the next-page URL
			assert.equal(response.results.length, 1);
			assert.equal(response.results[0]?.title, 'Example');
			assert.equal(response.nextUrl, '/d.js?q=x&s=10&dp=abc');
		});

		it('returns an empty list for a response with no results', () => {
			// Given a d.js body whose result array is empty
			const parser = new WebSearchParser();
			const responseText: string = `window.execDeep = function() {DDG.pageLayout.load('d',[]);};`;

			// When the response is parsed
			const response: SearchResponse<WebSearchResult> = parser.parse(responseText);

			// Then the parsed list is empty and there is no next-page URL
			assert.equal(response.results.length, 0);
			assert.equal(response.nextUrl, undefined);
		});

		it('throws an UnreadableResponseError keeping the body when the results marker is missing', () => {
			// Given a body without DDG.pageLayout.load('d', ...)
			const parser = new WebSearchParser();
			const responseText: string = 'window.execDeep = function() {obfuscated();};';

			// When / Then parsing rejects it and keeps the body for diagnosis
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof UnreadableResponseError);
				assert.equal(error.responseText, responseText);
				return true;
			});
		});

		it('throws an UnreadableResponseError keeping the body when the results array is unbalanced', () => {
			// Given a body whose results array never closes
			const parser = new WebSearchParser();
			const responseText: string = `DDG.pageLayout.load('d',[{"t":"Example","u":"https://example.com/"}`;

			// When / Then parsing rejects it and keeps the body for diagnosis
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof UnreadableResponseError);
				assert.equal(error.responseText, responseText);
				return true;
			});
		});

		it('throws an UnreadableResponseError keeping the body when the results array is not valid JSON', () => {
			// Given a body whose balanced results array holds a JavaScript literal that JSON rejects
			const parser = new WebSearchParser();
			const responseText: string = `DDG.pageLayout.load('d',[{t:'Example',u:'https://example.com/'}]);`;

			// When / Then parsing rejects it and keeps the body for diagnosis
			assert.throws(() => parser.parse(responseText), (error: unknown) => {
				assert.ok(error instanceof UnreadableResponseError);
				assert.equal(error.responseText, responseText);
				return true;
			});
		});
	});
});
