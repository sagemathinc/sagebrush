# NEP 18: a type's __array_function__ answers NumPy's functions for the arguments their dispatchers name, a list's items
# and the outputs among them, and __array_ufunc__ the ufuncs that are functions here.
import numpy as np


def t(s):
    try:
        r = eval(s)
        print(s, "=", repr(r), type(r).__name__ if not isinstance(r, np.ufunc) else "ufunc")
    except Exception as e:
        print(s, "!", type(e).__name__, str(e)[:260])


class Duck:
    def __repr__(self):
        return "Duck()"

    def __array_function__(self, func, types, args, kwargs):
        return func.__module__, func.__name__, [x.__name__ for x in types], len(args), sorted(kwargs)

    def __array_ufunc__(self, ufunc, method, *args, **kwargs):
        return ufunc.__name__, method, len(args), sorted(kwargs)


class Tame(Duck):
    def __array_function__(self, func, types, args, kwargs):
        return "Tame", [x.__name__ for x in types]


class Shy:
    def __array_function__(self, func, types, args, kwargs):
        return NotImplemented


class Unwraps:
    def __init__(self, a):
        self.a = np.asarray(a)

    def __array_function__(self, func, types, args, kwargs):
        def bare(v):
            return v.a if isinstance(v, Unwraps) else [bare(w) for w in v] if isinstance(v, list) else v
        return "unwrapped", func(*map(bare, args), **{k: bare(v) for k, v in kwargs.items()})


d, a = Duck(), Tame()
for s in r'''np.sum(d)
np.max(d,axis=0)
np.amax(d)
np.round(d,2)
np.concatenate([d,[1]])
np.concat([[1],d],axis=0)
np.concatenate(([1],[2]),out=d)
np.where(d,1,2)
np.stack((d,))
np.block([[1,[d]]])
np.einsum("i",d)
np.linalg.norm(d)
np.linalg.solve([[1]],d)
np.linalg.multi_dot([d,d])
np.percentile(d,5)
np.percentile([1],5,weights=d)
np.clip([1],1,2,out=d)
np.clip([1],min=d)
np.lexsort((d,[1]))
np.lexsort(d)
np.select([[1]],[d])
np.piecewise([1],[d],[1])
np.interp(1,[1],d)
np.unwrap(d)
np.isclose(1,d)
np.allclose(d,1)
np.array_equal(d,d)
np.full_like(d,1)
np.zeros_like(d)
np.empty_like(d)
np.meshgrid(1,d)
np.modf(d)
np.frexp(1.,out=(None,d))
np.ldexp(1.,d)
np.vecdot(d,1)
np.vecdot(d,1,axis=0)
np.nextafter(1.,d)
np.spacing(d)
np.matvec(d,1,out=(d,))
np.logaddexp2(d,1)
np.heaviside(1,d)
np.isreal(d)
np.split(d,2)
np.nanmax(d)
np.tile(d,2)
np.copyto(d,1)
np.ravel(d)
np.linalg.svdvals(d)
np.lib.stride_tricks.sliding_window_view(d,2)
np.diff(d)
np.nan_to_num(d)
np.kron(d,1)
np.insert([1],0,d)
np.pad(d,1)
np.bincount(d)
np.dot(1,d)
np.inner(d,1)
np.vdot(1,d)
np.shape(d)
np.ndim(d)
np.size(d)
np.result_type(d,1)
np.can_cast(d,int)
np.common_type(d)
np.unravel_index(d,(2,2))
np.apply_along_axis(len,0,d)
np.fix(d)
np.real(d)
np.angle(d)
np.ix_(d)
np.average([1],weights=d)
np.cov([1],d)'''.split("\n"):
    t(s)
for s in r'''np.sum(Shy())
np.linalg.norm(Shy())
np.stack([Shy(), d])
np.sum(a=Shy())
np.concatenate([d, a])
np.concatenate([a, d])
np.concatenate([np.ones(1), d, d])
np.sum(np.ones(2), out=d)
np.sum(3)
np.sum()
np.sum([1], nope=1)
np.sum(Unwraps([1, 2]), axis=0)
np.vstack([Unwraps([1, 2]), [3, 4]])
np.linalg.solve(Unwraps([[2., 0], [0, 4]]), Unwraps([1., 2]))
np.max.__name__, np.amax.__name__, np.min.__name__, np.round.__name__, np.around.__name__
np.concat is np.concatenate
np.ndarray.reshape.__name__, np.ndarray.reshape.__qualname__, np.ndarray.max.__name__, np.ndarray.__contains__.__name__
np.mean.__wrapped__.__name__
np.split(d, 2)
np.nanmax([d])'''.split("\n"):
    t(s)
