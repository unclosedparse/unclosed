# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0]

First stable release. The public API is now frozen; future releases will be
bug fixes and compatibility updates only.

### Added

- `parse`, `parseWithMeta`, `tryParse`, `isComplete`, `repair`, `scanToJson`
- `PartialJson` accumulator and `parseStream` async generator
- `UnclosedError` for malformed (as opposed to unfinished) input
- Options: `partialStrings`, `partialLiterals`, `scan`, `onlyOnChange`
- Tolerance for trailing commas, comments, single quotes and Markdown fences
- Dual ESM/CommonJS builds with bundled type declarations
- Python port with a matching API and test suite
