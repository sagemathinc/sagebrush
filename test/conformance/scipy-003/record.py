"""Record immutable public observations from a real SciPy 1.18.0 / NumPy 2.5.1 installation."""
import contextlib
import hashlib
import io
import json
import os
import re
from pathlib import Path
import platform
import subprocess
import sys
from datetime import datetime, timezone
import numpy as np
import scipy
from observe import observe

def public_runtime_report(raw):
    """Preserve runtime metadata while removing machine-specific paths and hostnames.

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

    redacted = re.sub(string + r"(?:\s*" + string.replace(r'\1', r'\3') + ")*|" + path('\'"'), literal, raw)
    return re.sub(r"node='[^']*'", "node='<host>'", redacted)

def public_cpu_report(raw):
    """Omit the instruction Flags line from public CPU metadata."""
    return ''.join(line for line in raw.splitlines(keepends=True)
                   if not line.lstrip().startswith('Flags:'))

def public_cpu_features(features):
    """Keep a digest of runtime feature metadata without publishing feature keys."""
    raw = json.dumps(features, sort_keys=True, separators=(',', ':')).encode()
    return {'format': 'canonical-json-sha256', 'sha256': hashlib.sha256(raw).hexdigest(),
            'note': 'Feature names omitted; active dispatch and CPU identity retained.'}

root = Path(__file__).resolve().parent
assert np.__version__ == '2.5.1', np.__version__
assert scipy.__version__ == '1.18.0', scipy.__version__
assert sys.version_info[:3] == (3, 14, 10), sys.version
required = {'OPENBLAS_CORETYPE': 'Haswell', 'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1',
            'NPY_DISABLE_CPU_FEATURES': 'X86_V4 AVX512_ICL AVX512_SPR'}
for key, v in required.items():
    assert os.environ.get(key) == v, key
from numpy._core._multiarray_umath import __cpu_features__, __cpu_dispatch__
active = [f for f in __cpu_dispatch__ if __cpu_features__.get(f, False)]
assert not any(f.startswith('AVX512') or f == 'X86_V4' for f in active), active
report = io.StringIO()
with contextlib.redirect_stdout(report):
    np.show_config()
    np.show_runtime()
assert "'architecture': 'Haswell'" in report.getvalue(), report.getvalue()
cases = json.loads((root/'cases.json').read_text())
rows = [observe(case) for case in cases]
(root/'expected.json').write_text(json.dumps(rows, indent=2)+'\n')
cpu_report = subprocess.check_output(['lscpu'], text=True,
    env=dict(os.environ, LC_ALL='C', LANG='C', LANGUAGE='C'))
provenance = {
    'reference': 'SciPy', 'version': scipy.__version__, 'numpy_version': np.__version__, 'python': sys.version,
    'api_catalog_pin': 'SciPy 1.18.0', 'general_ci_pin': 'SciPy 1.18.1',
    'pin_conflict': 'Intentional API-catalog pin; general CI pin is NOT substituted.',
    'recorded_utc': datetime.now(timezone.utc).isoformat(), 'case_count': len(cases),
    'platform': platform.platform(), 'cpu': public_cpu_report(cpu_report),
    'cpu_metadata': {'omitted': ['Flags'], 'locale_policy': 'C for lscpu subprocess',
        'raw_sha256': hashlib.sha256(cpu_report.encode()).hexdigest(),
        'note': 'Instruction Flags line omitted; CPU identity and runtime dispatch metadata retained.'},
    'environment': required, 'active_dispatch': active, 'cpu_features_digest': public_cpu_features(__cpu_features__),
    'numpy_config_and_runtime': public_runtime_report(report.getvalue()),
    'runtime_redaction': {'format': 'absolute-path-and-host-redacted-v2',
        'raw_sha256': hashlib.sha256(report.getvalue().encode()).hexdigest(),
        'note': 'Absolute paths and runtime hostname replaced; versions, CPU and numerical observations unchanged.'},
    'packages': subprocess.check_output([sys.executable, '-m', 'pip', 'freeze'], text=True),
    'recording_method': 'Explicit independently written setups/expressions executed in fresh scopes by real SciPy odeint; observer shared unchanged with replay. No Sagebrush outputs used to obtain golden values.',
    'comparison': 'Dtype/shape/discrete values/warnings/errors exact. Floats exact except case-declared value field tolerances for ODE solution output. See each tolerance reason. NaN payloads canonicalized.',
    'sha256': {n: hashlib.sha256((root/n).read_bytes()).hexdigest() for n in ['cases.json','observe.py','record.py','expected.json']},
    'clean_room': 'CLEAN-ROOM: no reference source read.',
}
(root/'provenance.json').write_text(json.dumps(provenance, indent=2)+'\n')
print(json.dumps({'reference': scipy.__version__, 'cases': len(cases), 'sha256': provenance['sha256']}))
