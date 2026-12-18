"""Record exact pinned public-API observations; never overwrite an existing file."""
import argparse
import ast
import contextlib
import io
import re
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys


def require(condition, message):
    # Recording contracts must survive -O and PYTHONOPTIMIZE.
    if not condition:
        raise ValueError(message)


def fields(value, expected):
    require(isinstance(value, dict) and set(value) == set(expected), 'missing or extra output field')


def numeric(value):
    require(isinstance(value, dict), 'malformed numeric output')
    kind = value.get('kind')
    if kind == 'none':
        fields(value, ['kind'])
    elif kind == 'list':
        fields(value, ['kind', 'items'])
        require(isinstance(value['items'], list), 'malformed numeric list')
        for item in value['items']:
            numeric(item)
    elif kind == 'complex':
        fields(value, ['kind', 'real', 'imag'])
        numeric(value['real'])
        numeric(value['imag'])
    elif kind == 'float64':
        fields(value, ['kind', 'bits'])
        require(isinstance(value['bits'], str) and re.fullmatch(r'nan|[a-f0-9]{16}', value['bits']),
                'malformed floating output')
    else:
        require(kind in ('int', 'bool'), 'unknown numeric kind')
        fields(value, ['kind', 'value'])
        if kind == 'int':
            require(isinstance(value['value'], str) and re.fullmatch(r'-?[0-9]+', value['value']),
                    'malformed integer output')
        else:
            require(type(value['value']) is bool, 'malformed boolean output')


def value_output(value):
    require(isinstance(value, dict), 'malformed value output')
    fields(value.get('type'), ['module', 'name'])
    require(all(isinstance(x, str) for x in value['type'].values()), 'malformed original type')
    kind = value.get('kind')
    if kind in ('list', 'tuple'):
        fields(value, ['kind', 'type', 'items'])
        require(isinstance(value['items'], list), 'malformed container output')
        for item in value['items']:
            value_output(item)
        return
    require(kind in ('python-scalar', 'numpy-scalar', 'ndarray'), 'unknown value kind')
    fields(value, ['kind', 'type', 'dtype', 'shape', 'ndim', 'value'])
    if kind == 'python-scalar':
        require(all(value[k] is None for k in ('dtype', 'shape', 'ndim')), 'malformed Python scalar metadata')
    else:
        require(isinstance(value['dtype'], str) and isinstance(value['shape'], list)
                and all(type(n) is int and n >= 0 for n in value['shape'])
                and type(value['ndim']) is int and value['ndim'] == len(value['shape']),
                'malformed array/scalar metadata')
        require(kind != 'numpy-scalar' or value['ndim'] == 0, 'malformed scalar shape')
    numeric(value['value'])


def validate_output(doc, cases):
    fields(doc, ['format', 'cases'])
    require(type(doc['format']) is int and doc['format'] == 1 and isinstance(doc['cases'], list),
            'malformed recording envelope')
    require(isinstance(cases, list) and bool(cases), 'missing case inventory')
    ids = [case['id'] for case in cases]
    require(all(isinstance(x, str) for x in ids) and len(set(ids)) == len(ids), 'invalid case inventory')
    require(len(doc['cases']) == len(ids), 'recording row count mismatch')
    for row, expected_id in zip(doc['cases'], ids):
        require(isinstance(row, dict), 'malformed observation row')
        fields(row, ['id', 'warnings', 'error' if 'error' in row else 'value'])
        require(row['id'] == expected_id, 'recording row inventory mismatch')
        require(isinstance(row['warnings'], list), 'malformed warnings')
        for warning in row['warnings']:
            fields(warning, ['class', 'message'])
            require(all(isinstance(x, str) for x in warning.values()), 'malformed warning')
        if 'error' in row:
            fields(row['error'], ['class', 'message', 'phase'])
            require(all(isinstance(row['error'][k], str) for k in ('class', 'message'))
                    and row['error']['phase'] in ('setup', 'expression'), 'malformed error')
        else:
            value_output(row['value'])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    require(platform.python_version() == '3.14.10', 'Python version must be 3.14.10')
    os.environ.update(OPENBLAS_CORETYPE='Haswell', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
                      NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR')
    import numpy as np
    import threadpoolctl
    pools = threadpoolctl.threadpool_info()
    require(isinstance(pools, list) and bool(pools) and all(
        isinstance(x, dict) and type(x.get('num_threads')) is int and x['num_threads'] == 1
        and x.get('architecture') == 'Haswell' for x in pools), 'BLAS profile mismatch')
    runtime = io.StringIO()
    with contextlib.redirect_stdout(runtime):
        np.show_runtime()
    found = re.search(r"'found':\s*(\[[^\]]*\])", runtime.getvalue())
    require(found is not None, 'no active dispatch observation')
    dispatch = ast.literal_eval(found.group(1))
    require(isinstance(dispatch, list) and all(isinstance(x, str) for x in dispatch),
            'malformed active dispatch observation')
    require(not any('AVX512' in x or x == 'X86_V4' for x in dispatch), 'AVX-512 dispatch enabled')
    require(np.__version__ == '2.5.1', 'NumPy version must be 2.5.1')
    root = Path(__file__).resolve().parent
    env = dict(os.environ, OPENBLAS_CORETYPE='Haswell', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
               NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR')
    run = subprocess.run([sys.executable, str(root/'observe.py'), str(root/'cases.json'), '--oracle'],
                         env=env, capture_output=True, timeout=60, check=True)
    doc = json.loads(run.stdout)
    cases = json.loads((root/'cases.json').read_text())
    validate_output(doc, cases)
    with args.output.open('xb') as f:
        f.write(run.stdout)
    print(json.dumps({'sha256': hashlib.sha256(run.stdout).hexdigest(), 'cases': len(cases),
                      'python': platform.python_version(), 'numpy': np.__version__}, sort_keys=True))


if __name__ == '__main__':
    main()
