# Security Policy

## Supported versions

The latest 1.x release is supported.

## Reporting a vulnerability

Please report security issues privately through GitHub's "Report a vulnerability"
form on the Security tab of this repository, rather than opening a public issue.
You can expect an initial response within 7 days.

## Threat model

`unclosed` parses untrusted text into plain JavaScript values. It has no
dependencies, performs no I/O, and never evaluates input.

Relevant properties:

- The parser is a single forward pass; it cannot loop indefinitely on any input.
- Deeply nested input recurses, so extremely deep documents can exhaust the
  stack and throw a `RangeError`. Treat that as a normal error, and bound the
  size of untrusted input, exactly as you would with `JSON.parse`.
- Keys are assigned with plain property assignment. Do not pass parsed output
  directly into code that merges objects into prototypes.
