"""Structured LSODA observations shared by the recorder and the G1 test.

No reference implementation is inspected. Undefined oracle memory is omitted;
its defined-slot mask is explicit, and the target's deterministic fill is
checked separately. Encoded records retain original dtype/shape and float bits.
"""
import hashlib
import json
import warnings
import sys


def _source_free_warning(message, category, filename, lineno, file=None, line=None):
    print(category.__name__ + ": " + str(message), file=file or sys.stderr)


warnings.showwarning = _source_free_warning
import numpy as np
import _odeint_fixtures as F

FLOAT_FIELDS = ('hu','tcur','tolsf','tsw')
INT_FIELDS = ('nst','nfe','nje','nqu','mused')


def rle(values):
    out = []
    for value in values:
        if out and out[-1][1] == value:
            out[-1][0] += 1
        else:
            out.append([1, value])
    return out


def observe(fun, y0, t, args, kw, odeint, failed_at=None):
    calls = [0]
    def counted(*a):
        calls[0] += 1
        return fun(*a)
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter('always')
        sol, info = odeint(counted, y0, t, args=args, full_output=True, **kw)
    # Leading repeats have no optional output: the wrapper copies y0 but
    # has not called the solver yet. A known failed output itself is defined.
    first = 1
    while first < len(t) and t[first] == t[0]:
        first += 1
    stop = len(t) if failed_at is None else failed_at + 1
    slots = list(range(first - 1, stop - 1))
    fields = {}
    for key in FLOAT_FIELDS + INT_FIELDS:
        array = info[key]
        fields[key] = {'dtype':str(array.dtype),'shape':list(array.shape),
                       'values':rle([float(array[i]).hex() if key in FLOAT_FIELDS else int(array[i]) for i in slots])}
    record = {'shape':list(sol.shape),'dtype':str(sol.dtype),'defined_rows':list(range(stop)),
              'defined_slots':slots,'fields':fields,'rows_sha256':hashlib.sha256(sol[:stop].tobytes()).hexdigest(),
              'imxer':int(info['imxer']),'lenrw':int(info['lenrw']),'leniw':int(info['leniw']),
              'message':info['message'],'calls':calls[0],
              'warnings':[[w.category.__name__,str(w.message)] for w in ws]}
    return sol, record


def capture(name, odeint):
    records = []
    def run(fun, y0, t, args, kw):
        sol, record = observe(fun, y0, t, args, kw, odeint)
        records.append(record)
        return sol
    F.solve(name, odeint, run)
    # Restarting F17 repeats the same complete record; preserve all solve
    # identities while avoiding 2,000 redundant objects in the golden.
    return rle(records)


def lcg(seed):
    while True:
        seed = (seed*1103515245 + 12345) % 2**32
        yield seed/4294967296.0 - 0.5


def lu_inputs():
    stream = lcg(20261206)
    for n in range(1, 6):
        for _ in range(200):
            yield n, [next(stream) for _ in range(n*n)], [next(stream) for _ in range(n)]
    yield 3, [1.,1.,0.,2**-1074,0.,0.,0.,1.,2.], [1.,2.,2.]


def encode_lu(n, a, piv, b, info):
    return {'n':n,'factors':[float(v).hex() for v in a],'pivots':[int(v) for v in piv],
            'solution':[float(v).hex() for v in b],'info':int(info)}


def target_lu():
    from scipy._lsoda import _getrf, _getrs
    records = []
    for n, a, b in lu_inputs():
        piv, info = _getrf(a, n)
        if info != 0:
            raise RuntimeError('Singular frozen LU input')
        _getrs(a, piv, b, n)
        records.append(encode_lu(n,a,piv,b,info))
    return records


def capture_value(name, odeint):
    if name not in ('F11','F12','F13','F14'):
        raise ValueError('Only the declared libm RHS fixtures use value mode')
    with open(F.os.path.join(F.os.path.dirname(__file__),'data','odeint-refs.json')) as f:
        ref = json.load(f)['fixtures'][name]
    fun,y0,t,args,kw,mode = F.fixture(name)
    sol, record = observe(fun,y0,t,args,kw,odeint)
    positions = {float(tv).hex():i for i,tv in enumerate(t)}
    rows = [positions[tv] for tv in ref['times_hex']]
    expected = np.array([[float.fromhex(v) for v in row] for row in ref['values_hex']])
    error = float(np.max(np.abs(sol[rows] - expected)))
    if not np.isfinite(error):
        raise RuntimeError('Nonfinite value error: '+name)
    return {'observation':record,'max_error':error,'ceiling':ref['ceiling']}


if __name__ == '__main__':
    import sys
    from scipy.integrate import odeint
    names = [n for n in sys.argv[1:] if n != "--values"]
    value_mode = "--values" in sys.argv[1:]
    if not names:
        raise ValueError('Specify a fixture or LU')
    for name in names:
        value = target_lu() if name == 'LU' else capture_value(name,odeint) if value_mode else capture(name, odeint)
        print(json.dumps({'fixture':name,'record':value},separators=(',',':')))
