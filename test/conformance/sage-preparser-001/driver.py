"""Record with Sage 10.10; the same requests run through Sagebrush's Sage compiler in CI.

No reference implementation source is consulted. Only public oracle calls are made.
"""
import sys,json,hashlib,datetime,platform
from pathlib import Path
ORACLE=sys.argv[1]=='--oracle'
if ORACLE:
 from sage.all import *
 from sage.version import version as oracle_version
 from sage.repl.preparse import preparse,implicit_multiplication
 if oracle_version!='10.10':raise RuntimeError('expected Sage 10.10, got '+oracle_version)
else:
 from sage_all import *
 from sagebrush.preparse import preparse
BASE=dict(globals())
case_path=Path(sys.argv[2]);data=json.loads(case_path.read_text());rows=[]
for c in data['cases']:
 if ORACLE:implicit_multiplication(False)
 r={'id':c['id']}
 try:r['preparse']={'value':preparse(c['source'])}
 except Exception as e:r['preparse']={'error':type(e).__name__}
 ns=dict(BASE)
 try:
  co=compile(r['preparse']['value'],'<conformance>','exec') if ORACLE else __pyjs_compile_sage__(c['source'],'<conformance>','exec')
  exec(co,ns)
  r['result']={'value':str(ns['ans'])}
 except Exception as e:r['result']={'error':type(e).__name__}
 rows.append(r)
result={'format':1,'cases':rows}
if ORACLE:
 result['oracle']={'system':'SageMath','version':oracle_version,'python':platform.python_version(),
  'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),
  'method':'Public preparse() then compile/exec in a fresh Sage namespace for each input; implicit multiplication disabled.',
  'cases_sha256':hashlib.sha256(case_path.read_bytes()).hexdigest(),
  'driver_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}
text=json.dumps(result,ensure_ascii=False,indent=2)+'\n'
if len(sys.argv)>3:Path(sys.argv[3]).write_text(text)
else:print(text,end='')
