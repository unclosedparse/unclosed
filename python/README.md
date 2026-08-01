# unclosed (Python)

**Parse JSON that hasn't finished arriving yet.**

When a model streams JSON token by token, every intermediate buffer is invalid
JSON. `json.loads` raises on all of them, so you either wait for the last token
or hand-roll a brace counter. `unclosed` reads whatever has arrived and closes
what is still open, so you can render as it streams.

```
{"title": "Quarterly rep      ->  {'title': 'Quarterly rep'}
{"items": [1, 2, 3          ->  {'items': [1, 2, 3]}
{"ok": tr                   ->  {'ok': True}
```

- Zero dependencies, standard library only.
- Never invents data: truncated keys, half-written escapes and unrecoverable
  numbers are dropped, not guessed.
- Frozen API. JSON is a finished spec; this library is finished too.
- Behaviour identical to the [npm package](https://www.npmjs.com/package/unclosed).

## Install

```sh
pip install unclosed
```

## Use

```python
from unclosed import parse

parse('{"user":{"name":"Ada","tags":["math"')
# {'user': {'name': 'Ada', 'tags': ['math']}}
```

Streaming:

```python
from unclosed import parse_stream

for snapshot in parse_stream(tokens):
    render(snapshot.value)
    if snapshot.complete:
        save(snapshot.value)
```

Or drive it yourself:

```python
from unclosed import PartialJson

acc = PartialJson()
for chunk in tokens:
    render(acc.push(chunk).value)
```

Knowing what is final:

```python
from unclosed import parse_with_meta

parse_with_meta('{"a":{"b":[1,"xy')
# ParseResult(value={'a': {'b': [1, 'xy']}}, complete=False, incomplete_path=['a', 'b', 1])
```

## API

| Function | Description |
| --- | --- |
| `parse(text, **options)` | Best-effort value, or `None` if nothing is recoverable. |
| `parse_with_meta(text, **options)` | `ParseResult(value, complete, incomplete_path)`. |
| `try_parse(text, **options)` | Like `parse`, but returns `None` instead of raising. |
| `is_complete(text, **options)` | `True` when the input holds one whole JSON value. |
| `repair(text, **options)` | Returns a valid JSON string. |
| `PartialJson` | Accumulator with `push`, `value`, `complete`, `reset`. |
| `parse_stream(source, **options)` | Generator of snapshots. |
| `scan_to_json(text)` | Strips prose and Markdown fences. |
| `UnclosedError` | Raised for malformed (not merely unfinished) input. |

Options: `partial_strings` (default `True`), `partial_literals` (`True`),
`scan` (`True`), and `only_on_change` (`True`, `parse_stream` only).

## Guarantees

Covered by tests that walk every prefix of a document:

1. Any prefix of valid JSON parses without raising.
2. The value recovered from a prefix is always a subset of the final value.
3. `repair()` always returns something `json.loads` accepts.
4. Where the stream is split never affects the result.

## License

MIT
