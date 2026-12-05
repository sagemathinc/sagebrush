"""Four-mode validation simulations on immutable real recordings; not oracle replay."""
import copy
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
    checks=0
    def rejecting(name, mutate):
        nonlocal checks
        first=copy.deepcopy(real); second=copy.deepcopy(real)
        mutate(first,second)
        # Isolate each guard: both candidates carry the same invalid data.
        # Only the dedicated determinism control changes one recording.
        if name != 'altered second recording': second=copy.deepcopy(first)
        for n in ARTIFACTS:(scratch/n).write_bytes(('previous '+n+'\n').encode())
        before={n:(scratch/n).read_bytes() for n in ARTIFACTS}
        try:install(first,second,scratch,cases,hashes,generator)
        except (ValueError,KeyError,TypeError):pass
        else:raise ValueError('invalid recording accepted: '+name)
        require(all((scratch/n).read_bytes()==before[n] for n in ARTIFACTS),'saved artifact changed: '+name)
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
    rejecting('unexpected schema',lambda a,b:a.__setitem__('extra',True))
    install(real,copy.deepcopy(real),scratch,cases,hashes,generator)
    require(json.loads((scratch/'golden.json').read_text())==real,'acceptance changed real rows')
    require((scratch/'reference-first.json').read_bytes()==(scratch/'reference-second.json').read_bytes(),'acceptance repeat bytes')
    checks+=1
    print(json.dumps({'checks':checks,'passed':checks,'kind':'saved-real-recording validation simulation; no reference imports or target execution'}))


def main():
    folder=pathlib.Path(__file__).resolve().parent
    if '--worker' in sys.argv:
        worker(pathlib.Path(sys.argv[sys.argv.index('--worker')+1]));return
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--scratch',required=True);args=p.parse_args()
    scratch=pathlib.Path(args.scratch).resolve();require(scratch.is_dir(),'scratch parent absent')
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
