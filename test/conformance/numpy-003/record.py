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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    assert platform.python_version() == '3.14.10', platform.python_version()
    os.environ.update(OPENBLAS_CORETYPE='Haswell', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
                      NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR')
    import numpy as np
    import threadpoolctl
    pools = threadpoolctl.threadpool_info()
    assert pools and all(x['num_threads'] == 1 and x.get('architecture') == 'Haswell' for x in pools), 'BLAS profile mismatch'
    runtime = io.StringIO()
    with contextlib.redirect_stdout(runtime):
        np.show_runtime()
    found = re.search(r"'found':\s*(\[[^\]]*\])", runtime.getvalue())
    assert found is not None, 'no active dispatch observation'
    dispatch = ast.literal_eval(found.group(1))
    assert not any('AVX512' in x or x == 'X86_V4' for x in dispatch), 'AVX-512 dispatch enabled'
    assert np.__version__ == '2.5.1', np.__version__
    root = Path(__file__).resolve().parent
    env = dict(os.environ, OPENBLAS_CORETYPE='Haswell', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
               NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR')
    run = subprocess.run([sys.executable, str(root/'observe.py'), str(root/'cases.json'), '--oracle'],
                         env=env, capture_output=True, timeout=60, check=True)
    doc = json.loads(run.stdout)
    cases = json.loads((root/'cases.json').read_text())
    assert doc['format'] == 1 and [x['id'] for x in doc['cases']] == [x['id'] for x in cases]
    with args.output.open('xb') as f:
        f.write(run.stdout)
    print(json.dumps({'sha256': hashlib.sha256(run.stdout).hexdigest(), 'cases': len(cases),
                      'python': platform.python_version(), 'numpy': np.__version__}, sort_keys=True))


if __name__ == '__main__':
    main()
