"""Replay measured reference mutations through the normal built Node harness.

Full mode requires the pinned real-reference interpreter, a normal build and Node.
Reference-only mode requires the pinned interpreter and immutable fixtures; it never
writes them, so read-only fixtures are enough.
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
parser.add_argument('--reference-only', action='store_true',
                    help='run the real-reference contract preflight only; no target build or Node harness')
parser.add_argument('--evidence', required=True, help='existing private evidence directory')
def require(condition, message):
    # Operational checks must run under -O and PYTHONOPTIMIZE=1/2 as well.
    if not condition:
        raise ValueError(message)


args = parser.parse_args()
fixture = Path(__file__).resolve().parent
repo = fixture.parents[2]
evidence = Path(args.evidence).resolve()
require(evidence.is_dir(), 'evidence directory must already exist')
files = {n: (fixture / n).read_bytes() for n in ['record.py', 'KNOWN.json', 'provenance.json']}
summary = []


def restore():
    for name, data in files.items():
        (fixture / name).write_bytes(data)


def inject(rows, no_known=False):
    source = files['record.py'].decode()
    anchor = 'print(json.dumps(result, sort_keys=True, allow_nan=False))'
    require(source.count(anchor) == 1, 'recorder injection anchor must occur exactly once')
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
    require((process.returncode == 0) == expected_pass, 'unexpected control exit: ' + name + ': ' + str(process.returncode))
    require(marker in output, 'missing control diagnostic: ' + name + ': ' + marker)
    summary.append({'name': name, 'exit': process.returncode, 'expected_pass': expected_pass,
                    'marker_verified': marker})
    return output


def newly_exact(output):
    # The ids the harness reports as exact although KNOWN still exempts them.
    prefix = 'sympy-002 newly exact (review obsolete KNOWN): '
    lines = [line.split(prefix, 1)[1] for line in output.splitlines() if prefix in line]
    require(len(lines) <= 1, 'more than one newly-exact report')
    return set(lines[0].strip().split(', ')) if lines else set()


def reference(name, setup):
    wrapper = "import sys,runpy\n" + setup + "\nsys.argv = [sys.argv[1], sys.argv[2], '--oracle']\nrunpy.run_path(sys.argv[0], run_name='__main__')\n"
    process = subprocess.run([args.python, '-c', wrapper, str(fixture / 'record.py'),
                              str(fixture / 'cases.json')], text=True, capture_output=True, check=True)
    (evidence / (name + '.json')).write_text(process.stdout)
    (evidence / (name + '.stderr')).write_text(process.stderr)
    return json.loads(process.stdout)


RELEASE_PINS = {'system': 'sympy', 'version': '1.14.0', 'mpmath': '1.3.0',
                'python': '3.14.10', 'implementation': 'CPython'}


def exact_json(value):
    # JSON distinguishes bool/int and int/float even where Python equality does not.
    return json.dumps(value, sort_keys=True, allow_nan=False)


def validate_reference(observed, golden):
    for label, record in [('observed', observed), ('golden', golden)]:
        pins = {name: record.get('oracle', {}).get(name) for name in RELEASE_PINS}
        require(exact_json(pins) == exact_json(RELEASE_PINS), label + ' reference release pin mismatch')
    answers = lambda record: {key: value for key, value in record.items() if key != 'oracle'}
    require(exact_json(answers(observed)) == exact_json(answers(golden)), 'reference answer/capability mismatch')
    # Incidental oracle metadata is retained in reference()'s raw JSON, not rewritten.


def verify_fixture_hashes(altered=None):
    # altered maps a fixture name to substitute bytes, so integrity controls never write fixtures.
    provenance = json.loads(files['provenance.json'])
    for name, field in [('cases.json', 'cases_sha256'), ('record.py', 'recorder_sha256'),
                        ('golden.json', 'golden_sha256')]:
        data = (altered or {}).get(name)
        if data is None:
            data = (fixture / name).read_bytes()
        require(hashlib.sha256(data).hexdigest() == provenance[field], 'fixture hash mismatch: ' + name)


def reference_contract_controls(observed, golden):
    controls = []
    different_build = json.loads(exact_json(observed))
    different_build['oracle']['python_build'] += ' (different-build-only control)'
    require(different_build['oracle']['python_build'] != observed['oracle']['python_build'], 'build-only control did not mutate metadata')
    validate_reference(different_build, golden)
    (evidence / 'different-build-only.json').write_text(exact_json(different_build) + '\n')
    controls.append({'name': 'different-build-only', 'accepted': True})

    def reject(name, changed):
        try:
            validate_reference(changed, golden)
        except ValueError:
            controls.append({'name': name, 'accepted': False})
            return
        raise ValueError('reference contract accepted negative control: ' + name)

    for field in RELEASE_PINS:
        changed = json.loads(exact_json(observed))
        changed['oracle'][field] += '-wrong-release-control'
        reject('wrong-release-' + field, changed)
    changed = json.loads(exact_json(observed))
    changed['format'] = 999
    reject('wrong-format', changed)
    changed = json.loads(exact_json(observed))
    changed['cases'][0]['value'] = {'wrong_case': True}
    reject('wrong-case', changed)
    changed = json.loads(exact_json(observed))
    changed['cases'][0]['value']['type']['name'] = 'Expr'
    reject('wrong-scalar-boxing', changed)
    changed = json.loads(exact_json(observed))
    changed['capability']['available'] = False
    reject('wrong-capability', changed)
    changed = json.loads(exact_json(observed))
    changed['cases'].pop()
    reject('missing-case', changed)
    changed = json.loads(exact_json(observed))

    def unbox_bool(value):
        if isinstance(value, dict):
            if type(value.get('value')) is bool:
                value['value'] = int(value['value'])
                return True
            return any(unbox_bool(item) for item in value.values())
        return isinstance(value, list) and any(unbox_bool(item) for item in value)

    bool_mutated = unbox_bool(changed['cases'])
    require(bool_mutated, 'bool-unboxing control did not mutate an original boolean')
    reject('bool-is-not-int', changed)
    (evidence / 'reference-contract-controls.json').write_text(json.dumps({
        'mode': 'reference-only' if args.reference_only else 'full-run',
        'checks_only_reference_contract': True, 'controls': controls,
        'release_pins': RELEASE_PINS, 'observed_oracle': observed['oracle'],
        'golden_oracle': golden['oracle'], 'immutable_fixture_hashes_verified': True,
        'incidental_metadata_policy': 'retain actual raw metadata; exclude it only from release/answer equality'
    }, indent=2) + '\n')
    return controls


def fixture_hash_controls():
    controls = []
    for name in ['cases.json', 'record.py', 'golden.json']:
        # The altered bytes stay in memory: read-only fixtures must pass this preflight.
        try:
            verify_fixture_hashes({name: (fixture / name).read_bytes() + b'\n'})
        except ValueError as error:
            require(str(error) == 'fixture hash mismatch: ' + name,
                    'wrong fixture-integrity rejection: ' + name)
            controls.append({'name': 'changed-' + name, 'rejected': True})
        else:
            raise ValueError('fixture integrity accepted altered bytes: ' + name)
    verify_fixture_hashes()
    (evidence / 'fixture-hash-controls.json').write_text(json.dumps(controls, indent=2) + '\n')


verify_fixture_hashes()
fixture_hash_controls()
if args.reference_only:
    observed = reference('reference-baseline', '')
    golden = json.loads((fixture / 'golden.json').read_text())
    validate_reference(observed, golden)
    controls = reference_contract_controls(observed, golden)
    print(json.dumps({'reference_contract_controls': controls, 'target_harness_executed': False}, indent=2))
    sys.exit(0)


try:
    baseline = run('target-baseline', True, 'cases=36')
    known = json.loads(files['KNOWN.json'])
    # The KNOWN controls need a row the target still gets wrong: a newly exact row is
    # assessed as exact before KNOWN is consulted, so altering its exemption changes nothing.
    pinned_cases = [i for i in known['cases'] if i not in newly_exact(baseline)] if 'capability-gaps=0' in baseline else []
    original = reference('reference-baseline', '')
    golden = json.loads((fixture / 'golden.json').read_text())
    validate_reference(original, golden)
    reference_contract_controls(original, golden)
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
    run('newly-exact-known', True, 'newly-exact=%d capability-gaps=0'
        % (len(original['cases']) if known['capabilities'] else len(known['cases'])))
    restore()
    mapping_setup = "import builtins\n_original_eval = builtins.eval\ndef changed(expression, scope):\n    value = _original_eval(expression, scope)\n    return dict(reversed(list(value.items()))) if isinstance(value, dict) else value\n_original_run_path = runpy.run_path\ndef patched_path(*a, **kw):\n    kw['init_globals'] = {'eval': changed}\n    return _original_run_path(*a, **kw)\nrunpy.run_path = patched_path"
    mapping_permuted = reference('mapping-bindings-permutation', mapping_setup)
    validate_reference(mapping_permuted, original)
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
        require(exact_json(measured) != exact_json(original), 'contract mutation made no change: ' + name)
        inject(measured, no_known=True)
        run(name, False, 'unexpected mismatch ' + first_id)
        restore()
    first_solve = next(c['id'] for c in json.loads((fixture / 'cases.json').read_text())['cases'] if c['ordering'] == 'solutions')
    for name, setup, accepted in mutations:
        mutated = reference(name, setup)
        require((exact_json(mutated) == exact_json(original)) == accepted, 'mutation acceptance contract changed: ' + name)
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
    if pinned_cases:
        known_id = pinned_cases[0]
        original_known = json.loads(files['KNOWN.json'])
        known['cases'][known_id]['observed'] = {'id': known_id, 'value': {'known_drift': True}}
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')
        run('known-drift', False, 'KNOWN case drift ' + known_id)
        restore()
        del original_known['cases'][known_id]
        (fixture / 'KNOWN.json').write_text(json.dumps(original_known) + '\n')
        run('missing-known-exemption', False, 'unexpected mismatch ' + known_id)
        restore()
    elif known['capabilities'] and 'capability-gaps=1' in baseline:
        known['capabilities']['sympy']['observed']['exception']['message'] += ' control drift'
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')
        run('known-drift', False, 'KNOWN capability drift')
        restore()
        known = json.loads(files['KNOWN.json']); known['capabilities'] = {}
        (fixture / 'KNOWN.json').write_text(json.dumps(known) + '\n')
        run('missing-known-exemption', False, 'unregistered capability gap')
        restore()
    elif known['cases'] or known['capabilities']:
        raise ValueError('KNOWN controls refused: no KNOWN case or capability still differs from the reference '
                         'in target-baseline (newly exact: ' + ', '.join(sorted(newly_exact(baseline))) +
                         '); remove the obsolete KNOWN entries')
    run('target-restored', True, 'cases=36')
finally:
    restore()
for name, data in files.items():
    require((fixture / name).read_bytes() == data, 'fixture bytes not restored: ' + name)
(evidence / 'observer-controls.json').write_text(json.dumps({
    'controls': summary, 'fixture_bytes_restored': True, 'no_product_files_modified': True,
    'reference_replays_are_controls_not_target_agreement': True}, indent=2) + '\n')
print(json.dumps(summary, indent=2))
