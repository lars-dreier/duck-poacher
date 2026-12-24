import { HttpError } from 'node-http-toolkit';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import BotChallengeError from '../../src/common/BotChallengeError.ts';
import DdgHttpClient from '../../src/common/DdgHttpClient.ts';
import WebSearchClient from '../../src/web/WebSearchClient.ts';
import WebSearchParser from '../../src/web/WebSearchParser.ts';

const SEARCH_URL: string = 'https://links.duckduckgo.com/d.js?q=x&s=10&dp=abc';

/**
 * Stands in for the network: fails every request with the given error.
 */
class FailingHttpClient extends DdgHttpClient {
	public constructor(private readonly _error: Error) {
		super();
	}

	public override get(): Promise<string> {
		return Promise.reject(this._error);
	}
}

describe('WebSearchClient', () => {
	describe('webSearch', () => {
		it('reports a 202 from d.js as a browser-check bot challenge', async () => {
			// Given a client whose d.js request is answered with HTTP 202 and DDG's browser-check script
			const accepted = new HttpError(202, 'Accepted', {}, Buffer.from('let jsa;\ntry { jsa = 1; } catch (e) {}'));
			const client = new WebSearchClient(new WebSearchParser(), new FailingHttpClient(accepted));

			// When a web search is performed
			// Then it fails with a BotChallengeError that keeps the 202 as its cause
			await assert.rejects(client.webSearch(SEARCH_URL), (error: unknown) => {
				assert.ok(error instanceof BotChallengeError);
				assert.equal(error.reason, 'browser-check');
				assert.equal(error.cause, accepted);

				return true;
			});
		});

		it('passes other HTTP errors through unchanged', async () => {
			// Given a client whose d.js request fails with HTTP 500
			const serverError = new HttpError(500, 'Internal Server Error');
			const client = new WebSearchClient(new WebSearchParser(), new FailingHttpClient(serverError));

			// When a web search is performed
			// Then the original HttpError is rethrown
			await assert.rejects(client.webSearch(SEARCH_URL), (error: unknown) => {
				assert.equal(error, serverError);

				return true;
			});
		});
	});
});
