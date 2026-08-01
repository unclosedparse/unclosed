"""Mirror of the TypeScript test suite. Both implementations must agree."""

import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from unclosed import (  # noqa: E402
    PartialJson,
    UnclosedError,
    is_complete,
    parse,
    parse_stream,
    parse_with_meta,
    repair,
    scan_to_json,
    try_parse,
)


def is_subset(partial, final):
    if partial is None and final is not None:
        return True
    if isinstance(final, list):
        if not isinstance(partial, list) or len(partial) > len(final):
            return False
        return all(is_subset(item, final[i]) for i, item in enumerate(partial))
    if isinstance(final, dict):
        if not isinstance(partial, dict):
            return False
        return all(k in final and is_subset(v, final[k]) for k, v in partial.items())
    if isinstance(final, str):
        return isinstance(partial, str) and final.startswith(partial)
    if isinstance(final, bool):
        return partial is final
    if isinstance(final, (int, float)):
        return isinstance(partial, (int, float))
    return partial == final


class TestParse(unittest.TestCase):
    def test_matches_json_loads_on_complete_input(self):
        samples = [
            '{"a":1,"b":[1,2,3],"c":{"d":null},"e":true,"f":"x"}',
            "[]",
            "{}",
            '[{"a":[]},[[1]],"\\u00e7"]',
            '{"n":-1.5e3}',
        ]
        for sample in samples:
            self.assertEqual(parse(sample), json.loads(sample))
            self.assertTrue(is_complete(sample))

    def test_closes_unclosed_object(self):
        self.assertEqual(parse('{"a":1'), {"a": 1})
        self.assertEqual(parse('{"a":1,'), {"a": 1})
        self.assertEqual(parse('{"a":1, "b"'), {"a": 1})
        self.assertEqual(parse('{"a":1, "b":'), {"a": 1})

    def test_closes_nested_containers(self):
        self.assertEqual(parse('{"a":{"b":[1,2'), {"a": {"b": [1, 2]}})
        self.assertEqual(parse("[[1],[2"), [[1], [2]])

    def test_keeps_string_prefix(self):
        self.assertEqual(parse('{"msg":"hel'), {"msg": "hel"})
        self.assertEqual(parse('{"msg":"'), {"msg": ""})

    def test_can_drop_partial_strings(self):
        self.assertEqual(parse('{"msg":"hel', partial_strings=False), {})

    def test_never_emits_half_escape(self):
        self.assertEqual(parse('{"s":"a\\'), {"s": "a"})
        self.assertEqual(parse('{"s":"a\\u00'), {"s": "a"})
        self.assertEqual(parse('{"s":"a\\u00e7'), {"s": "a\u00e7"})

    def test_simple_escapes(self):
        self.assertEqual(
            parse('"a\\n\\t\\r\\b\\f\\/\\\\\\"z"'), 'a\n\t\r\b\f/\\"z'
        )

    def test_drops_truncated_key(self):
        self.assertEqual(parse('{"done":true,"pend'), {"done": True})

    def test_partial_literals(self):
        self.assertEqual(parse('{"a":tr'), {"a": True})
        self.assertEqual(parse('{"a":fals'), {"a": False})
        self.assertEqual(parse('{"a":n'), {"a": None})
        self.assertEqual(parse('{"a":tr', partial_literals=False), {})

    def test_partial_numbers(self):
        self.assertEqual(parse('{"a":12'), {"a": 12})
        self.assertEqual(parse('{"a":12.'), {"a": 12})
        self.assertEqual(parse('{"a":12e'), {"a": 12})
        self.assertEqual(parse('{"a":12e-'), {"a": 12})
        self.assertEqual(parse('{"a":-'), {})

    def test_trailing_commas(self):
        self.assertEqual(parse('{"a":1,}'), {"a": 1})
        self.assertEqual(parse("[1,2,]"), [1, 2])

    def test_comments_and_single_quotes(self):
        self.assertEqual(parse('{ // note\n "a": 1 }'), {"a": 1})
        self.assertEqual(parse('{ /* note */ "a": 1 }'), {"a": 1})
        self.assertEqual(parse("{'a': 'b'}"), {"a": "b"})

    def test_skips_prose_and_fences(self):
        self.assertEqual(parse('Sure! ```json\n{"a":1}\n```'), {"a": 1})
        self.assertEqual(parse('Here you go: {"a":1}'), {"a": 1})
        self.assertEqual(parse('```\n{"a":1'), {"a": 1})
        self.assertEqual(scan_to_json('{"a":1}'), '{"a":1}')

    def test_scan_can_be_disabled(self):
        with self.assertRaises(UnclosedError):
            parse('note {"a":1}', scan=False)

    def test_reports_completeness_and_path(self):
        self.assertTrue(parse_with_meta('{"a":1}').complete)
        self.assertFalse(parse_with_meta('{"a":1').complete)
        self.assertEqual(
            parse_with_meta('{"a":{"b":[1,"xy').incomplete_path, ["a", "b", 1]
        )
        self.assertIsNone(parse_with_meta('{"a":1}').incomplete_path)

    def test_nothing_recoverable(self):
        self.assertIsNone(parse(""))
        self.assertIsNone(parse("   "))

    def test_raises_on_malformed(self):
        for bad in ['{"a" 1}', "{1:2}", '"a\\q"']:
            with self.assertRaises(UnclosedError):
                parse(bad)

    def test_try_parse_never_raises(self):
        self.assertIsNone(try_parse('{"a" 1}'))
        self.assertEqual(try_parse('{"a":1'), {"a": 1})

    def test_repair(self):
        self.assertEqual(repair('{"a":[1,2'), '{"a": [1, 2]}')
        self.assertEqual(json.loads(repair('{"a":[1,2')), {"a": [1, 2]})
        self.assertEqual(repair(""), "null")

    def test_every_prefix_parses(self):
        doc = json.dumps(
            {
                "id": "run_123",
                "ok": True,
                "score": -12.5e2,
                "tags": ["a", "b", "\u00e7"],
                "nested": {"deep": [{"x": None}, {}], "empty": []},
                "text": 'line\nbreak "quoted" \\ slash',
            }
        )
        for i in range(len(doc) + 1):
            prefix = doc[:i]
            parse(prefix)
            json.loads(repair(prefix))
        self.assertEqual(parse(doc), json.loads(doc))

    def test_subset_property(self):
        doc = json.dumps({"a": [1, 2, 3], "b": {"c": "hello"}, "d": False})
        final = json.loads(doc)
        for i in range(len(doc) + 1):
            self.assertTrue(is_subset(parse(doc[:i]), final), f"prefix {i}")


DOC = json.dumps(
    {
        "title": "Report",
        "items": [{"name": "a", "score": 1}, {"name": "b", "score": 2}],
        "done": True,
    }
)


def chunks(text, size):
    return [text[i : i + size] for i in range(0, len(text), size)]


class TestStream(unittest.TestCase):
    def test_converges(self):
        acc = PartialJson()
        snapshot = None
        for chunk in chunks(DOC, 3):
            snapshot = acc.push(chunk)
        self.assertEqual(snapshot.value, json.loads(DOC))
        self.assertTrue(snapshot.complete)
        self.assertIsNone(snapshot.incomplete_path)
        self.assertEqual(acc.text, DOC)

    def test_intermediate_values(self):
        acc = PartialJson()
        acc.push('{"title":"Rep')
        self.assertEqual(acc.value, {"title": "Rep"})
        self.assertFalse(acc.complete)
        self.assertEqual(acc.incomplete_path, ["title"])
        acc.push('ort","done":true}')
        self.assertEqual(acc.value, {"title": "Report", "done": True})
        self.assertTrue(acc.complete)

    def test_survives_temporarily_malformed_buffer(self):
        acc = PartialJson()
        acc.push('{"a":1')
        acc.push(",")
        self.assertEqual(acc.value, {"a": 1})
        acc.push('"b":2}')
        self.assertEqual(acc.value, {"a": 1, "b": 2})

    def test_reset(self):
        acc = PartialJson()
        acc.push('{"a":1}')
        acc.reset()
        self.assertIsNone(acc.value)
        self.assertEqual(acc.text, "")
        self.assertFalse(acc.complete)

    def test_parse_stream(self):
        seen = list(parse_stream(chunks(DOC, 5)))
        self.assertGreater(len(seen), 1)
        self.assertEqual(seen[-1].value, json.loads(DOC))
        self.assertTrue(seen[-1].complete)

    def test_parse_stream_dedupes(self):
        source = ['{"a":1', "  ", "  ", "}"]
        all_snapshots = list(parse_stream(source))
        self.assertEqual(len(all_snapshots), 2)
        self.assertEqual([s.complete for s in all_snapshots], [False, True])
        self.assertEqual(all_snapshots[1].value, {"a": 1})
        self.assertEqual(len(list(parse_stream(source, only_on_change=False))), 4)

    def test_chunk_boundaries_do_not_matter(self):
        for size in (1, 2, 7, 13, 64):
            acc = PartialJson()
            for chunk in chunks(DOC, size):
                acc.push(chunk)
            self.assertEqual(acc.value, json.loads(DOC), f"chunk size {size}")


if __name__ == "__main__":
    unittest.main()
