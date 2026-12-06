"""Four-mode validation simulations on immutable real recordings; not oracle replay."""
import copy
import contextlib
import io
import types
import record
import json
import os
import pathlib
import subprocess
import sys
import tempfile
from contract import require
from record import install, sha, ARTIFACTS


def worker(scratch):
    folder=pathlib.Path(__file__).resolve().parent
    cases=json.loads((folder/'cases.json').read_text())['cases']
    real=json.loads((folder/'golden.json').read_text())
    hashes={'cases_sha256':sha(folder/'cases.json'),'observer_sha256':sha(folder/'observe.py')}
    generator={name:sha(folder/name) for name in ['cases.json','observe.py','contract.py','record.py']}
    # Exercise the exact recorder entry point with controlled child observations.
    # This is guard evidence only, never a reference or target replay.
    for name in ['cases.json','observe.py','contract.py','record.py']:
        (scratch/name).write_bytes((folder/name).read_bytes())
    def entry(first, second, *unused):
        pending=iter([first,second]); calls=[]
        original_run=record.subprocess.run; original_file=record.__file__
        def child(*args,**kwargs):
            calls.append(True)
            return types.SimpleNamespace(returncode=0,stdout=json.dumps(next(pending)),stderr='')
        try:
            record.__file__=str(scratch/'record.py'); record.subprocess.run=child
            with contextlib.redirect_stdout(io.StringIO()): record.main()
        finally:
            record.subprocess.run=original_run; record.__file__=original_file
        require(len(calls)==2,'recorder entry must invoke two children')
    checks=0; evidence=[]
    def rejecting(name, mutate):
        nonlocal checks
        first=copy.deepcopy(real); second=copy.deepcopy(real)
        mutate(first,second)
        # Isolate each guard: both candidates carry the same invalid data.
        # Only the dedicated determinism control changes one recording.
        if name != 'altered second recording': second=copy.deepcopy(first)
        for n in ARTIFACTS:(scratch/n).write_bytes(('previous '+n+'\n').encode())
        before={n:(scratch/n).read_bytes() for n in ARTIFACTS}
        try:entry(first,second)
        except (ValueError,KeyError,TypeError) as exc: reason=type(exc).__name__+': '+str(exc)
        else:raise ValueError('invalid recording accepted: '+name)
        require(all((scratch/n).read_bytes()==before[n] for n in ARTIFACTS),'saved artifact changed: '+name)
        evidence.append({'scenario':name,'rejected':True,'all_four_preserved':True,'reason':reason})
        checks+=1
    for field in ['python','matplotlib','numpy','backend']:
        rejecting('wrong '+field,lambda a,b,field=field:a['runtime'].__setitem__(field,'wrong'))
    for field in ['cases_sha256','observer_sha256']:
        rejecting('wrong '+field,lambda a,b,field=field:a['source'].__setitem__(field,'0'*64))
    rejecting('missing row',lambda a,b:a['cases'].pop())
    rejecting('duplicate row',lambda a,b:a['cases'].__setitem__(1,copy.deepcopy(a['cases'][0])))
    rejecting('row order',lambda a,b:a['cases'].reverse())
    rejecting('missing axes',lambda a,b:a['cases'][0].pop('axes_after'))
    rejecting('missing original metadata',lambda a,b:a['cases'][0]['axes_after']['get_xlim']['value'].pop('type'))
    rejecting('altered second recording',lambda a,b:b['cases'][0]['axes_after']['get_xlim']['value']['items'][0]['value'].__setitem__('bits','0000000000000000') if 'value' in b['cases'][0]['axes_after']['get_xlim']['value']['items'][0] else b['cases'][0]['axes_after']['get_xlim']['value']['items'][0].__setitem__('bits','0000000000000000'))
    for case_id,field in [('MA001-A01','artist'),('MA001-T01','artist_after_layout'),('MA001-T01','mutation'),('MA001-T01','layout')]:
        rejecting('omitted required '+field,lambda a,b,case_id=case_id,field=field:next(r for r in a['cases'] if r['id']==case_id).__setitem__(field,{'status':'not-applicable'}))
    rejecting('construction draw',lambda a,b:a['cases'][0].__setitem__('layout',{'status':'ok'}))
    rejecting('construction post-layout artist',lambda a,b:a['cases'][0].__setitem__('artist_after_layout',copy.deepcopy(a['cases'][0]['artist'])))
    rejecting('mutation without artist',lambda a,b:next(r for r in a['cases'] if r['id']=='MA001-A17').__setitem__('mutation',{'status':'ok'}))
    rejecting('returned artist type incoherent',lambda a,b:a['cases'][0]['operation'].__setitem__('type',{'module':'builtins','name':'object'}))
    rejecting('unexpected schema',lambda a,b:a.__setitem__('extra',True))
    entry(real,copy.deepcopy(real))
    require(json.loads((scratch/'golden.json').read_text())==real,'acceptance changed real rows')
    require((scratch/'reference-first.json').read_bytes()==(scratch/'reference-second.json').read_bytes(),'acceptance repeat bytes')
    evidence.append({'scenario':'valid real document','accepted':True})
    checks+=1
    # Genuine operation failure still permits no returned artist, and draw failures
    # retain independent post-layout observations. This is a validation simulation.
    failure=copy.deepcopy(real)
    first=failure['cases'][0]; first['operation']=copy.deepcopy(next(r for r in real['cases'] if r['id']=='MA001-A17')['operation'])
    first['artist']={'status':'not-applicable'}; first['mutation']={'status':'not-applicable'}
    table=next(r for r in failure['cases'] if r['id']=='MA001-T01')
    table['layout']={'status':'error','error':{'type':{'module':'builtins','name':'RuntimeError'},'message':'control: draw failed','phase':'layout'}}
    entry(failure,copy.deepcopy(failure))
    require(json.loads((scratch/'golden.json').read_text())==failure,'error-phase positive rejected or changed')
    evidence.append({'scenario':'genuine operation and draw errors with independent channels','accepted':True})
    checks+=1
    print(json.dumps({'checks':checks,'passed':checks,'evidence':evidence,'kind':'exact recorder main with controlled saved-real child documents; no reference imports or target execution'}))


def main():
    folder=pathlib.Path(__file__).resolve().parent
    if '--worker-probe' in sys.argv:
        import time
        scratch=pathlib.Path(sys.argv[sys.argv.index('--worker-probe')+1])
        for name in ARTIFACTS: (scratch/name).write_text('interrupted guard sentinel\n')
        print(json.dumps({'ready':True,'scratch':str(scratch)}),flush=True)
        time.sleep(60); return
    if '--worker' in sys.argv:
        worker(pathlib.Path(sys.argv[sys.argv.index('--worker')+1]));return
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--scratch',required=True);p.add_argument('--interruption-probe',action='store_true');args=p.parse_args()
    scratch=pathlib.Path(args.scratch).resolve();require(scratch.is_dir(),'scratch parent absent')
    if args.interruption_probe:
        with tempfile.TemporaryDirectory(prefix='mpl-artists-guards-',dir=str(scratch)) as td:
            subprocess.run([sys.executable,__file__,'--worker-probe',td],check=True,timeout=60)
        return
    results=[]
    for mode in ['normal','-O','PYTHONOPTIMIZE=1','PYTHONOPTIMIZE=2']:
        with tempfile.TemporaryDirectory(prefix='mpl-artists-guards-',dir=str(scratch)) as td:
            command=[sys.executable]+(['-O'] if mode=='-O' else [])+[__file__,'--worker',td]
            env=dict(os.environ);env.pop('PYTHONOPTIMIZE',None)
            if mode.startswith('PYTHONOPTIMIZE='):env['PYTHONOPTIMIZE']=mode[-1]
            proc=subprocess.run(command,env=env,text=True,capture_output=True,timeout=60)
            require(proc.returncode==0,mode+': '+proc.stderr);results.append(dict(mode=mode,**json.loads(proc.stdout)))
    print(json.dumps({'checks':sum(r['checks'] for r in results),'passed':sum(r['passed'] for r in results),'modes':results},indent=2))


if __name__=='__main__':
    try:main()
    except Exception as e:
        sys.stderr.write(type(e).__name__+': '+str(e)+'\n');sys.exit(1)
