"""Actual full-driver timeout regressions for issue #4205 / PR #4411.

Issue: https://github.com/sagemathinc/sagebrush/issues/4205
Original regression code for:
https://github.com/sagemathinc/sagebrush/pull/4411#issuecomment-7448126305
Run only in an isolated writable checkout with a real compiled target and the
pinned reference. Replay positives are controls, never target agreement.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import sys


def require(ok, message):
    if not ok:
        raise ValueError(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--python', required=True)
    parser.add_argument('--node', required=True)
    parser.add_argument('--evidence', required=True)
    # Leave setup margin before shortening the production aggregate bounds.
    # Readiness is still mandatory; expiring before replay is a failing control.
    parser.add_argument('--deadline', type=float, default=20)
    parser.add_argument('--only-mode', choices=['normal','minus-O','env1','env2'])
    parser.add_argument('--sensitivity', action='store_true', help='also test restoration/process/closure reverts')
    args = parser.parse_args()
    require(0 < args.deadline < 500, 'shortened positive finite deadline required')
    fixture = Path(__file__).resolve().parent
    repo = fixture.parents[2]
    evidence = Path(args.evidence).resolve()
    require(evidence.is_dir(), 'existing private evidence directory required')
    module = runpy.run_path(str(fixture/'observer-controls.py'))
    life = module['LIFETIME']
    raw = {name:(fixture/name).read_bytes() for name in life['FIXTURES']}
    source = {name:(fixture/name).read_bytes() for name in ['observer-lifecycle.py','record.py','recorder-integrity.json']}
    results = []
    digest = lambda value: hashlib.sha256(value).hexdigest()
    with life['fixture_run'](fixture, evidence):
        journal = os.environ[life['REGISTRY']]
        def cleanup():
            rows = [row for row in life['descendants'](journal, os.getpid()) if row['pid'] != os.getpid()]
            life['stop_groups'](rows)
            life['reap_groups'](rows)
            for name, data in raw.items():
                (fixture/name).write_bytes(data)
            for name, data in source.items():
                (fixture/name).write_bytes(data)

        def force(mode, timer, stubborn=False, expected_failure=None):
            name = mode+'-'+timer+('-stubborn' if stubborn else '')+('-'+expected_failure if expected_failure else '')
            dest = evidence/name
            dest.mkdir()
            driver = dest/'driver'
            driver.mkdir()
            ready = dest/'node-ready.json'
            preload = dest/'delay.cjs'
            preload.write_text("require('node:fs').writeFileSync(process.env.PANDAS002_DELAY_READY, JSON.stringify({pid:process.pid,ppid:process.ppid}));Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,120000);\n")
            delayed = dest/'delayed-node'
            delayed.write_text('#!'+args.python+'\n'+f'''import os,sys,subprocess,json
from pathlib import Path
fixture=Path({str(fixture)!r})
if 'result = json.loads(' in (fixture/'record.py').read_text() and not json.loads((fixture/'KNOWN.json').read_text())['cases']:
    process=subprocess.Popen([{args.node!r},'--require',{str(preload)!r},*sys.argv[1:]])
    Path({str(dest/'replay-installed.json')!r}).write_text(json.dumps({{'pid':os.getpid(),'group':os.getpgrp(),'node':process.pid,'record_sha256':__import__('hashlib').sha256((fixture/'record.py').read_bytes()).hexdigest()}}))
    sys.exit(process.wait())
os.execv({args.node!r},[{args.node!r},*sys.argv[1:]])
''')
            delayed.chmod(0o700)
            child_python = args.python
            if stubborn:
                shim = dest/'stubborn-python'
                # A busy termination handler forces the aggregate owner to
                # escalate; this worker cannot run its fixture finally block.
                boot = "import signal,time,runpy,sys\n_original=signal.signal\ndef install(number,handler):\n    return _original(number,(lambda *a: time.sleep(120)) if number==signal.SIGTERM else handler)\nsignal.signal=install\nsys.argv=sys.argv[1:]\nrunpy.run_path(sys.argv[0],run_name='__main__')\n"
                shim.write_text('#!'+args.python+'\n'+f'''import os,sys
items=sys.argv[1:]
flags=[]
while items and items[0].startswith('-'):
    flags.append(items.pop(0))
if items and items[0].endswith('observer-controls.py'):
    os.execv({args.python!r},[{args.python!r},*flags,'-c',{boot!r},*items])
os.execv({args.python!r},[{args.python!r},*sys.argv[1:]])
''')
                shim.chmod(0o700)
                child_python = str(shim)
            command = [args.python, str(fixture/'observer-contract-controls.py'), '--full',
                       '--only-mode', mode, '--python', child_python, '--node', str(delayed),
                       '--evidence', str(driver), '--full-timeout', str(args.deadline if timer=='full' else 500),
                       '--mode-timeout', str(args.deadline if timer=='mode' else 600)]
            env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1', PANDAS002_DELAY_READY=str(ready))
            before = {name:digest((fixture/name).read_bytes()) for name in raw}
            try:
                process = life['run_owned'](command, cwd=repo, env=env, timeout=args.deadline+25)
                (dest/'stdout').write_text(process.stdout)
                (dest/'stderr').write_text(process.stderr)
                require(ready.is_file() and (dest/'replay-installed.json').is_file(), 'timeout did not reach actual installed replay')
                rows = [row for row in life['descendants'](journal, os.getpid()) if row['pid'] != os.getpid()]
                require(not any(life['group_alive'](row) for row in rows), 'owned replay descendant survived')
                after = {name:digest((fixture/name).read_bytes()) for name in raw}
                changed = [name for name in raw if (fixture/name).read_bytes()!=raw[name]]
                require(not changed, 'fixture bytes changed: '+','.join(changed))
                logs = process.stdout+process.stderr+''.join(path.read_text() for path in driver.rglob('run.log'))
                require(process.returncode != 0 and 'TimeoutExpired' in logs, 'intended timeout diagnostic/status missing')
                context = json.loads((driver/mode/'full/lifecycle-context.json').read_text())
                expected = {'normal':0,'minus-O':1,'env1':1,'env2':2}[mode]
                require(context['python_optimization']==expected, 'actual helper optimization mismatch')
                baseline = life['run_owned']([args.node,'--test','--test-reporter=tap','--test-timeout=110000',
                                            'dist/test/conformance-pandas-002.test.js'], cwd=repo, env=env, timeout=120)
                (dest/'target-restored.log').write_text(baseline.stdout+baseline.stderr)
                require(baseline.returncode==0 and 'cases=97 exact=94 KNOWN=3 newly-exact=0' in baseline.stdout,
                        'subsequent target is not the ordinary 94/3 baseline')
                require(expected_failure is None, 'ineffective sensitivity revert: '+str(expected_failure))
                results.append({'name':name,'timeout_exit':process.returncode,'actual_node_replay':True,
                                'before':before,'after':after,'original_bytes_equal':True,
                                'owned_groups_absent':True,'ordinary_target_exact':94,'ordinary_target_KNOWN':3,
                                'actual_helper_optimization':context['python_optimization']})
            except ValueError as error:
                if expected_failure is None:
                    raise
                marker = {'restoration':'fixture bytes changed:', 'processes':'owned replay descendant survived'}[expected_failure]
                require(marker in str(error), 'wrong sensitivity rejection: '+str(error))
                results.append({'name':name,'revert_rejected':True,'diagnostic':str(error)})
            finally:
                cleanup()
            print(json.dumps(results[-1]), flush=True)

        try:
            for mode in ['normal','minus-O','env1','env2']:
                if args.only_mode and mode != args.only_mode:
                    continue
                for timer in ['full','mode']:
                    force(mode,timer)
            force(args.only_mode or 'normal','full',stubborn=True)
            if args.sensitivity:
                path=fixture/'observer-lifecycle.py'
                original=source['observer-lifecycle.py'].decode()
                anchor="                for name, data in original.items():\n                    (fixture/name).write_bytes(data)"
                require(original.count(anchor)==1, 'restoration sensitivity anchor not unique')
                path.write_text(original.replace(anchor,'                pass  # sensitivity: omit parent fixture restoration'))
                force('normal','full',stubborn=True,expected_failure='restoration')
                anchor='def stop_groups(rows):\n'
                require(original.count(anchor)==1, 'process sensitivity anchor not unique')
                path.write_text(original.replace(anchor,anchor+'    return  # sensitivity: omit owned-subtree termination\n'))
                force('normal','full',expected_failure='processes')
                # Reintroduce only the unclosed-input expression, keeping the
                # current metadata/observer contract and before-import warnings.
                text=source['record.py'].decode()
                anchor='with open(sys.argv[1]) as stream:\n    inputs = json.load(stream)'
                require(text.count(anchor)==1, 'input closure sensitivity anchor not unique')
                (fixture/'record.py').write_text(text.replace(anchor,'inputs = json.load(open(sys.argv[1]))'))
                integrity=json.loads(source['recorder-integrity.json'])
                integrity['current_recorder_sha256']=digest((fixture/'record.py').read_bytes())
                (fixture/'recorder-integrity.json').write_text(json.dumps(integrity)+'\n')
                dest=evidence/'unclosed-input-revert'
                dest.mkdir()
                env=dict(os.environ,PYTHONDONTWRITEBYTECODE='1',PYTHONDEVMODE='1')
                result=life['run_owned']([args.python,str(fixture/'observer-contract-controls.py'),'--mode-check',
                                         '--python',args.python,'--node',args.node,'--evidence',str(dest)],
                                        cwd=repo,env=env,timeout=60)
                (dest/'run.log').write_text(result.stdout+result.stderr)
                require(result.returncode!=0 and 'ResourceWarning' in (dest/'real-reference.stderr').read_text(),
                        'unclosed-input revert not rejected for ResourceWarning')
                results.append({'name':'unclosed-input-revert','revert_rejected':True,'exit':result.returncode,
                                'diagnostic':'ResourceWarning'})
                cleanup()
        finally:
            cleanup()
        (evidence/'timeout-results.json').write_text(json.dumps({'controls':results,'fixtures_restored':True,
                                                              'reference_replays_are_controls':True},indent=2)+'\n')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        sys.stderr.write(json.dumps({'fatal':type(error).__name__,'message':str(error)})+'\n')
        sys.exit(1)
