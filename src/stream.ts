/**
 * Incremental helpers for feeding model output in as it arrives.
 */

import { parseWithMeta } from "./parse.js"
import type { Json, ParseOptions, ParseResult } from "./parse.js"

export interface StreamSnapshot<T = Json> extends ParseResult<T> {
	/** Raw text received so far. */
	text: string
}

/**
 * Accumulates chunks and exposes the best-effort value after each one.
 *
 * ```ts
 * const acc = new PartialJson()
 * for await (const chunk of tokens) {
 *   const snapshot = acc.push(chunk)
 *   render(snapshot.value)
 * }
 * ```
 */
export class PartialJson<T = Json> {
	private buffer = ""
	private snapshot: StreamSnapshot<T>
	private readonly options: ParseOptions

	constructor(options: ParseOptions = {}) {
		this.options = options
		this.snapshot = {
			value: undefined,
			complete: false,
			incompletePath: null,
			text: "",
		}
	}

	/** Append a chunk and return the current snapshot. */
	push(chunk: string): StreamSnapshot<T> {
		this.buffer += chunk
		try {
			const result = parseWithMeta<T>(this.buffer, this.options)
			this.snapshot = { ...result, text: this.buffer }
		} catch {
			// Malformed so far. Keep the last good snapshot; a later chunk may fix it.
			this.snapshot = { ...this.snapshot, text: this.buffer }
		}
		return this.snapshot
	}

	/** Latest best-effort value. */
	get value(): T | undefined {
		return this.snapshot.value
	}

	/** `true` once a whole JSON value has been received. */
	get complete(): boolean {
		return this.snapshot.complete
	}

	/** Path of the node still being written, or `null`. */
	get incompletePath(): Array<string | number> | null {
		return this.snapshot.incompletePath
	}

	/** Everything received so far. */
	get text(): string {
		return this.buffer
	}

	/** Clear all state so the instance can be reused. */
	reset(): void {
		this.buffer = ""
		this.snapshot = {
			value: undefined,
			complete: false,
			incompletePath: null,
			text: "",
		}
	}
}

export interface StreamOptions extends ParseOptions {
	/**
	 * Only yield when the parsed value actually changed, instead of once per
	 * chunk. Default: `true`.
	 */
	onlyOnChange?: boolean
}

/**
 * Turn a stream of text chunks into a stream of progressively complete values.
 *
 * ```ts
 * for await (const { value, complete } of parseStream(tokens)) {
 *   render(value)
 * }
 * ```
 */
export async function* parseStream<T = Json>(
	source: AsyncIterable<string> | Iterable<string>,
	options: StreamOptions = {},
): AsyncGenerator<StreamSnapshot<T>, void, void> {
	const { onlyOnChange = true, ...parseOptions } = options
	const accumulator = new PartialJson<T>(parseOptions)
	let previous: string | undefined

	for await (const chunk of source as AsyncIterable<string>) {
		const snapshot = accumulator.push(chunk)
		if (onlyOnChange) {
			// Reaching completion counts as a change even when the value is
			// already final, so consumers always see a `complete: true` snapshot.
			const fingerprint = `${snapshot.complete ? "1" : "0"}:${JSON.stringify(
				snapshot.value ?? null,
			)}`
			if (fingerprint === previous) continue
			previous = fingerprint
		}
		yield snapshot
	}
}
