# MATLAB's quad2d, integral2 and integral3 on the kernels of engine/algo-quadrature-quadgk, and integral and quadgk with
# waypoints, which are lib/_matlab_quadrature.py's.  quadrature_quadgk.expected has the integrals from closed forms and SciPy 1.18.1, rounded as
# here, and the counts of L. F. Shampine's paper on TwoD (Appl. Math. Comput. 202, 2008).
import math
import numpy as np
import _algos, _matlab_examples, _skltree
from _packs import quadrature_quadgk as side


def show(name, program, digits=8):
    """a line: the numbers a program prints, rounded, and what it says beside them"""
    text = _matlab_examples.run(program)
    out = []
    for word in text.split():
        try:
            v = float(word)
            if not math.isfinite(v):
                raise ValueError
        except ValueError:
            out.append(word)
        else:
            out.append("%.*g" % (digits, v + 0.0) if abs(v) > 1e-9 else "0")
    print(name + ":", " ".join(out))


P = "p=@(q) fprintf('%.17g ',real(q),imag(q));"
# where the integrand is infinite or has a kink at a waypoint, and narrow and wide ones on the whole line
show("root at a waypoint", P + "p(integral(@(x) 1./sqrt(abs(x-0.3)),0,1,'Waypoints',0.3))")
show("logarithm", P + "p(quadgk(@(x) log(abs(x-0.7)),1,0,'Waypoints',0.7))")
show("bell", P + "s=4.644651983175514; p(quadgk(@(x) exp(-(x/s).^2),-Inf,Inf,'Waypoints',[-s s]))")
show("wide bell", P + "s=12871.837017647482; p(quadgk(@(x) exp(-(x/s).^2),-Inf,Inf,'Waypoints',[-s s]))")
show("far peak", P + "p(integral(@(x) exp(-abs(x-250.5)*1e3),-Inf,Inf,'Waypoints',250.5))")
show("limits near the largest", P + "p(quadgk(@(x) exp(-x.^2),-Inf,Inf,'Waypoints',[-1e100 1e100]))")
show("contour", P + "p(integral(@(z) 1./z,1,1,'Waypoints',[1i,-1,-1i]))")
show("contour through a root", P + "p(integral(@(z) 1./sqrt(z),1,1+1i,'Waypoints',0+0i))")
show("array", P + "p(integral(@(x) [1 x;x^2 abs(x-0.3)],0,1,'ArrayValued',true,'Waypoints',0.3))")
show("long array", P + "q=integral(@(x) sin((1:900)*x/300),0,1,'ArrayValued',true,'Waypoints',0.5); p(sum(q)), p(numel(q))")
show("many intervals", P + "p(quadgk(@(x) sin(1e5*x),0,1,'MaxIntervalCount',1e9,'Waypoints',0.5))", 6)
show("too few", "q=quadgk(@(x) sin(1e4*x),0,1,'MaxIntervalCount',20,'Waypoints',0.5);")
# (doubles beside 0.3 can't resolve it, and the error estimate can't see that)
show("too steep", "q=integral(@(x) abs(x-0.3).^-0.7,0,1,'Waypoints',0.3); fprintf('%d',abs(q-(0.3^0.3+0.7^0.3)/0.3)<1e-3)")
# two and three variables
# (over 0 < y < x < 2: 6 log(2) + pi - 6)
F = P + "f=@(x,y) log(x.^2+y.^2); g=@(x) x; "
show("triangle", F + "p(quad2d(f,0,2,0,g)), p(integral2(f,0,2,0,g)), p(integral2(f,0,2,0,g,'Method','tiled'))", 5)
# (1/sqrt(r) over the half of a cardioid, r < 1 + cos(t): 16 sqrt(2)/9)
show("polar", P + "p(quad2d(@(t,r) r./sqrt(r),0,pi,0,@(t) 1+cos(t)))")
show("bound", "[q,e]=quad2d(@(x,y) x.*y,0,1,0,1); fprintf('%d %s',e>=0 & e<=1e-5,class(quad2d(@(x,y) x.*y,single(0),1,0,1)))")
show("matrices", P + "p(quad2d(@(x,y) ones(size(x))*isequal(size(x),[14 14])*(x(1,1)==x(2,1))*(y(1,1)==y(1,2)),0,1,0,1))")
show("quarter plane", P + "p(integral2(@(x,y) exp(-x-2*y),0,Inf,0,Inf))", 6)
show("complex", P + "p(integral2(@(x,y) exp(1i*(x+y)),0,1,0,1)), p(quad2d(@(x,y) exp(1i*(x+y)),0,1,0,1))")
# (4/3 + 2 (e - 1/e))
show("solid", P + "p(integral3(@(x,y,z) x.^2.*y+exp(z),0,1,0,2,-1,1,'Method','tiled'))")
show("cancelling", P + "p(round(1e4*integral2(@(x,y) sin(40*x).*abs(y-0.37),0,1,0,1,'RelTol',1e-3)))")
show("kink inside", P + "p(integral2(@(x,y) abs(x-0.4321)+y,0,1,0,1))", 5)
show("too few calls", "q=quad2d(@(x,y) abs(x-y),0,1,0,1,'MaxFunEvals',20);")
show("in an integrand", P + "p(integral2(@(x,y) x.*y*quad2d(@(s,t) s.*t,0,1,0,1),0,1,0,1,'Method','tiled'))")
show("the same again", "f=@() quadgk(@(x) exp(x),0,1,'Waypoints',0.3); a=f(); integral2(@(x,y) x,0,1,0,1); fprintf('%d',a==f())")
for code in ("quad2d(@(x,y) x.*y,0,Inf,0,1)", "quad2d(@(x,y) 5,0,1,0,1)", "quad2d(@(x,y) x./0,0,1,0,1)", "quad2d(@(x,y) x,0,1,0)",
             "quad2d(@(x,y) error('mine'),0,1,0,1)", "integral2(@(x,y) x,0,Inf,0,1,'Method','tiled')", "integral2(@(x,y) x,0,1,@(x) x*NaN,1)",
             "integral(@(x) x,0,1,'Waypoints',2); fprintf('none')", "quad2d(@(x,y) x,0,1,0,1,'MaxFunEvals',0)", "quad2d(@(x,y) x,0,1,0,1,'FailurePlot',true)"):
    show("error", "try, %s; catch e, fprintf('%%s',e.message), end" % code)

# calls of the integrand, as the paper counts them (tolerance 1e-5 and 100 eps)
def calls(f, d, singular):
    n = [0]
    def g(X):
        n[0] += 1
        return side._parts(f(*X))
    _algos.call("quadrature", "quadgk_nested", (), (2, 3, 1e-5, 100 * 2.0 ** -52, 2000, singular, 0, 0, 1, 0, 0, d is not None, 1), (g, None, d))
    return n[0]
print("calls:", calls(lambda x, y: 1 / (1 - x * y), None, False), calls(lambda x, y: 1 / (1 - x * y), None, True),
      calls(lambda x, y: np.sqrt(x - y), lambda X: X[0].copy(), False), calls(lambda x, y: np.sqrt(x - y), lambda X: X[0].copy(), True))

# what a call says it needs is enough: each is started with the least memory that lets it start
def started(kernel, sizes, arrays, numbers, points):
    """whether a call that was started was refused later"""
    begun = [0]
    def f(X):
        begun[0] += 1
        if begun[0] > 400:
            raise StopIteration
        return points(X)
    pages = 20.0
    while True:
        _skltree._test_bound(int(pages) * 65536)
        try:
            _algos.room("quadrature", kernel, sizes, numbers)
            break
        except MemoryError:
            pages *= 1.02
    try:
        _algos.call("quadrature", kernel, arrays, numbers, (f, lambda X: np.zeros(X.shape[1]), lambda X: np.ones(X.shape[1])))
    except MemoryError:
        return begun[0] > 0
    except StopIteration:
        pass
    return False

def _cuts(size, last):
    """how many of size, 8 size, 64 size, .. are below last, at most"""
    return (math.log2(last) - math.log2(size)) / 3 + 2 if last > size else 0


def _pieces(p, cplx):
    """at least as many subintervals as the first step has (path.rs, real_path): 10, or 2 a segment, and the cuts beside a
    waypoint, at the length of the segment on its other side times 1, 8, 64, ...  p: the limits and waypoints in order"""
    n = 16.0 + 3 * len(p)
    if cplx:
        return n
    endless = math.isinf(p[0]) or math.isinf(p[-1])
    if math.isinf(p[0]) and math.isinf(p[-1]) and 0.0 not in p:
        p = sorted(p + [0.0])
    gaps = [y - x for x, y in zip(p, p[1:])]
    for i, x in enumerate(p):
        if math.isinf(x):
            continue
        left, right = gaps[i - 1] if i else math.inf, gaps[i] if i < len(gaps) else math.inf
        for own, other, there in ((right, left, i < len(gaps)), (left, right, i > 0)):
            size = min(other, 1.0) if endless else other
            if there and size > 0:
                n += _cuts(size, own / 2 if own < math.inf else max(abs(x), 1.0, 8 * other if other < math.inf else 0.0))
    return math.ceil(n)

late = 0
for most, dim, ways in ((650, 1, 0), (1193, 42, 0), (2000, 1, 3), (300, 40, 1), (20, 2000, 0), (8000, 1, 0), (900, 7, 200), (40, 1, 5000)):
    w = np.cumsum(np.full(ways, 1e-9)) if ways else None
    rough = lambda X: np.repeat(np.sin(1e5 * X[0]) + np.sqrt(abs(X[0] - 0.37)), 2 * dim)
    pieces = _pieces([0.0] + (w.tolist() if ways else []) + [1.0], False)
    late += started("quadgk", (ways,), (w,), (0, 0, 0, 1, 0, 0, 0, most, dim, 0, pieces), rough)
for variables, method, evals in ((2, 3, 300), (2, 2, 1), (3, 1, 3000), (3, 2, 1)):
    ends = (1, 0, 0, 1) + (0, 0, 0, 1) * (variables - 2)
    late += started("quadgk_nested", (), (), (variables, method, 0, 1e-13, evals, 1, 0, 0, 1, *ends), lambda X: side._parts(np.sqrt(abs(X[0] - X[-1]))))
_skltree._test_bound(None)
print("refused after the start:", late)
