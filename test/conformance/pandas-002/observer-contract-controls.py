"""Focused original Sagebrush regression controls for equivalent CPython builds.

Issue: https://github.com/sagemathinc/sagebrush/issues/4205
Review: https://github.com/sagemathinc/sagebrush/pull/3864#issuecomment-7443391609
Real captures are never rewritten. In-memory mutations are labelled controls.
Use --full to include the actual Node harness and public-API mutation runner.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import runpy
import signal
import subprocess
import sys


def require(ok, message):
    if not ok:
        raise ValueError(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--python', required=True)
    parser.add_argument('--node', default='node')
    parser.add_argument('--evidence', required=True)
    parser.add_argument('--mode-check', action='store_true')
    parser.add_argument('--full', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    evidence = Path(args.evidence).resolve()
    require(evidence.is_dir(), 'existing private evidence directory required')
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
    if not args.mode_check:
        modes = []
        for name, flags, optimize in [('normal', [], None), ('minus-O', ['-O'], None),
                                      ('env1', [], '1'), ('env2', [], '2')]:
            dest = evidence/name
            dest.mkdir()
            child_env = env.copy()
            child_env.pop('PYTHONOPTIMIZE', None)
            if optimize:
                child_env['PYTHONOPTIMIZE'] = optimize
            command = [args.python, *flags, str(Path(__file__).resolve()), '--mode-check',
                       '--python', args.python, '--node', args.node, '--evidence', str(dest)]
            if args.full:
                command.append('--full')
            with (dest/'run.log').open('w') as log:
                process = subprocess.Popen(command, cwd=root.parents[2], env=child_env,
                                           stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
                try:
                    code = process.wait(timeout=600)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                    raise RuntimeError('contract mode timeout: '+name)
            require(code == 0, 'contract mode failed: '+name)
            modes.append({'mode':name, 'exit':code, 'flags':flags, 'PYTHONOPTIMIZE':optimize,
                          **json.loads((dest/'contract-results.json').read_text())})
        (evidence/'four-mode-results.json').write_text(json.dumps(modes, indent=2)+'\n')
        print(json.dumps({'modes':len(modes), 'all_passed':True}))
        return

    module = runpy.run_path(str(root/'observer-controls.py'))
    canonical = module['canonical']
    compare = module['validate_equivalent_reference']
    validate_fixtures = module['validate_fixtures']
    names = ['record.py', 'cases.json', 'golden.json', 'KNOWN.json', 'provenance.json']
    raw = {name:(root/name).read_bytes() for name in names}
    golden = validate_fixtures(raw)
    flags = ['-O'] if sys.flags.optimize and not os.environ.get('PYTHONOPTIMIZE') else []
    wrapper = module['SAFE_REFERENCE'] + module['LIVE_RELEASE_CHECK'] + "\nsys.argv=[sys.argv[1],sys.argv[2],'--oracle']\nrunpy.run_path(sys.argv[0],run_name='__main__')\n"
    actual_process = subprocess.run([args.python, *flags, '-c', wrapper, str(root/'record.py'),
                                     str(root/'cases.json')], env=env, text=True,
                                    capture_output=True, timeout=40)
    (evidence/'real-reference.json').write_text(actual_process.stdout)
    (evidence/'real-reference.stderr').write_text(actual_process.stderr)
    require(actual_process.returncode == 0 and not actual_process.stderr, 'real reference failed or emitted warnings')
    actual = json.loads(actual_process.stdout)
    results = []
    def check(name, function, accepted, marker=None, kind='in-memory control'):
        try:
            function()
        except ValueError as error:
            require(not accepted, 'valid input rejected: '+name+': '+str(error))
            require(marker is None or marker in str(error), 'wrong rejection: '+name+': '+str(error))
            results.append({'name':name, 'accepted':False, 'diagnostic':str(error), 'kind':kind})
        else:
            require(accepted, 'invalid input accepted: '+name)
            results.append({'name':name, 'accepted':True, 'kind':kind})
    check('actual-reference-build', lambda:compare(actual, golden), True, kind='actual pinned public reference')
    same_build = copy.deepcopy(actual)
    same_build['oracle']['python_build'] = golden['oracle']['python_build']
    check('historical-build-string-only', lambda:compare(same_build, golden), True)
    changed_build = copy.deepcopy(actual)
    changed_build['oracle']['python_build'] = '3.14.10 (synthetic build-metadata-only control)'
    check('different-build-string-only', lambda:compare(changed_build, golden), True)
    check('mapping-key-order', lambda:compare(dict(reversed(list(actual.items()))), golden), True)
    for key, value in [('implementation','PyPy'), ('python','3.14.9'), ('version','3.1.1'), ('numpy','2.5.2'), ('system','other')]:
        mutated = copy.deepcopy(actual)
        mutated['oracle'][key] = value
        check('wrong-release-'+key, lambda x=mutated:compare(x,golden), False, 'release pin mismatch')
    changes = [
        ('missing-build', lambda x:x['oracle'].pop('python_build'), 'build metadata required'),
        ('build-type', lambda x:x['oracle'].__setitem__('python_build',42), 'build metadata required'),
        ('machine-metadata', lambda x:x['oracle'].__setitem__('machine','changed'), 'observations or metadata changed'),
        ('missing-row', lambda x:x['cases'].pop(), 'case count mismatch'),
        ('row-order', lambda x:x['cases'].__setitem__(slice(0,2),list(reversed(x['cases'][:2]))), 'observations or metadata changed'),
        ('row-id', lambda x:x['cases'][0].__setitem__('id','changed'), 'observations or metadata changed'),
        ('value', lambda x:x['cases'][0].__setitem__('value',{'changed':True}), 'observations or metadata changed'),
        ('axis-dtype', lambda x:next(row['value']['frame'] for row in x['cases'] if type(row.get('value')) is dict and 'frame' in row['value']).__setitem__('columns_dtype','changed-dtype'), 'observations or metadata changed'),
        ('shape', lambda x:next(row['value']['frame']['data'] for row in x['cases'] if type(row.get('value')) is dict and 'frame' in row['value'] and row['value']['frame']['data']).pop(), 'observations or metadata changed'),
        ('unexpected-capability', lambda x:x.__setitem__('capability',{'available':False}), 'observations or metadata changed'),
        ('format-bool', lambda x:x.__setitem__('format',True), 'format mismatch'),
        ('warning-field', lambda x:x.__setitem__('warnings',[{'message':'changed'}]), 'observations or metadata changed'),
    ]
    for name, edit, marker in changes:
        mutated = copy.deepcopy(actual)
        edit(mutated)
        check(name, lambda x=mutated:compare(x,golden), False, marker)
    def change_first_scalar(x, field, value):
        if type(x) is dict:
            if field in x and canonical(x[field]) != canonical(value):
                x[field] = value
                return True
            return any(change_first_scalar(v,field,value) for v in x.values())
        if type(x) is list:
            return any(change_first_scalar(v,field,value) for v in x)
        return False
    for field, value in [('scalar_type','builtins.int'), ('scalar_dtype',None), ('integer',True)]:
        mutated = copy.deepcopy(actual)
        require(change_first_scalar(mutated['cases'],field,value), 'scalar control field absent')
        require(canonical(mutated) != canonical(actual), 'scalar control ineffective')
        check('scalar-'+field, lambda x=mutated:compare(x,golden), False, 'observations or metadata changed')
    check('emitted-warning', lambda:compare(actual,golden,[{'category':'UserWarning','message':'changed'}]), False, 'warnings changed')
    for name in ['cases.json','record.py','golden.json']:
        mutated = dict(raw)
        mutated[name] += b'\n'
        check('hash-'+name, lambda x=mutated:validate_fixtures(x), False, 'fixture hash mismatch')
    for name, edit, marker in [
        ('known-row-id',lambda x:next(iter(x['cases'].values()))['observed'].__setitem__('id','changed'),'invalid KNOWN'),
        ('known-empty-reason',lambda x:next(iter(x['cases'].values())).__setitem__('reason',''),'invalid KNOWN')]:
        mutated = dict(raw)
        known = json.loads(raw['KNOWN.json'])
        edit(known)
        mutated['KNOWN.json'] = json.dumps(known).encode()
        check(name,lambda x=mutated:validate_fixtures(x),False,marker)
    wrong_live = module['SAFE_REFERENCE'] + "import pandas as pd\npd.__version__='wrong-release'\n" + module['LIVE_RELEASE_CHECK'] + "raise RuntimeError('must not reach observations')\n"
    bad = subprocess.run([args.python, *flags, '-c', wrong_live],env=env,text=True,capture_output=True,timeout=40)
    (evidence/'wrong-live-release.stderr').write_text(bad.stderr)
    require(bad.returncode == 1 and 'live reference release pin mismatch' in bad.stderr and
            'must not reach observations' not in bad.stderr, 'live release guard failed')
    results.append({'name':'wrong-live-release-before-observations','accepted':False,'exit':bad.returncode,
                    'diagnostic':'live reference release pin mismatch','kind':'real process with deliberately altered release metadata'})
    if args.full:
        dest = evidence/'full'
        dest.mkdir()
        command = [args.python, *flags, str(root/'observer-controls.py'), '--python', args.python,
                   '--node', args.node, '--evidence', str(dest)]
        process = subprocess.run(command,env=env,cwd=root.parents[2],text=True,capture_output=True,timeout=500)
        (dest/'run.log').write_text(process.stdout+process.stderr)
        require(process.returncode == 0, 'actual full observer runner failed')
    require(all((root/name).read_bytes() == data for name,data in raw.items()), 'original fixture bytes changed')
    summary = {'controls':results, 'python_optimization':sys.flags.optimize,
               'actual_build':actual['oracle']['python_build'], 'historical_build':golden['oracle']['python_build'],
               'actual_alternative_build':actual['oracle']['python_build'] != golden['oracle']['python_build'],
               'all97_actual_case_rows_identical':canonical(actual['cases']) == canonical(golden['cases']),
               'fixtures_preserved':True, 'full_normal_runner_executed':args.full}
    (evidence/'contract-results.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps({'controls':len(results),'accepted':sum(x['accepted'] for x in results),'all_passed':True}))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        sys.stderr.write(json.dumps({'fatal':type(error).__name__,'message':str(error)})+'\n')
        sys.exit(1)
