"""Actual helper concurrency regressions for issue #4205 / PR #4411.

Original Sagebrush regression code for the two final-review findings:
https://github.com/sagemathinc/sagebrush/pull/4411#issuecomment-7449841515
Run in an isolated writable runtime. Actual pandas replays are controls only.
"""
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import time


def require(ok, message):
    if not ok:
        raise ValueError(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--python', required=True)
    parser.add_argument('--node', required=True)
    parser.add_argument('--evidence', required=True)
    parser.add_argument('--only-mode', choices=['normal','minus-O','env1','env2'])
    parser.add_argument('--only-check', choices=['overlap','saved-edit'])
    parser.add_argument('--only-edit', choices=['cases.json','record.py'])
    args = parser.parse_args()
    fixture = Path(__file__).resolve().parent
    repo = fixture.parents[2]
    evidence = Path(args.evidence).resolve()
    require(evidence.is_dir(), 'existing evidence directory required')
    life = runpy.run_path(str(fixture/'observer-lifecycle.py'))
    raw = {name:(fixture/name).read_bytes() for name in life['FIXTURES']}
    require(ctypes.CDLL(None, use_errno=True).prctl(36,1,0,0,0)==0, 'cannot subreap owned controls')
    workers, results = [], []
    digest = lambda data: hashlib.sha256(data).hexdigest()

    def launch(command, dest, env):
        dest.mkdir(exist_ok=True)
        out, err = (dest/'stdout').open('w'), (dest/'stderr').open('w')
        process = subprocess.Popen(command, cwd=repo, env=env, stdout=out, stderr=err,
                                   start_new_session=True, close_fds=True)
        row = life['identity'](process.pid)
        require(row is not None, 'control worker did not start')
        worker = (process, row, out, err, dest)
        workers.append(worker)
        return worker

    def finish(worker, timeout=90):
        process, row, out, err, dest = worker
        try:
            process.wait(timeout=timeout)
        finally:
            out.close()
            err.close()
        return process.returncode, (dest/'stdout').read_text()+(dest/'stderr').read_text()

    def rows():
        selected = {worker[1]['pid']:worker[1] for worker in workers}
        for path in evidence.rglob('.observer-processes-*.jsonl'):
            if path.name.endswith('.writes.jsonl'):
                continue
            for row in life['records'](path)[1:]:
                selected[row['pid']] = row
        return list(selected.values())

    def absent():
        selected = rows()
        life['reap_groups'](selected)
        require(not any(life['group_alive'](row) for row in selected), 'owned control descendant survived')

    def cleanup():
        selected = rows()
        life['stop_groups'](selected)
        for process, row, out, err, dest in workers:
            try:
                process.wait(timeout=5)
            finally:
                out.close()
                err.close()
        deadline = time.monotonic()+3
        while time.monotonic()<deadline:
            life['reap_groups'](selected)
            if not any(life['group_alive'](row) for row in selected):
                break
            time.sleep(.02)
        absent()

    def ready(worker, path):
        deadline = time.monotonic()+30
        while time.monotonic()<deadline and not path.exists() and worker[0].poll() is None:
            time.sleep(.02)
        require(path.is_file(), 'actual helper did not reach controlled operation: '+str(worker[4]))

    def command(root, dest, env, mode, full=False, node=None, python=None, timeout=False):
        flags = ['-O'] if mode=='minus-O' else []
        cmd = [args.python,*flags,str(root/'observer-contract-controls.py'),'--python',python or args.python,
               '--node',node or args.node,'--evidence',str(dest)]
        if full:
            cmd += ['--full','--only-mode',mode]
        else:
            cmd += ['--mode-check']
        if timeout:
            cmd += ['--mode-timeout','20']
        return cmd

    def pause(dest, kind):
        ready_path, release = dest/'ready', dest/'release'
        if kind=='full':
            preload=dest/'pause.cjs'
            preload.write_text("const fs=require('node:fs');fs.writeFileSync("+json.dumps(str(ready_path))+",'ready');let end=Date.now()+90000;while(!fs.existsSync("+json.dumps(str(release))+")){if(Date.now()>end)throw Error('controlled pause expired');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20);}\n")
            wrapper=dest/'node'
            wrapper.write_text('#!'+args.python+'\n'+f'''import os,sys,json
from pathlib import Path
root=Path({str(fixture)!r})
if 'result = json.loads(' in (root/'record.py').read_text() and not json.loads((root/'KNOWN.json').read_text())['cases']:
    os.execv({args.node!r},[{args.node!r},'--require',{str(preload)!r},*sys.argv[1:]])
os.execv({args.node!r},[{args.node!r},*sys.argv[1:]])
''')
        else:
            wrapper=dest/'python'
            wrapper.write_text('#!'+args.python+'\n'+f'''import os,sys,subprocess,time
from pathlib import Path
if '-c' in sys.argv and not Path({str(ready_path)!r}).exists():
    process=subprocess.run([{args.python!r},*sys.argv[1:]],capture_output=True)
    sys.stdout.buffer.write(process.stdout);sys.stdout.flush()
    sys.stderr.buffer.write(process.stderr);sys.stderr.flush()
    Path({str(ready_path)!r}).write_text('ready')
    end=time.monotonic()+90
    while not Path({str(release)!r}).exists():
        if time.monotonic()>end:raise ValueError('controlled pause expired')
        time.sleep(.02)
    sys.exit(process.returncode)
os.execv({args.python!r},[{args.python!r},*sys.argv[1:]])
''')
        wrapper.chmod(0o700)
        return str(wrapper), ready_path, release

    def snapshot():
        return {name:digest((fixture/name).read_bytes()) for name in raw}

    def original_except(name=None, edited=None):
        for key, data in raw.items():
            expected=edited if key==name else data
            require((fixture/key).read_bytes()==expected, 'saved edit overwritten or owned bytes unrestored: '+key)

    def target(dest, env):
        worker=launch([args.node,'--test','--test-reporter=tap','--test-timeout=110000',
                       'dist/test/conformance-pandas-002.test.js'],dest,env)
        code, text=finish(worker,120)
        require(code==0 and 'cases=97 exact=94 KNOWN=3 newly-exact=0' in text,
                'ordinary target baseline is not 94 exact / 3 KNOWN')

    try:
        for mode in ['normal','minus-O','env1','env2']:
            if args.only_mode and mode!=args.only_mode:
                continue
            env=dict(os.environ,PYTHONDONTWRITEBYTECODE='1',PYTHONDEVMODE='1')
            for key in [life['REGISTRY'],life['LOCK_FD'],'PYTHONOPTIMIZE']:
                env.pop(key,None)
            if mode in ('env1','env2'):
                env['PYTHONOPTIMIZE']=mode[-1]
            # Both entry orderings use actual driver/helper lifetimes.
            for first_kind in ([] if args.only_check=='saved-edit' else ['full','mode']):
                dest=evidence/(mode+'-'+first_kind+'-first');dest.mkdir()
                wrapper, marker, release=pause(dest,first_kind)
                firstdest=dest/'first'
                first=launch(command(fixture,firstdest,env,mode,full=first_kind=='full',
                                     node=wrapper if first_kind=='full' else None,
                                     python=wrapper if first_kind=='mode' else None),firstdest,env)
                ready(first,marker)
                context=list(firstdest.rglob('lifecycle-context.json'))
                expected={'normal':0,'minus-O':1,'env1':1,'env2':2}[mode]
                require(any(json.loads(path.read_text())['python_optimization']==expected for path in context),
                        'actual child optimization missing')
                before=snapshot()
                second_dest=dest/'second'
                second=launch(command(fixture,second_dest,env,mode,full=first_kind!='full'),second_dest,env)
                code,text=finish(second,10)
                require(code!=0 and 'fixture busy: another full/mode-check owns this copy' in text,
                        'second same-copy helper did not refuse for exclusive lock')
                require(not list(second_dest.rglob('lifecycle-context.json')),
                        'refused helper reached fixture snapshot context')
                require(snapshot()==before,'refused helper mutated fixture bytes')
                if first_kind=='full':
                    # A distinct fixture copy can run while the first copy is held.
                    other=dest/'independent/test/conformance/pandas-002';other.mkdir(parents=True)
                    for name in [*raw,'observer-controls.py','observer-lifecycle.py','observer-contract-controls.py']:
                        shutil.copyfile(fixture/name,other/name)
                    # Copy originals, not the temporarily installed replay.
                    for name,data in raw.items():(other/name).write_bytes(data)
                    independent_dest=dest/'independent-run'
                    independent=launch(command(other,independent_dest,env,mode),independent_dest,env)
                    other_code,other_text=finish(independent,60)
                    require(other_code==0,'independent copy was blocked or invalid: '+other_text)
                release.write_text('release')
                code,text=finish(first)
                require(code==0,'first admitted helper failed: '+text)
                original_except()
                absent()
                results.append({'mode':mode,'first':first_kind,'second_refused_before_snapshot':True,
                                'second_exit':second[0].returncode,'first_exit':code,
                                'actual_optimization':expected,'fixture_hashes':snapshot()})
                print(json.dumps(results[-1]),flush=True)
                # A subsequent real mode-check proves lock release.
                laterdest=dest/'later'
                later=launch(command(fixture,laterdest,env,mode),laterdest,env)
                code,text=finish(later,60)
                require(code==0,'lock not released for later helper: '+text)
            edits = [('finish','cases.json'),('timeout','cases.json'),('finish','record.py')]
            for finish_kind,name in ([] if args.only_check=='overlap' else edits):
                if args.only_edit and name!=args.only_edit:
                    continue
                dest=evidence/(mode+'-'+finish_kind+'-'+name);dest.mkdir()
                kind='mode' if finish_kind=='finish' and name=='cases.json' else 'full'
                wrapper,marker,release=pause(dest,kind)
                driver=dest/'driver'
                worker=launch(command(fixture,driver,env,mode,full=kind=='full',
                                      node=wrapper if kind=='full' else None,
                                      python=wrapper if kind=='mode' else None,
                                      timeout=finish_kind=='timeout'),driver,env)
                ready(worker,marker)
                before=(fixture/name).read_bytes()
                # Valid saved edit after the helper snapshot; no row/program changes.
                edited=before+b'\n'
                (fixture/name).write_bytes(edited)
                (dest/'saved-edit.bin').write_bytes(edited)
                if finish_kind=='finish':release.write_text('release')
                code,text=finish(worker,50)
                nested=''.join(path.read_text() for path in driver.rglob('run.log'))
                require(code!=0 and 'fixture conflict:' in text+nested and name in text+nested,
                        'missing nonzero saved-edit conflict diagnostic')
                require((fixture/name).read_bytes()==edited,'saved edit overwritten: '+name)
                # record.py had a replay installed at edit time; preserve that saved
                # edit, while restoring only the other unchanged owned files.
                for key,data in raw.items():
                    if key!=name:require((fixture/key).read_bytes()==data,'unrestored owned file: '+key)
                if finish_kind=='timeout':require('TimeoutExpired' in text+nested,'timeout status lost')
                if name=='record.py':
                    journals=list(driver.rglob('*.writes.jsonl'))
                    require(any('record.py' in path.read_text() for path in journals),'missing owned-write recovery evidence')
                absent()
                # Remove only this test's explicitly verified edit in its own copy.
                require((fixture/name).read_bytes()==edited,'test edit changed before controlled removal')
                (fixture/name).write_bytes(raw[name])
                original_except()
                target(dest/'ordinary-target',env)
                results.append({'mode':mode,'cleanup':finish_kind,'saved_edit':name,'exit':code,
                                'edited_sha256':digest(edited),'edited_bytes_preserved':True,
                                'other_original_bytes_restored':True,'owned_groups_absent':True,
                                'ordinary_target_exact':94,'ordinary_target_KNOWN':3})
                print(json.dumps(results[-1]),flush=True)
        (evidence/'concurrency-results.json').write_text(json.dumps({'controls':results,
            'reference_replays_are_controls_not_target_agreement':True},indent=2)+'\n')
    finally:
        cleanup()


if __name__=='__main__':
    try:
        main()
    except Exception as error:
        sys.stderr.write(json.dumps({'fatal':type(error).__name__,'message':str(error),'notes':getattr(error,'__notes__',[])})+'\n')
        sys.exit(1)
