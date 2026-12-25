import {
	AsyncResolvingHttpRequest,
	HttpError,
	HttpMethod,
	HttpResponseReader,
	HttpStatusCode
} from 'node-http-toolkit';
import type * as http from 'node:http';
import type { DdgSearchOptions } from './DdgSearchOptions.ts';
import GlobalSearchOptions from './GlobalSearchOptions.ts';

/**
 * Performs DuckDuckGo GET requests with the options every search shares applied to the headers.
 */
export default class DdgHttpClient {
	// DDG answers with 200 whenever it serves what was asked for. node-http-toolkit resolves every other 2xx as well,
	// which would hand a gate page such as d.js's 202 `window.execDeep` script to a parser as if it held results, so
	// any other status rejects here. The body is content-decoded, unlike in the toolkit's own HttpError, so it can be
	// read when diagnosing the failure.
	public async get(
		url: string,
		headers: http.OutgoingHttpHeaders,
		options?: DdgSearchOptions,
	): Promise<string> {
		const request = new AsyncResolvingHttpRequest(
			url,
			HttpMethod.GET,
			new GlobalSearchOptions(options).apply(headers)
		);
		const response: http.IncomingMessage = await request.resolve();
		const reader = new HttpResponseReader();
		const body: string = await reader.readData(response);
		// The toolkit rejects a response without a status code, so a resolved one always has it.
		const statusCode: number = response.statusCode as number;

		if (statusCode !== HttpStatusCode.OK) {
			throw new HttpError(
				statusCode,
				response.statusMessage ?? '',
				response.headers,
				Buffer.from(body)
			);
		}

		return body;
	}
}
