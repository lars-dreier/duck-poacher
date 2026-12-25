/**
 * Thrown when DuckDuckGo answers a search with a bot challenge instead of results: an `i.js` `challenge` body (HTTP
 * 200 or 202), an `i.js` HTTP 403, or the `d.js` browser check (HTTP 202). The `i.js` blocks are usually temporary: a
 * search on the real website clears them. `name` is fixed so callers can identify the error where `instanceof` fails,
 * which happens when an app loads both the ESM and CJS builds.
 */
export default class BotChallengeError extends Error {
	public override readonly name: string = 'BotChallengeError';

	public constructor(
		/**
		 * DDG's undocumented category for the challenge, e.g. `botnet` or `sre`; `unknown` if it sent none; `forbidden`
		 * for a 403; `browser-check` for the `d.js` browser check.
		 */
		public readonly reason: string,
		/** Standard error options; `cause` carries the underlying failure, e.g. the 403 or 202 `HttpError`. */
		options?: ErrorOptions,
	) {
		super(`DuckDuckGo answered with a bot challenge (${reason}) instead of results.`, options);
	}
}
