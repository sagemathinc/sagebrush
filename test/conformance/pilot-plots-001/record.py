#!/usr/bin/env python3
"""Version-asserted black-box recorder; rejected recordings leave saved goldens intact."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile


def require(condition,message):
    if not condition:
        raise RuntimeError('rejected recording: '+message)


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--python',required=True,help='CPython 3.14.10 with the pinned real packages')
    p.add_argument('--output',type=Path,default=Path(__file__).with_name('golden.json'))
    a=p.parse_args()
    root=Path(__file__).resolve().parent
    env=dict(os.environ,OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1')
    # The driver's own interpreter/package asserts must run: never optimize the reference.
    env.pop('PYTHONOPTIMIZE',None)
    result=subprocess.run([a.python,str(root/'driver.py'),str(root/'cases.json'),'--oracle'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=120)
    if result.returncode:
        raise RuntimeError('reference exited '+str(result.returncode)+': '+result.stderr.decode('utf-8'))
    d=json.loads(result.stdout.decode('utf-8'))
    inputs=json.loads((root/'cases.json').read_text())
    # Explicit checks, not assert: they must also hold under python -O and PYTHONOPTIMIZE.
    require(d['format']==1 and len(d['cases'])==120,'reference format/case count')
    require([c['id'] for c in d['cases']]==[c['id'] for c in inputs['cases']],'reference case ids/order')
    require(d['oracle']['version']=='3.11.1','reference Matplotlib '+repr(d['oracle']['version'])+', not 3.11.1')
    require(d['oracle']['numpy']=='2.5.1','reference NumPy '+repr(d['oracle']['numpy'])+', not 2.5.1')
    require(d['oracle']['python']=='3.14.10','reference Python '+repr(d['oracle']['python'])+', not 3.14.10')
    for filename,key in [('driver.py','driver_sha256'),('cases.json','cases_sha256')]:
        require(d['oracle'][key]==hashlib.sha256((root/filename).read_bytes()).hexdigest(),'reference '+key+' does not match '+filename)
    # Stage only a file in the selected output directory; never remove parent directories.
    temporary=None
    try:
        with tempfile.NamedTemporaryFile(mode='wb',prefix='.plot-record-',dir=a.output.resolve().parent,delete=False) as f:
            temporary=Path(f.name)
            f.write(result.stdout)
        os.replace(temporary,a.output)
        temporary=None
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


if __name__=='__main__':
    main()
