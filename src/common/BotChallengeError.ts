/**
 * Thrown when DuckDuckGo answers a search with a bot challenge instead of results: a `challenge` body (HTTP 200 or
 * 202) or an HTTP 403. Usually temporary: a search on the real website clears it. `name` is fixed so callers can
 * identify the error where `instanceof` fails, which happens when an app loads both the ESM and CJS builds.
 */
export default class BotChallengeError extends Error {
	public override readonly name: string = 'BotChallengeError';

	public constructor(
		/**
		 * DDG's undocumented category for the challenge, e.g. `botnet` or `sre`; `unknown` if it sent none; `forbidden`
		 * for a 403.
		 */
		public readonly reason: string,
		/** Standard error options; `cause` carries the underlying failure, e.g. the 403 or 202 `HttpError`. */
		options?: ErrorOptions,
	) {
		super(`DuckDuckGo answered with a bot challenge (${reason}) instead of results.`, options);
	}
}
