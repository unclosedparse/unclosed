/**
 * Run with: node examples/stream.mjs
 *
 * Simulates a model writing JSON a few characters at a time and prints the
 * value after each update.
 */

import { parseStream } from "../dist/esm/index.js"

const DOCUMENT = JSON.stringify(
	{
		title: "Quarterly report",
		summary: "Revenue grew across every region.",
		highlights: [
			{ region: "EMEA", growth: 0.18 },
			{ region: "APAC", growth: 0.24 },
		],
		confident: true,
	},
	null,
	0,
)

async function* fakeModel(text, size = 6, delayMs = 20) {
	for (let i = 0; i < text.length; i += size) {
		await new Promise((resolve) => setTimeout(resolve, delayMs))
		yield text.slice(i, i + size)
	}
}

for await (const { value, complete, incompletePath } of parseStream(
	fakeModel(DOCUMENT),
)) {
	console.clear()
	console.log(JSON.stringify(value, null, 2))
	console.log(
		complete
			? "\n[done]"
			: `\n[writing ${(incompletePath ?? []).join(".") || "..."}]`,
	)
}
