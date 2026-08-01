"""Tolerant JSON parser for incomplete ("unclosed") input.

A faithful port of the TypeScript implementation. Behaviour, option names and
test cases are kept in sync between the two.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any, List, Optional, Union

__all__ = [
    "UnclosedError",
    "ParseResult",
    "parse",
    "parse_with_meta",
    "try_parse",
    "is_complete",
    "repair",
    "scan_to_json",
]


class UnclosedError(ValueError):
    """Raised for input that is malformed rather than merely unfinished."""

    def __init__(self, message: str, position: int) -> None:
        super().__init__(f"{message} (at position {position})")
        self.position = position


class _Missing:
    __slots__ = ()

    def __repr__(self) -> str:  # pragma: no cover - debug aid
        return "<missing>"


MISSING = _Missing()


@dataclass(frozen=True)
class ParseResult:
    """Outcome of a tolerant parse."""

    value: Any
    complete: bool
    incomplete_path: Optional[List[Union[str, int]]]


_SIMPLE_ESCAPES = {
    '"': '"',
    "'": "'",
    "\\": "\\",
    "/": "/",
    "b": "\b",
    "f": "\f",
    "n": "\n",
    "r": "\r",
    "t": "\t",
}

_LITERALS = (("true", True), ("false", False), ("null", None))

_FENCE = re.compile(r"```[A-Za-z0-9_-]*[ \t]*\r?\n?")
_JSON_START = re.compile(r"[\[{]")
_NUMBER_TAIL = re.compile(r"[.eE][+-]?$")
_NUMBER_HEAD = re.compile(r"^[+-]?[0-9]")
_HEX = re.compile(r"^[0-9a-fA-F]{4}$")
_LETTER = re.compile(r"[A-Za-z]")


def scan_to_json(text: str) -> str:
    """Strip Markdown fences and any prose before the first ``{`` or ``[``."""
    fence = _FENCE.search(text)
    if fence:
        text = text[fence.end() :]
        close = text.find("```")
        if close != -1:
            text = text[:close]
    start = _JSON_START.search(text)
    if start and start.start() > 0:
        text = text[start.start() :]
    return text


class _Parser:
    def __init__(
        self,
        src: str,
        partial_strings: bool,
        partial_literals: bool,
    ) -> None:
        self.src = src
        self.pos = 0
        self.partial_strings = partial_strings
        self.partial_literals = partial_literals
        self.path: List[Union[str, int]] = []
        self.complete = True
        self.incomplete_path: Optional[List[Union[str, int]]] = None

    # -- helpers ---------------------------------------------------------

    @property
    def at_end(self) -> bool:
        return self.pos >= len(self.src)

    def _peek(self, offset: int = 0) -> str:
        index = self.pos + offset
        return self.src[index] if index < len(self.src) else ""

    def _truncated(self) -> None:
        if self.complete:
            self.complete = False
            self.incomplete_path = list(self.path)
        self.pos = len(self.src)

    def _fail(self, message: str) -> None:
        raise UnclosedError(message, self.pos)

    def _skip(self) -> None:
        src = self.src
        length = len(src)
        while self.pos < length:
            c = src[self.pos]
            if c in " \n\r\t\ufeff":
                self.pos += 1
                continue
            if c == "/" and self._peek(1) == "/":
                self.pos += 2
                while self.pos < length and src[self.pos] != "\n":
                    self.pos += 1
                continue
            if c == "/" and self._peek(1) == "*":
                self.pos += 2
                while self.pos < length and not (
                    src[self.pos] == "*" and self._peek(1) == "/"
                ):
                    self.pos += 1
                self.pos = min(self.pos + 2, length)
                continue
            break

    # -- grammar ---------------------------------------------------------

    def value(self) -> Any:
        self._skip()
        if self.at_end:
            self._truncated()
            return MISSING
        c = self.src[self.pos]
        if c == "{":
            return self.object()
        if c == "[":
            return self.array()
        if c in "\"'":
            return self.string(c)
        if c == "-" or c == "+" or c.isdigit():
            return self.number()
        if _LETTER.match(c):
            return self.literal()
        self._fail(f"Unexpected character {json.dumps(c)}")

    def object(self) -> dict:
        self.pos += 1
        out: dict = {}
        while True:
            self._skip()
            if self.at_end:
                self._truncated()
                return out
            c = self.src[self.pos]
            if c == "}":
                self.pos += 1
                return out
            if c == ",":
                self.pos += 1
                continue
            if c not in "\"'":
                self._fail(f"Expected a key but found {json.dumps(c)}")
            key = self.string(c)
            # A key that is still being written tells us nothing about its value.
            if key is MISSING or not self.complete:
                return out

            self._skip()
            if self.at_end:
                self._truncated()
                return out
            sep = self.src[self.pos]
            if sep == ":":
                self.pos += 1
            elif sep in ",}":
                continue
            else:
                self._fail(f"Expected ':' but found {json.dumps(sep)}")

            self._skip()
            if self.at_end:
                self._truncated()
                return out

            self.path.append(key)
            value = self.value()
            self.path.pop()
            if value is MISSING:
                return out
            out[key] = value

    def array(self) -> list:
        self.pos += 1
        out: list = []
        while True:
            self._skip()
            if self.at_end:
                self._truncated()
                return out
            c = self.src[self.pos]
            if c == "]":
                self.pos += 1
                return out
            if c == ",":
                self.pos += 1
                continue
            self.path.append(len(out))
            value = self.value()
            self.path.pop()
            if value is MISSING:
                return out
            out.append(value)

    def string(self, quote: str) -> Any:
        src = self.src
        length = len(src)
        self.pos += 1
        parts: List[str] = []
        while self.pos < length:
            c = src[self.pos]
            if c == quote:
                self.pos += 1
                return "".join(parts)
            if c != "\\":
                parts.append(c)
                self.pos += 1
                continue
            # Escape sequence. A half-written one is dropped rather than guessed.
            if self.pos + 1 >= length:
                return self._unterminated(parts)
            esc = src[self.pos + 1]
            if esc == "u":
                hex_digits = src[self.pos + 2 : self.pos + 6]
                if len(hex_digits) < 4:
                    return self._unterminated(parts)
                if not _HEX.match(hex_digits):
                    self.pos += 1
                    self._fail(f"Invalid unicode escape \\u{hex_digits}")
                parts.append(chr(int(hex_digits, 16)))
                self.pos += 6
                continue
            simple = _SIMPLE_ESCAPES.get(esc)
            if simple is None:
                self.pos += 1
                self._fail(f"Invalid escape \\{esc}")
            parts.append(simple)
            self.pos += 2
        return self._unterminated(parts)

    def _unterminated(self, parts: List[str]) -> Any:
        self._truncated()
        return "".join(parts) if self.partial_strings else MISSING

    def number(self) -> Any:
        src = self.src
        length = len(src)
        start = self.pos
        if self._peek() in "+-":
            self.pos += 1
        while self.pos < length and src[self.pos].isdigit():
            self.pos += 1
        if self._peek() == ".":
            self.pos += 1
            while self.pos < length and src[self.pos].isdigit():
                self.pos += 1
        if self._peek() in "eE" and self._peek() != "":
            self.pos += 1
            if self._peek() in "+-" and self._peek() != "":
                self.pos += 1
            while self.pos < length and src[self.pos].isdigit():
                self.pos += 1
        raw = src[start : self.pos]
        if self.at_end:
            # A number touching the end of the buffer may still be growing.
            self._truncated()
            raw = _NUMBER_TAIL.sub("", raw)
        if not _NUMBER_HEAD.match(raw):
            return MISSING
        try:
            if re.search(r"[.eE]", raw):
                return float(raw)
            return int(raw)
        except ValueError:  # pragma: no cover - guarded by the regex above
            return MISSING

    def literal(self) -> Any:
        rest = self.src[self.pos :]
        for word, value in _LITERALS:
            if rest.startswith(word):
                self.pos += len(word)
                return value
            if rest and word.startswith(rest):
                self._truncated()
                return value if self.partial_literals else MISSING
        self._fail(f"Unexpected token {json.dumps(rest[:8])}")


def parse_with_meta(
    text: str,
    *,
    partial_strings: bool = True,
    partial_literals: bool = True,
    scan: bool = True,
) -> ParseResult:
    """Parse possibly-incomplete JSON and report how much of it is final.

    Raises:
        UnclosedError: if the input is malformed rather than unfinished.
    """
    source = scan_to_json(text) if scan else text
    parser = _Parser(source, partial_strings, partial_literals)
    value = parser.value()
    return ParseResult(
        value=None if value is MISSING else value,
        complete=parser.complete,
        incomplete_path=parser.incomplete_path,
    )


def parse(text: str, **options: Any) -> Any:
    """Parse possibly-incomplete JSON, returning ``None`` if nothing is usable.

    Raises:
        UnclosedError: if the input is malformed rather than unfinished.
    """
    return parse_with_meta(text, **options).value


def try_parse(text: str, **options: Any) -> Any:
    """Like :func:`parse`, but returns ``None`` instead of raising."""
    try:
        return parse(text, **options)
    except UnclosedError:
        return None


def is_complete(text: str, **options: Any) -> bool:
    """Return ``True`` when the input holds one whole, untruncated JSON value."""
    try:
        return parse_with_meta(text, **options).complete
    except UnclosedError:
        return False


def repair(text: str, **options: Any) -> str:
    """Turn possibly-incomplete JSON into a valid JSON string."""
    return json.dumps(parse_with_meta(text, **options).value)
