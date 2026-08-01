import assert from "node:assert/strict"
import { test } from "node:test"

import {
	isComplete,
	parse,
	parseWithMeta,
	repair,
	scanToJson,
	tryParse,
	UnclosedError,
} from "../dist/esm/index.js"

test("parses complete JSON exactly like JSON.parse", () => {
	const samples = [
		'{"a":1,"b":[1,2,3],"c":{"d":null},"e":true,"f":"x"}',
		"[]",
		"{}",
		'[{"a":[]},[[1]],"\\u00e7"]',
		'{"n":-1.5e3}',
	]
	for (const sample of samples) {
		assert.deepEqual(parse(sample), JSON.parse(sample))
		assert.equal(isComplete(sample), true)
	}
})

test("closes an unclosed object", () => {
	assert.deepEqual(parse('{"a":1'), { a: 1 })
	assert.deepEqual(parse('{"a":1,'), { a: 1 })
	assert.deepEqual(parse('{"a":1, "b"'), { a: 1 })
	assert.deepEqual(parse('{"a":1, "b":'), { a: 1 })
})

test("closes nested containers", () => {
	assert.deepEqual(parse('{"a":{"b":[1,2'), { a: { b: [1, 2] } })
	assert.deepEqual(parse('[[1],[2'), [[1], [2]])
})

test("keeps the received prefix of an unterminated string", () => {
	assert.deepEqual(parse('{"msg":"hel'), { msg: "hel" })
	assert.deepEqual(parse('{"msg":"'), { msg: "" })
})

test("drops unterminated strings when asked", () => {
	assert.deepEqual(parse('{"msg":"hel', { partialStrings: false }), {})
})

test("never emits a half-written escape sequence", () => {
	assert.deepEqual(parse('{"s":"a\\'), { s: "a" })
	assert.deepEqual(parse('{"s":"a\\u00'), { s: "a" })
	assert.deepEqual(parse('{"s":"a\\u00e7'), { s: "a\u00e7" })
})

test("handles all simple escapes", () => {
	assert.deepEqual(parse('"a\\n\\t\\r\\b\\f\\/\\\\\\"z"'), 'a\n\t\r\b\f/\\"z')
})

test("drops a truncated object key", () => {
	assert.deepEqual(parse('{"done":true,"pend'), { done: true })
})

test("resolves truncated literals", () => {
	assert.deepEqual(parse('{"a":tr'), { a: true })
	assert.deepEqual(parse('{"a":fals'), { a: false })
	assert.deepEqual(parse('{"a":n'), { a: null })
})

test("drops truncated literals when asked", () => {
	assert.deepEqual(parse('{"a":tr', { partialLiterals: false }), {})
})

test("recovers truncated numbers", () => {
	assert.deepEqual(parse('{"a":12'), { a: 12 })
	assert.deepEqual(parse('{"a":12.'), { a: 12 })
	assert.deepEqual(parse('{"a":12e'), { a: 12 })
	assert.deepEqual(parse('{"a":12e-'), { a: 12 })
	assert.deepEqual(parse('{"a":-'), {})
})

test("tolerates trailing commas", () => {
	assert.deepEqual(parse('{"a":1,}'), { a: 1 })
	assert.deepEqual(parse("[1,2,]"), [1, 2])
})

test("tolerates comments and single quotes", () => {
	assert.deepEqual(parse('{ // note\n "a": 1 }'), { a: 1 })
	assert.deepEqual(parse('{ /* note */ "a": 1 }'), { a: 1 })
	assert.deepEqual(parse("{'a': 'b'}"), { a: "b" })
})

test("skips prose and markdown fences", () => {
	assert.deepEqual(parse('Sure! ```json\n{"a":1}\n```'), { a: 1 })
	assert.deepEqual(parse('Here you go: {"a":1}'), { a: 1 })
	assert.deepEqual(parse('```\n{"a":1'), { a: 1 })
})

test("scanning can be turned off", () => {
	assert.throws(() => parse('note {"a":1}', { scan: false }), UnclosedError)
})

test("scanToJson is exported and idempotent on clean input", () => {
	assert.equal(scanToJson('{"a":1}'), '{"a":1}')
})

test("reports completeness", () => {
	assert.equal(parseWithMeta('{"a":1}').complete, true)
	assert.equal(parseWithMeta('{"a":1').complete, false)
	assert.equal(isComplete('{"a":1'), false)
})

test("reports the path still being written", () => {
	assert.deepEqual(parseWithMeta('{"a":{"b":[1,"xy').incompletePath, [
		"a",
		"b",
		1,
	])
	assert.equal(parseWithMeta('{"a":1}').incompletePath, null)
})

test("returns undefined when nothing is recoverable", () => {
	assert.equal(parse(""), undefined)
	assert.equal(parse("   "), undefined)
})

test("throws on malformed input", () => {
	assert.throws(() => parse('{"a" 1}'), UnclosedError)
	assert.throws(() => parse('{1:2}'), UnclosedError)
	assert.throws(() => parse('"a\\q"'), UnclosedError)
})

test("tryParse never throws", () => {
	assert.equal(tryParse('{"a" 1}'), undefined)
	assert.deepEqual(tryParse('{"a":1'), { a: 1 })
})

test("repair returns valid JSON", () => {
	const out = repair('{"a":[1,2')
	assert.equal(out, '{"a":[1,2]}')
	assert.deepEqual(JSON.parse(out), { a: [1, 2] })
	assert.equal(repair(""), "null")
})

test("every prefix of a document parses without throwing", () => {
	const doc = JSON.stringify({
		id: "run_123",
		ok: true,
		score: -12.5e2,
		tags: ["a", "b", "\u00e7"],
		nested: { deep: [{ x: null }, {}], empty: [] },
		text: 'line\nbreak "quoted" \\ slash',
	})
	for (let i = 0; i <= doc.length; i++) {
		const prefix = doc.slice(0, i)
		assert.doesNotThrow(() => parse(prefix), `prefix length ${i}`)
		assert.doesNotThrow(() => JSON.parse(repair(prefix)), `repair at ${i}`)
	}
	assert.deepEqual(parse(doc), JSON.parse(doc))
})

test("recovered values are always a subset of the final value", () => {
	const doc = JSON.stringify({ a: [1, 2, 3], b: { c: "hello" }, d: false })
	const final = JSON.parse(doc)
	for (let i = 0; i <= doc.length; i++) {
		const partial = parse(doc.slice(0, i))
		assert.ok(isSubset(partial, final), `prefix length ${i}`)
	}
})

function isSubset(partial, final) {
	if (partial === undefined) return true
	if (Array.isArray(final)) {
		if (!Array.isArray(partial)) return false
		if (partial.length > final.length) return false
		return partial.every((item, index) => isSubset(item, final[index]))
	}
	if (final !== null && typeof final === "object") {
		if (partial === null || typeof partial !== "object") return false
		return Object.keys(partial).every(
			(key) => key in final && isSubset(partial[key], final[key]),
		)
	}
	if (typeof final === "string") {
		return typeof partial === "string" && final.startsWith(partial)
	}
	if (typeof final === "number") return typeof partial === "number"
	return partial === final
}
