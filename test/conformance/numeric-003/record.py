"""Run real pandas 3.1.0 with NumPy 2.5.1; never consult an installed reference source file.

OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR' python3 record.py
"""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import numpy as np
import pandas as reference
from observe import observe

root = Path(__file__).resolve().parent
if not (np.__version__ == '2.5.1'):
    raise AssertionError(np.__version__)
if not (reference.__version__ == '3.1.0'):
    raise AssertionError(reference.__version__)
required = {'OPENBLAS_CORETYPE': 'Haswell', 'OPENBLAS_NUM_THREADS': '1',
            'OMP_NUM_THREADS': '1', 'NPY_DISABLE_CPU_FEATURES': 'X86_V4 AVX512_ICL AVX512_SPR'}
for key, expected in required.items():
    if not (os.environ.get(key) == expected):
        raise AssertionError((key, os.environ.get(key)))
# This public runtime report is executed, not read as reference implementation.
config = io.StringIO()
with contextlib.redirect_stdout(config):
    np.show_config()
    np.show_runtime()
report = config.getvalue()
if not ("'architecture': 'Haswell'" in report):
    raise AssertionError(report)
# show_runtime lists enabled CPU features under 'found', disabled ones under 'not_found'.
from numpy._core._multiarray_umath import __cpu_features__, __cpu_dispatch__
active_dispatch = [feature for feature in __cpu_dispatch__ if __cpu_features__.get(feature, False)]
if not (not any(feature.startswith('AVX512') or feature == 'X86_V4' for feature in active_dispatch)):
    raise AssertionError(active_dispatch)
cases = json.loads((root / 'cases.json').read_text())
observations = [observe(case) for case in cases]
(root / 'expected.json').write_text(json.dumps(observations, indent=2) + '\n')
provenance = {
    'reference': 'pandas', 'version': reference.__version__, 'numpy_version': np.__version__, 'python': sys.version,
    'platform': platform.platform(), 'environment': required,
    'active_numpy_dispatch': active_dispatch, 'numpy_cpu_features': __cpu_features__,
    'cpu': subprocess.check_output(['lscpu'], text=True), 'numpy_config_runtime': report,
    'pip_freeze': subprocess.check_output([sys.executable, '-m', 'pip', 'freeze'], text=True),
    'recorded_utc': __import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),
    'case_count': len(cases),
    'sha256': {name: hashlib.sha256((root / name).read_bytes()).hexdigest()
               for name in ['cases.json', 'observe.py', 'expected.json']},
    'method': 'Each setup and expression was executed by real pandas in a fresh scope; outputs and warnings captured by observe.py.',
    'comparison': 'Exact dtype, shape, integer/string/bool values, IEEE binary64 component bits, exception class/message/phase, ordered warning class/message. NaN payloads canonicalized; signed zero preserved. No tolerance.',
    'clean_room': 'CLEAN-ROOM: no reference source read.',
}
# Public metadata: the recording environment's path and the host name become placeholders.
text = json.dumps(provenance, indent=2) + '\n'
text = text.replace(sys.prefix.rstrip('/') + '/', '<venv>/')
text = text.replace("node='%s'" % platform.node(), "node='<recording host>'")
(root / 'provenance.json').write_text(text)
print(json.dumps({'version': reference.__version__, 'cases': len(cases), 'sha256': provenance['sha256']}))
