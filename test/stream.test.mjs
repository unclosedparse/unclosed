import assert from "node:assert/strict"
import { test } from "node:test"

import { PartialJson, parseStream } from "../dist/esm/index.js"

const DOC = JSON.stringify({
	title: "Report",
	items: [{ name: "a", score: 1 }, { name: "b", score: 2 }],
	done: true,
})

function chunks(text, size) {
	const out = []
	for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size))
	return out
}

async function* asAsync(list) {
	for (const item of list) yield item
}

test("PartialJson converges on the final value", () => {
	const acc = new PartialJson()
	let snapshot
	for (const chunk of chunks(DOC, 3)) snapshot = acc.push(chunk)
	assert.deepEqual(snapshot.value, JSON.parse(DOC))
	assert.equal(snapshot.complete, true)
	assert.equal(snapshot.incompletePath, null)
	assert.equal(acc.text, DOC)
})

test("PartialJson exposes intermediate values", () => {
	const acc = new PartialJson()
	acc.push('{"title":"Rep')
	assert.deepEqual(acc.value, { title: "Rep" })
	assert.equal(acc.complete, false)
	assert.deepEqual(acc.incompletePath, ["title"])
	acc.push('ort","done":true}')
	assert.deepEqual(acc.value, { title: "Report", done: true })
	assert.equal(acc.complete, true)
})

test("PartialJson survives a temporarily malformed buffer", () => {
	const acc = new PartialJson()
	acc.push('{"a":1')
	acc.push(",")
	assert.deepEqual(acc.value, { a: 1 })
	acc.push('"b":2}')
	assert.deepEqual(acc.value, { a: 1, b: 2 })
})

test("reset clears state", () => {
	const acc = new PartialJson()
	acc.push('{"a":1}')
	acc.reset()
	assert.equal(acc.value, undefined)
	assert.equal(acc.text, "")
	assert.equal(acc.complete, false)
})

test("parseStream yields progressively and ends complete", async () => {
	const seen = []
	for await (const snapshot of parseStream(asAsync(chunks(DOC, 5)))) {
		seen.push(snapshot)
	}
	assert.ok(seen.length > 1)
	const last = seen[seen.length - 1]
	assert.deepEqual(last.value, JSON.parse(DOC))
	assert.equal(last.complete, true)
})

test("parseStream skips duplicate values by default", async () => {
	const source = ['{"a":1', "  ", "  ", "}"]
	const all = []
	for await (const snapshot of parseStream(asAsync(source))) all.push(snapshot)
	// One snapshot for `{a:1}` while still open, one when it closes.
	assert.equal(all.length, 2)
	assert.deepEqual(all.map((s) => s.complete), [false, true])
	assert.deepEqual(all[1].value, { a: 1 })

	const every = []
	for await (const snapshot of parseStream(asAsync(source), {
		onlyOnChange: false,
	})) {
		every.push(snapshot)
	}
	assert.equal(every.length, source.length)
})

test("parseStream accepts a sync iterable", async () => {
	const all = []
	for await (const snapshot of parseStream(chunks(DOC, 8))) all.push(snapshot)
	assert.deepEqual(all[all.length - 1].value, JSON.parse(DOC))
})

test("chunk boundaries never change the outcome", async () => {
	for (const size of [1, 2, 7, 13, 64]) {
		const acc = new PartialJson()
		for (const chunk of chunks(DOC, size)) acc.push(chunk)
		assert.deepEqual(acc.value, JSON.parse(DOC), `chunk size ${size}`)
	}
})
