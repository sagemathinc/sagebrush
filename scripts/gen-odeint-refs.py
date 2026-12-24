"""Record the frozen LSODA G1 observations and G2 value references.

Oracle only: CPython 3.14.10, SciPy 1.18.1, NumPy 2.5.1 and Haswell
OpenBLAS. Existing observations are immutable: every committed fixture and
LU case is re-executed and compared before any output file is changed.
Use --bootstrap only for an empty destination's first reviewed capture.
Historical generating-script provenance stays in each header; current
helper integrity is recorded separately in odeint-integrity.json.
"""
import sys
import warnings


def _source_free_warning(message, category, filename, lineno, file=None, line=None):
    print(category.__name__ + ': ' + str(message), file=file or sys.stderr)


warnings.showwarning = _source_free_warning
import argparse
import base64
import ctypes
import hashlib
import importlib.metadata as metadata
import json
import math
import os
import re
from pathlib import Path
import tempfile
import zlib

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/'scipy-tests'))
PINS = {'python':'3.14.10','scipy':'1.18.1','numpy':'2.5.1','kernel':'Haswell'}
UPSTREAM = {'project':'SciPy','version':'1.18.1','commit':'e4e854eaa8f18d807cd3496028e257e36caa93cc',
            'lsoda.c':'2f05643511057c06ceed0d8a1d7181857f93a759a60139d7506a4b6123654ac7',
            'lsoda.h':'751d5aa397f303b491d78f689dbf5b779f32b2d158b58c2b861d58143702e1f9',
            '_odepackmodule.c':'45cc273dd3adf3d2a42dfeb70c6ae7d0c2e9e33c84ff6bb295c43a529dc2d8cb',
            '_odepack_py.py':'f4a316babd2fadd56b06c98f4119a4882d54e87b14bc47596a41afc548d0a0e1'}
HELPERS = ('scripts/gen-odeint-refs.py','scipy-tests/_odeint_fixtures.py','scipy-tests/_odeint_record.py')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def integrity():
    return {name:sha((ROOT/name).read_bytes()) for name in HELPERS}


def oracle_metadata():
    actual = {'python':sys.version.split()[0], 'scipy':metadata.version('scipy'), 'numpy':metadata.version('numpy')}
    if sys.implementation.name != 'cpython' or any(actual[k] != PINS[k] for k in actual):
        raise RuntimeError('Oracle version mismatch: '+str(actual))
    libs = []
    for entry in metadata.distribution('scipy').files:
        if str(entry).endswith('.so') and 'openblas' in str(entry):
            p = Path(metadata.distribution('scipy').locate_file(entry)).resolve()
            lib = ctypes.CDLL(str(p))
            core = None
            version = None
            for symbol in ('scipy_openblas_get_corename','scipy_openblas_get_corename64_'):
                try:
                    f = getattr(lib, symbol)
                except AttributeError:
                    continue
                f.restype = ctypes.c_char_p
                core = f().decode()
                break
            for symbol in ('scipy_openblas_get_config','scipy_openblas_get_config64_'):
                try:
                    f = getattr(lib,symbol)
                except AttributeError:
                    continue
                f.restype = ctypes.c_char_p
                match = re.search(r'OpenBLAS (\S+)',f().decode())
                version = match.group(1) if match else None
                break
            libs.append({'name':p.name,'sha256':sha(p.read_bytes()),'bytes':p.stat().st_size,'kernel':core,'version':version})
    if len(libs) != 1 or libs[0]['kernel'] != PINS['kernel']:
        raise RuntimeError('Oracle kernel mismatch: '+str(libs))
    # Record the wheel's actual upstream label (including its .dev suffix),
    # rather than silently presenting it as a different release. The binary
    # and its Haswell kernel are the pinned recorder inputs.
    if libs[0]['version'] != '0.3.31.dev' or libs[0]['sha256'] != '2a5b4c1a6311873c59132b2ceaaf3c26258a17350b7cd27ea8782a47e3322981':
        raise RuntimeError('Oracle OpenBLAS binary/version mismatch: '+str(libs))
    actual['kernel'] = libs[0]['kernel']
    cpu_model = 'unknown'
    cpu_file = Path('/proc/cpuinfo')
    if cpu_file.exists():
        cpu_model = next((line.split(':',1)[1].strip() for line in cpu_file.read_text().splitlines() if line.startswith('model name')), 'unknown')
    actual['cpu_model'] = cpu_model
    actual['openblas'] = libs
    if sys.byteorder != 'little':
        raise RuntimeError('Reference rows require little-endian float64')
    return actual


def pack(record):
    raw = json.dumps(record, separators=(',',':'), allow_nan=False).encode()
    return base64.b64encode(zlib.compress(raw, 9)).decode()


def unpack(encoded):
    return json.loads(zlib.decompress(base64.b64decode(encoded, validate=True)))


def reference_lu(np, lapack, observations):
    out = []
    for n, a, b in observations.lu_inputs():
        lu, piv, info = lapack.dgetrf(np.array(a).reshape(n,n,order='F'))
        if info != 0:
            raise RuntimeError('Singular frozen LU input')
        x, status = lapack.dgetrs(lu,piv,np.array(b))
        if status != 0:
            raise RuntimeError('LAPACK solve failed')
        out.append(observations.encode_lu(n,lu.ravel(order='F'),piv,x,info))
    return out


def matrix_record(np, current):
    if current is not None:
        if (not isinstance(current,dict) or current.get('format') != 'odeint-f19-v1'
                or current.get('shape') != [12,12] or current.get('dtype') != 'float64'
                or current.get('byteorder') != 'little' or current.get('oracle') != PINS
                or not digest(current.get('generating_script_sha256'))):
            raise RuntimeError('F19 matrix schema mismatch')
        values = current.get('matrix_hex')
        if not isinstance(values,list) or len(values) != 12 or any(not isinstance(row,list) or len(row) != 12 for row in values):
            raise RuntimeError('F19 matrix shape mismatch')
        a = np.array([[float.fromhex(v) for v in row] for row in values])
        if not bool(np.all(np.isfinite(a))) or sha(a.tobytes()) != current.get('matrix_sha256'):
            raise RuntimeError('F19 matrix hash mismatch')
        return current, a.tolist()
    q, _ = np.linalg.qr(np.random.default_rng(3).standard_normal((12,12)))
    a = -(q*np.array([10.**(k/2.) for k in range(12)])) @ q.T
    record = {'format':'odeint-f19-v1','shape':[12,12],'dtype':'float64','byteorder':'little',
              'matrix_hex':[[float(v).hex() for v in row] for row in a],
              'matrix_sha256':sha(a.tobytes()),'generating_script_sha256':sha(Path(__file__).read_bytes()),
              'recipe':'-(QR(default_rng(3).standard_normal((12,12)))*10**(arange(12)/2))@Q.T',
              'oracle':PINS}
    return record, a.tolist()


def value_reference(name, np, odeint, solve_ivp, fixtures):
    fun, y0, t, args, kw, mode = fixtures.fixture(name)
    # Chaotic long trajectories use their specified finite horizon or
    # attractor statistics; a pointwise ceiling beyond it is not meaningful.
    end = 20. if name == 'F18r25' else 10. if name == 'F7' else float(t[-1])
    grid = t[t <= end]
    tight_kw = dict(kw,rtol=1e-13,atol=1e-15 if name.startswith('F18') else 1e-13,mxstep=10**7)
    tight = odeint(fun,y0,grid,args=args,**tight_kw)
    refined = odeint(fun,y0,grid,args=args,**dict(tight_kw,rtol=1e-12))
    radau = solve_ivp(lambda tv,y:fun(y,tv,*args),(float(grid[0]),float(grid[-1])),y0,
                      method='Radau',rtol=1e-13,atol=tight_kw['atol'],t_eval=grid)
    if not radau.success or radau.y.T.shape != tight.shape:
        raise RuntimeError('Radau reference failed: '+name)
    uncertainty = max(float(np.max(np.abs(tight - refined))),float(np.max(np.abs(tight - radau.y.T))))
    default = odeint(fun,y0,grid,args=args,**kw)
    errors = np.max(np.abs(default - tight),axis=1)
    error = float(errors.max())
    ceilings = {'F1':2e-5,'F2':6e-6,'F3r10':6e-6,'F3r23':5e-6,'F3r24':5e-6,'F3r25':7e-6,
                'F4':1e-6,'F5':0.05,'F6':1e-5,'F7':0.001,'F9':3e-7,
                'F11':3.4e-7,'F12':1.6e-6,'F13':1e-5,
                'F18r10':2e-6,'F18r23':2e-5,'F18r24':9e-5,'F18r25':1e-4}
    comparison = 'tight-reference'
    if name in ('F14','F15'):
        # These fixtures have the analytic contract in section 3.1, not an
        # invented fixed ceiling. Store its default-tolerance member here;
        # the live gate also runs all four tolerances and checks the slope.
        exact = np.array([[math.sin(float(v)),math.cos(float(v))] for v in grid]) if name == 'F15' else np.array([[math.cos(float(v))] for v in grid])
        uncertainty = max(uncertainty,float(np.max(np.abs(tight-exact))))
        tight = exact
        errors = np.max(np.abs(default-exact),axis=1)
        error = float(errors.max())
        ceiling = 10*error
        comparison = 'analytic'
    else:
        ceiling = max(10*error,100*uncertainty) if name == 'F19' else ceilings[name]
    # Existing spec ceilings are never widened by this generator.
    if not (np.isfinite(ceiling) and ceiling > 0 and error <= ceiling and uncertainty <= ceiling/100):
        raise RuntimeError('Reference ceiling/uncertainty failed: '+str((name,error,uncertainty,ceiling)))
    indices = list(range(len(grid))) if len(grid) <= 3001 else sorted(set(range(min(len(grid),1001))) | set(range(0,len(grid),100)))
    stored = errors[indices]
    coverage = float(stored.max()/error) if error else 1.0
    if coverage < 0.9:
        indices.append(int(np.argmax(errors)))
        indices.sort()
        coverage = float(errors[indices].max()/error) if error else 1.0
    return {'comparison':comparison,'ceiling':ceiling,'default_max_error':error,'reference_uncertainty':uncertainty,'coverage':coverage,
            'times_hex':[float(grid[i]).hex() for i in indices],
            'values_hex':[[float(v).hex() for v in tight[i]] for i in indices]}


def read_json(path):
    return json.loads(path.read_text()) if path.exists() else None


def digest(value):
    return isinstance(value,str) and re.fullmatch('[0-9a-f]{64}',value) is not None


def validate_header(record, actual, helper_hashes, label):
    if not isinstance(record,dict) or record.get('format') != 'odeint-g1-v1':
        raise RuntimeError(label+' schema mismatch')
    if record.get('oracle') != actual or record.get('upstream') != UPSTREAM:
        raise RuntimeError(label+' provenance mismatch')
    if (record.get('codec') != 'zlib-base64-json-rle-v1'
            or not digest(record.get('generating_script_sha256'))
            or set(record.get('helper_sha256',{})) != set(HELPERS)
            or any(not digest(v) for v in record['helper_sha256'].values())):
        raise RuntimeError(label+' recorder provenance/schema mismatch')
    # A recorder's historical generating hash may differ from the reviewed
    # current recorder pin. Fixtures and observer must still be identical.
    for name in HELPERS[1:]:
        if record.get('helper_sha256',{}).get(name) != helper_hashes[name]:
            raise RuntimeError(label+' helper integrity mismatch: '+name)


def validate_values(record, actual, matrix, fixtures):
    names = {n for n in fixtures.ALL if not n.startswith(('F16','F17')) and n not in ('F8','F10','F5dense')}
    if (not isinstance(record,dict) or record.get('format') != 'odeint-values-v1'
            or record.get('oracle') != actual or record.get('matrix_sha256') != matrix['matrix_sha256']
            or not digest(record.get('generating_script_sha256'))):
        raise RuntimeError('Value reference provenance/schema mismatch')
    if not isinstance(record.get('fixtures'),dict) or set(record['fixtures']) != names:
        raise RuntimeError('Value reference inventory mismatch')
    for name, ref in record['fixtures'].items():
        if not isinstance(ref,dict) or ref.get('comparison') not in ('tight-reference','analytic'):
            raise RuntimeError('Value reference schema mismatch: '+name)
        for key in ('ceiling','default_max_error','reference_uncertainty','coverage'):
            value = ref.get(key)
            if type(value) not in (int,float) or not math.isfinite(value) or value < 0:
                raise RuntimeError('Invalid value reference '+key+': '+name)
        if not (ref['ceiling'] > 0 and ref['default_max_error'] <= ref['ceiling']
                and ref['reference_uncertainty'] <= ref['ceiling']/100 and 0.9 <= ref['coverage'] <= 1):
            raise RuntimeError('Value reference bounds mismatch: '+name)
        times, rows = ref.get('times_hex'), ref.get('values_hex')
        if not isinstance(times,list) or not times or not isinstance(rows,list) or len(times) != len(rows):
            raise RuntimeError('Value reference row count mismatch: '+name)
        dimension = len(fixtures.fixture(name)[1])
        for tv,row in zip(times,rows):
            if not isinstance(row,list) or len(row) != dimension:
                raise RuntimeError('Value reference row shape mismatch: '+name)
            for value in [tv,*row]:
                if not isinstance(value,str) or not math.isfinite(float.fromhex(value)):
                    raise RuntimeError('Nonfinite value reference: '+name)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-root',type=Path,default=ROOT)
    parser.add_argument('--bootstrap',action='store_true')
    parser.add_argument('--check',action='store_true')
    options = parser.parse_args(argv)
    actual = oracle_metadata()  # BEFORE any numerical imports or writes.
    import numpy as np
    from scipy.integrate import odeint, solve_ivp
    from scipy.linalg import lapack
    import _odeint_fixtures as fixtures
    import _odeint_record as observations
    out = options.output_root.resolve()
    counts_file,lu_file = out/'test/data/odeint-counts.json',out/'test/data/odeint-lu.json'
    matrix_file,value_file = out/'scipy-tests/data/odeint-f19.json',out/'scipy-tests/data/odeint-refs.json'
    integrity_file = out/'test/data/odeint-integrity.json'
    old_counts,old_lu,old_values = read_json(counts_file),read_json(lu_file),read_json(value_file)
    old_integrity = read_json(integrity_file)
    existing = any(x is not None for x in (old_counts,old_lu,old_values,old_integrity))
    hashes = integrity()
    if existing:
        if any(x is None for x in (old_counts,old_lu,old_values,old_integrity)):
            raise RuntimeError('Incomplete committed reference set')
        if not isinstance(old_integrity,dict) or old_integrity.get('helpers') != hashes:
            raise RuntimeError('Current recorder/helper integrity mismatch')
        for relative, expected in old_integrity.get('goldens',{}).items():
            if not isinstance(expected,str) or sha((out/relative).read_bytes()) != expected:
                raise RuntimeError('Immutable golden integrity mismatch: '+relative)
        if set(old_integrity.get('goldens',{})) != {'test/data/odeint-counts.json','test/data/odeint-lu.json','scipy-tests/data/odeint-f19.json','scipy-tests/data/odeint-refs.json'}:
            raise RuntimeError('Immutable golden inventory mismatch')
        validate_header(old_counts,actual,hashes,'counts')
        validate_header(old_lu,actual,hashes,'LU')
        if set(old_counts.get('fixtures',{})) != set(fixtures.ALL):
            raise RuntimeError('Committed fixture inventory mismatch')
    elif not options.bootstrap:
        raise RuntimeError('No committed references: first capture requires --bootstrap')
    matrix, fixtures.F19_MATRIX = matrix_record(np,read_json(matrix_file))
    if existing:
        validate_values(old_values,actual,matrix,fixtures)
    header = {'format':'odeint-g1-v1','oracle':actual,'upstream':UPSTREAM,'helper_sha256':hashes,
              'generating_script_sha256':hashes[HELPERS[0]],'codec':'zlib-base64-json-rle-v1'}
    records = {}
    for name in fixtures.ALL:
        record = observations.capture(name,odeint)
        if existing and record != unpack(old_counts['fixtures'][name]):
            raise RuntimeError('Committed fixture observation changed: '+name)
        records[name] = pack(record)
        print('validated '+name,flush=True)
    lu = reference_lu(np,lapack,observations)
    if existing and lu != unpack(old_lu['cases']):
        raise RuntimeError('Committed LU observation changed')
    if existing:
        # The recorded tight solves are immutable, hash-bound, and their
        # schema/provenance was checked above. Never silently re-golden them.
        values = old_values
    else:
        names = [n for n in fixtures.ALL if not n.startswith(('F16','F17')) and n not in ('F8','F10','F5dense')]
        values = {'format':'odeint-values-v1','oracle':actual,'matrix_sha256':matrix['matrix_sha256'],
                  'generating_script_sha256':hashes[HELPERS[0]],'fixtures':{}}
        for name in names:
            values['fixtures'][name] = value_reference(name,np,odeint,solve_ivp,fixtures)
            print('value reference '+name,flush=True)
    if options.check:
        if not existing:
            raise RuntimeError('--check requires committed references')
        print('All committed fixtures and LU cases unchanged; nothing written')
        return
    # All metadata, complete fixture inventory, observations and LU have
    # passed before the first output mutation. Preserve historical headers.
    outputs = {counts_file:old_counts if existing else dict(header,fixtures=records),
               lu_file:old_lu if existing else dict(header,cases=pack(lu)),
               matrix_file:matrix,value_file:values}
    serialized = {path:(json.dumps(record,indent=1,allow_nan=False)+'\n').encode() for path,record in outputs.items()}
    pins = {'helpers':hashes,'goldens':{str(path.relative_to(out)):sha(data) for path,data in serialized.items()}}
    serialized[integrity_file] = (json.dumps(pins,indent=1)+'\n').encode()
    for path,data in serialized.items():
        path.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent,prefix='.'+path.name+'.',delete=False) as f:
            temp = Path(f.name)
            f.write(data)
        os.replace(temp,path)
    print('Wrote reviewed reference set')


if __name__ == '__main__':
    main()
