"""Replay measured reference mutations through the normal built Node harness.

Original Sagebrush regression code for issue #4205:
https://github.com/sagemathinc/sagebrush/issues/4205
Originating review:
https://github.com/sagemathinc/sagebrush/pull/3864#issuecomment-7443391609
Only oracle.python_build is incidental; pinned releases and all observations
remain exact. Actual build metadata is retained in the saved reference capture.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import runpy
import sys

# Original lifetime repair for the same issue and automatic review:
# https://github.com/sagemathinc/sagebrush/pull/4411#issuecomment-7448126305
LIFETIME = runpy.run_path(str(Path(__file__).with_name('observer-lifecycle.py')))
fixture_run = LIFETIME['fixture_run']
run_owned = LIFETIME['run_owned']

PINS = {'system': 'pandas', 'version': '3.1.0', 'numpy': '2.5.1',
        'python': '3.14.10', 'implementation': 'CPython'}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def child_optimize_flags():
    # A child inherits PYTHONOPTIMIZE and takes the larger of its -O count and
    # that value, as this process did, so -O repeated this process's effective
    # level gives the child the same level: PYTHONOPTIMIZE=0 with -O, or -OO.
    return ['-O'] * sys.flags.optimize


def canonical(value):
    # JSON retains bool/int and other scalar distinctions hidden by Python ==.
    return json.dumps(value, sort_keys=True, allow_nan=False)


def validate_recording(record):
    require(type(record) is dict, 'reference object required')
    require(type(record.get('format')) is int and record['format'] == 1,
            'reference format mismatch')
    require(type(record.get('cases')) is list and len(record['cases']) == 97,
            'reference case count mismatch')
    oracle = record.get('oracle')
    require(type(oracle) is dict, 'reference release metadata required')
    for key, expected in PINS.items():
        require(type(oracle.get(key)) is str and oracle[key] == expected,
                'reference release pin mismatch: ' + key)
    require(type(oracle.get('python_build')) is str and bool(oracle['python_build']),
            'reference build metadata required')


def validate_equivalent_reference(actual, golden, observed_warnings=None):
    """Accept only an incidental build-string difference; never alter captures."""
    validate_recording(golden)
    validate_recording(actual)
    require(canonical(observed_warnings if observed_warnings is not None else []) ==
            canonical(golden.get('warnings', [])), 'reference warnings changed')
    def observation(record):
        return {**record, 'oracle': {key: value for key, value in record['oracle'].items()
                                    if key != 'python_build'}}
    require(canonical(observation(actual)) == canonical(observation(golden)),
            'reference observations or metadata changed (excluding only oracle.python_build)')


def validate_fixtures(raw):
    inputs, golden, known, provenance = [json.loads(raw[name]) for name in
                                        ['cases.json', 'golden.json', 'KNOWN.json', 'provenance.json']]
    for record in [inputs, golden, known, provenance]:
        require(type(record.get('format')) is int and record['format'] == 1,
                'fixture format mismatch')
    validate_recording(golden)
    require(len(inputs['cases']) == 97 and provenance['case_count'] == 97,
            'fixture case count mismatch')
    ids = [case['id'] for case in inputs['cases']]
    require(len(set(ids)) == 97 and [case['id'] for case in golden['cases']] == ids,
            'fixture row ids mismatch')
    require(len(set(case['expression'] for case in inputs['cases'])) == 97,
            'duplicate fixture expression')
    for name, field in [('cases.json', 'cases_sha256'), ('golden.json', 'golden_sha256'),
                        ]:
        require(hashlib.sha256(raw[name]).hexdigest() == provenance[field],
                'fixture hash mismatch: ' + name)
    integrity = json.loads(raw['recorder-integrity.json'])
    require(type(integrity.get('format')) is int and integrity['format'] == 1,
            'current recorder integrity format mismatch')
    require(hashlib.sha256(raw['record.py']).hexdigest() == integrity['current_recorder_sha256'],
            'fixture hash mismatch: record.py')
    require(hashlib.sha256(raw['record.generating.txt']).hexdigest() ==
            provenance['recorder_sha256'] == integrity['historical_recorder_sha256'],
            'historical generating recorder changed')
    require(hashlib.sha256(raw['provenance.json']).hexdigest() == integrity['historical_provenance_sha256'],
            'historical generating provenance changed')
    require(canonical(golden['oracle']) == canonical(provenance['oracle']),
            'historical generating metadata changed')
    expected = {case['id']: case for case in golden['cases']}
    for key, entry in known['cases'].items():
        require(key in ids and entry['observed']['id'] == key and bool(entry['reason']),
                'invalid KNOWN registration')
        require(canonical(entry['observed']) != canonical(expected[key]),
                'KNOWN already exact')
    return golden


SAFE_REFERENCE = """import sys,runpy,json,warnings
warnings.showwarning=lambda m,c,f,n,file=None,line=None:sys.stderr.write(json.dumps({'warning_category':{'module':c.__module__,'name':c.__name__},'message':str(m)})+'\\n')
warnings.formatwarning=lambda m,c,f,n,line=None:c.__name__+': '+str(m)+'\\n'
sys.excepthook=lambda cls,error,tb:sys.stderr.write(json.dumps({'fatal':cls.__name__,'message':str(error),'notes':getattr(error,'__notes__',[])})+'\\n')
"""
LIVE_RELEASE_CHECK = """
import platform,pandas as pd,numpy as np
_live={'system':'pandas','version':pd.__version__,'numpy':np.__version__,'python':platform.python_version(),'implementation':platform.python_implementation()}
if json.dumps(_live,sort_keys=True) != %r:
    raise ValueError('live reference release pin mismatch')
""" % json.dumps(PINS, sort_keys=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--python', required=True, help='absolute pinned reference interpreter')
    parser.add_argument('--node', default='node')
    parser.add_argument('--evidence', required=True, help='existing private evidence directory')
    args = parser.parse_args(argv)
    fixture = Path(__file__).resolve().parent
    repo = fixture.parents[2]
    evidence = Path(args.evidence).resolve()
    require(evidence.is_dir(), 'existing evidence directory required')
    with fixture_run(fixture, evidence):
        execute(args, fixture, evidence)


def execute(args, fixture, evidence):
    repo = fixture.parents[2]
    all_files = {name: (fixture/name).read_bytes() for name in
                 LIFETIME['FIXTURES']}
    golden = validate_fixtures(all_files)
    files = dict(all_files)
    summary = []

    def restore():
        LIFETIME['restore_owned']()

    def inject(rows, no_known=False):
        source = files['record.py'].decode()
        anchor = 'print(json.dumps(result, sort_keys=True, allow_nan=False))'
        require(source.count(anchor) == 1, 'recorder replay anchor not unique')
        statement = 'result = json.loads(' + repr(json.dumps(rows)) + ')\n'
        LIFETIME['write_fixture']('record.py', source.replace(anchor, statement+anchor).encode())
        integrity = json.loads(files['recorder-integrity.json'])
        # Only current replay integrity changes; generating provenance never does.
        integrity['current_recorder_sha256'] = hashlib.sha256((fixture/'record.py').read_bytes()).hexdigest()
        LIFETIME['write_fixture']('recorder-integrity.json', (json.dumps(integrity)+'\n').encode())
        if no_known:
            known = json.loads(files['KNOWN.json'])
            known['cases'] = {}
            LIFETIME['write_fixture']('KNOWN.json', (json.dumps(known)+'\n').encode())

    def run(name, expected_pass, marker):
        command = [args.node, '--test', '--test-reporter=tap', '--test-timeout=110000',
                   'dist/test/conformance-pandas-002.test.js']
        try:
            process = run_owned(command, cwd=repo, timeout=120)
        except subprocess.TimeoutExpired as error:
            (evidence/(name+'.log')).write_text((error.output or '')+(error.stderr or ''))
            raise
        output = process.stdout + process.stderr
        (evidence/(name+'.log')).write_text(output)
        require((process.returncode == 0) == expected_pass,
                'unexpected harness exit: '+name+': '+str(process.returncode))
        require(marker in output, 'missing harness diagnostic: '+name+': '+marker)
        summary.append({'name':name, 'exit':process.returncode, 'expected_pass':expected_pass,
                        'marker_verified':marker})

    def reference(name, setup):
        wrapper = SAFE_REFERENCE + setup + LIVE_RELEASE_CHECK + "\nsys.argv=[sys.argv[1],sys.argv[2],'--oracle']\nrunpy.run_path(sys.argv[0],run_name='__main__')\n"
        flags = child_optimize_flags()
        process = run_owned([args.python, *flags, '-c', wrapper, str(fixture/'record.py'),
                             str(fixture/'cases.json')], cwd=repo, timeout=40)
        (evidence/(name+'.json')).write_text(process.stdout)
        (evidence/(name+'.stderr')).write_text(process.stderr)
        require(process.returncode == 0, 'reference process failed: '+name)
        # The immutable recording contains no emitted-warning contract. Preserve
        # source-free diagnostics and reject any new warning instead of dropping it.
        diagnostics = [json.loads(line) for line in process.stderr.splitlines() if line.strip()]
        require(not diagnostics, 'reference warnings changed: '+name)
        measured = json.loads(process.stdout)
        validate_recording(measured)
        return measured

    try:
        run('target-baseline', True, 'cases=97 exact=94 KNOWN=3 newly-exact=0')
        original = reference('reference-baseline', '')
        validate_equivalent_reference(original, golden)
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
            require(canonical(mutated) != canonical(original), 'ineffective mutation: '+name)
            inject(mutated, no_known=True)
            run(name, False, 'unexpected mismatch '+first_id)
            restore()
        run('target-restored', True, 'cases=97 exact=94 KNOWN=3 newly-exact=0')
    finally:
        restore()
    for name, data in all_files.items():
        require((fixture/name).read_bytes() == data, 'fixture restoration failed: '+name)
    validate_fixtures(all_files)
    (evidence/'observer-controls.json').write_text(json.dumps({
        'controls':summary, 'fixture_bytes_restored':True, 'no_product_files_modified':True,
        'reference_replays_are_controls_not_target_agreement':True,
        'python_optimization':sys.flags.optimize,
        'actual_reference_build':original['oracle']['python_build'],
        'historical_reference_build':golden['oracle']['python_build'],
        'only_incidental_build_difference_accepted':True}, indent=2)+'\n')
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        sys.stderr.write(json.dumps({'fatal':type(error).__name__, 'message':str(error),'notes':getattr(error,'__notes__',[])})+'\n')
        sys.exit(1)
