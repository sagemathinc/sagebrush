"""Pure recorder guard tests; public-API simulations, never numerical recordings.

No reference library is imported. Each child executes the real owned recorder
with stub modules and private capture destinations under an explicit parent.
"""
import ast
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import types
import unittest

ROOT = Path(__file__).resolve().parent


def child(directory, scenario):
    def module(name, **attrs):
        value = types.ModuleType(name)
        value.__dict__.update(attrs)
        sys.modules[name] = value
        return value

    module('numpy', __version__='0' if scenario == 'numpy-pin' else '2.5.1',
           show_config=lambda: None, show_runtime=lambda: None)
    module('scipy', __version__='0' if scenario == 'scipy-pin' else '1.18.1')
    module('numpy._core')
    dispatch = ['AVX512_SIMULATED'] if scenario == 'avx512-dispatch' else ['X86_V4']
    module('numpy._core._multiarray_umath',
           __cpu_features__={dispatch[0]: scenario in ['avx512-dispatch', 'v4-dispatch']},
           __cpu_dispatch__=dispatch)
    pools = [dict(user_api='blas', architecture='Haswell', num_threads=1)]
    if scenario == 'blas-empty':
        pools = []
    elif scenario == 'blas-architecture':
        pools[0]['architecture'] = 'invalid'
    elif scenario == 'blas-threads':
        pools[0]['num_threads'] = 8
    module('threadpoolctl', threadpool_info=lambda: pools)

    def observe(case):
        row = dict(id=case['id'], value=None, warnings=[])
        if scenario == 'observation-id':
            row['id'] = 'incorrect'
        elif scenario == 'observation-missing':
            del row['value']
        elif scenario == 'observation-ambiguous':
            row['error'] = {}
        elif scenario == 'observation-warnings':
            row['warnings'] = None
        elif scenario == 'observation-unserializable':
            row['value'] = object()
        return row

    module('observe', observe=observe)
    subprocess.check_output = lambda *args, **kwargs: 'Model name: synthetic guard control\n'
    os.environ.update(OPENBLAS_CORETYPE='Haswell', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
                      NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR',
                      SAGEBRUSH_SOURCE_COMMIT='simulated-guard-control')
    if scenario.startswith('env-'):
        os.environ[scenario[4:]] = 'invalid'
    if scenario == 'source-missing':
        del os.environ['SAGEBRUSH_SOURCE_COMMIT']
    # This is a public-API simulation, including the interpreter pin input.
    # The real recorder's required version and all other guards stay intact.
    sys.version_info = (0, 0, 0) if scenario == 'python-pin' else (3, 14, 10)
    sys.argv = ['record.py', '--out', str(directory / 'saved.json'), '--raw', str(directory / 'raw.json')]
    runpy.run_path(str(directory / 'record.py'), run_name='__main__')


def assertion_lines(path):
    """Line numbers of assert statements; raises SyntaxError for any source CPython would reject.

    ast.parse alone skips the compiler's checks ('return' outside function,
    'break' outside loop, ...), so the bytes are compiled too. Bytes, not text,
    so a PEP 263 encoding declaration applies as it does when Python runs the file.
    """
    source = path.read_bytes()
    compile(source, path.name, 'exec', dont_inherit=True)
    tree = ast.parse(source, filename=path.name)
    return [node.lineno for node in ast.walk(tree) if isinstance(node, ast.Assert)]


class RecorderGuards(unittest.TestCase):
    def test_no_optimized_operational_assertions(self):
        for name in ['record.py', 'observe.py']:
            self.assertEqual(assertion_lines(ROOT / name), [], name)

    def test_assertion_scan_follows_source_encoding(self):
        sources = {
            b'\xef\xbb\xbfprint(42)\n': [],
            b"# coding: latin-1\nprint('\xe9')\n": [],
            b"# -*- coding: iso-8859-15 -*-\nprint('\xa4')\n": [],
            b"\xef\xbb\xbf# coding: utf-8\nprint('\xc3\xa9')\r\n": [],
            b'\xef\xbb\xbfassert 1\n': [1],
            b"# coding: latin-1\nprint('\xe9')\nassert '\xe9'\n": [3],
        }
        with tempfile.TemporaryDirectory(prefix='recorder-encoding-') as private:
            path = Path(private) / 'record.py'
            for source, lines in sources.items():
                with self.subTest(source=source):
                    path.write_bytes(source)
                    self.assertEqual(assertion_lines(path), lines)
                    # The scan accepts exactly what the interpreter runs (UTF-8 mode: the printed literals encode
                    # whatever the host's locale)
                    result = subprocess.run([sys.executable, '-I', '-X', 'utf8', str(path)], capture_output=True,
                                            timeout=10)
                    self.assertEqual(result.returncode, 0, result.stderr)
            # A BOM contradicting the cookie is invalid source, as in CPython.
            path.write_bytes(b"\xef\xbb\xbf# coding: latin-1\nprint(1)\n")
            with self.assertRaises(SyntaxError):
                assertion_lines(path)

    def test_assertion_gate_controls(self):
        rejected = {
            'return': b'if True:\n    return 42\n', 'yield': b'yield 1\n', 'await': b'await x\n',
            'nonlocal': b'nonlocal x\n', 'break': b'break\n', 'continue': b'continue\n',
            'async-for': b'async for x in y:\n    pass\n', 'class-return': b'class C:\n    return 1\n',
            'duplicate-argument': b'def f(a, a):\n    pass\n',
            'late-global': b'def f():\n    x = 1\n    global x\n',
            'late-future': b'x = 1\nfrom __future__ import annotations\n',
            'parser': b'if True\n    pass\n',
        }
        with tempfile.TemporaryDirectory(prefix='assertion-gate-') as private:
            path = Path(private) / 'record.py'
            for name, source in rejected.items():
                with self.subTest(name=name):
                    path.write_bytes(source)
                    with self.assertRaises(SyntaxError):
                        assertion_lines(path)
            path.write_bytes(b'def f():\n    return 42\n\nassert f() == 42\n')
            self.assertEqual(assertion_lines(path), [4])
            path.write_bytes('# -*- coding: latin-1 -*-\nname = "\u00e9"\n'.encode('latin-1'))
            self.assertEqual(assertion_lines(path), [])

    def test_profiles_and_capture_preservation(self):
        invalid = {
            'python-pin': 'CPython pin mismatch', 'numpy-pin': 'NumPy pin mismatch',
            'scipy-pin': 'SciPy pin mismatch',
            **{'env-' + key: 'environment mismatch: ' + key for key in [
                'OPENBLAS_CORETYPE', 'OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'NPY_DISABLE_CPU_FEATURES']},
            'avx512-dispatch': 'forbidden active dispatch', 'v4-dispatch': 'forbidden active dispatch',
            'blas-empty': 'BLAS profile mismatch', 'blas-architecture': 'BLAS profile mismatch',
            'blas-threads': 'BLAS profile mismatch', 'source-missing': 'SAGEBRUSH_SOURCE_COMMIT',
            'case-count': 'expected 55 cases', 'case-duplicate': 'duplicate case IDs',
            'observation-id': 'observation ID mismatch', 'observation-missing': 'malformed observation',
            'observation-ambiguous': 'malformed observation', 'observation-warnings': 'malformed observation',
            'observation-unserializable': 'not JSON serializable',
        }
        modes = [('normal', [], None), ('-O', ['-O'], None),
                 ('PYTHONOPTIMIZE=1', [], '1'), ('PYTHONOPTIMIZE=2', [], '2')]
        records = []
        runs = [(scenario, None) for scenario in [*invalid, 'valid-control']]
        # Exercise the simulation boundary even when CI itself has the pin.
        runs += [('valid-control', '3.12.3'), ('python-pin', '3.12.3')]
        # tempfile cleanup is confined to the exact private child it created.
        with tempfile.TemporaryDirectory(prefix='recorder-guards-', dir=ROOT) as private:
            for mode, flags, optimize in modes:
                for scenario, host_input in runs:
                    with self.subTest(mode=mode, scenario=scenario, host_input=host_input):
                        name = scenario if host_input is None else scenario + '-host-probe'
                        directory = Path(private) / mode / name
                        directory.mkdir(parents=True)
                        for name in ['record.py', 'observe.py', 'cases.json']:
                            shutil.copyfile(ROOT / name, directory / name)
                        if scenario in ['case-count', 'case-duplicate']:
                            cases = json.loads((directory / 'cases.json').read_text())
                            if scenario == 'case-count':
                                cases.pop()
                            else:
                                cases[1]['id'] = cases[0]['id']
                            (directory / 'cases.json').write_text(json.dumps(cases))
                        sentinels = {'saved.json': b'prior public capture\n', 'raw.json': b'prior raw capture\n'}
                        before = {}
                        for name, value in sentinels.items():
                            (directory / name).write_bytes(value)
                            before[name] = hashlib.sha256(value).hexdigest()
                        env = dict(os.environ)
                        env.pop('PYTHONOPTIMIZE', None)
                        if optimize is not None:
                            env['PYTHONOPTIMIZE'] = optimize
                        result = subprocess.run([sys.executable, *flags, str(Path(__file__).resolve()),
                                                 '--child', str(directory), scenario] +
                                                ([] if host_input is None else [host_input]),
                                                env=env, text=True, capture_output=True, timeout=10)
                        after = {name: hashlib.sha256((directory / name).read_bytes()).hexdigest()
                                 for name in sentinels}
                        records.append(dict(mode=mode, scenario=scenario, host_input=host_input, exit=result.returncode,
                                            before_sha256=before, after_sha256=after))
                        if scenario != 'valid-control':
                            self.assertNotEqual(result.returncode, 0, result.stdout)
                            self.assertIn(invalid[scenario], result.stderr)
                            for name, value in sentinels.items():
                                self.assertEqual((directory / name).read_bytes(), value, name)
                                self.assertEqual(hashlib.sha256((directory / name).read_bytes()).hexdigest(),
                                                 before[name], name)
                        else:
                            self.assertEqual(result.returncode, 0, result.stderr)
                            capture = json.loads((directory / 'saved.json').read_text())
                            cases = json.loads((ROOT / 'cases.json').read_text())
                            self.assertEqual(capture['rows'], [dict(id=c['id'], value=None, warnings=[]) for c in cases])
                            self.assertEqual(capture['provenance']['sha256']['record.py'],
                                             hashlib.sha256((ROOT / 'record.py').read_bytes()).hexdigest())
                            self.assertEqual(capture['provenance']['environment']['OPENBLAS_NUM_THREADS'], '1')
                            self.assertEqual(json.loads((directory / 'raw.json').read_text())['threadpools'][0]['num_threads'], 1)

        print(json.dumps(dict(scope='simulated guard controls, not numerical recordings', records=records)))


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--child':
        if len(sys.argv) > 4:
            # Controlled starting-host input; child() must replace it with its
            # deliberate valid/wrong CPython stub before executing record.py.
            sys.version_info = tuple(int(part) for part in sys.argv[4].split('.'))
        child(Path(sys.argv[2]), sys.argv[3])
    else:
        unittest.main()
