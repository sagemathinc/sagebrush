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
               'dist/test/conformance-sympy-002.test.js']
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
    run('target-baseline', True, 'cases=36')
    original = reference('reference-baseline', '')
    assert original == json.loads((fixture / 'golden.json').read_text())
    inject(original, no_known=True)
    run('reference-replay', True, 'capability-gaps=0')
    restore()
    mutations = [
        ('solve-tuple', "import sympy as sp\n_original_solve = sp.solve\nsp.solve = lambda *a, **kw: tuple(_original_solve(*a, **kw))", False),
        ('solve-set', "import sympy as sp\n_original_solve = sp.solve\nsp.solve = lambda *a, **kw: set(_original_solve(*a, **kw))", False),
        ('solve-permutation', "import sympy as sp\n_original_solve = sp.solve\ndef changed(*a, **kw):\n    value = _original_solve(*a, **kw)\n    return list(reversed(value)) if isinstance(value, list) else value\nsp.solve = changed", True),
        ('solve-binding-permutation', "import sympy as sp\n_original_solve = sp.solve\ndef changed(*a, **kw):\n    value = _original_solve(*a, **kw)\n    return [dict(reversed(list(item.items()))) if isinstance(item, dict) else item for item in value] if isinstance(value, list) else value\nsp.solve = changed", True),
        ('solve-duplicate', "import sympy as sp\n_original_solve = sp.solve\ndef changed(*a, **kw):\n    value = _original_solve(*a, **kw)\n    return value + value[:1]\nsp.solve = changed", False),
        ('solve-wrong-root', "import sympy as sp\n_original_solve = sp.solve\ndef changed(*a, **kw):\n    value = _original_solve(*a, **kw)\n    return [sp.Integer(123456)] if value and not isinstance(value[0], dict) else value\nsp.solve = changed", False),
    ]
    inject(original)
    run('newly-exact-known', True, 'newly-exact=36 capability-gaps=0')
    restore()
    mapping_setup = "import builtins\n_original_eval = builtins.eval\ndef changed(expression, scope):\n    value = _original_eval(expression, scope)\n    return dict(reversed(list(value.items()))) if isinstance(value, dict) else value\n_original_run_path = runpy.run_path\ndef patched_path(*a, **kw):\n    kw['init_globals'] = {'eval': changed}\n    return _original_run_path(*a, **kw)\nrunpy.run_path = patched_path"
    mapping_permuted = reference('mapping-bindings-permutation', mapping_setup)
    assert mapping_permuted == original
    inject(mapping_permuted, no_known=True)
    run('mapping-bindings-permutation', True, 'capability-gaps=0')
    restore()
    contracts = [
        ('scalar-python-int', "import sympy as sp\nimport builtins\n_original_eval = builtins.eval\ndef convert(value):\n    if isinstance(value, sp.Integer): return int(value)\n    if isinstance(value, dict): return {k: convert(v) for k, v in value.items()}\n    if isinstance(value, tuple): return tuple(convert(x) for x in value)\n    if isinstance(value, list): return [convert(x) for x in value]\n    return value\ndef changed(expression, scope): return convert(_original_eval(expression, scope))\n_original_run_path = runpy.run_path\ndef patched_path(*a, **kw):\n    kw['init_globals'] = {'eval': changed}\n    return _original_run_path(*a, **kw)\nrunpy.run_path = patched_path", 'SP114B-rational-000'),
        ('symbols-seq-ignored', "import sympy as sp\n_original_symbols = sp.symbols\ndef changed(*a, **kw):\n    kw.pop('seq', None)\n    return _original_symbols(*a, **kw)\nsp.symbols = changed", 'SP114B-symbols-002'),
        ('solve-set-kwarg-ignored', "import sympy as sp\n_original_solve = sp.solve\ndef changed(*a, **kw):\n    kw.pop('set', None)\n    return _original_solve(*a, **kw)\nsp.solve = changed", 'SP114B-solve-008'),
    ]
    for name, setup, first_id in contracts:
        measured = reference(name, setup)
        assert measured != original
        inject(measured, no_known=True)
        run(name, False, 'unexpected mismatch ' + first_id)
        restore()
    first_solve = next(c['id'] for c in json.loads((fixture / 'cases.json').read_text())['cases'] if c['ordering'] == 'solutions')
    for name, setup, accepted in mutations:
        mutated = reference(name, setup)
        assert (mutated == original) == accepted, name
        inject(mutated, no_known=True)
        run(name, accepted, 'capability-gaps=0' if accepted else 'unexpected mismatch ' + first_solve)
        restore()
    inject(original, no_known=True)
    # The replay's availability does not exempt an unexpected result.
    wrong = json.loads(json.dumps(original))
    wrong['cases'][0] = {'id': wrong['cases'][0]['id'], 'value': {'wrong_available_value': True}}
    inject(wrong, no_known=True)
    run('available-wrong-result', False, 'unexpected mismatch ' + wrong['cases'][0]['id'])
    restore()
    missing = json.loads(json.dumps(original)); missing['cases'].pop()
    inject(missing, no_known=True)
    run('missing-observation', False, 'missing, duplicate, reordered or unexpected result')
    restore()
    altered = json.loads((fixture / 'golden.json').read_text())
    altered['cases'][0]['value'] = {'changed_golden': True}
    golden_bytes = (fixture / 'golden.json').read_bytes()
    try:
        (fixture / 'golden.json').write_text(json.dumps(altered) + '\n')
        run('changed-golden', False, 'ERR_ASSERTION')
    finally:
        (fixture / 'golden.json').write_bytes(golden_bytes)
    restore()
    known = json.loads(files['KNOWN.json'])
    if known['cases']:
        known_id = next(iter(known['cases']))
        original_known = json.loads(files['KNOWN.json'])
        known['cases'][known_id]['observed'] = {'id': known_id, 'value': {'known_drift': True}}
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')
        run('known-drift', False, 'KNOWN case drift ' + known_id)
        restore()
        del original_known['cases'][known_id]
        (fixture / 'KNOWN.json').write_text(json.dumps(original_known) + '\n')
        run('missing-known-exemption', False, 'unexpected mismatch ' + known_id)
        restore()
    elif known['capabilities']:
        known['capabilities']['sympy']['observed']['exception']['message'] += ' control drift'
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')
        run('known-drift', False, 'KNOWN capability drift')
        restore()
        known = json.loads(files['KNOWN.json']); known['capabilities'] = {}
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')
        run('missing-known-exemption', False, 'unregistered capability gap')
        restore()
    run('target-restored', True, 'cases=36')
finally:
    restore()
for name, data in files.items():
    assert (fixture / name).read_bytes() == data, name
(evidence / 'observer-controls.json').write_text(json.dumps({
    'controls': summary, 'fixture_bytes_restored': True, 'no_product_files_modified': True,
    'reference_replays_are_controls_not_target_agreement': True}, indent=2) + '\n')
print(json.dumps(summary, indent=2))
