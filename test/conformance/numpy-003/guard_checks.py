"""Four-mode contract simulations. Fake modules/canned bytes, never an oracle run."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

# Each child loads the exact supplied production entry point. Only external
# versions, public runtime reports and child output are simulated.
WRAPPER = '''import json, platform, runpy, subprocess, sys, types
from pathlib import Path
kind, scenario, source, output, golden, empty_cases = sys.argv[1:]
platform.python_version = lambda: '0.0.0' if scenario == 'wrong-python' else '3.14.10'
np = types.ModuleType('numpy')
np.__version__ = '0.0.0' if scenario == 'wrong-numpy' else '2.5.1'
def runtime():
    if scenario == 'missing-dispatch': print('no observation')
    elif scenario == 'malformed-dispatch': print("{'found': [7]}")
    elif scenario == 'avx512': print("{'found': ['AVX512_ICL']}")
    else: print("{'found': []}")
np.show_runtime = runtime
pool = types.ModuleType('threadpoolctl')
pool.threadpool_info = lambda: [] if scenario == 'missing-blas' else [
    {'num_threads': 8 if scenario == 'threads' else 1,
     'architecture': 'other' if scenario == 'architecture' else 'Haswell'}]
sys.modules['numpy'] = np
sys.modules['threadpoolctl'] = pool
if kind == 'observer':
    sys.argv = [source, empty_cases, '--oracle']
else:
    raw = Path(golden).read_bytes()
    doc = json.loads(raw)
    if scenario == 'short-rows': doc['cases'].pop()
    elif scenario == 'missing-rows': del doc['cases']
    elif scenario == 'wrong-format': doc['format'] = 99
    elif scenario == 'bool-format': doc['format'] = True
    elif scenario == 'duplicate-row': doc['cases'][-1] = doc['cases'][0]
    elif scenario == 'reordered-rows': doc['cases'].reverse()
    elif scenario == 'missing-observation': del doc['cases'][0]['value']['shape']
    elif scenario == 'malformed-value': doc['cases'][0]['value']['value'] = {'kind': 'int', 'value': 7}
    elif scenario == 'malformed-warnings': doc['cases'][0]['warnings'] = 'lost'
    elif scenario == 'malformed-error': doc['cases'][0].pop('value'); doc['cases'][0]['error'] = {'class': 'TypeError'}
    elif scenario == 'extra-field': doc['unexpected'] = 1
    elif scenario == 'null-envelope': doc = None
    if scenario not in ('valid', 'wrong-python', 'wrong-numpy', 'threads', 'architecture', 'missing-blas', 'avx512', 'missing-dispatch', 'malformed-dispatch'):
        raw = json.dumps(doc).encode()
    if scenario == 'invalid-json': raw = b'{'
    if scenario == 'missing-stdout': raw = b''
    def child(*a, **k):
        if scenario == 'child-failure': raise subprocess.CalledProcessError(1, a[0])
        return types.SimpleNamespace(stdout=raw)
    subprocess.run = child
    sys.argv = [source, '--output', output]
runpy.run_path(source, run_name='__main__')
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument('--scratch', type=Path, default=Path.cwd())
    args = parser.parse_args()
    source = args.source.resolve()
    modes = [('normal', [], None), ('dash-O', ['-O'], None), ('env-1', [], '1'), ('env-2', [], '2')]
    invalid = ['wrong-python', 'wrong-numpy', 'threads', 'architecture', 'missing-blas',
               'avx512', 'missing-dispatch', 'malformed-dispatch', 'short-rows', 'missing-rows',
               'wrong-format', 'bool-format', 'duplicate-row', 'reordered-rows',
               'missing-observation', 'malformed-value', 'malformed-warnings', 'malformed-error',
               'extra-field', 'null-envelope', 'invalid-json', 'missing-stdout', 'child-failure']
    results, failures = [], []
    # TemporaryDirectory deletes only its own newly created directory under the
    # explicit caller-owned parent; no dirname/TMPDIR-derived deletion target.
    with tempfile.TemporaryDirectory(prefix='numpy003-guards-', dir=args.scratch.resolve()) as temporary:
        owned = Path(temporary)
        if owned.parent != args.scratch.resolve() or not owned.name.startswith('numpy003-guards-'):
            raise RuntimeError('unexpected private guard directory')
        wrapper = owned/'wrapper.py'
        wrapper.write_text(WRAPPER)
        empty = owned/'empty-cases.json'
        empty.write_text('[]')
        for mode, flags, optimize in modes:
            env = dict(os.environ)
            env.pop('PYTHONOPTIMIZE', None)
            env['PYTHONDONTWRITEBYTECODE'] = '1'
            if optimize is not None:
                env['PYTHONOPTIMIZE'] = optimize
            for kind, scenarios in [('recorder', ['valid', *invalid]),
                                    ('observer', ['valid', 'wrong-python', 'wrong-numpy'])]:
                for scenario in scenarios:
                    for existing in ([False, True] if kind == 'recorder' else [False]):
                        output = owned/f'{mode}-{kind}-{scenario}-{existing}.json'
                        sentinel = b'preserve existing evidence\n'
                        if existing:
                            output.write_bytes(sentinel)
                        entry = source/('record.py' if kind == 'recorder' else 'observe.py')
                        r = subprocess.run([sys.executable, *flags, str(wrapper), kind, scenario,
                                            str(entry), str(output), str(source/'golden.json'), str(empty)],
                                           capture_output=True, env=env, timeout=10)
                        expected_pass = scenario == 'valid' and not existing
                        problems = []
                        if (r.returncode == 0) != expected_pass:
                            problems.append('accepted invalid input' if r.returncode == 0 else 'rejected valid input')
                        if existing and output.read_bytes() != sentinel:
                            problems.append('existing output changed')
                        if not existing and not expected_pass and output.exists():
                            problems.append('invalid output created')
                        if expected_pass and r.returncode == 0:
                            doc = json.loads(r.stdout)
                            if kind == 'observer':
                                if doc != {'format': 1, 'cases': []}:
                                    problems.append('observer positive output mismatch')
                            else:
                                raw = output.read_bytes()
                                if raw != (source/'golden.json').read_bytes():
                                    problems.append('valid bytes changed')
                                if doc['cases'] != len(json.loads(raw)['cases']) or doc['sha256'] != hashlib.sha256(raw).hexdigest():
                                    problems.append('success summary disagrees with saved output')
                        row = dict(mode=mode, entry=kind, scenario=scenario, existing=existing,
                                   exit=r.returncode, expected_pass=expected_pass, problems=problems)
                        results.append(row)
                        if problems:
                            failures.append(row)
        # Everything is scoped to this new owned directory and its context.
    print(json.dumps({'method': 'Fake external modules and canned child bytes; no reference or target execution.',
                      'checks': len(results), 'passed': len(results)-len(failures),
                      'failures': failures, 'results': results}, sort_keys=True))
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
