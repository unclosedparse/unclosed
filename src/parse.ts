/**
 * Tolerant JSON parser for incomplete ("unclosed") input.
 *
 * The parser reads as much of a JSON document as is present and closes any
 * containers that were still open when the input ended. It never guesses at
 * data it has not seen: a truncated object key, a half-written escape sequence
 * or an unrecoverable number is dropped rather than invented.
 *
 * Zero dependencies. No configuration files. No runtime requirements beyond
 * ES2020.
 */

export type Json =
	| null
	| boolean
	| number
	| string
	| Json[]
	| { [key: string]: Json }

export interface ParseOptions {
	/**
	 * Keep the received prefix of a string that has not been closed yet.
	 * Disable to drop unterminated strings entirely. Default: `true`.
	 */
	partialStrings?: boolean
	/**
	 * Resolve truncated literals (`tru` -> `true`, `nul` -> `null`).
	 * Default: `true`.
	 */
	partialLiterals?: boolean
	/**
	 * Skip Markdown code fences and any prose before the first `{` or `[`.
	 * Default: `true`.
	 */
	scan?: boolean
}

export interface ParseResult<T = Json> {
	/** Best-effort value, or `undefined` when nothing could be recovered. */
	value: T | undefined
	/** `true` when the input contained a whole, untruncated JSON value. */
	complete: boolean
	/**
	 * Path to the node that was still being written when the input ended,
	 * or `null` when the value is complete. Useful for skipping fields that
	 * are not final yet.
	 */
	incompletePath: Array<string | number> | null
}

/** Thrown for input that is malformed rather than merely unfinished. */
export class UnclosedError extends SyntaxError {
	readonly position: number
	constructor(message: string, position: number) {
		super(`${message} (at position ${position})`)
		this.name = "UnclosedError"
		this.position = position
	}
}

const MISSING = Symbol("unclosed.missing")
type Missing = typeof MISSING

const DEFAULTS: Required<ParseOptions> = {
	partialStrings: true,
	partialLiterals: true,
	scan: true,
}

const LITERALS: ReadonlyArray<readonly [string, Json]> = [
	["true", true],
	["false", false],
	["null", null],
]

function isDigit(c: string): boolean {
	return c >= "0" && c <= "9"
}

function isHex(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		const c = s[i]!.toLowerCase()
		if (!(isDigit(c) || (c >= "a" && c <= "f"))) return false
	}
	return true
}

/**
 * Strip Markdown fences and leading prose so that model output such as
 * "Sure! ```json\n{..." parses without pre-processing on the caller's side.
 */
export function scanToJson(input: string): string {
	let text = input
	const fence = /```[A-Za-z0-9_-]*[ \t]*\r?\n?/.exec(text)
	if (fence) {
		text = text.slice(fence.index + fence[0].length)
		const close = text.indexOf("```")
		if (close !== -1) text = text.slice(0, close)
	}
	const start = text.search(/[[{]/)
	if (start > 0) text = text.slice(start)
	return text
}

class Parser {
	private readonly src: string
	private readonly opts: Required<ParseOptions>
	private pos = 0
	private path: Array<string | number> = []
	complete = true
	incompletePath: Array<string | number> | null = null

	constructor(src: string, opts: Required<ParseOptions>) {
		this.src = src
		this.opts = opts
	}

	private get atEnd(): boolean {
		return this.pos >= this.src.length
	}

	/** Record that input ran out while reading the current node. */
	private truncated(): void {
		if (this.complete) {
			this.complete = false
			this.incompletePath = this.path.slice()
		}
		this.pos = this.src.length
	}

	private fail(message: string): never {
		throw new UnclosedError(message, this.pos)
	}

	/** Whitespace, plus `//` and block comments, which models emit often. */
	private skip(): void {
		const s = this.src
		while (this.pos < s.length) {
			const c = s[this.pos]!
			if (c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\uFEFF") {
				this.pos++
				continue
			}
			if (c === "/" && s[this.pos + 1] === "/") {
				this.pos += 2
				while (this.pos < s.length && s[this.pos] !== "\n") this.pos++
				continue
			}
			if (c === "/" && s[this.pos + 1] === "*") {
				this.pos += 2
				while (
					this.pos < s.length &&
					!(s[this.pos] === "*" && s[this.pos + 1] === "/")
				) {
					this.pos++
				}
				this.pos = Math.min(this.pos + 2, s.length)
				continue
			}
			break
		}
	}

	parse(): Json | Missing {
		const value = this.value()
		return value
	}

	private value(): Json | Missing {
		this.skip()
		if (this.atEnd) {
			this.truncated()
			return MISSING
		}
		const c = this.src[this.pos]!
		if (c === "{") return this.object()
		if (c === "[") return this.array()
		if (c === '"' || c === "'") return this.string(c)
		if (c === "-" || c === "+" || isDigit(c)) return this.number()
		if (/[A-Za-z]/.test(c)) return this.literal()
		return this.fail(`Unexpected character ${JSON.stringify(c)}`)
	}

	private object(): Record<string, Json> {
		this.pos++
		const out: Record<string, Json> = {}
		for (;;) {
			this.skip()
			if (this.atEnd) {
				this.truncated()
				return out
			}
			const c = this.src[this.pos]!
			if (c === "}") {
				this.pos++
				return out
			}
			if (c === ",") {
				this.pos++
				continue
			}
			if (c !== '"' && c !== "'") {
				return this.fail(`Expected a key but found ${JSON.stringify(c)}`)
			}
			const key = this.string(c)
			// A key that is still being written tells us nothing about its value.
			if (key === MISSING || !this.complete) return out

			this.skip()
			if (this.atEnd) {
				this.truncated()
				return out
			}
			const sep = this.src[this.pos]!
			if (sep === ":") {
				this.pos++
			} else if (sep === "," || sep === "}") {
				continue
			} else {
				return this.fail(`Expected ':' but found ${JSON.stringify(sep)}`)
			}

			this.skip()
			if (this.atEnd) {
				this.truncated()
				return out
			}

			this.path.push(key)
			const value = this.value()
			this.path.pop()
			if (value === MISSING) return out
			out[key] = value
		}
	}

	private array(): Json[] {
		this.pos++
		const out: Json[] = []
		for (;;) {
			this.skip()
			if (this.atEnd) {
				this.truncated()
				return out
			}
			const c = this.src[this.pos]!
			if (c === "]") {
				this.pos++
				return out
			}
			if (c === ",") {
				this.pos++
				continue
			}
			this.path.push(out.length)
			const value = this.value()
			this.path.pop()
			if (value === MISSING) return out
			out.push(value)
		}
	}

	private string(quote: string): string | Missing {
		const s = this.src
		this.pos++
		let out = ""
		while (this.pos < s.length) {
			const c = s[this.pos]!
			if (c === quote) {
				this.pos++
				return out
			}
			if (c !== "\\") {
				out += c
				this.pos++
				continue
			}
			// Escape sequence. If it is cut in half, drop it and stop here so we
			// never emit a character the sender did not finish writing.
			if (this.pos + 1 >= s.length) return this.unterminated(out)
			const esc = s[this.pos + 1]!
			if (esc === "u") {
				const hex = s.slice(this.pos + 2, this.pos + 6)
				if (hex.length < 4) return this.unterminated(out)
				if (!isHex(hex)) {
					this.pos += 1
					return this.fail(`Invalid unicode escape \\u${hex}`)
				}
				out += String.fromCharCode(parseInt(hex, 16))
				this.pos += 6
				continue
			}
			const simple = SIMPLE_ESCAPES[esc]
			if (simple === undefined) {
				this.pos += 1
				return this.fail(`Invalid escape \\${esc}`)
			}
			out += simple
			this.pos += 2
		}
		return this.unterminated(out)
	}

	private unterminated(sofar: string): string | Missing {
		this.truncated()
		return this.opts.partialStrings ? sofar : MISSING
	}

	private number(): number | Missing {
		const s = this.src
		const start = this.pos
		if (s[this.pos] === "-" || s[this.pos] === "+") this.pos++
		while (this.pos < s.length && isDigit(s[this.pos]!)) this.pos++
		if (s[this.pos] === ".") {
			this.pos++
			while (this.pos < s.length && isDigit(s[this.pos]!)) this.pos++
		}
		if (s[this.pos] === "e" || s[this.pos] === "E") {
			this.pos++
			if (s[this.pos] === "+" || s[this.pos] === "-") this.pos++
			while (this.pos < s.length && isDigit(s[this.pos]!)) this.pos++
		}
		let raw = s.slice(start, this.pos)
		if (this.atEnd) {
			// A number touching the end of the buffer may still be growing.
			this.truncated()
			raw = raw.replace(/[.eE][+-]?$/, "").replace(/[.eE]$/, "")
		}
		if (!/^[+-]?[0-9]/.test(raw)) return MISSING
		const n = Number(raw)
		return Number.isFinite(n) ? n : MISSING
	}

	private literal(): Json | Missing {
		const rest = this.src.slice(this.pos)
		for (const [word, value] of LITERALS) {
			if (rest.startsWith(word)) {
				this.pos += word.length
				return value
			}
			if (rest.length > 0 && word.startsWith(rest)) {
				this.truncated()
				return this.opts.partialLiterals ? value : MISSING
			}
		}
		return this.fail(`Unexpected token ${JSON.stringify(rest.slice(0, 8))}`)
	}
}

const SIMPLE_ESCAPES: Record<string, string | undefined> = {
	'"': '"',
	"'": "'",
	"\\": "\\",
	"/": "/",
	b: "\b",
	f: "\f",
	n: "\n",
	r: "\r",
	t: "\t",
}

/**
 * Parse possibly-incomplete JSON and report how much of it is final.
 *
 * @throws {UnclosedError} when the input is malformed rather than unfinished.
 */
export function parseWithMeta<T = Json>(
	input: string,
	options: ParseOptions = {},
): ParseResult<T> {
	const opts = { ...DEFAULTS, ...options }
	const text = opts.scan ? scanToJson(input) : input
	const parser = new Parser(text, opts)
	const value = parser.parse()
	return {
		value: value === MISSING ? undefined : (value as T),
		complete: parser.complete,
		incompletePath: parser.incompletePath,
	}
}

/**
 * Parse possibly-incomplete JSON.
 *
 * Returns `undefined` when no value could be recovered at all.
 *
 * @throws {UnclosedError} when the input is malformed rather than unfinished.
 */
export function parse<T = Json>(
	input: string,
	options?: ParseOptions,
): T | undefined {
	return parseWithMeta<T>(input, options).value
}

/** Parse without throwing. Returns `undefined` on malformed input. */
export function tryParse<T = Json>(
	input: string,
	options?: ParseOptions,
): T | undefined {
	try {
		return parse<T>(input, options)
	} catch {
		return undefined
	}
}

/** `true` when the input holds one whole, untruncated JSON value. */
export function isComplete(input: string, options?: ParseOptions): boolean {
	try {
		return parseWithMeta(input, options).complete
	} catch {
		return false
	}
}

/**
 * Turn possibly-incomplete JSON into a valid JSON string.
 *
 * @throws {UnclosedError} when the input is malformed rather than unfinished.
 */
export function repair(input: string, options?: ParseOptions): string {
	const { value } = parseWithMeta(input, options)
	return JSON.stringify(value === undefined ? null : value)
}
