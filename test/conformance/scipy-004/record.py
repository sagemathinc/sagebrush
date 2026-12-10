"""Record public observations from the explicitly pinned real reference, without reading its source."""
import argparse
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
from datetime import datetime, timezone
import numpy as np
import scipy
from threadpoolctl import threadpool_info
from observe import observe

root = Path(__file__).resolve().parent

def require(condition, message):
    # Operational validation must survive -O and PYTHONOPTIMIZE.
    if not condition:
        raise RuntimeError(message)

require(sys.version_info[:3] == (3, 14, 10), 'CPython pin mismatch: ' + sys.version)
require(np.__version__ == '2.5.1', 'NumPy pin mismatch: ' + np.__version__)
require(scipy.__version__ == '1.18.1', 'SciPy pin mismatch: ' + scipy.__version__)
required = {'OPENBLAS_CORETYPE': 'Haswell', 'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1',
            'NPY_DISABLE_CPU_FEATURES': 'X86_V4 AVX512_ICL AVX512_SPR'}
for key, expected in required.items():
    require(os.environ.get(key) == expected, 'environment mismatch: ' + key)
from numpy._core._multiarray_umath import __cpu_features__, __cpu_dispatch__
active = [name for name in __cpu_dispatch__ if __cpu_features__.get(name, False)]
require(not any(name.startswith('AVX512') or name == 'X86_V4' for name in active),
        'forbidden active dispatch: ' + repr(active))
runtime = io.StringIO()
with contextlib.redirect_stdout(runtime):
    np.show_config()
    np.show_runtime()
pools = threadpool_info()
blas = [pool for pool in pools if pool.get('user_api') == 'blas']
require(blas and all(pool.get('architecture') == 'Haswell' and pool.get('num_threads') == 1 for pool in blas),
        'BLAS profile mismatch: ' + repr(pools))
cpu = subprocess.check_output(['lscpu'], text=True, env=dict(os.environ, LC_ALL='C', LANG='C', LANGUAGE='C'))
features_raw = json.dumps(__cpu_features__, sort_keys=True, separators=(',', ':')).encode()
raw = {'cpu': cpu, 'features': __cpu_features__, 'runtime': runtime.getvalue(), 'threadpools': pools}

def redact(text):
    """Remove machine-specific paths and hostnames from a runtime report.

    A path may contain spaces, quotes and escapes. A string literal holding a path
    (with any pieces pprint splits a long one into) is decoded, redacted and quoted
    again, so the report keeps its syntax. A value that starts with / is a path as a
    whole; elsewhere a path runs on over spaces to the last word containing a / before
    a -flag or the end of the line. Outside literals a quote also ends it."""
    import ast
    import json
    string = r"""(['"])((?:\\.|(?!\1)[^\\\n])*)\1"""

    def path(stop):
        word = r"(?:\\.|[^\s\\" + stop + "])"
        return "/" + word + "*(?:(?:[ \t]+(?!-)" + word + "+)*[ \t]+(?!-)" + word + "*/" + word + "*)?"

    def decode(piece):
        try:
            return json.loads(piece)
        except ValueError:
            return ast.literal_eval(piece)

    def literal(match):
        whole = match.group()
        if whole[0] == '/':
            return '<absolute-path>'
        try:
            value = ''.join(decode(q + body + q) for q, body in re.findall(string, whole))
        except (ValueError, SyntaxError):
            return re.sub(path('\'"'), '<absolute-path>', whole)
        new = '<absolute-path>' if value.startswith('/') else re.sub(path(''), '<absolute-path>', value)
        if new == value:
            return whole
        return json.dumps(new) if whole[0] == '"' else repr(new + '"')[:-2] + "'"

    text = re.sub(string + r"(?:\s*" + string.replace(r'\1', r'\3') + ")*|" + path('\'"'), literal, text)
    return re.sub(r"node='[^']*'", "node='<host>'", text)

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--raw', required=True)
args = parser.parse_args()
cases = json.loads((root / 'cases.json').read_text())
require(isinstance(cases, list) and len(cases) == 55, 'expected 55 cases')
ids = [case['id'] for case in cases]
require(len(set(ids)) == len(ids), 'duplicate case IDs')
rows = [observe(case) for case in cases]
for case, row in zip(cases, rows):
    require(isinstance(row, dict) and row.get('id') == case['id'], 'observation ID mismatch')
    require(isinstance(row.get('warnings'), list) and (('value' in row) != ('error' in row)),
            'malformed observation: ' + case['id'])
public_pools = [{k: v for k, v in pool.items() if k != 'filepath'} for pool in pools]
provenance = {
    'reference': 'SciPy', 'version': scipy.__version__, 'numpy_version': np.__version__,
    'python_version': platform.python_version(), 'python': sys.version,
    'recorded_utc': datetime.now(timezone.utc).isoformat(), 'case_count': len(cases),
    'authority': ['.github/requirements-ci.txt', '.github/workflows/ci.yml', 'catalog/python/upstream.txt'],
    'legacy_divergence': 'Older integrate/io catalog entries and odeint-003 use 1.18.0; this new optimize/linalg corpus follows governing 1.18.1.',
    'environment': required, 'active_dispatch': active, 'platform': platform.platform(),
    'cpu': ''.join(line for line in cpu.splitlines(keepends=True) if not line.lstrip().startswith('Flags:')),
    'cpu_metadata': {'locale_policy': 'C for lscpu subprocess', 'raw_sha256': hashlib.sha256(cpu.encode()).hexdigest()},
    'cpu_features_digest': {'format': 'canonical-json-sha256', 'sha256': hashlib.sha256(features_raw).hexdigest()},
    'numpy_config_and_runtime': redact(runtime.getvalue()), 'threadpools': public_pools,
    'runtime_raw_sha256': hashlib.sha256(runtime.getvalue().encode()).hexdigest(),
    'runtime_redaction': {'format': 'absolute-path-and-host-redacted-v2'},
    'source_commit': os.environ['SAGEBRUSH_SOURCE_COMMIT'],
    'sha256': {name: hashlib.sha256((root/name).read_bytes()).hexdigest() for name in ['cases.json', 'observe.py', 'record.py']},
    'clean_room': 'No reference implementation source read; only public API execution.',
}
# Serialize both captures before touching either destination.
raw_text = json.dumps(raw, indent=2) + '\n'
public_text = json.dumps({'rows': rows, 'provenance': provenance}, indent=2) + '\n'
Path(args.raw).write_text(raw_text)
Path(args.out).write_text(public_text)
print(json.dumps({'cases': len(rows), 'scipy': scipy.__version__, 'numpy': np.__version__, 'python': platform.python_version()}))
