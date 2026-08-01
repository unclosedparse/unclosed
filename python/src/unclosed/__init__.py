"""unclosed - parse JSON that hasn't finished arriving yet.

Zero dependencies, one job, frozen API.
"""

from ._parse import (
    ParseResult,
    UnclosedError,
    is_complete,
    parse,
    parse_with_meta,
    repair,
    scan_to_json,
    try_parse,
)
from ._stream import PartialJson, StreamSnapshot, parse_stream

__all__ = [
    "ParseResult",
    "PartialJson",
    "StreamSnapshot",
    "UnclosedError",
    "is_complete",
    "parse",
    "parse_stream",
    "parse_with_meta",
    "repair",
    "scan_to_json",
    "try_parse",
]

__version__ = "1.0.0"
