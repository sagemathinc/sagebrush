"""Gate and operational guard controls, using no reference-library imports."""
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
CORPORA = ROOT / 'conformance'
MODES = [('normal', [], None), ('-O', ['-O'], None),
         ('PYTHONOPTIMIZE=1', [], '1'), ('PYTHONOPTIMIZE=2', [], '2')]


def command(script, args, mode):
    _, flags, optimize = mode
    env = dict(os.environ)
    env.pop('PYTHONOPTIMIZE', None)
    if optimize is not None:
        env['PYTHONOPTIMIZE'] = optimize
    return subprocess.run([sys.executable, *flags, str(script), *args], env=env,
                          text=True, capture_output=True, timeout=10)


def child(directory, corpus, scenario):
    def module(name, **attrs):
        value = types.ModuleType(name)
        value.__dict__.update(attrs)
        sys.modules[name] = value
        return value

    def show_config():
        print("{'architecture': '" + ('invalid' if scenario == 'blas' else 'Haswell') + "'}")

    module('numpy', __version__='0' if scenario == 'numpy-pin' else '2.5.1',
           ndarray=type('array_stub', (), {}), generic=type('scalar_stub', (), {}),
           show_config=show_config, show_runtime=lambda: None)
    for name, version in [('scipy', '1.18.1'), ('pandas', '3.1.0'), ('sklearn', '1.9.1')]:
        module(name, __version__='0' if scenario == name + '-pin' else version)
    module('numpy._core')
    feature = 'AVX512_SIMULATED' if scenario == 'dispatch-avx' else 'X86_V4'
    module('numpy._core._multiarray_umath', __cpu_dispatch__=[feature],
           __cpu_features__={feature: scenario.startswith('dispatch-')})
    module('threadpoolctl', threadpool_info=lambda: [dict(user_api='blas',
           architecture='invalid' if scenario == 'blas' else 'Haswell', num_threads=1)])
    module('observe', observe=lambda case: dict(id=case['id'], value=0, warnings=[]))
    os.environ.update(OPENBLAS_CORETYPE='Haswell', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
                      NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR')
    if scenario.startswith('env-'):
        os.environ[scenario[4:]] = 'invalid'
    if scenario == 'python-pin':
        sys.version_info = (0, 0, 0)
    import platform
    if scenario == 'implementation':
        platform.python_implementation = lambda: 'invalid'
    subprocess.check_output = lambda *args, **kwargs: 'synthetic public metadata\n'

    if corpus == 'sage-002':
        def sage_run(args, **kwargs):
            name = Path(args[-1]).name
            stderr = ''
            if name == 'version-probe.py':
                output = json.dumps(dict(version='0' if scenario == 'sage-pin' else '10.10',
                                         platform='simulated', python='simulated'))
                if scenario == 'version-stderr': stderr = 'synthetic version error'
            elif name == 'rhs-input.py':
                output = json.dumps(['wrong' if scenario == 'rhs-ids' else 'control', {'synthetic': True}]) + '\n'
                if scenario == 'rhs-stderr': stderr = 'synthetic rhs error'
            else:
                output = json.dumps(['wrong' if scenario == 'oracle-ids' else 'control',
                                     {} if scenario == 'oracle-value' else {'value': 0}]) + '\n'
                if scenario == 'oracle-stderr': stderr = 'synthetic oracle error'
            return subprocess.CompletedProcess(args, 0, output, stderr)
        subprocess.run = sage_run
        sys.argv = ['record.py', '--sage-python', 'simulated-sage-command']
    else:
        sys.argv = ['record.py', str(directory / 'cases.json'), '--oracle']
    script = directory / ('generate.py' if corpus == 'generator' else 'record.py')
    if scenario == 'generator-count':
        # Controlled private input-generation fault immediately before validation.
        # The actual guard and output code are retained, with no line-text pin.
        tree = ast.parse(script.read_text())
        i = next(i for i, node in enumerate(tree.body) if isinstance(node, (ast.If, ast.Assert)))
        tree.body.insert(i, ast.parse('cases.pop()').body[0])
        exec(compile(ast.fix_missing_locations(tree), str(script), 'exec'), {'__file__': str(script)})
    else:
        runpy.run_path(str(script), run_name='__main__')


class ConformanceGuards(unittest.TestCase):
    def test_gate_controls(self):
        with tempfile.TemporaryDirectory(prefix='assert-gate-', dir=ROOT) as private:
            root = Path(private)
            path = root / 'new-corpus' / 'record.py'
            path.parent.mkdir()
            for mode in MODES:
                for name, source, expected in [
                    ('record.py', 'assert (\n    True\n)\n', 'recorder'),
                    ('observe.py', 'def observe():\n    assert True\n', 'observer'),
                    ('new_helper.py', 'assert True\n', 'operational helper'),
                    ('generate.py', 'assert True\n', 'generator'),
                ]:
                    with self.subTest(mode=mode[0], filename=name):
                        candidate = path.parent / name
                        candidate.write_text(source)
                        result = command(ROOT / 'conformance_asserts.py', ['--root', str(root)], mode)
                        self.assertNotEqual(result.returncode, 0)
                        self.assertIn(f'new-corpus/{name}:', result.stdout)
                        self.assertIn(expected + ': bare assert', result.stdout)
                        candidate.unlink()
                path.write_text('"""assert in a string"""\n# assert in a comment\nif not True:\n    raise ValueError("invalid profile")\n')
                positive = command(ROOT / 'conformance_asserts.py', ['--root', str(root)], mode)
                self.assertEqual(positive.returncode, 0, positive.stdout + positive.stderr)
                path.write_text('def broken(:\n')
                malformed = command(ROOT / 'conformance_asserts.py', ['--root', str(root)], mode)
                self.assertNotEqual(malformed.returncode, 0)
                self.assertIn('new-corpus/record.py:1:', malformed.stdout)
                path.unlink()

    def test_symbolic_paths(self):
        records = []
        with tempfile.TemporaryDirectory(prefix='assert-links-', dir=ROOT) as private:
            parent = Path(private)
            root = parent / 'corpora'
            root.mkdir()
            outside = parent / 'synthetic-outside-root'
            outside.mkdir()
            (outside / 'record.py').write_text('assert False, "synthetic invalid pin"\n')
            for mode in MODES:
                for kind, target, link in [
                    ('directory', outside, root / 'linked-corpus'),
                    ('file', outside / 'record.py', root / 'record.py'),
                    ('broken', parent / 'missing', root / 'broken'),
                    ('cycle', root, root / 'cycle'),
                    ('root', root, parent / 'root-link'),
                ]:
                    with self.subTest(mode=mode[0], kind=kind):
                        link.symlink_to(target)
                        try:
                            scanned = link if kind == 'root' else root
                            result = command(ROOT / 'conformance_asserts.py', ['--root', str(scanned)], mode)
                            records.append(dict(mode=mode[0], control=kind, exit=result.returncode,
                                                diagnostic=result.stdout))
                            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                            relative = '.' if kind == 'root' else link.name
                            self.assertIn(relative + ':1:', result.stdout)
                            self.assertIn('symbolic', result.stdout)
                            # The outside recorder is never parsed or executed.
                            self.assertNotIn('bare assert', result.stdout)
                            self.assertEqual(len(result.stdout.splitlines()), 1)
                        finally:
                            link.unlink()
                # Restore a regular corpus at the former directory-link path.
                regular = root / 'linked-corpus'
                regular.mkdir()
                source = regular / 'record.py'
                source.write_text('# assert in a comment\n"assert in a string"\nif not True:\n    raise ValueError("invalid profile")\n')
                positive = command(ROOT / 'conformance_asserts.py', ['--root', str(root)], mode)
                records.append(dict(mode=mode[0], control='restored-regular', exit=positive.returncode))
                self.assertEqual(positive.returncode, 0, positive.stdout + positive.stderr)
                source.write_text('assert False, "synthetic invalid pin"\n')
                ordinary = command(ROOT / 'conformance_asserts.py', ['--root', str(root)], mode)
                records.append(dict(mode=mode[0], control='ordinary-assert', exit=ordinary.returncode))
                self.assertEqual(ordinary.returncode, 1, ordinary.stdout + ordinary.stderr)
                self.assertIn('linked-corpus/record.py:1: recorder: bare assert', ordinary.stdout)
                source.unlink()
                regular.rmdir()
        print(json.dumps(dict(scope='synthetic traversal controls only', records=records)))

    def test_current_and_historical_integrity(self):
        manifest = json.loads((CORPORA / 'script-integrity.json').read_text())
        self.assertEqual(manifest['schema'], 1)
        for name, entry in manifest['scripts'].items():
            self.assertEqual(hashlib.sha256((CORPORA / name).read_bytes()).hexdigest(), entry['current_sha256'], name)
            self.assertRegex(entry['previous_committed_sha256'], r'^[0-9a-f]{64}$')
        bindings = [('numpy-002/provenance.json', ['sha256', 'record.py'], 'numpy-002/record.py'),
                    ('python-numeric-001/provenance.json', ['recorder_sha256'], 'python-numeric-001/record.py'),
                    ('sklearn-001/golden.json', ['oracle', 'recorder_sha256'], 'sklearn-001/record.py')]
        for name, keys, script in bindings:
            value = json.loads((CORPORA / name).read_text())
            for key in keys: value = value[key]
            self.assertEqual(value, manifest['scripts'][script]['previous_committed_sha256'])

    def test_operational_recorder_controls(self):
        numerical = ['numpy-pin', 'blas', 'dispatch-avx', 'dispatch-v4'] + [
            'env-' + key for key in ['OPENBLAS_CORETYPE', 'OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'NPY_DISABLE_CPU_FEATURES']]
        scenarios = {
            'numeric-001': numerical, 'numeric-002': numerical + ['scipy-pin'],
            'numeric-003': numerical + ['pandas-pin'], 'numpy-002': numerical,
            'python-numeric-001': ['python-pin', 'implementation'],
            'sklearn-001': numerical + ['scipy-pin', 'sklearn-pin'],
            'sage-002': ['sage-pin', 'version-stderr', 'rhs-stderr', 'rhs-ids', 'oracle-stderr', 'oracle-ids', 'oracle-value'],
            'generator': ['generator-count'],
        }
        records = []
        with tempfile.TemporaryDirectory(prefix='recorder-controls-', dir=ROOT) as private:
            for corpus, invalid in scenarios.items():
                for mode in MODES:
                    for scenario in [*invalid, 'valid']:
                        with self.subTest(corpus=corpus, mode=mode[0], scenario=scenario):
                            directory = Path(private) / corpus / mode[0] / scenario
                            directory.mkdir(parents=True)
                            source = CORPORA / ('sage-002' if corpus == 'generator' else corpus)
                            name = 'generate.py' if corpus == 'generator' else 'record.py'
                            shutil.copyfile(source / name, directory / name)
                            if (source / 'observe.py').exists():
                                shutil.copyfile(source / 'observe.py', directory / 'observe.py')
                            if corpus == 'sage-002':
                                cases = [dict(id='control', operation='solve', solve_rhs={'synthetic': True})]
                                for helper in ['rhs-probe.py', 'session.py']:
                                    (directory / helper).write_text('# simulated owned input helper\n')
                            elif corpus in ['sklearn-001', 'python-numeric-001']:
                                cases = {'cases': [dict(id='control', setup='', expression='2 + 3')]}
                            else:
                                cases = [dict(id='control')]
                            (directory / 'cases.json').write_text(json.dumps(cases, indent=2) + '\n')
                            protected = ['expected.json', 'provenance.json', 'fixture.json']
                            for output in protected:
                                (directory / output).write_text('prior ' + output + '\n')
                            protected.append('cases.json')
                            before = {name: (directory / name).read_bytes() for name in protected}
                            result = command(Path(__file__).resolve(), ['--child', str(directory), corpus, scenario], mode)
                            after = {name: (directory / name).read_bytes() for name in protected}
                            records.append(dict(corpus=corpus, mode=mode[0], scenario=scenario, exit=result.returncode,
                                                before_sha256={k: hashlib.sha256(v).hexdigest() for k, v in before.items()},
                                                after_sha256={k: hashlib.sha256(v).hexdigest() for k, v in after.items()}))
                            if scenario != 'valid':
                                self.assertNotEqual(result.returncode, 0, result.stdout)
                                self.assertIn('AssertionError', result.stderr)
                                self.assertEqual(after, before, 'primary saved outputs/inputs changed')
                                self.assertEqual(result.stdout, '', 'invalid recorder emitted a capture')
                            else:
                                self.assertEqual(result.returncode, 0, result.stderr)
                                if corpus == 'generator':
                                    self.assertEqual(len(json.loads((directory / 'cases.json').read_text())), 150)
                                elif corpus == 'sage-002':
                                    self.assertEqual(json.loads((directory / 'fixture.json').read_text())['cases'][0]['expected'], {'value': 0})
                                elif corpus in ['sklearn-001', 'python-numeric-001']:
                                    capture = json.loads(result.stdout)
                                    self.assertEqual(len(capture['cases'] if corpus == 'sklearn-001' else capture['results']), 1)
                                else:
                                    self.assertEqual(json.loads((directory / 'expected.json').read_text()), [dict(id='control', value=0, warnings=[])])
        print(json.dumps(dict(scope='simulated guard controls, not reference/target agreement', records=records)))


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--child':
        child(Path(sys.argv[2]), sys.argv[3], sys.argv[4])
    else:
        unittest.main()
