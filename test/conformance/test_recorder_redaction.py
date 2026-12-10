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

    def test_no_path_unchanged(self):
        text = '{\n  "version": "0.3.33.112.0",\n  "openblas configuration": "USE64BITINT MAX_THREADS=64"\n}'
        for redact in self.each():
            self.assertEqual(redact(text), text)


if __name__ == '__main__':
    unittest.main()
