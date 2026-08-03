/**
 * Verifies that the published CommonJS entry point loads and works.
 * Run with: node test/smoke.cjs
 */

const assert = require("node:assert/strict")
const unclosed = require("../dist/cjs/index.js")

assert.deepEqual(unclosed.parse('{"a":1'), { a: 1 })
assert.equal(unclosed.isComplete('{"a":1}'), true)
assert.equal(typeof unclosed.PartialJson, "function")
assert.equal(typeof unclosed.parseStream, "function")

console.log("cjs entry point ok")
