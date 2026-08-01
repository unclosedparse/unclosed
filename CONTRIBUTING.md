# Contributing

Thanks for taking the time. This project is intentionally small, and keeping it
small is the point.

## Scope

`unclosed` does one thing: read JSON that has not finished arriving and close
what is still open. The public API is frozen as of 1.0.0.

Welcome:

- bug reports with a failing input string
- correctness fixes, especially around escapes, numbers and Unicode
- test cases for inputs that behave surprisingly
- documentation and typo fixes
- packaging fixes for a runtime that does not work today

Out of scope:

- new dependencies (this package will always have zero)
- support for other formats such as YAML, JSON5 or unquoted keys
- new options that could instead be a few lines in user code
- performance work that makes the parser harder to read for a payload size
  nobody streams

If you are unsure, open an issue before writing code.

## Setup

```sh
npm install
npm run build
npm test
```

The Python port lives in `python/`:

```sh
cd python
python -m unittest discover -s tests -v
```

## Ground rules

1. **Every change needs a test.** For a bug, add the failing input first.
2. **Both implementations stay in sync.** A behaviour change in TypeScript needs
   the same change and the same test in Python.
3. **The four guarantees in the README must keep holding.** The prefix-walk
   tests enforce them; do not weaken them.
4. Keep the diff small and the code boring.

## Releasing

Maintainers only. Bump the version, update `CHANGELOG.md`, tag `vX.Y.Z` and push
the tag. CI publishes from the tag.
