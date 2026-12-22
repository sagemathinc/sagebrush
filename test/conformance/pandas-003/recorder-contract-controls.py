"""Four-mode real recorder guards: explicit version/schema/hash/no-overwrite checks."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess


def require(ok,message):
    if not ok:
        raise ValueError(message)


parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--python',required=True)
parser.add_argument('--evidence',required=True)
args=parser.parse_args()
root=Path(__file__).resolve().parent;ev=Path(args.evidence).resolve()
require(ev.is_dir(),'existing private evidence directory required')
rec=root/'record.py';input_path=root/'cases.json';input_raw=input_path.read_bytes();h=hashlib.sha256(input_raw).hexdigest()
golden=json.loads((root/'golden.json').read_text());summaries=[]
SAFE="import warnings,json,sys\nwarnings.showwarning=lambda m,c,f,n,file=None,line=None: sys.stderr.write(json.dumps({'warning':c.__name__,'message':str(m)})+'\\n')\nwarnings.formatwarning=lambda m,c,f,n,line=None:c.__name__+': '+str(m)+'\\n'\n"
for mode,flags,opt in [('normal',[],None),('minus-O',['-O'],None),('env1',[],'1'),('env2',[],'2')]:
    own=ev/mode;own.mkdir()
    env=dict(os.environ,PYTHONDONTWRITEBYTECODE='1');env.pop('PYTHONOPTIMIZE',None)
    if opt:env['PYTHONOPTIMIZE']=opt
    controls=[]
    def run(name,command,accepted,marker=None,absent=None):
        p=subprocess.run([args.python,*flags,*command],env=env,text=True,capture_output=True,timeout=30)
        (own/(name+'.stdout')).write_text(p.stdout);(own/(name+'.stderr')).write_text(p.stderr)
        require((p.returncode==0)==accepted,'wrong recorder guard exit: '+mode+'/'+name)
        if marker:require(marker in p.stderr,'wrong recorder guard diagnostic: '+name)
        if absent:require(not absent.exists(),'invalid recorder created output: '+name)
        controls.append({'name':name,'accepted':accepted,'exit':p.returncode,'no_invalid_write':not accepted})
    output=own/'valid.json'
    run('valid-reference',[str(rec),str(input_path),'--input-sha256',h,'--oracle','--output',str(output)],True)
    measured=json.loads(output.read_text())
    def answer(x):return {k:v for k,v in x.items() if k!='oracle'}
    require(json.dumps(answer(measured),sort_keys=True)==json.dumps(answer(golden),sort_keys=True),'valid guard answer drift')
    sentinel=own/'existing.json';sentinel.write_bytes(b'immutable sentinel\n');sentinel_bytes=sentinel.read_bytes()
    run('no-overwrite',[str(rec),str(input_path),'--input-sha256',h,'--oracle','--output',str(sentinel)],False,'FileExistsError')
    require(sentinel.read_bytes()==sentinel_bytes,'existing output overwritten')
    badout=own/'forbidden.json'
    run('wrong-input-hash',[str(rec),str(input_path),'--input-sha256','0'*64,'--oracle','--output',str(badout)],False,'input hash mismatch',badout)
    for name,edit,marker in [('wrong-format',lambda x:x.__setitem__('format',2),'input format mismatch'),('boolean-format',lambda x:x.__setitem__('format',True),'input format mismatch'),('missing-case',lambda x:x['cases'].pop(),'input case count mismatch')]:
        x=json.loads(input_raw);edit(x);path=own/(name+'.input.json');path.write_text(json.dumps(x)+'\n');newhash=hashlib.sha256(path.read_bytes()).hexdigest()
        run(name,[str(rec),str(path),'--input-sha256',newhash,'--oracle','--output',str(badout)],False,marker,badout)
    for name,setup in [('pandas',"import pandas as pd\npd.__version__='0.0-wrong'"),('numpy',"import numpy as np\nnp.__version__='0.0-wrong'"),('python',"import platform\nplatform.python_version=lambda:'3.14.9'"),('implementation',"import platform\nplatform.python_implementation=lambda:'wrong'")]:
        wrapper=SAFE+"import runpy\nimport pandas,numpy,platform\n"+setup+"\nsys.argv=[sys.argv[1],sys.argv[2],'--input-sha256',sys.argv[3],'--oracle','--output',sys.argv[4]]\nrunpy.run_path(sys.argv[0],run_name='__main__')\n"
        run('wrong-release-'+name,['-c',wrapper,str(rec),str(input_path),h,str(sentinel)],False,'reference release pin mismatch')
        require(sentinel.read_bytes()==sentinel_bytes,'wrong-release output overwritten')
    require(input_path.read_bytes()==input_raw,'input fixture bytes changed')
    summaries.append({'mode':mode,'controls':controls,'reference_answers_match_immutable_golden':True,'no_overwrite_verified':True})
(ev/'recorder-contract-results.json').write_text(json.dumps(summaries,indent=2)+'\n')
print(json.dumps({'modes':len(summaries),'controls_per_mode':len(summaries[0]['controls']),'guards_only_not_target_agreement':True}))
