import contextlib, io, json, os, platform, runpy, subprocess, sys, types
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
    sys.stderr.write('\n')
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
