#!/usr/bin/env python3
"""Version-asserted black-box recorder; rejected recordings leave saved goldens intact."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--python',required=True,help='CPython 3.14.10 with the pinned real packages')
    p.add_argument('--output',type=Path,default=Path(__file__).with_name('golden.json'))
    a=p.parse_args()
    root=Path(__file__).resolve().parent
    env=dict(os.environ,OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1')
    result=subprocess.run([a.python,str(root/'driver.py'),str(root/'cases.json'),'--oracle'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=120)
    if result.returncode:
        raise RuntimeError('reference exited '+str(result.returncode)+': '+result.stderr.decode('utf-8'))
    d=json.loads(result.stdout.decode('utf-8'))
    inputs=json.loads((root/'cases.json').read_text())
    assert d['format']==1 and len(d['cases'])==120
    assert [c['id'] for c in d['cases']]==[c['id'] for c in inputs['cases']]
    assert d['oracle']['version']=='3.11.1' and d['oracle']['numpy']=='2.5.1' and d['oracle']['python']=='3.14.10'
    for filename,key in [('driver.py','driver_sha256'),('cases.json','cases_sha256')]:
        assert d['oracle'][key]==hashlib.sha256((root/filename).read_bytes()).hexdigest()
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
