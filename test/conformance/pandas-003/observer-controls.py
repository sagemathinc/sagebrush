"""Actual pinned public reference mutations replayed through the normal target harness.

Reference replays are controls, never target numerical agreement. All temporary
fixture changes are restored exactly. Operational checks survive optimization.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys


def require(ok, message):
    if not ok:
        raise ValueError(message)


def canonical(v):
    return json.dumps(v, sort_keys=True, allow_nan=False)


def child_optimize_flags():
    # A child inherits PYTHONOPTIMIZE and takes the larger of its -O count and
    # that value, as this process did, so -O repeated this process's effective
    # level gives the child the same level: PYTHONOPTIMIZE=0 with -O, or -OO.
    return ['-O'] * sys.flags.optimize


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--python', required=True)
parser.add_argument('--node', default='node')
parser.add_argument('--evidence', required=True)
args = parser.parse_args()
fixture = Path(__file__).resolve().parent
repo = fixture.parents[2]
evidence = Path(args.evidence).resolve()
require(evidence.is_dir(), 'evidence directory must exist')
names = ['record.py', 'KNOWN.json', 'provenance.json', 'cases.json', 'golden.json']
original = {name: (fixture / name).read_bytes() for name in names}
input_sha = hashlib.sha256(original['cases.json']).hexdigest()
summary = []


def restore():
    for name, data in original.items():
        (fixture / name).write_bytes(data)


def verify():
    p = json.loads(original['provenance.json'])
    for name, field in [('record.py','current_recorder_sha256'),('cases.json','input_sha256'),('golden.json','golden_sha256')]:
        require(hashlib.sha256((fixture/name).read_bytes()).hexdigest() == p[field], 'fixture hash mismatch: ' + name)
    require(json.loads(original['golden.json'])['oracle']['recorder_sha256'] == p['generating_recorder_sha256'], 'historical generator mismatch')


def validate_reference(record):
    pins = {'implementation':'CPython','python':'3.14.10','pandas':'3.1.0','numpy':'2.5.1'}
    require(canonical({k:record.get('oracle',{}).get(k) for k in pins}) == canonical(pins), 'reference release mismatch')
    require(record.get('format') == 1 and len(record.get('cases',[])) == 36, 'reference schema/count')


SAFE_WARNINGS = "import warnings,json,sys\nwarnings.showwarning=lambda m,c,f,n,file=None,line=None: sys.stderr.write(json.dumps({'warning_category':c.__name__,'message':str(m)})+'\\n')\nwarnings.formatwarning=lambda m,c,f,n,line=None: c.__name__+': '+str(m)+'\\n'\n"


def reference(name, setup=''):
    wrapper = SAFE_WARNINGS + "import runpy\n" + setup + "\nsys.argv=[sys.argv[1],sys.argv[2],'--input-sha256',sys.argv[3],'--oracle']\nrunpy.run_path(sys.argv[0],run_name='__main__')\n"
    p = subprocess.run([args.python,*child_optimize_flags(),'-c',wrapper,str(fixture/'record.py'),str(fixture/'cases.json'),input_sha],text=True,capture_output=True,timeout=30)
    (evidence/(name+'.reference.json')).write_text(p.stdout)
    (evidence/(name+'.reference.stderr')).write_text(p.stderr)
    require(p.returncode == 0, 'reference control failed: ' + name)
    data = json.loads(p.stdout); validate_reference(data)
    return data


def answers(record):
    return {k:v for k,v in record.items() if k != 'oracle'}


def inject(record, no_known=True):
    # no_known: True drops every KNOWN exemption; 'cases' drops only the KNOWN
    # case rows (capability registrations stay); False keeps KNOWN as committed.
    source = original['record.py'].decode()
    anchor = '    result = execute(args)'
    require(source.count(anchor) == 1, 'replay anchor not unique')
    source = source.replace(anchor,anchor+'\n    result = json.loads('+repr(canonical(record))+')')
    (fixture/'record.py').write_text(source)
    p = json.loads(original['provenance.json'])
    p['current_recorder_sha256'] = hashlib.sha256((fixture/'record.py').read_bytes()).hexdigest()
    # Historical generating hash stays immutable while the current replay file changes.
    (fixture/'provenance.json').write_text(canonical(p)+'\n')
    if no_known:
        known=json.loads(original['KNOWN.json']);known['cases']={}
        if no_known != 'cases':known['capabilities']={}
        (fixture/'KNOWN.json').write_text(canonical(known)+'\n')


def run(name, accepted, marker):
    command=[args.node,'--test','--test-timeout=110000','--test-reporter=tap','dist/test/conformance-pandas-003.test.js']
    p=subprocess.Popen(command,cwd=repo,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,start_new_session=True)
    try:
        output,_=p.communicate(timeout=125)
    except subprocess.TimeoutExpired:
        os.killpg(p.pid,signal.SIGKILL);p.communicate();raise ValueError('target control timeout: '+name)
    (evidence/(name+'.log')).write_text(output)
    require((p.returncode==0)==accepted,'wrong target control exit: '+name)
    require(marker in output,'missing target control marker: '+name)
    summary.append({'name':name,'accepted':accepted,'exit':p.returncode,'marker':marker})


mutations = [
('wrong-edge-inclusion',"""import pandas as pd
_original=pd.qcut
def changed(x,*a,**kw):
    value=_original(x,*a,**kw)
    if isinstance(x,list) and len(x)==9 and x[0]==0:
        codes=value.codes.copy();codes[2]=(int(codes[2])+1)%len(value.categories)
        return pd.Categorical.from_codes(codes,value.categories,ordered=value.ordered)
    return value
pd.qcut=changed""",False),
('ignored-labels',"import pandas as pd\n_original=pd.qcut\ndef changed(*a,**kw):\n    kw.pop('labels',None)\n    return _original(*a,**kw)\npd.qcut=changed",False),
('ignored-retbins',"import pandas as pd\n_original=pd.qcut\ndef changed(*a,**kw):\n    kw.pop('retbins',None)\n    return _original(*a,**kw)\npd.qcut=changed",False),
('ignored-duplicates',"import pandas as pd\n_original=pd.qcut\ndef changed(*a,**kw):\n    kw.pop('duplicates',None)\n    return _original(*a,**kw)\npd.qcut=changed",False),
('unused-category-loss',"""import pandas as pd
_original=pd.qcut
def changed(*a,**kw):
    value=_original(*a,**kw)
    if isinstance(value,pd.Categorical):return value.remove_unused_categories()
    return value
pd.qcut=changed""",False),
('interval-closure',"""import pandas as pd
_original=pd.qcut
def changed(*a,**kw):
    value=_original(*a,**kw)
    if isinstance(value,pd.Categorical) and len(value.categories) and isinstance(value.categories[0],pd.Interval):
        return value.rename_categories([pd.Interval(v.left,v.right,closed='left') for v in value.categories])
    return value
pd.qcut=changed""",False),
('lost-series-index',"""import pandas as pd
_original=pd.qcut
def changed(*a,**kw):
    value=_original(*a,**kw)
    return value.reset_index(drop=True) if isinstance(value,pd.Series) else value
pd.qcut=changed""",False),
('code-dtype-coercion',"""import pandas as pd,numpy as np
_original=pd.qcut
def changed(*a,**kw):
    value=_original(*a,**kw)
    return value.astype('int32') if isinstance(value,np.ndarray) and value.dtype.kind=='i' else value
pd.qcut=changed""",False),
('keyword-order',"import pandas as pd\n_original=pd.qcut\ndef changed(*a,**kw):\n    return _original(*a,**dict(reversed(list(kw.items()))))\npd.qcut=changed",True),
]
# A replay of the real reference with KNOWN kept reports every KNOWN row as
# newly exact: all 36 under a capability gap, otherwise the KNOWN case rows.
known_original=json.loads(original['KNOWN.json'])
newly=36 if known_original['capabilities'] else len(known_original['cases'])
replay_known_marker='exact-contracts=%d KNOWN=0 newly-exact=%d '%(36-newly,newly)
# With only the KNOWN case rows removed, a retained capability still marks rows newly exact.
replay_exact_marker='exact-contracts=0 KNOWN=0 newly-exact=36 ' if known_original['capabilities'] else 'exact-contracts=36 KNOWN=0 newly-exact=0 '
try:
    verify()
    run('target-baseline',True,'cases=36')
    baseline=reference('reference-baseline')
    golden=json.loads(original['golden.json'])
    require(canonical(answers(baseline))==canonical(answers(golden)),'real reference answers/capability drift')
    inject(baseline);run('reference-replay',True,'exact-contracts=36');restore()
    inject(baseline,no_known=False);run('newly-exact-capability',True,replay_known_marker);restore()
    for name,setup,accepted in mutations:
        measured=reference(name,setup)
        changed_ids=[a['id'] for a,b in zip(measured['cases'],baseline['cases']) if canonical(a)!=canonical(b)]
        require(bool(changed_ids)!=accepted,'mutation efficacy mismatch: '+name)
        inject(measured)
        run(name,accepted,'exact-contracts=36' if accepted else 'unexpected mismatch '+changed_ids[0]);restore()
    # Focused public-API mutations for the two blocking review defects. Keep
    # the measured lookup capability registered: available wrong output must fail.
    # KNOWN case exemptions are removed (as in the harness's integer-transport
    # guard), so a one-unit label change must surface as an unexpected mismatch
    # even while that row is KNOWN; with KNOWN kept it must still fail, as drift.
    focused = [
        ('integer-q-unadjusted-grid', """import pandas as pd,numpy as np
_original=pd.qcut
def changed(x,q,*a,**kw):
    if type(q) is int:q=np.linspace(0,1,q+1)
    return _original(x,q,*a,**kw)
pd.qcut=changed""", 'PD310Q-035'),
        ('large-label-rounded-one-unit', """import pandas as pd
_original=pd.qcut
def changed(x,q,*a,**kw):
    labels=kw.get('labels')
    if type(labels) is list:
        kw['labels']=[v-1 if type(v) is int and v==9007199254740993 else v for v in labels]
    return _original(x,q,*a,**kw)
pd.qcut=changed""", 'PD310Q-036'),
    ]
    for name,setup,expected_id in focused:
        measured=reference(name,setup)
        changed_ids=[a['id'] for a,b in zip(measured['cases'],baseline['cases']) if canonical(a)!=canonical(b)]
        require(changed_ids==[expected_id],'focused mutation must expose only its new contract: '+name)
        inject(measured,no_known='cases')
        run(name,False,'unexpected mismatch '+expected_id)
        restore()
        if expected_id in known_original['cases']:
            inject(measured,no_known=False)
            run(name+'-with-KNOWN',False,'KNOWN drift '+expected_id)
            restore()
        inject(baseline,no_known='cases')
        run(name+'-restored-reference',True,replay_exact_marker)
        restore()
    # Real observations through a deliberately coercing observer: original scalar
    # metadata is erased before capture; this is not a target product mutation.
    source=original['record.py'].decode();anchor='    def scalar(self, value):\n        result ='
    require(source.count(anchor)==1,'scalar mutation anchor not unique')
    replacement="    def scalar(self, value):\n        if type(value).__module__.split('.')[0] == 'numpy' and hasattr(value, 'item'):\n            value = value.item()\n        result ="
    (fixture/'record.py').write_text(source.replace(anchor,replacement))
    measured=reference('observer-scalar-unboxing');restore()
    changed_ids=[a['id'] for a,b in zip(measured['cases'],baseline['cases']) if canonical(a)!=canonical(b)]
    require(bool(changed_ids),'scalar unboxing made no change');inject(measured)
    run('observer-scalar-unboxing',False,'unexpected mismatch '+changed_ids[0]);restore()
    wrong=json.loads(canonical(baseline));wrong['cases'][0]={'id':wrong['cases'][0]['id'],'result':{'wrong_available':True}}
    inject(wrong,no_known=False);run('available-wrong-with-capability-exemption',False,'unexpected mismatch '+wrong['cases'][0]['id']);restore()
    missing=json.loads(canonical(baseline));missing['cases'].pop();inject(missing)
    run('missing-observation',False,'missing, duplicate, reordered or unexpected observation');restore()
    for name in ['golden.json','cases.json']:
        (fixture/name).write_bytes(original[name]+b'\n')
        run('changed-'+name,False,'ERR_ASSERTION');restore()
    known=json.loads(original['KNOWN.json'])
    if known['capabilities']:
        key=next(iter(known['capabilities']));known['capabilities'][key]['observed']['exception']['message']+=' drift'
        (fixture/'KNOWN.json').write_text(canonical(known)+'\n');run('KNOWN-drift',False,'KNOWN capability drift');restore()
        known=json.loads(original['KNOWN.json']);known['capabilities']={}
        (fixture/'KNOWN.json').write_text(canonical(known)+'\n');run('missing-KNOWN',False,'unregistered capability gap');restore()
    else:
        require(bool(known['cases']),'no measured mismatch for KNOWN controls')
        key=next(iter(known['cases']));known['cases'][key]['observed']={'id':key,'changed':True}
        (fixture/'KNOWN.json').write_text(canonical(known)+'\n');run('KNOWN-drift',False,'KNOWN drift');restore()
        known=json.loads(original['KNOWN.json']);del known['cases'][key]
        (fixture/'KNOWN.json').write_text(canonical(known)+'\n');run('missing-KNOWN',False,'unexpected mismatch');restore()
    run('target-restored',True,'cases=36')
finally:
    restore()
verify()
require(all((fixture/n).read_bytes()==v for n,v in original.items()),'restoration byte drift')
(evidence/'normal-harness-controls.json').write_text(json.dumps({'controls':summary,'fixture_bytes_restored':True,'reference_replays_not_target_agreement':True},indent=2)+'\n')
print(json.dumps({'controls':len(summary),'accepted':sum(x['accepted'] for x in summary),'rejected':sum(not x['accepted'] for x in summary),'fixtures_restored':True}))
