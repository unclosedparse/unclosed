/**
 * unclosed — parse JSON that has not finished arriving yet.
 *
 * Zero dependencies, one job, frozen API.
 */

export {
	parse,
	parseWithMeta,
	tryParse,
	isComplete,
	repair,
	scanToJson,
	UnclosedError,
} from "./parse.js"

export type { Json, ParseOptions, ParseResult } from "./parse.js"

export { PartialJson, parseStream } from "./stream.js"

export type { StreamOptions, StreamSnapshot } from "./stream.js"
