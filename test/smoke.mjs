/**
 * Verifies that the published ESM entry point loads and works.
 * Run with: node test/smoke.mjs
 */

import assert from "node:assert/strict"

import { isComplete, parse, PartialJson, parseStream } from "../dist/esm/index.js"

assert.deepEqual(parse('{"a":1'), { a: 1 })
assert.equal(isComplete('{"a":1}'), true)
assert.equal(typeof PartialJson, "function")
assert.equal(typeof parseStream, "function")

console.log("esm entry point ok")
