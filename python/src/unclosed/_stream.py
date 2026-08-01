"""Incremental helpers for feeding model output in as it arrives."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Iterable, Iterator, List, Optional, Union

from ._parse import UnclosedError, parse_with_meta

__all__ = ["StreamSnapshot", "PartialJson", "parse_stream"]


@dataclass(frozen=True)
class StreamSnapshot:
    """State of the accumulator after a chunk."""

    value: Any
    complete: bool
    incomplete_path: Optional[List[Union[str, int]]]
    text: str


class PartialJson:
    """Accumulates chunks and exposes the best-effort value after each one.

    >>> acc = PartialJson()
    >>> acc.push('{"title": "Rep').value
    {'title': 'Rep'}
    >>> acc.push('ort"}').value
    {'title': 'Report'}
    """

    def __init__(self, **options: Any) -> None:
        self._options = options
        self._buffer = ""
        self._snapshot = StreamSnapshot(None, False, None, "")

    def push(self, chunk: str) -> StreamSnapshot:
        """Append a chunk and return the current snapshot."""
        self._buffer += chunk
        try:
            result = parse_with_meta(self._buffer, **self._options)
            self._snapshot = StreamSnapshot(
                value=result.value,
                complete=result.complete,
                incomplete_path=result.incomplete_path,
                text=self._buffer,
            )
        except UnclosedError:
            # Malformed so far. Keep the last good value; a later chunk may fix it.
            self._snapshot = StreamSnapshot(
                value=self._snapshot.value,
                complete=self._snapshot.complete,
                incomplete_path=self._snapshot.incomplete_path,
                text=self._buffer,
            )
        return self._snapshot

    @property
    def value(self) -> Any:
        """Latest best-effort value."""
        return self._snapshot.value

    @property
    def complete(self) -> bool:
        """``True`` once a whole JSON value has been received."""
        return self._snapshot.complete

    @property
    def incomplete_path(self) -> Optional[List[Union[str, int]]]:
        """Path of the node still being written, or ``None``."""
        return self._snapshot.incomplete_path

    @property
    def text(self) -> str:
        """Everything received so far."""
        return self._buffer

    def reset(self) -> None:
        """Clear all state so the instance can be reused."""
        self._buffer = ""
        self._snapshot = StreamSnapshot(None, False, None, "")


def parse_stream(
    source: Iterable[str],
    *,
    only_on_change: bool = True,
    **options: Any,
) -> Iterator[StreamSnapshot]:
    """Turn a stream of text chunks into a stream of progressively complete values."""
    accumulator = PartialJson(**options)
    previous: Optional[str] = None
    for chunk in source:
        snapshot = accumulator.push(chunk)
        if only_on_change:
            # Reaching completion counts as a change even when the value is
            # already final, so consumers always see a complete snapshot.
            fingerprint = f"{int(snapshot.complete)}:{json.dumps(snapshot.value, sort_keys=True)}"
            if fingerprint == previous:
                continue
            previous = fingerprint
        yield snapshot
