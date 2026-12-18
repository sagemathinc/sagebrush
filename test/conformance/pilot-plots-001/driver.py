"""Synthetic public plotting requests; structured data, no pixels or reference source access."""
import json
import sys
import math
import struct
import warnings
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np


def numbers(v):
    return [float(x) for x in v]


def nested(v):
    return [numbers(row) for row in v]


def encode(v):
    if v is None or isinstance(v,(str,bool,int)):
        return v
    if isinstance(v,float):
        return {'float64':'nan' if math.isnan(v) else struct.pack('>d',v).hex()}
    if isinstance(v,(list,tuple)):
        return [encode(x) for x in v]
    raise TypeError('Unencodable structured observation: '+type(v).__name__)


def observe(c):
    scope={'plt':plt,'np':np,'numbers':numbers,'nested':nested}
    out={'id':c['id']}
    # A fresh figure/axes and rc state for every independent case.
    plt.close('all')
    matplotlib.rcdefaults()
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        phase='setup'
        try:
            exec(c['setup'],scope)
            if c.get('axis_limits',False):
                out['axis_limits']=encode([numbers(scope['ax'].get_xlim()),numbers(scope['ax'].get_ylim())])
            phase='expression'
            v=eval(c['expression'],scope)
        except Exception as e:
            out['error']={'class':type(e).__name__,'message':str(e),'phase':phase}
        else:
            out['value']=encode(v)
        out['warnings']=[{'class':type(x.message).__name__,'message':str(x.message)} for x in caught]
    plt.close('all')
    return out


def public_cpu_metadata(raw):
    """Keep CPU model/topology metadata; omit the instruction flag list."""
    info=json.loads(raw)
    info['lscpu']=[entry for entry in info['lscpu'] if entry.get('field','').strip().rstrip(':').lower()!='flags']
    return json.dumps(info,sort_keys=True,indent=2)+'\n'


if __name__=='__main__':
    path=sys.argv[1]
    with open(path) as f: cases=json.load(f)['cases']
    oracle='--oracle' in sys.argv
    if oracle:
        import platform
        assert platform.python_version()=='3.14.10',platform.python_version()
        assert matplotlib.__version__=='3.11.1',matplotlib.__version__
        assert np.__version__=='2.5.1',np.__version__
    result={'format':1,'cases':[observe(c) for c in cases]}
    if oracle:
        import hashlib,os,platform,datetime,subprocess
        def sha(p):
            with open(p,'rb') as f:return hashlib.sha256(f.read()).hexdigest()
        result['oracle']={'system':'Matplotlib','version':matplotlib.__version__,'numpy':np.__version__,'python':platform.python_version(),'platform':platform.platform(),'libc':list(platform.libc_ver()),'backend':matplotlib.get_backend(),'cpu':public_cpu_metadata(subprocess.check_output(['lscpu','-J'],text=True,env=dict(os.environ,LC_ALL='C',LANG='C',LANGUAGE='C'))),'cpu_metadata_omits':['Flags'],'cpu_metadata_locale_policy':'C for lscpu subprocess','environment':{k:os.environ.get(k) for k in ['OPENBLAS_NUM_THREADS','OMP_NUM_THREADS']},'cases_sha256':sha(path),'driver_sha256':sha(__file__),'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'clean_room':'CLEAN-ROOM: no reference source read.','method':'Public API execution on real version-asserted packages; independent synthetic inputs; artist coordinates/counts/labels/limits and exact errors/warnings; no pixels.','reference_basis':'catalog/python/matplotlib.json pins Matplotlib 3.11.1; catalog/python/numpy.json pins NumPy 2.5.1.'}
    print(json.dumps(result,sort_keys=True,indent=2))
