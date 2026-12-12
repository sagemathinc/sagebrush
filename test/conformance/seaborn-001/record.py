#!/usr/bin/env python3
"""Record actual pinned reference output, validating before saved artifacts change."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile


def require(condition,message):
    # Operational validation must survive -O and PYTHONOPTIMIZE.
    if not condition:raise RuntimeError(message)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--python',required=True)
    parser.add_argument('--output-dir',type=Path,default=Path(__file__).resolve().parent)
    args=parser.parse_args()
    root=Path(__file__).resolve().parent
    env=dict(os.environ,OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1')
    # The driver's own pin asserts must run in the reference, whatever optimization the recorder runs under.
    env.pop('PYTHONOPTIMIZE',None)
    r=subprocess.run([args.python,str(root/'driver.py'),str(root/'cases.json'),'--oracle'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=120)
    if r.returncode:
        raise RuntimeError('reference exited '+str(r.returncode)+': '+r.stderr.decode('utf-8'))
    if r.stderr:
        raise RuntimeError('unexpected reference stderr: '+r.stderr.decode('utf-8'))
    d=json.loads(r.stdout.decode('utf-8'));inputs=json.loads((root/'cases.json').read_text())
    pins=json.loads((root/'pins.json').read_text())
    require(d['format']==1 and len(d['cases'])==100,'reference output format or case count mismatch')
    require([x['id']for x in d['cases']]==[x['id']for x in inputs['cases']],'reference case ids mismatch')
    require(d['oracle']['version']=='0.13.2','seaborn pin mismatch: '+repr(d['oracle']['version']))
    require(d['oracle']['python']=='3.14.10','CPython pin mismatch: '+repr(d['oracle']['python']))
    for name in ['numpy','pandas','matplotlib','scipy']:require(d['oracle'][name]==pins[name],name+' pin mismatch: '+repr(d['oracle'][name]))
    for case,outcome in zip(inputs['cases'],d['cases']):
        require(('error'in outcome)==(case['group']=='validation'),'error-group mismatch: '+repr((case['id'],outcome)))
    def sha(b):return hashlib.sha256(b).hexdigest()
    for filename,key in [('driver.py','driver_sha256'),('cases.json','cases_sha256'),('pins.json','pins_sha256')]:require(d['oracle'][key]==sha((root/filename).read_bytes()),filename+' changed since the reference ran')
    provenance={name:sha((root/name).read_bytes())for name in ['cases.json','driver.py','pins.json','record.py']}
    provenance['golden.json']=sha(r.stdout)
    # Both replacements are staged after validation. Rejected records change no saved artifacts.
    # Promotion is not claimed to be transactional against arbitrary filesystem failure.
    staged=[]
    try:
        for filename,data in [('golden.json',r.stdout),('provenance.json',(json.dumps(provenance,indent=2,sort_keys=True)+'\n').encode())]:
            with tempfile.NamedTemporaryFile(mode='wb',prefix='.seaborn-record-',dir=args.output_dir,delete=False)as f:
                f.write(data);staged.append((Path(f.name),args.output_dir/filename))
        for temporary,destination in staged:os.replace(temporary,destination)
    finally:
        for temporary,_ in staged:temporary.unlink(missing_ok=True)


if __name__=='__main__':main()
