import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import UnreadableResponseError from '../../src/common/UnreadableResponseError.ts';

describe('UnreadableResponseError', () => {
	describe('constructor', () => {
		it('keeps the response text and has a fixed name', () => {
			// Given a body DDG sent instead of results
			const responseText: string = '<html>not results</html>';

			// When the error is created
			const error = new UnreadableResponseError(responseText);

			// Then it is an Error identifiable by class and name that keeps the body as received
			assert.ok(error instanceof Error);
			assert.equal(error.name, 'UnreadableResponseError');
			assert.equal(error.message, 'Unable to read results from DuckDuckGo response.');
			assert.equal(error.responseText, responseText);
		});
	});
});
