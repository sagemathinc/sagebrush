"""Record expected observations from a real Sage 10.10 executable command."""
import argparse,datetime,hashlib,json,pathlib,platform,subprocess
p=pathlib.Path(__file__).parent
ap=argparse.ArgumentParser();ap.add_argument('--sage-python',nargs='+',required=True,help='Command invoking Python with real Sage 10.10 available');a=ap.parse_args()
cases=json.loads((p/'cases.json').read_text());prefix='CASES_JSON = '+repr(json.dumps(cases,separators=(',',':')))+'\n';source=prefix+(p/'session.py').read_text()
v=p/'version-probe.py';v.write_text('from sage.version import version\nimport json, platform, sys\nprint(json.dumps(dict(version=version, platform=platform.platform(), python=sys.version), sort_keys=True))\n')
r=subprocess.run(a.sage_python+[str(v)],capture_output=True,text=True,check=True,timeout=120);assert not r.stderr,r.stderr
runtime=json.loads(r.stdout);version=runtime['version'];assert version == '10.10',version
(p/'oracle-input.py').write_text(source)
r=subprocess.run(a.sage_python+[str(p/'oracle-input.py')],capture_output=True,text=True,check=True,timeout=120)
assert not r.stderr,r.stderr
(p/'oracle-stdout.jsonl').write_text(r.stdout);(p/'oracle-stderr.txt').write_text(r.stderr)
rows=[json.loads(line) for line in r.stdout.splitlines()];assert [x[0] for x in rows]==[c['id'] for c in cases]
assert all('value' in row[1] for row in rows),'unexpected top-level oracle refusal'
f={'schema':1,'oracle':{'name':'SageMath','version':version,'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'method':'Real Sage Python executable command; public exact arithmetic APIs; JSON stdout recorded verbatim','platform':runtime['platform'],'python':runtime['python'],'input_sha256':hashlib.sha256(source.encode()).hexdigest(),'stdout_sha256':hashlib.sha256(r.stdout.encode()).hexdigest(),'clean_room':'CLEAN-ROOM: no reference source read'},'cases':[{**c,'expected':row[1]} for c,row in zip(cases,rows)]}
(p/'fixture.json').write_text(json.dumps(f,indent=2)+'\n');print('Recorded',len(cases),'cases from',version)
