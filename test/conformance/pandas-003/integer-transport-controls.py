"""Real public-API integer metadata through lossless JSON/Node transport.

Run under each Python optimization mode. These are observer controls, never
numerical agreement from the target qcut implementation.
"""
import argparse
import json
import os
from pathlib import Path
import platform
import runpy
import subprocess
import sys
import warnings

# Never print reference implementation frames/source on an unexpected failure.
sys.excepthook = lambda cls,error,tb: sys.stderr.write(json.dumps({'fatal':cls.__name__,'message':str(error)})+'\n')

warnings.showwarning = lambda m,c,f,n,file=None,line=None: sys.stderr.write(json.dumps({'warning':c.__name__,'message':str(m)})+'\n')
warnings.formatwarning = lambda m,c,f,n,line=None: c.__name__+': '+str(m)+'\n'


def require(ok, message):
    if not ok:
        raise ValueError(message)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--node', default='node')
parser.add_argument('--evidence', required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parent
evidence = Path(args.evidence).resolve()
require(evidence.is_dir(), 'existing evidence directory required')
module = runpy.run_path(str(root/'record.py'))
import pandas as pd
import numpy as np
actual = {'implementation':platform.python_implementation(), 'python':platform.python_version(), 'pandas':pd.__version__, 'numpy':np.__version__}
require(actual == module['PINS'], 'reference release pin mismatch')
observer = module['DraftObserver'](pd,np)
big = 9007199254740993
payload = {
    'scalar':observer.value(big),
    'numpy':observer.value(np.int64(big)),
    'index':observer.value(pd.Index([big,1],name=big)),
    'categorical':observer.value(pd.qcut([0,1,2,3],2,labels=[big,1])),
    'boolean':observer.value(True),
}
transport = json.dumps(payload,sort_keys=True,allow_nan=False)
# Node receives the actual recorded strings, rather than a binary64 literal.
program = r"""
const fs=require('node:fs'),{isDeepStrictEqual}=require('node:util');
const raw=fs.readFileSync(0,'utf8'),actual=JSON.parse(raw);
let counts={};
for(const role of ['scalar','numpy','index','categorical']) {
 let found=0;
 function visit(x){if(!x||typeof x!=='object')return;if(x.integer==='9007199254740993')found++;for(const v of Object.values(x))visit(v);}
 visit(actual[role]);if(!found)throw new Error('missing exact original integer: '+role);counts[role]=found;
}
if(actual.boolean.value!==true || actual.boolean.type.name!=='bool')throw new Error('boolean boxing drift');
const wrong=JSON.parse(raw.replaceAll('9007199254740993','9007199254740992'));
if(isDeepStrictEqual(actual,wrong))throw new Error('rounded integer accepted');
if(!isDeepStrictEqual(actual,JSON.parse(raw)))throw new Error('valid transport drift');
console.log(JSON.stringify({original_metadata_roles:counts,rounded_rejected:true,valid_accepted:true,boolean_distinct:true}));
"""
p = subprocess.run([args.node,'-e',program],input=transport,text=True,capture_output=True,timeout=15)
require(p.returncode == 0, 'JSON/Node integer transport control failed: '+p.stderr)
result = json.loads(p.stdout)
result.update(reference=actual, python_optimization=sys.flags.optimize, reference_replay_not_target_agreement=True)
for name,text in [('integer-public-observations.json',transport+'\n'),('integer-transport-results.json',json.dumps(result,indent=2)+'\n')]:
    path = evidence/name
    fd = os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o644)
    with os.fdopen(fd,'w') as stream:
        stream.write(text)
print(json.dumps(result,sort_keys=True))
