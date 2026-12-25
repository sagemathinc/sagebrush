"""Independent synthetic public seaborn requests; artist data only, never pixels/source."""
import json
import math
import struct
import sys
import warnings
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

# The reference and target use the same import protocol, including import warnings.
with warnings.catch_warnings(record=True) as import_caught:
    warnings.simplefilter('always')
    try:
        import seaborn as sns
    except Exception as e:
        sns=None
        import_error={'class':type(e).__name__,'message':str(e),'phase':'import'}
    else:
        import_error=None
    import_warnings=[{'class':type(w.message).__name__,'message':str(w.message)} for w in import_caught]


def floats(v):
    return [float(x) for x in v]


def nested(v):
    return [floats(row) for row in v]


def patch(p,ax):
    if hasattr(p,'get_x'):
        return {'rectangle':[float(p.get_x()),float(p.get_y()),float(p.get_width()),float(p.get_height())]}
    # The path in data coordinates (patch and artist transforms applied), with its codes:
    # raw vertices alone miss a moved patch and a changed close/segment command.
    # (transform(vertices), not Path.transformed: the same values, and Sagebrush's Path has no transformed.)
    path=p.get_path()
    return {'path':nested((p.get_transform()-ax.transData).transform(path.vertices)),'codes':None if path.codes is None else [int(c) for c in path.codes]}


def artists(ax):
    lines=[{'x':floats(x.get_xdata()),'y':floats(x.get_ydata()),'label':x.get_label()} for x in ax.lines]
    collections=[{'offsets':nested(x.get_offsets()),'sizes':floats(x.get_sizes()),'label':x.get_label()} for x in ax.collections]
    patches=[patch(p,ax) for p in ax.patches]
    return {'lines':lines,'collections':collections,'patches':patches,'counts':[len(ax.lines),len(ax.collections),len(ax.patches)],
        'xlim':floats(ax.get_xlim()),'ylim':floats(ax.get_ylim()),'xlabel':ax.get_xlabel(),'ylabel':ax.get_ylabel(),
        'xticks':floats(ax.get_xticks()),'yticks':floats(ax.get_yticks()),
        'xtick_labels':[x.get_text() for x in ax.get_xticklabels()],'ytick_labels':[x.get_text() for x in ax.get_yticklabels()],
        'legend_labels':list(ax.get_legend_handles_labels()[1])}


def legend(ax):
    # get_legend_handles_labels() reads the Axes' labelled artists, whether or not a Legend was drawn;
    # the Legend itself (None when there is none, and whether it is shown) is what the plot shows.
    lg=ax.get_legend()
    if lg is None:
        return None
    return {'visible':bool(lg.get_visible()),'title':lg.get_title().get_text(),'labels':[t.get_text() for t in lg.get_texts()]}


def encode(v):
    if v is None or isinstance(v,(str,bool,int)):
        return v
    if isinstance(v,float):
        return {'float64':'nan' if math.isnan(v) else struct.pack('>d',v).hex()}
    if isinstance(v,dict):
        return {str(k):encode(v[k]) for k in v}
    if isinstance(v,(list,tuple)):
        return [encode(x) for x in v]
    raise TypeError('Unencodable artist observation: '+type(v).__name__)


def observe(c):
    out={'id':c['id']}
    if import_error is not None:
        out['error']=dict(import_error);out['warnings']=list(import_warnings)
        return out
    plt.close('all');matplotlib.rcdefaults()
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        phase='setup'
        try:
            fig,ax=plt.subplots()
            exec(c['setup'],{'sns':sns,'np':np,'plt':plt,'ax':ax})
            # Observed on its own, before the artist data: an artist the target lacks must not hide its legend.
            phase='legend'
            out['legend']=encode(legend(ax))
            phase='observation'
            result=artists(ax)
        except Exception as e:
            out['error']={'class':type(e).__name__,'message':str(e),'phase':phase}
        else:
            out['value']=encode(result)
        out['warnings']=list(import_warnings)+[{'class':type(w.message).__name__,'message':str(w.message)} for w in caught]
    plt.close('all')
    return out


def public_cpu_metadata(raw):
    """Keep CPU model/topology metadata; omit the instruction flag list."""
    info=json.loads(raw)
    info['lscpu']=[entry for entry in info['lscpu'] if entry.get('field','').strip().rstrip(':').lower()!='flags']
    return json.dumps(info,sort_keys=True,indent=2)+'\n'


if __name__=='__main__':
    path=sys.argv[1]
    with open(path) as f:cases=json.load(f)['cases']
    oracle='--oracle'in sys.argv
    if oracle:
        import platform,pandas,scipy
        assert platform.python_version()=='3.14.10',platform.python_version()
        assert sns is not None,import_error
        assert sns.__version__=='0.13.2',sns.__version__
        assert matplotlib.__version__=='3.11.1',matplotlib.__version__
        assert np.__version__=='2.5.1',np.__version__
        assert pandas.__version__=='3.1.0',pandas.__version__
        assert scipy.__version__=='1.18.0',scipy.__version__
    result={'format':1,'cases':[observe(c) for c in cases]}
    if oracle:
        import hashlib,os,platform,datetime,subprocess
        def sha(p):
            with open(p,'rb') as f:return hashlib.sha256(f.read()).hexdigest()
        result['oracle']={'system':'seaborn','version':sns.__version__,'matplotlib':matplotlib.__version__,'numpy':np.__version__,'pandas':pandas.__version__,'scipy':scipy.__version__,'python':platform.python_version(),'platform':platform.platform(),'libc':list(platform.libc_ver()),'backend':matplotlib.get_backend(),'cpu':public_cpu_metadata(subprocess.check_output(['lscpu','-J'],text=True,env=dict(os.environ,LC_ALL='C',LANG='C',LANGUAGE='C'))),'cpu_metadata_omits':['Flags'],'cpu_metadata_locale_policy':'C for lscpu subprocess','environment':{k:os.environ.get(k)for k in['OPENBLAS_NUM_THREADS','OMP_NUM_THREADS']},'pins_sha256':sha(__file__.replace('driver.py','pins.json')),'cases_sha256':sha(path),'driver_sha256':sha(__file__),'recorded_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'clean_room':'CLEAN-ROOM: no reference source read.','reference_basis':'No public seaborn/catalog pin exists in the target. 0.13.2 is the explicitly chosen current release pin from PyPI metadata, not a target catalog pin. Other exact dependencies are recorded and asserted.','method':'Fixed public API inputs; errorbar=None disables randomized bootstrap; histogram KDE disabled; structured public artist data, never pixels or target-derived goldens.'}
    print(json.dumps(result,sort_keys=True,indent=2))
