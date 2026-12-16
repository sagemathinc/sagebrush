"""Four-mode contract simulations. Fake modules/canned bytes, never an oracle run."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

# One child per optimization mode runs every check of that mode in-process,
# under that mode's interpreter flags (verified through sys.flags.optimize).
# Each check loads the exact supplied production entry point with runpy, so
# the entry point is compiled afresh at the mode's optimization level. Only
# external versions, public runtime reports and child output are simulated;
# every patch is undone after each check.
WORKER = '''import contextlib, io, json, os, platform, runpy, subprocess, sys, types
from pathlib import Path
jobs = json.load(sys.stdin)
stdout = sys.stdout
real_run, real_version, real_argv, real_env = subprocess.run, platform.python_version, list(sys.argv), dict(os.environ)
fakes = ('numpy', 'threadpoolctl')
if any(name in sys.modules for name in fakes):
    raise RuntimeError('worker started with a faked module already imported')

def simulate(kind, scenario, source, output, golden, empty_cases):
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

def capture(real):
    # Byte-backed like a fresh child's piped stream (it has .buffer), with the
    # same text-layer settings, so text and binary writes interleave the same way.
    return io.TextIOWrapper(io.BytesIO(), encoding=real.encoding, errors=real.errors,
                            line_buffering=real.line_buffering, write_through=real.write_through)

def exit_status(code):
    # CPython's SystemExit handling: None is 0; an int is truncated to C long
    # long (-1 on overflow) and the OS keeps its low 8 bits; anything else is
    # written to stderr followed by a newline, and the status is 1.
    if code is None:
        return 0
    if isinstance(code, int):
        return (code if -2**63 <= code < 2**63 else -1) & 0xFF
    sys.stderr.write(str(code))
    sys.stderr.write('\\n')
    return 1

results = []
for job in jobs:
    out, err = capture(sys.stdout), capture(sys.stderr)
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                simulate(*job)
                code = 0
            except SystemExit as stop:
                code = exit_status(stop.code)
            except Exception:
                sys.excepthook(*sys.exc_info())
                code = 1
    finally:
        subprocess.run, platform.python_version, sys.argv = real_run, real_version, list(real_argv)
        for name in fakes:
            sys.modules.pop(name, None)
        os.environ.clear()
        os.environ.update(real_env)
    out.flush()
    err.flush()
    # Bytes travel as latin-1 text so the parent recovers them exactly.
    results.append({'exit': code, 'stdout': out.buffer.getvalue().decode('latin-1'),
                    'stderr': err.buffer.getvalue().decode('latin-1')})
json.dump({'optimize': sys.flags.optimize, 'results': results}, stdout)
'''

# Worker self-test: each entry runs once in a fresh interpreter and once in the
# worker, per mode, and exit status, stdout and stderr bytes must agree. For an
# uncaught exception the traceback frames differ, so only its last line is compared.
SELF_TEST = [
    ('exit-none', 'import sys\nsys.exit()\n'),
    ('exit-256', 'import sys\nsys.exit(256)\n'),
    ('exit-257', 'import sys\nsys.exit(257)\n'),
    ('exit-negative', 'import sys\nsys.exit(-1)\n'),
    ('exit-huge', 'import sys\nsys.exit(2**70)\n'),
    ('exit-bool', 'import sys\nsys.exit(True)\n'),
    ('exit-message', "import sys\nprint('partial')\nsys.exit('invalid input')\n"),
    ('exit-tuple', 'import sys\nsys.exit((1, 2))\n'),
    ('exit-float', 'import sys\nsys.exit(3.5)\n'),
    ('binary-stderr', "import sys\ntry:\n    raise ValueError\nexcept ValueError:\n"
                      "    sys.stderr.buffer.write(b'observer failed\\n')\n"),
    ('mixed-streams', "import sys\nprint('a')\nsys.stdout.buffer.write(b'b\\n')\nprint('c')\n"
                      "sys.stderr.write('e1\\n')\nsys.stderr.buffer.write(b'e2\\n')\nsys.stderr.write('e3\\n')\n"),
    ('non-utf8', "import sys\nsys.stdout.buffer.write(b'\\xff\\xfe\\x00')\nsys.stderr.buffer.write(b'\\x80')\n"),
    ('uncaught', "raise ValueError('boom')\n"),
]

# (mode, interpreter flags, PYTHONOPTIMIZE, the sys.flags.optimize it must produce)
MODES = [('normal', [], None, 0), ('dash-O', ['-O'], None, 1), ('env-1', [], '1', 1), ('env-2', [], '2', 2)]


def mode_env(optimize):
    env = dict(os.environ)
    env.pop('PYTHONOPTIMIZE', None)
    env['PYTHONDONTWRITEBYTECODE'] = '1'
    if optimize is not None:
        env['PYTHONOPTIMIZE'] = optimize
    return env


def run_worker(worker, mode, flags, env, level, jobs):
    # One interpreter for the whole mode; it reports one result per job.
    batch = subprocess.run([sys.executable, *flags, str(worker)], input=json.dumps(jobs),
                           capture_output=True, text=True, env=env, timeout=120)
    if batch.returncode != 0:
        raise RuntimeError(f'{mode} worker failed: {batch.stderr}')
    report = json.loads(batch.stdout)
    if report['optimize'] != level or len(report['results']) != len(jobs):
        raise RuntimeError(f'{mode} worker ran at optimize={report["optimize"]} with '
                           f'{len(report["results"])} of {len(jobs)} results')
    return [dict(r, stdout=r['stdout'].encode('latin-1'), stderr=r['stderr'].encode('latin-1'))
            for r in report['results']]


def self_test(owned, worker):
    results, failures = [], []
    unused = str(owned/'unused')
    for name, text in SELF_TEST:
        (owned/f'self-{name}.py').write_text(text)
    for mode, flags, optimize, level in MODES:
        env = mode_env(optimize)
        jobs = [['observer', 'valid', str(owned/f'self-{name}.py'), unused, unused, unused] for name, _ in SELF_TEST]
        for (name, _), got in zip(SELF_TEST, run_worker(worker, mode, flags, env, level, jobs)):
            fresh = subprocess.run([sys.executable, *flags, str(owned/f'self-{name}.py')],
                                   capture_output=True, env=env, timeout=30)
            want = dict(exit=fresh.returncode, stdout=fresh.stdout, stderr=fresh.stderr)
            if name == 'uncaught':
                want['stderr'], got['stderr'] = (x['stderr'].splitlines()[-1:] for x in (want, got))
            problems = [k for k in ('exit', 'stdout', 'stderr') if got[k] != want[k]]
            row = dict(mode=mode, entry=name, exit=got['exit'], fresh_exit=want['exit'], problems=problems)
            results.append(row)
            if problems:
                failures.append(dict(row, worker=repr(got), fresh=repr(want)))
    return results, failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument('--scratch', type=Path, default=Path.cwd())
    parser.add_argument('--self-test', action='store_true',
                        help='compare the batched worker with fresh interpreters instead of running the checks')
    args = parser.parse_args()
    source = args.source.resolve()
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
        worker = owned/'worker.py'
        worker.write_text(WORKER)
        if args.self_test:
            results, failures = self_test(owned, worker)
            print(json.dumps({'method': 'Batched worker versus fresh interpreters on synthetic entry points.',
                              'checks': len(results), 'passed': len(results)-len(failures),
                              'failures': failures, 'results': results}, sort_keys=True))
            return 1 if failures else 0
        empty = owned/'empty-cases.json'
        empty.write_text('[]')
        sentinel = b'preserve existing evidence\n'
        for mode, flags, optimize, level in MODES:
            env = mode_env(optimize)
            checks = []
            for kind, scenarios in [('recorder', ['valid', *invalid]),
                                    ('observer', ['valid', 'wrong-python', 'wrong-numpy'])]:
                for scenario in scenarios:
                    for existing in ([False, True] if kind == 'recorder' else [False]):
                        output = owned/f'{mode}-{kind}-{scenario}-{existing}.json'
                        if existing:
                            output.write_bytes(sentinel)
                        entry = source/('record.py' if kind == 'recorder' else 'observe.py')
                        checks.append((kind, scenario, existing, output,
                                       [kind, scenario, str(entry), str(output), str(source/'golden.json'), str(empty)]))
            report = run_worker(worker, mode, flags, env, level, [c[-1] for c in checks])
            for (kind, scenario, existing, output, _), r in zip(checks, report):
                expected_pass = scenario == 'valid' and not existing
                problems = []
                if (r['exit'] == 0) != expected_pass:
                    problems.append('accepted invalid input' if r['exit'] == 0 else 'rejected valid input')
                if existing and output.read_bytes() != sentinel:
                    problems.append('existing output changed')
                if not existing and not expected_pass and output.exists():
                    problems.append('invalid output created')
                if expected_pass and r['exit'] == 0:
                    doc = json.loads(r['stdout'])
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
                           exit=r['exit'], expected_pass=expected_pass, problems=problems)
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
