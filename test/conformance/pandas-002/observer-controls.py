"""Replay measured reference mutations through the normal built Node harness.

Requires the pinned real-reference interpreter, a fresh normal build and Node.
Only fixture recorder/KNOWN/provenance files are temporarily changed, with exact
byte restoration in finally. No target implementation files are modified.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--python', required=True, help='absolute pinned reference interpreter')
parser.add_argument('--node', default='node')
parser.add_argument('--evidence', required=True, help='existing private evidence directory')
args = parser.parse_args()
fixture = Path(__file__).resolve().parent
repo = fixture.parents[2]
evidence = Path(args.evidence).resolve()
assert evidence.is_dir()
files = {n: (fixture / n).read_bytes() for n in ['record.py', 'KNOWN.json', 'provenance.json']}
summary = []


def restore():
    for name, data in files.items():
        (fixture / name).write_bytes(data)


def inject(rows, no_known=False):
    source = files['record.py'].decode()
    anchor = 'print(json.dumps(result, sort_keys=True, allow_nan=False))'
    assert source.count(anchor) == 1
    statement = 'result = json.loads(' + repr(json.dumps(rows)) + ')\n'
    (fixture / 'record.py').write_text(source.replace(anchor, statement + anchor))
    provenance = json.loads(files['provenance.json'])
    provenance['recorder_sha256'] = hashlib.sha256((fixture / 'record.py').read_bytes()).hexdigest()
    (fixture / 'provenance.json').write_text(json.dumps(provenance) + '\n')
    if no_known:
        known = json.loads(files['KNOWN.json'])
        known['cases'] = {}
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')


def run(name, expected_pass, marker):
    command = [args.node, '--test', '--test-reporter=tap', '--test-timeout=110000',
               'dist/test/conformance-pandas-002.test.js']
    process = subprocess.Popen(command, cwd=repo, text=True, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, start_new_session=True)
    try:
        output, _ = process.communicate(timeout=120)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.communicate()
        raise RuntimeError('control timed out: ' + name)
    (evidence / (name + '.log')).write_text(output)
    assert (process.returncode == 0) == expected_pass, (name, process.returncode, output[-3000:])
    assert marker in output, (name, marker, output[-3000:])
    summary.append({'name': name, 'exit': process.returncode, 'expected_pass': expected_pass,
                    'marker_verified': marker})


def reference(name, setup):
    wrapper = "import sys,runpy\n" + setup + "\nsys.argv = [sys.argv[1], sys.argv[2], '--oracle']\nrunpy.run_path(sys.argv[0], run_name='__main__')\n"
    process = subprocess.run([args.python, '-c', wrapper, str(fixture / 'record.py'),
                              str(fixture / 'cases.json')], text=True, capture_output=True, check=True)
    (evidence / (name + '.json')).write_text(process.stdout)
    (evidence / (name + '.stderr')).write_text(process.stderr)
    return json.loads(process.stdout)


try:
    run('target-baseline', True, 'cases=97')
    original = reference('reference-baseline', '')
    assert original == json.loads((fixture / 'golden.json').read_text())
    inject(original, no_known=True)
    run('reference-replay', True, 'cases=97 exact=97')
    restore()
    mutations = [
        ('columns-object', "import pandas as pd\nimport builtins\n_original_eval = builtins.eval\ndef changed(expression, scope):\n    value = _original_eval(expression, scope)\n    if isinstance(value, pd.DataFrame):\n        value.columns = pd.Index(value.columns.tolist(), dtype='object')\n    return value\n_original_run_path = runpy.run_path\ndef patched_path(*a, **kw):\n    kw['init_globals'] = {'eval': changed}\n    return _original_run_path(*a, **kw)\nrunpy.run_path = patched_path", 'PD310-construct-006'),
        ('scalar-python-int', "import numpy as np\nimport builtins\n_original_eval = builtins.eval\ndef changed(expression, scope):\n    value = _original_eval(expression, scope)\n    return int(value) if isinstance(value, np.integer) else value\n_original_run_path = runpy.run_path\ndef patched_path(*a, **kw):\n    kw['init_globals'] = {'eval': changed}\n    return _original_run_path(*a, **kw)\nrunpy.run_path = patched_path", 'PD310-selection-004'),
        ('loc-ignores-lower-bound', "import pandas as pd\n_original_loc = pd.DataFrame.loc\nclass LocProxy:\n    def __init__(self, inner): self.inner = inner\n    def __getattr__(self, name): return getattr(self.inner, name)\n    def __getitem__(self, key):\n        if isinstance(key, tuple) and isinstance(key[0], slice):\n            key = (slice(None, key[0].stop, key[0].step),) + key[1:]\n        return self.inner[key]\npd.DataFrame.loc = property(lambda frame: LocProxy(_original_loc.__get__(frame, pd.DataFrame)))", 'PD310-selection-interior-loc-000'),
    ]
    for name, setup, first_id in mutations:
        mutated = reference(name, setup)
        assert mutated != original, name
        inject(mutated, no_known=True)
        run(name, False, 'unexpected mismatch ' + first_id)
        restore()
    run('target-restored', True, 'cases=97')
finally:
    restore()
for name, data in files.items():
    assert (fixture / name).read_bytes() == data, name
(evidence / 'observer-controls.json').write_text(json.dumps({
    'controls': summary, 'fixture_bytes_restored': True, 'no_product_files_modified': True,
    'reference_replays_are_controls_not_target_agreement': True}, indent=2) + '\n')
print(json.dumps(summary, indent=2))
