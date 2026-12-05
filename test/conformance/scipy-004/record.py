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
assert sys.version_info[:3] == (3, 14, 10), sys.version
assert np.__version__ == '2.5.1', np.__version__
assert scipy.__version__ == '1.18.1', scipy.__version__
required = {'OPENBLAS_CORETYPE': 'Haswell', 'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1',
            'NPY_DISABLE_CPU_FEATURES': 'X86_V4 AVX512_ICL AVX512_SPR'}
for key, expected in required.items():
    assert os.environ.get(key) == expected, key
from numpy._core._multiarray_umath import __cpu_features__, __cpu_dispatch__
active = [name for name in __cpu_dispatch__ if __cpu_features__.get(name, False)]
assert not any(name.startswith('AVX512') or name == 'X86_V4' for name in active), active
runtime = io.StringIO()
with contextlib.redirect_stdout(runtime):
    np.show_config()
    np.show_runtime()
pools = threadpool_info()
blas = [pool for pool in pools if pool.get('user_api') == 'blas']
assert blas and all(pool.get('architecture') == 'Haswell' and pool['num_threads'] == 1 for pool in blas), pools
cpu = subprocess.check_output(['lscpu'], text=True, env=dict(os.environ, LC_ALL='C', LANG='C', LANGUAGE='C'))
features_raw = json.dumps(__cpu_features__, sort_keys=True, separators=(',', ':')).encode()
raw = {'cpu': cpu, 'features': __cpu_features__, 'runtime': runtime.getvalue(), 'threadpools': pools}

def redact(text):
    text = re.sub(r"/(?:[A-Za-z0-9_.+~-]+/?)+", '<absolute-path>', text)
    return re.sub(r"node='[^']*'", "node='<host>'", text)

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--raw', required=True)
args = parser.parse_args()
cases = json.loads((root / 'cases.json').read_text())
rows = [observe(case) for case in cases]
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
    'source_commit': os.environ['SAGEBRUSH_SOURCE_COMMIT'],
    'sha256': {name: hashlib.sha256((root/name).read_bytes()).hexdigest() for name in ['cases.json', 'observe.py', 'record.py']},
    'clean_room': 'No reference implementation source read; only public API execution.',
}
Path(args.raw).write_text(json.dumps(raw, indent=2) + '\n')
Path(args.out).write_text(json.dumps({'rows': rows, 'provenance': provenance}, indent=2) + '\n')
print(json.dumps({'cases': len(rows), 'scipy': scipy.__version__, 'numpy': np.__version__, 'python': platform.python_version()}))
