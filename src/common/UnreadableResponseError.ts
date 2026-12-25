/**
 * Thrown when a DuckDuckGo response arrived but its results cannot be read from it. `responseText` keeps the body as
 * received, so the cause (a changed format, a gate page, a wrong URL) can be read from it. `name` is fixed so callers
 * can identify the error where `instanceof` fails, which happens when an app loads both the ESM and CJS builds.
 */
export default class UnreadableResponseError extends Error {
	public override readonly name: string = 'UnreadableResponseError';

	public constructor(
		/** The response body as received, content-decoded. */
		public readonly responseText: string,
	) {
		super('Unable to read results from DuckDuckGo response.');
	}
}
