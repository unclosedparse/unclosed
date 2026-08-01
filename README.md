# unclosed

**Parse JSON that hasn't finished arriving yet.**

When a model streams JSON token by token, every intermediate buffer is invalid
JSON. `JSON.parse` throws on all of them, so you either wait for the last token
or hand-roll a brace counter. `unclosed` reads whatever has arrived and closes
what is still open, so you can render as it streams.

```
{"title": "Quarterly rep      ->  { title: "Quarterly rep" }
{"items": [1, 2, 3          ->  { items: [1, 2, 3] }
{"ok": tr                   ->  { ok: true }
```

- **Zero dependencies.** Nothing to audit, nothing to update.
- **~9 kB, no build step required.** ESM, CommonJS and types included.
- **Never invents data.** A truncated key, a half-written `\u00e` escape or an
  unrecoverable number is dropped, not guessed.
- **Frozen API.** JSON is a finished spec. This library is finished too.

## Install

```sh
npm install unclosed
```

Also available for Python: `pip install unclosed` (see [`python/`](./python)).

## Use

### One-shot

```ts
import { parse } from "unclosed"

parse('{"user":{"name":"Ada","tags":["math"')
// => { user: { name: "Ada", tags: ["math"] } }
```

### Streaming

```ts
import { parseStream } from "unclosed"

for await (const { value, complete } of parseStream(tokens)) {
  render(value)
  if (complete) save(value)
}
```

Or drive it yourself:

```ts
import { PartialJson } from "unclosed"

const acc = new PartialJson()
for await (const chunk of tokens) {
  const { value, complete } = acc.push(chunk)
  render(value)
}
```

### Knowing what is final

A field that is still being written should usually not be treated as final.
`incompletePath` points at it.

```ts
import { parseWithMeta } from "unclosed"

parseWithMeta('{"a":{"b":[1,"xy')
// {
//   value: { a: { b: [1, "xy"] } },
//   complete: false,
//   incompletePath: ["a", "b", 1],
// }
```

## API

| Function | Description |
| --- | --- |
| `parse(text, options?)` | Best-effort value, or `undefined` if nothing is recoverable. |
| `parseWithMeta(text, options?)` | `{ value, complete, incompletePath }`. |
| `tryParse(text, options?)` | Like `parse`, but returns `undefined` instead of throwing. |
| `isComplete(text, options?)` | `true` when the input holds one whole JSON value. |
| `repair(text, options?)` | Returns a valid JSON string. |
| `PartialJson` | Accumulator with `push`, `value`, `complete`, `reset`. |
| `parseStream(source, options?)` | Async generator of snapshots. |
| `scanToJson(text)` | Strips prose and Markdown fences. |
| `UnclosedError` | Thrown for malformed (not merely unfinished) input. |

### Options

| Option | Default | Description |
| --- | --- | --- |
| `partialStrings` | `true` | Keep the received prefix of an unterminated string. |
| `partialLiterals` | `true` | Resolve `tru` to `true`, `nul` to `null`. |
| `scan` | `true` | Skip Markdown fences and prose before the first `{` or `[`. |
| `onlyOnChange` | `true` | `parseStream` only: skip chunks that changed nothing. |

## Guarantees

These are covered by tests that walk every prefix of a document:

1. **No throw on truncation.** Any prefix of valid JSON parses without error.
2. **Subset property.** The value recovered from a prefix is always a subset of
   the final value: no extra keys, no extra array items, and every string is a
   prefix of its final form.
3. **Idempotent output.** `repair()` always returns something `JSON.parse` accepts.
4. **Chunk-boundary independence.** Where the stream is split never affects the result.

## Tolerances

Beyond truncation, real model output drifts from the spec in a few predictable
ways. These are accepted and will not change:

- trailing commas: `{"a":1,}`
- `//` and `/* */` comments
- single-quoted strings: `{'a':'b'}`
- Markdown fences and surrounding prose

Anything else, such as unquoted keys or `NaN`, throws `UnclosedError`. This
library completes JSON; it does not rewrite other formats into it.

## Performance

The parser is a single pass with no allocation beyond the result. The streaming
helpers re-parse the buffer per chunk, which is `O(n²)` over the whole stream and
is the right trade for model-sized payloads, where `n` is kilobytes. For
multi-megabyte streams, call `parse` on a timer instead of on every token.

## License

MIT
