"""Record real Magma black-box output. Never derives expected values itself."""
import argparse,datetime,hashlib,json,pathlib,platform,subprocess,sys
p=pathlib.Path(__file__).parent
ap=argparse.ArgumentParser();ap.add_argument('--magma',default='magma');a=ap.parse_args()
cases=json.loads((p/'cases.json').read_text())
def program():
 return '\n'.join('print "__CONF_BEGIN__ '+c['id']+'";\n'+c['source']+'\nprint "__CONF_END__";' for c in cases)+'\nquit;\n'
def frames(out):
 r={};cur=None;buf=[]
 for line in out.splitlines():
  if line.startswith('__CONF_BEGIN__ '):
   if cur is not None:raise ValueError('unclosed frame')
   cur=line[len('__CONF_BEGIN__ '):];buf=[]
  elif line=='__CONF_END__':
   if cur is None or cur in r:raise ValueError('bad frame')
   r[cur]='\n'.join(buf).strip();cur=None
  elif cur is not None:buf.append(line)
  elif line.strip():raise ValueError('unframed output: '+line)
 if cur is not None or set(r)!={c['id'] for c in cases}:raise ValueError('missing frames')
 return r
v=subprocess.run([a.magma,'-b'],input='GetVersion();\nquit;\n',capture_output=True,text=True,timeout=30,check=True)
assert not v.stderr.strip(),v.stderr
version=v.stdout.strip();assert version=='2 18 5',version
src=program();(p/'oracle-input.m').write_text(src)
r=subprocess.run([a.magma,'-b'],input=src,capture_output=True,text=True,timeout=120,check=True)
(p/'oracle-stdout.txt').write_text(r.stdout);(p/'oracle-stderr.txt').write_text(r.stderr)
assert not r.stderr.strip(),r.stderr
outputs=frames(r.stdout)
errors=[id for id,out in outputs.items() if any(word in out.lower() for word in ['error', 'traceback', 'syntax'])];assert not errors,errors
fixture={'schema':1,'oracle':{'name':'Magma','version':'2.18-5','get_version_stdout':v.stdout,'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'method':'Magma executable, -b, generated stdin; stdout frames recorded verbatim except outer whitespace','platform':platform.platform(),'input_sha256':hashlib.sha256(src.encode()).hexdigest(),'stdout_sha256':hashlib.sha256(r.stdout.encode()).hexdigest(),'seed':113701,'clean_room':'CLEAN-ROOM: no reference source read'},'cases':[{**c,'expected':outputs[c['id']]} for c in cases]}
(p/'fixture.json').write_text(json.dumps(fixture,indent=2)+'\n');print('Recorded',len(cases),'cases from Magma',version)
