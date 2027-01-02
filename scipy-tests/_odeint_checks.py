"""Live-oracle G2 checks for the frozen LSODA port contract."""
import json
import math
import os
import warnings
from _odeint_record import rle, lu_inputs  # installs source-free warnings first
import numpy as np
from scipy.integrate import odeint
from _check import check
import _odeint_fixtures as F


def _values():
    with open(os.path.join(os.path.dirname(__file__),'data','odeint-refs.json')) as f:
        return json.load(f)['fixtures']


def check_values(name, sol, times, record):
    if name not in record:
        return
    ref = record[name]
    stored_t = [float.fromhex(v) for v in ref['times_hex']]
    # Times are pinned output times, never another quantile/interpolation
    # evaluator. Match each original float's bits in the actual input grid.
    positions = {float(t).hex():i for i,t in enumerate(times)}
    indices = [positions[v] for v in ref['times_hex']]
    expected = np.array([[float.fromhex(v) for v in row] for row in ref['values_hex']])
    error = float(np.max(np.abs(sol[indices] - expected)))
    print(name,'value ceiling',bool(np.isfinite(error) and error <= ref['ceiling']))
    if error > ref['ceiling'] or not np.isfinite(error):
        raise RuntimeError(name+' exceeded its frozen value ceiling')


def run(names, include_lu=False):
    references = _values()
    for name in names:
        mode = 'exact' if name.startswith(('F16','F17')) else F.fixture(name)[5]
        records = []
        def observe(fun,y0,t,args,kw):
            calls = [0]
            def rhs(*a):
                calls[0] += 1
                return fun(*a)
            with warnings.catch_warnings(record=True) as ws:
                warnings.simplefilter('always')
                sol,info = odeint(rhs,y0,t,args=args,full_output=True,**kw)
            if info['message'] != 'Integration successful.' or ws:
                raise RuntimeError(name+' unexpectedly failed or warned')
            if not (info['nfe'][-1] > 0 and info['nst'][-1] > 0 and info['nfe'][-1] == calls[0]):
                raise RuntimeError(name+' has invalid current counters')
            if mode == 'exact':
                records.append({'counts':{k:rle([int(v) for v in info[k]]) for k in ('nfe','nst','nje','nqu','mused')},
                                'rows':[[float(v).hex() for v in row] for row in sol],
                                'message':info['message']})
            else:
                # F19's distinct kernel sanity bands are the numeric owner's
                # decision; no other fixture's band is widened.
                band, jband = (0.25,0.60) if name == 'F19' else (0.05,0.25)
                for key in ('nfe','nst','nje'):
                    check(name+' '+key,[int(info[key][-1])],jband if key == 'nje' else band,2 if key == 'nje' else 0)
                print(name,'current counters',True,info['message'])
            check_values(name,sol,t,references)
            if name == 'F8':
                attractor_check(sol,t)
            return sol
        F.solve(name,odeint,observe)
        if mode == 'exact':
            print(name,'exact',json.dumps(rle(records),separators=(',',':')))
    if include_lu:
        lu_gate()


def lu_gate():
    try:
        from scipy._lsoda import _getrf,_getrs
        target = True
    except ImportError:
        from scipy.linalg.lapack import dgetrf,dgetrs
        target = False
    for number,(n,a,b) in enumerate(lu_inputs()):
        # 100 seeded matrices for each n=1..5 plus the subnormal control.
        if number < 1000 and number % 2:
            continue
        if target:
            piv,info = _getrf(a,n)
            _getrs(a,piv,b,n)
        else:
            lu,piv,info = dgetrf(np.array(a).reshape(n,n,order='F'))
            x,status = dgetrs(lu,piv,np.array(b))
            if status:
                raise RuntimeError('Reference LU solve failed')
            a,b = lu.ravel(order='F').tolist(),x.tolist()
        if info:
            raise RuntimeError('Singular frozen LU input')
        print('LU pivots',number,[int(v) for v in piv])
        check('LU factors '+str(number),a,1e-12,1e-12)
        check('LU solution '+str(number),b,1e-12,1e-12)
        if number == 1000:
            print('subnormal LU',[float(v).hex() for v in b])
    # Issue #5015: a pivot below DBL_MIN leaves the column under it unscaled
    # (DBL_MIN itself scales). Compared bit for bit, factors only.
    tiny,nan,inf = 2.2250738585072014e-308,float('nan'),float('inf')
    for a in ([-1e-310,1e-311,0.,1.],[tiny,5e-309,0.,1.],[math.nextafter(tiny,0.),1e-311,0.,1.],
              [5e-324,5e-324,0.,1.],[-5e-324,-5e-324,0.,1.],[1e-310,-0.,0.,1.],[-1e-310,0.,0.,1.],
              [1e-310,nan,0.,1.],[1e-310,1e-312,inf,1.],[nan,1.,0.,1.],
              [1e-310,1e-311,-1e-312,0.,1.,0.,0.,0.,1.],[1.,2.,0.,1e-310,3e-310,1e-311,0.,1.,1.],
              [1e-310,1e-311,2e-311,3e-311,1.,2.,3.,4.,0.,1.,0.,0.,0.,0.,1.,0.]):
        n = math.isqrt(len(a))
        if target:
            piv,info = _getrf(a,n)
        else:
            lu,piv,info = dgetrf(np.array(a).reshape(n,n,order='F'))
            a = lu.ravel(order='F').tolist()
        print('subnormal pivot LU',[int(v) for v in piv],int(info),[float(v).hex() for v in a])
    # A subnormal pivot that needs a row interchange swaps only the columns
    # right of it (PR #8660 review); with the solve, kernel-independent cases.
    s = 5e-324
    for a,b in (([s,2*s,s,1.],[s,1.]),
                ([0.,-0.,tiny,1e-323,-0.,3.5e-323,1e-300,tiny,.5],[1.,2.,3.]),
                ([1.,tiny,-0.,s,1e-300,0.,1.5e-323,tiny,.5,-0.,s,0.,.5,1.5e-323,1e-300,1e-300],[1.,-1.,2.,.5]),
                ([.5,-s,2*s,s,-1e-310,-3.,3.5e-323,-0.,-0.,-0.,-1e-310,-0.,tiny,4.,-3.,-3.,tiny,-0.,-s,-1e-310,
                  -3.,-0.,1.,0.,-3.],[1.,0.,-1.,2.,3.])):
        n = math.isqrt(len(a))
        if target:
            piv,info = _getrf(a,n)
            _getrs(a,piv,b,n)
        else:
            lu,piv,info = dgetrf(np.array(a).reshape(n,n,order='F'))
            x,status = dgetrs(lu,piv,np.array(b))
            a,b = lu.ravel(order='F').tolist(),x.tolist()
        print('subnormal pivot swap LU',[int(v) for v in piv],int(info),[float(v).hex() for v in a],
              [float(v).hex() for v in b])


def wrapper_checks():
    # Known failing output positions are explicit. Uninitialized oracle slots
    # are never read; the Sagebrush-only deterministic fill is tested in node.
    # Intermediate tcrit=[1.5,1.7] continuation is target-only in
    # test/scipy-integrate.test.ts: SciPy repeats a stale row instead.
    cases = [('ixpr',dict(ixpr=2),[0.,1.],1,'stale'),
             ('mxhnil',dict(mxhnil=-1),[0.,1.],1,'stale'),
             ('accuracy',dict(rtol=1e-20,atol=1e-20),[0.,1.],1,'stale'),
             ('mxstep',dict(mxstep=1),[0.,1.,2.],1,'current'),
             ('mxordn',dict(mxordn=0),[0.,1.],1,'stale')]
    for name,kw,t,at,path in cases:
        calls=[0]
        def decay(y,t):
            calls[0] += 1
            return [-y[0]]
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter('always');sol,info=odeint(decay,[1.],t,full_output=True,**kw)
        print(name,info['message'],[(w.category.__name__,str(w.message)) for w in ws],
              [float(v).hex() for v in sol[at]],info['lenrw'],info['leniw'],calls[0],int(info['nfe'][at-1]))
        if path == 'stale':
            print(name,'previous row',bool(np.array_equal(sol[at],sol[at-1])))
        else:
            print(name,'current callbacks',bool(info['nfe'][at-1] == calls[0]))
            # Decay's accepted state is at its own tcur, not requested tout.
            exact=np.exp(-info['tcur'][at-1])
            print(name,'accepted row',bool(abs(sol[at,0]-exact) <= 1e-6))
    # All itol modes, descending/repeated/single grids, Dfun convention and
    # tcrit's descending rule use deterministic complete outputs.
    for kw in ({},{'rtol':[1e-8,2e-8]},{'atol':[1e-8,2e-8]},
               {'rtol':[1e-8,2e-8],'atol':[1e-8,2e-8]}):
        sol,info=odeint(lambda y,t:[-y[0],-2*y[1]],[1.,1.],[0.,.5,1.],full_output=True,**kw)
        print('itol',kw,[[float(v).hex() for v in row] for row in sol],info['nfe'].tolist())
    # tcrit's descending master-parity bound deliberately differs from
    # SciPy and has its own target-only test, outside oracle count parity.
    for t,kw in (([2.,1.,0.],{'h0':-0.001}),([0.,0.,1.,1.,2.],{}),([2.],{})):
        sol,info=odeint(lambda y,t:[-y[0]],[1.],t,full_output=True,**kw)
        print('time controls',[[float(v).hex() for v in row] for row in sol],info['message'])
    # A tcrit between outputs (#4324): SciPy clips the first output's steps
    # at tcrit=1.5 although 1.5 is not an output, then continues with itask=1.
    calls=[]
    def ramp(y,t):
        calls.append(t)
        return [1.]
    sol,info=odeint(ramp,[0.],[0.,1.2,1.6],tcrit=[1.5],full_output=True)
    print('tcrit between outputs',[[float(v).hex() for v in row] for row in sol],
          [float(v).hex() for v in info['tcur']],info['nst'].tolist(),info['nfe'].tolist(),
          info['nje'].tolist(),float(max(calls)).hex(),len(calls),info['message'])
    # A grid whose every time is t0 returns y0 rows before any callback runs
    # (LSODA's istate=1, tout == t return), also past its five-repeat count
    # and with Dfun, tcrit, tfirst or h0. 1/t raises if func or Dfun is ever
    # evaluated at t0=0. SciPy leaves the info counters uninitialized here.
    calls=[0,0]
    def pole(y,t):
        calls[0] += 1
        return [1/t]
    def pole_jac(y,t):
        calls[1] += 1
        return [[1/t]]
    for t,kw in (([0.,0.,0.],{}),([0.]*7,{}),([0.,0.,0.],{'Dfun':pole_jac}),
                 ([0.,0.,0.],{'tcrit':[0.]}),([0.,0.,0.],{'tfirst':True}),
                 ([0.,0.,0.],{'h0':-1.})):
        calls[:]=[0,0]
        fun = (lambda t,y:pole(y,t)) if kw.get('tfirst') else pole
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter('always');sol,info=odeint(fun,[1.],t,full_output=True,**kw)
        print('repeated-only grid',len(t),sorted(kw),[[float(v).hex() for v in row] for row in sol],
              info['message'],[(w.category.__name__,str(w.message)) for w in ws],calls)
    def f(y,t):
        return [-1000*y[0]+2*y[1],-y[1]]
    for col in (0,1):
        jac = (lambda y,t:[[-1000.,2.],[0.,-1.]]) if not col else (lambda y,t:[[-1000.,0.],[2.,-1.]])
        sol,info=odeint(f,[1.,1.],[0.,.1,1.],Dfun=jac,col_deriv=col,full_output=True)
        print('Dfun',col,[[float(v).hex() for v in row] for row in sol],info['nfe'].tolist(),info['nje'].tolist())
    for kw in ({'args':[]},{'Dfun':1},{'mxordn':-1},{'mxords':-1},
               {'rtol':[1e-8,2e-8]},{'mxstep':1.5},{'col_deriv':.5},
               {'full_output':.5},{'hmax':'1.0'},{'hmin':'1.0'}):
        try:
            odeint(lambda y,t:[-y[0]],[1.],[0.,1.],**kw)
        except Exception as exc:
            print('wrapper rejects',kw,type(exc).__name__,str(exc))
        else:
            raise RuntimeError('Invalid wrapper input accepted: '+str(kw))
    # A complex RHS: an array (or an __array__ result) is refused, NumPy
    # complex scalars in any container are cast with ComplexWarning by their
    # own value, a Python complex is refused, even one np.complex128 has
    # converted, and an earlier bad element raises before a later warning.
    class R(np.complex128):
        real = property(lambda self: 5.0)
    class F(np.complex128):
        def __float__(self):
            return 3.0
    class L(list):
        pass
    class T(tuple):
        pass
    class S:
        def __init__(self, v):
            self.v = v
        def __len__(self):
            return len(self.v)
        def __getitem__(self, i):
            return self.v[i]
    class A:
        def __init__(self, a):
            self.a = a
        def __array__(self, dtype=None, copy=None):
            return self.a
    c, z = np.complex128(1+2j), 1+2j
    np.complex128(z)
    for name,f in (('ndarray',lambda y,t:np.array([1+2j])),('np list',lambda y,t:[c]),
                   ('np scalar',lambda y,t:c),('py list',lambda y,t:[1+2j]),
                   ('converted alias',lambda y,t:z),('converted alias list',lambda y,t:[z]),
                   ('converted alias tuple',lambda y,t:(z,)),('real override',lambda y,t:R(1+2j)),
                   ('real override list',lambda y,t:[R(1+2j)]),('float override list',lambda y,t:[F(1+2j)]),
                   ('list subclass',lambda y,t:L([c])),('tuple subclass',lambda y,t:T((c,))),
                   ('sequence',lambda y,t:S([c])),('nested list',lambda y,t:[[c]]),('nested tuple',lambda y,t:((c,),)),
                   ('__array__ complex',lambda y,t:A(np.array([1+2j]))),
                   ('__array__ object',lambda y,t:A(np.array([1.],dtype=object)))):
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter('always')
            try:
                sol=odeint(f,[1.],[0.,1.])
            except (TypeError,ValueError,RuntimeError) as exc:
                print('complex RHS',name,type(exc).__name__,str(exc) if 'Cannot cast' in str(exc) else '',
                      sorted({w.category.__name__ for w in ws}))
            else:
                print('complex RHS',name,sol.tolist(),sorted({w.category.__name__ for w in ws}))
    # NumPy's discovery: __array__ is asked for float64, a list or tuple
    # subclass or another sequence is iterated, a shape mismatch is refused
    # before any warning, and a complex subclass's own __float__ is used.
    class AD:
        def __array__(self, dtype=None, copy=None):
            return np.array([2.] if dtype is None else [3.], dtype=dtype)
    class AV:
        def __array__(self, dtype=None, copy=None):
            return np.array([2.], dtype=dtype)
    class PC(complex):
        def __float__(self):
            return 3.0
    class LI(list):
        def __iter__(self):
            return (2*x for x in super().__iter__())
    class TI(tuple):
        def __iter__(self):
            return (2*x for x in super().__iter__())
    class SI(S):
        def __iter__(self):
            return (2*x for x in self.v)
    for name,f,y0 in (('__array__ dtype',lambda y,t:AD(),[1.]),('complex subclass list',lambda y,t:[PC(1+2j)],[1.]),
                      ('iterated list subclass',lambda y,t:LI([c]),[1.]),('iterated tuple subclass',lambda y,t:TI((c,)),[1.]),
                      ('iterated sequence',lambda y,t:SI([c]),[1.]),('vector element',lambda y,t:(c,AV()),[1.,1.])):
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter('always')
            try:
                sol=odeint(f,y0,[0.,1.])
            except (TypeError,ValueError,RuntimeError) as exc:
                print('complex RHS',name,type(exc).__name__,sorted({w.category.__name__ for w in ws}))
            else:
                print('complex RHS',name,sol.tolist(),sorted({w.category.__name__ for w in ws}))
    for first in (1+2j,'bad'):
        with warnings.catch_warnings():
            warnings.simplefilter('error',np.exceptions.ComplexWarning)
            try:
                odeint(lambda y,t:(first,np.complex128(3+4j)),[1.,1.],[0.,1.])
            except Exception as exc:
                print('complex RHS earlier',repr(first),type(exc).__name__)
    # One warning location, whatever the container, within scipy.integrate.
    calls=[0]
    def alternate(y,t):
        calls[0] += 1
        return c if calls[0] % 2 else [c]
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter('default')
        print('complex RHS alternate',odeint(alternate,[1.],[0.,1.]).tolist(),[w.category.__name__ for w in ws])
    with warnings.catch_warnings():
        warnings.filterwarnings('error',module=r'^scipy\.integrate($|\.)')
        try:
            odeint(lambda y,t:[c],[1.],[0.,1.])
        except Exception as exc:
            print('complex RHS scoped filter',type(exc).__name__)
        else:
            print('complex RHS scoped filter','no error')

def analytic_checks():
    # Frozen analytic convergence contract: each error is at most ten times
    # live SciPy's, and the fitted log-log slope is independently bounded.
    tolerances = (1e-4,1e-6,1.49012e-8,1e-10)
    for name in ('F9','F15','F14','F11'):
        fun,y0,t,args,kw,mode = F.fixture(name)
        if name == 'F11':
            t = np.linspace(0,6,601)
        expected = np.array([[math.sin(float(v)),math.cos(float(v))] for v in t]) if name == 'F15' else np.array([[math.exp(-float(v)) if name == 'F9' else math.cos(float(v))] for v in t])
        errors = []
        for tol in tolerances:
            sol = odeint(fun,y0,t,args=args,rtol=tol,atol=tol)
            error = float(np.max(np.abs(sol - expected)))
            if not math.isfinite(error) or error <= 0:
                raise RuntimeError(name+' invalid analytic error')
            errors.append(error)
            # Since errors are nonnegative, |got-ref| <= 9*ref implements
            # got <= 10*ref without requiring an artificial lower bound.
            check(name+' analytic '+str(tol),[error],9.0)
        x,y = [math.log10(v) for v in tolerances],[math.log10(v) for v in errors]
        xm,ym = sum(x)/len(x),sum(y)/len(y)
        slope = sum((a-xm)*(b-ym) for a,b in zip(x,y))/sum((a-xm)**2 for a in x)
        accepted = 0.75 <= slope <= 1.25
        print(name,'analytic slope accepted',accepted)
        if not accepted:
            raise RuntimeError(name+' analytic convergence slope outside frozen band')


def attractor_check(sol,times):
    z = sol[times >= 100,2]
    mean,variance = float(np.mean(z)),float(np.var(z))
    accepted = abs(mean-23.558) <= .02*23.558 and abs(variance-74.21) <= .02*74.21
    print('F8 attractor statistics',accepted)
    if not accepted:
        raise RuntimeError('F8 attractor statistics outside frozen band')
