import { HttpError } from 'node-http-toolkit';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import * as zlib from 'node:zlib';
import DdgHttpClient from '../../src/common/DdgHttpClient.ts';

interface ICannedResponse {
	statusCode: number;
	headers: http.OutgoingHttpHeaders;
	body: Buffer;
}

// Serves one canned response on a loopback port for the duration of `run`, so the client's real request and response
// handling is exercised without reaching DuckDuckGo.
async function withServer(answer: ICannedResponse, run: (url: string) => Promise<void>): Promise<void> {
	const server: http.Server = http.createServer((_request, response) => {
		response.writeHead(answer.statusCode, answer.headers);
		response.end(answer.body);
	});

	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

	try {
		const { port }: AddressInfo = server.address() as AddressInfo;
		await run(`http://127.0.0.1:${port}/d.js`);
	}
	finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}

describe('DdgHttpClient', () => {
	describe('get', () => {
		it('returns the decoded body of a 200 response', async () => {
			// Given a server answering 200 with a gzip-encoded body
			const answer: ICannedResponse = {
				statusCode: 200,
				headers: { 'content-encoding': 'gzip' },
				body: zlib.gzipSync('results')
			};

			await withServer(answer, async (url) => {
				// When the client fetches it
				const body: string = await new DdgHttpClient().get(url, {});

				// Then it gets the decoded body
				assert.equal(body, 'results');
			});
		});

		it('rejects a 202 response with an HttpError carrying status, headers and decoded body', async () => {
			// Given a server answering 202 with a gzip-encoded script, as DDG's d.js gate does
			const answer: ICannedResponse = {
				statusCode: 202,
				headers: { 'content-encoding': 'gzip', 'x-gate': 'deep' },
				body: zlib.gzipSync('window.execDeep=function(){}')
			};

			await withServer(answer, async (url) => {
				// When the client fetches it
				// Then it rejects with the status, the headers and the body decoded for reading
				await assert.rejects(new DdgHttpClient().get(url, {}), (error: unknown) => {
					assert.ok(error instanceof HttpError);
					assert.equal(error.statusCode, 202);
					assert.equal(error.headers?.['x-gate'], 'deep');
					assert.equal(error.body?.toString(), 'window.execDeep=function(){}');
					return true;
				});
			});
		});
	});
});
