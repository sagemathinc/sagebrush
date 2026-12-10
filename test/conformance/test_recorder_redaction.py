"""Runtime-report path redaction of the NumPy/SciPy recorders (#3906, #3916).

No reference library is imported: each recorder's redaction function is taken
from its source with ast and run alone on synthetic runtime reports.
"""
import ast
import json
from pathlib import Path
from pprint import pformat
import re
import unittest

ROOT = Path(__file__).resolve().parent
RECORDERS = {'numpy-002': 'public_runtime_report', 'scipy-003': 'public_runtime_report', 'scipy-004': 'redact'}
SPACED = '/example/venv space/pkg dir/numpy.libs/libscipy_openblas64_-0123456789abcdef0123456789.so'


def load(directory, name):
    tree = ast.parse((ROOT / directory / 'record.py').read_text())
    [func] = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name]
    scope = {'re': re}
    exec(compile(ast.Module(body=[func], type_ignores=[]), directory + '/record.py', 'exec'), scope)
    return scope[name]


class Redaction(unittest.TestCase):
    def each(self):
        # Failures report the first recorder that leaks.
        return [load(directory, name) for directory, name in RECORDERS.items()]

    def leaks(self, text):
        return [w for w in ('example', 'venv', 'space', 'pkg', 'dir', '.so') if w in text]

    def test_issue_unquoted_path_with_space(self):
        for redact in self.each():
            self.assertEqual(redact('filepath=' + chr(47) + 'example/venv space/pkg/lib.so'),
                             'filepath=<absolute-path>')

    def test_show_config_json_value_with_space(self):
        report = json.dumps({'blas': {'name': 'scipy-openblas', 'lib directory': SPACED,
                                      'pc file directory': '/example/venv space/pkgconfig'}}, indent=2)
        want = json.dumps({'blas': {'name': 'scipy-openblas', 'lib directory': '<absolute-path>',
                                    'pc file directory': '<absolute-path>'}}, indent=2)
        for redact in self.each():
            self.assertEqual(redact(report), want)

    def test_show_runtime_pprint_split_string(self):
        # pprint splits a long string with whitespace into adjacent literals.
        pools = [{'filepath': SPACED, 'internal_api': 'openblas', 'num_threads': 1,
                  'prefix': 'libscipy_openblas', 'user_api': 'blas'}]
        report = pformat(pools)
        self.assertIn("'\n", report)
        for redact in self.each():
            got = redact(report)
            self.assertEqual(self.leaks(got), [], got)
            self.assertRegex(got, r"'filepath': \(?'<absolute-path>'\)?,")
            self.assertIn("'internal_api': 'openblas'", got)
            self.assertIn("'num_threads': 1", got)

    def test_quote_and_escape_inside_path(self):
        for redact in self.each():
            self.assertEqual(redact('''{'filepath': "/example/it's dir/lib.so", 'x': 1}'''),
                             '''{'filepath': "<absolute-path>", 'x': 1}''')
            self.assertEqual(redact(r"""{'path': '/example/a \'b\' dir/c', 'x': 1}"""),
                             """{'path': '<absolute-path>', 'x': 1}""")

    def test_path_inside_quoted_value_and_unquoted_line(self):
        for redact in self.each():
            self.assertEqual(redact('"commands": "cc -I/example/venv space/include",\n'),
                             '"commands": "cc -I<absolute-path>",\n')
            self.assertEqual(redact('prefix /example/venv space/lib\nnext line'),
                             'prefix <absolute-path>\nnext line')

    def test_paths_without_spaces_and_host_as_before(self):
        report = ('"path": "/usr/local/bin/python3.14",\n'
                  "  'filepath': '/home/u/.venv/lib/python3.14/site-packages/numpy.libs/lib.so',\n"
                  "  'architecture': 'Haswell',\n"
                  "uname_result(system='Linux', node='build-host', release='7.0.0')\n")
        for redact in self.each():
            self.assertEqual(redact(report),
                             '"path": "<absolute-path>",\n'
                             "  'filepath': '<absolute-path>',\n"
                             "  'architecture': 'Haswell',\n"
                             "uname_result(system='Linux', node='<host>', release='7.0.0')\n")

    def test_escaped_quote_in_path_keeps_json_valid(self):
        # Review finding 1: an escaped " inside a path must not end the literal.
        report = json.dumps({'commands': 'cc -I' + chr(47) + 'build"x/include'})
        for redact in self.each():
            self.assertEqual(json.loads(redact(report)), {'commands': 'cc -I<absolute-path>'})

    def test_escaped_apostrophe_and_space_in_include_path(self):
        # Review finding 2: a shell-escaped path with ' and a space inside a JSON value.
        report = json.dumps({'commands': 'cc -I' + chr(47) + r"it\'s\ build/include"})
        for redact in self.each():
            self.assertEqual(json.loads(redact(report)), {'commands': 'cc -I<absolute-path>'})

    def test_flag_after_path_kept(self):
        # Review finding 3: a separate flag after a path is not part of it.
        for redact in self.each():
            for value, want in [('cc -I/build/include -O2', 'cc -I<absolute-path> -O2'),
                                ('cc -I/a b/include -L/lib -O2', 'cc -I<absolute-path> -L<absolute-path> -O2')]:
                self.assertEqual(json.loads(redact(json.dumps({'commands': value}))), {'commands': want})
                self.assertEqual(redact(repr({'commands': value})), repr({'commands': want}))
            self.assertEqual(redact('ld /lib/x.so -O2\n'), 'ld <absolute-path> -O2\n')

    def test_pprint_and_json_round_trip_with_awkward_paths(self):
        awkward = [SPACED, '/example/it\'s "q" dir/x', '/example/back\\slash dir/y', '/example/café dir/z']
        for redact in self.each():
            for p in awkward:
                got = json.loads(redact(json.dumps({'path': p, 'n': 'cc -I' + p + ' -O2'}, indent=2)))
                self.assertEqual(got, {'path': '<absolute-path>', 'n': 'cc -I<absolute-path> -O2'}, p)
                got = ast.literal_eval(redact(pformat([{'filepath': p, 'user_api': 'blas'}], width=30)))
                self.assertEqual(got, [{'filepath': '<absolute-path>', 'user_api': 'blas'}], p)

    def test_every_recorder_names_the_redaction_format(self):
        # Review finding 4: scipy-004's provenance also records the redaction format.
        for directory in RECORDERS:
            self.assertIn("'runtime_redaction': {'format': 'absolute-path-and-host-redacted-v2'",
                          (ROOT / directory / 'record.py').read_text(), directory)

    def test_no_path_unchanged(self):
        text = '{\n  "version": "0.3.33.112.0",\n  "openblas configuration": "USE64BITINT MAX_THREADS=64"\n}'
        for redact in self.each():
            self.assertEqual(redact(text), text)


if __name__ == '__main__':
    unittest.main()
