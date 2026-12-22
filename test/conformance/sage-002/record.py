"""Record expected observations from a real Sage 10.10 executable command."""
import argparse,datetime,hashlib,json,pathlib,platform,subprocess
p=pathlib.Path(__file__).parent
def need(ok,msg):
    # Not an assert: python -O strips those, and a failed check must stop the recording either way.
    if not ok: raise SystemExit(f'record.py: {msg}')
ap=argparse.ArgumentParser();ap.add_argument('--sage-python',nargs='+',required=True,help='Command invoking Python with real Sage 10.10 available');a=ap.parse_args()
cases=[{k:v for k,v in c.items() if k != 'solve_rhs'} for c in json.loads((p/'cases.json').read_text())]
prefix='CASES_JSON = '+repr(json.dumps(cases,separators=(',',':')))+'\n'
v=p/'version-probe.py';v.write_text('from sage.version import version\nimport json, platform, sys\nprint(json.dumps(dict(version=version, platform=platform.platform(), python=sys.version), sort_keys=True))\n')
r=subprocess.run(a.sage_python+[str(v)],capture_output=True,text=True,check=True,timeout=120);need(not r.stderr,r.stderr)
runtime=json.loads(r.stdout);version=runtime['version'];need(version == '10.10',version)
rhs_source=prefix+(p/'rhs-probe.py').read_text()
(p/'rhs-input.py').write_text(rhs_source)
rhs_run=subprocess.run(a.sage_python+[str(p/'rhs-input.py')],capture_output=True,text=True,check=True,timeout=120)
need(not rhs_run.stderr,rhs_run.stderr)
rhs_rows=[json.loads(line) for line in rhs_run.stdout.splitlines()]
need([x[0] for x in rhs_rows]==[c['id'] for c in cases if c['operation']=='solve'],'missing, duplicated or reordered RHS rows')
rhs=dict(rhs_rows)
for c in cases:
    if c['operation']=='solve': c['solve_rhs']=rhs[c['id']]
(p/'cases.json').write_text(json.dumps(cases,indent=2)+'\n')
(p/'rhs-stdout.jsonl').write_text(rhs_run.stdout)
prefix='CASES_JSON = '+repr(json.dumps(cases,separators=(',',':')))+'\n'
source=prefix+(p/'session.py').read_text()
(p/'oracle-input.py').write_text(source)
r=subprocess.run(a.sage_python+[str(p/'oracle-input.py')],capture_output=True,text=True,check=True,timeout=120)
need(not r.stderr,r.stderr)
(p/'oracle-stdout.jsonl').write_text(r.stdout);(p/'oracle-stderr.txt').write_text(r.stderr)
rows=[json.loads(line) for line in r.stdout.splitlines()];need([x[0] for x in rows]==[c['id'] for c in cases],'missing, duplicated or reordered oracle rows')
need(all('value' in row[1] for row in rows),'unexpected top-level oracle refusal')
f={'schema':1,'oracle':{'name':'SageMath','version':version,'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'method':'Real Sage Python executable command; public exact arithmetic APIs; JSON stdout recorded verbatim','platform':runtime['platform'],'python':runtime['python'],'rhs_input_sha256':hashlib.sha256(rhs_source.encode()).hexdigest(),'rhs_stdout_sha256':hashlib.sha256(rhs_run.stdout.encode()).hexdigest(),'input_sha256':hashlib.sha256(source.encode()).hexdigest(),'stdout_sha256':hashlib.sha256(r.stdout.encode()).hexdigest(),'clean_room':'CLEAN-ROOM: no reference source read'},'cases':[{**c,'expected':row[1]} for c,row in zip(cases,rows)]}
(p/'fixture.json').write_text(json.dumps(f,indent=2)+'\n');print('Recorded',len(cases),'cases from',version)
