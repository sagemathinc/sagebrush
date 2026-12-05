"""Execute explicit public-API requests; never inspect reference implementation source."""
import json
import math
import struct
import sys
import warnings
import numpy as np


def encode(v):
    if isinstance(v, np.ndarray):
        return {'array': str(v.dtype), 'shape': list(v.shape), 'values': encode(v.tolist())}
    if isinstance(v, np.generic):
        return {'scalar': str(v.dtype), 'value': encode(v.item())}
    if v is None or isinstance(v, (str, bool)):
        return v
    if isinstance(v, int):
        return {'integer': str(v)}
    if isinstance(v, float):
        return {'float64': 'nan' if math.isnan(v) else struct.pack('>d', v).hex()}
    if isinstance(v, dict):
        return {str(k): encode(v[k]) for k in v}
    if isinstance(v, (list, tuple)):
        return {'sequence': type(v).__name__, 'values': [encode(x) for x in v]}
    raise TypeError('unencodable observation: '+type(v).__name__)


def observe(case):
    scope = {}
    row = {'id': case['id']}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        phase = 'setup'
        try:
            exec(case['setup'], scope)
            phase = 'expression'
            result = eval(case['expression'], scope)
        except Exception as e:
            row['error'] = {'class': type(e).__name__, 'message': str(e), 'phase': phase}
        else:
            # Serialization errors are harness failures, outside the product exception handler.
            row['value'] = encode(result)
        row['warnings'] = [{'class': type(w.message).__name__, 'message': str(w.message)} for w in caught]
    return row


if __name__ == '__main__':
    from pathlib import Path
    path = Path(sys.argv[1])
    cases = json.loads(path.read_text())['cases']
    oracle = '--oracle' in sys.argv
    if oracle:
        import sklearn
        import scipy
        if not (sklearn.__version__ == '1.9.1'):
            raise AssertionError(sklearn.__version__)
        if not (np.__version__ == '2.5.1'):
            raise AssertionError(np.__version__)
        if not (scipy.__version__ == '1.18.1'):
            raise AssertionError(scipy.__version__)
    rows = [observe(case) for case in cases]
    output = {'format': 1, 'cases': rows}
    if oracle:
        import contextlib
        import datetime
        import hashlib
        import io
        import os
        import platform
        import subprocess
        from threadpoolctl import threadpool_info
        expected_env = {'OPENBLAS_CORETYPE':'Haswell', 'OPENBLAS_NUM_THREADS':'1', 'OMP_NUM_THREADS':'1',
                        'NPY_DISABLE_CPU_FEATURES':'X86_V4 AVX512_ICL AVX512_SPR'}
        for k,v in expected_env.items():
            if not (os.environ.get(k) == v):
                raise AssertionError((k, os.environ.get(k)))
        pools = threadpool_info()
        if not (all(p.get('architecture') == 'Haswell' for p in pools if p.get('user_api') == 'blas')):
            raise AssertionError(pools)
        from numpy._core._multiarray_umath import __cpu_features__, __cpu_dispatch__
        active = [x for x in __cpu_dispatch__ if __cpu_features__.get(x, False)]
        if not (not any(x.startswith('AVX512') or x == 'X86_V4' for x in active)):
            raise AssertionError(active)
        config = io.StringIO()
        with contextlib.redirect_stdout(config):
            np.show_config()
            np.show_runtime()
        output['oracle'] = {'system':'scikit-learn','version':sklearn.__version__, 'numpy':np.__version__,
            'scipy':scipy.__version__, 'python':platform.python_version(), 'platform':platform.platform(),
            'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(), 'environment':expected_env,
            'active_numpy_dispatch':active, 'threadpools':pools, 'numpy_config_runtime':config.getvalue(),
            'cpu':subprocess.check_output(['lscpu'],text=True),
            'cases_sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'recorder_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            'method':'Fixed public-API inputs executed by real version-asserted references; fresh scope per case; warnings and exact IEEE values recorded.',
            'target_reference_basis':'lib/sagebrush/skltree.py documents scikit-learn 1.9.1. No public sklearn package/catalog pin exists at the target base.',
            'clean_room':'CLEAN-ROOM: no reference source read.'}
    print(json.dumps(output, sort_keys=True, indent=2))
