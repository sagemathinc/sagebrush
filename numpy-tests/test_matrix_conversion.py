"""A numpy.matrix given to NumPy's functions that make arrays, and beside it in like=: what it is converted to, its
class, whose memory the result has; and those functions' neighbouring answers without a matrix.
"""
import warnings

import numpy as np

warnings.simplefilter("ignore")
m = np.matrix([1])
n = np.matrix([[1, 2], [3, 4]])


class A:
    def __array__(self, dtype=None, copy=None):
        return np.array([16777217], dtype=dtype or np.float32)


class S(np.matrix):
    pass


class Args(np.matrix):
    def __array_function__(self, f, types, args, kw):
        return f.__name__, [t.__name__ for t in types], args, sorted(kw.items())


class Count(np.matrix):
    def __array_function__(self, f, types, args, kw):
        return kw.get("count", -1)


class NoneOf(np.matrix):
    __array_function__ = None


def show(r):
    if isinstance(r, (np.ndarray, np.matrix)):
        return "%s %s %s %s %s" % (type(r).__name__, r.dtype, r.shape, r.strides, np.asarray(r).tolist())
    return repr(r)


def run(title, *lines, message=False):
    print("#", title)
    for line in lines:
        try:
            print(line, "->", show(eval(line, dict(globals(), i=np.array([1]), q=np.matrix([[1, 2]])))))
        except Exception as e:
            print(line, "->", type(e).__name__, *([e] if message else []))

run("the dtype asked for is asked of the items' own __array__",
    "np.array([A()], int, like=m)", "np.array([A()], int)", "np.array([A(), A()], np.float64, like=m)", "np.array((A(),), int, like=i)",
    "np.array([[A()], [A()]], np.int64, ndmax=3)", "np.array([A()], int, ndmax=5)", "np.array([A()], complex, like=m)", "np.array([A()], like=m)",
    "np.array([A()], np.float32, ndmax=2)", "np.array([A()], bool, like=m)", "np.array([[A(), A()]], object, like=m)", "np.array([A()], object, ndmax=1).shape",
    "np.array([A()], 'foo', ndmax=2)", "np.array([[1, 2], [3]], int, like=m)", "np.array([[1, 2]], int, ndmax=1)", "np.array([[1, 2], [3]], object, ndmax=1).shape")

run("like's __array_function__ is given the arguments as the call has them",
    "np.fromiter([1], int, count=1, like=Count([1]))", "np.fromiter([1], int, 1, like=Count([1]))", "np.fromiter([1], int, like=Count([1]))",
    "np.fromiter([1], int, count=1, like=Args([1]))", "np.fromiter([1], dtype=int, count=1, like=Args([1]))", "np.fromiter(iter=[1], dtype=int, like=Args([1]))",
    "np.fromiter([1], int, 1, like=Args([1]))", "np.fromiter([1], int, like=NoneOf([1]))", "np.zeros(1, like=NoneOf([1]))", "np.ones(1, like=NoneOf([1]))",
    "np.array([1], like=NoneOf([1]))", "np.asarray([1], like=NoneOf([1]))", "np.fromiter([1], int, like=m)", "np.fromiter([1], int, like=3)", "np.fromiter([1], int, like=None)")
run("fromiter's arguments", "np.fromiter()", "np.fromiter([1])", "np.fromiter(dtype=int)", "np.fromiter([1], int, 1, None)", "np.fromiter([1], int, 1, None, None)",
    "np.fromiter([1], int, foo=1)", "np.fromiter([1], int, iter=[2])", "np.fromiter([1], int, 1, count=1)", "np.fromiter(iter=[1, 2], dtype=float, count=1)", "np.fromiter.__name__", message=True)

run("a matrix that needs no conversion is itself, and one that does keeps its class",
    "np.asanyarray(m, like=m) is m", "np.asanyarray(m) is m", "np.asanyarray(m, m.dtype) is m", "np.asanyarray(m, int, 'C') is m", "np.asanyarray(m, copy=False) is m",
    "np.asanyarray(m, device='cpu') is m", "np.asanyarray(m, copy=True) is m", "np.asanyarray(m, float) is m", "np.asanyarray(m, float)", "np.asanyarray(n, order='F')",
    "np.asanyarray(n.T, order='C')", "np.asanyarray(m, float, copy=False)", "np.asanyarray(m, order='X')", "np.asanyarray(m, device='x')", "np.asanyarray(m, 'foo')",
    "np.asanyarray(S([1]), like=m)", "np.asanyarray(S([1]))", "np.asanyarray(S([1]), float)", "np.array(S([1]), subok=True)", "np.array(S([1]), float, subok=True)",
    "np.array(S([1]))", "np.array(m, subok=True, copy=None) is m", "np.array(m, subok=True, copy=False) is m", "np.array(m, subok=True, copy=None, ndmin=2) is m",
    "np.array(m, subok=True) is m", "np.array(n, subok=True)", "np.array(m, subok=True, ndmin=3)", "np.array(m, subok=True, ndmax=1, like=m)", "np.array(m, subok=True, ndmax=1)",
    "np.array(m, float, subok=True, ndmax=1)", "np.array(m, ndmax=1)", "np.array(m, float, ndmax=1)", "np.array([m], subok=True)")


class Named(np.matrix):
    def __array_finalize__(self, obj):
        super().__array_finalize__(obj)
        self.name = getattr(obj, "name", "none")


x = Named([[1, 2]])
x.name = "x"
run("the class's own __array_finalize__ is called", "np.asanyarray(x, float).name", "np.asanyarray(x) is x", "np.array(x, subok=True).name")

run("the array of a matrix is a view of its memory, and has no data of its own",
    "np.asarray(m, like=m).flags.owndata", "np.asarray(n).flags.owndata", "np.asarray(n).base is None", "np.asarray(n) is np.asarray(n)", "np.shares_memory(np.asarray(n), n)",
    "np.array(n).flags.owndata", "np.array(n, copy=None).flags.owndata", "np.asarray(n, float).flags.owndata", "n.A.flags.owndata", "n.A is n.A", "n.flags.owndata",
    "n.base", "np.matrix(np.array([[1]])).flags.owndata", "np.matrix(np.array([[1]]), copy=False).flags.owndata", "np.matrix('1 2').flags.owndata",
    "np.asmatrix([[1]]).flags.owndata", "np.asmatrix(i).flags.owndata", "(q.A.__setitem__((0, 0), 9), q.tolist())", "(np.asarray(q).__setitem__((0, 0), 9), q.tolist())",
    "(np.array(q).__setitem__((0, 0), 9), q.tolist())")

run("lists of matrices, for strings and for objects with ndmax",
    "np.array([m, m], str, like=m)", "np.array([m, m], str)", "np.array([m], str)", "np.array([m, m], 'U1')", "np.asarray([m, m], str)", "np.array([m[0], m[0]], str)",
    "np.array([np.matrix([[1.5, 2]]), np.matrix([[3, 4]])], str)", "np.array([m, 'abc'], str)", "np.array([m, m], str, ndmax=2)",
    "np.array([m, np.matrix([1, 2])], object, ndmax=1, like=m).shape", "np.array([m, np.matrix([1, 2])], object, ndmax=1).shape", "type(np.array([m, np.matrix([1, 2])], object, ndmax=1)[0])",
    "np.array([m, np.matrix([1, 2])], object)", "np.array([m, np.matrix([1, 2])], object, ndmax=2)", "np.array([m, m], object, ndmax=1).shape", "np.array((m, m), object, ndmax=1)[1] is m",
    "np.array([m, m], object, ndmax=2).shape", "np.array([m, m], object, ndmax=3).shape", "np.array([m, m], object).shape", "np.array([[m, m]], object, ndmax=2)[0, 0] is m",
    "np.array([m, [1, 2]], object, ndmax=1).shape", "np.array(m, object, ndmax=0)", "np.array([m, m], int, like=m)", "np.array([m, np.array([[2]])], like=m)", "np.array([m, np.array([2])], int, like=m)")

run("frombuffer reads a matrix's memory",
    "np.frombuffer(m, int, like=m)", "np.frombuffer(m, int)", "np.frombuffer(n, int)", "np.frombuffer(n, int, 2, 8)", "np.frombuffer(n.T, int)", "np.frombuffer(m.T, int)",
    "np.frombuffer(np.matrix([[1.5]]))", "np.frombuffer(S([1]), int)", "(np.frombuffer(q, int).__setitem__(0, 9), q.tolist())")

run("a matrix among fromiter's items is an array there",
    "np.fromiter([m], int, like=m)", "np.fromiter([m], int)", "np.fromiter([m], float)", "np.fromiter([m], complex)", "np.fromiter([m], bool)", "np.fromiter([q], bool)",
    "np.fromiter([m], object)[0] is m", "np.fromiter([m], 'U3')", "np.fromiter(m, int)", "np.fromiter(n, int)", "np.fromiter(n, bool)", message=True)

run("a matrix is no dtype",
    "np.zeros(1, dtype=m, like=m)", *["np.%s, dtype=m)" % f for f in ("zeros(1", "ones(1", "empty(1", "full(1, 1", "array([1]", "asarray([1]", "arange(3", "eye(2", "identity(2")],
    "np.dtype(m)", "np.dtype(S([1]))", "np.array([1]).astype(m)", "np.fromiter([1], m)", "np.frombuffer(b'12345678', m)", "np.promote_types(m, int)", "np.issubdtype(m, int)",
    "np.can_cast(m, int)", "np.can_cast(m, np.int8)", "np.result_type(m, 1.5)", "np.dtype(np.matrix)", "np.dtype(np.float64(1))", message=True)

run("np.full of an array without elements reads no value",
    "np.full(0, None, int, like=m)", *["np.full(%s)" % a for a in ("0, None, int", "0, None, float", "(2, 0), None, int", "0, None, np.uint8", "0, None, complex", "0, None, bool",
    "0, None, 'U3'", "0, 'x', int", "0, 'x', float", "0, b'x', int", "0, 'x', bool", "0, {}, int", "(0, -1), None, int", "-1, None, int", "1, None, int", "1, 'x', int", "1, '7', int", "1, None, float")])

run("fromiter's array of no items has its type's stride",
    "np.fromiter([], int, like=m).strides", *["np.fromiter(%s).strides" % a for a in ("[], int", "[], float", "[], bool", "[], object", "[], complex", "[], 'U3'", "[], int, 0", "[1], int, 0", "[1], int, -5", "[1], int")],
    "np.fromiter([], int)", "np.fromiter([], int).flags.owndata", "np.fromiter([], int).base", "np.fromiter([], int).flags.writeable", "np.fromiter([], 'U3')", "np.fromiter([], int).sum()",
    "np.concatenate([np.fromiter([], int), np.fromiter([1], int)])", "np.append(np.fromiter([], float), 1)")

run("asfortranarray of a list has the order's strides on axes of length 1 too",
    "np.asfortranarray([[1, 2]], like=m).strides", *["np.asfortranarray(%s).strides" % a for a in ("[[1, 2]]", "[[1], [2]]", "[[[1, 2]]]", "[[1.5, 2]], int", "[['a', 'b']]", "[[None, 1]]", "[1, 2]", "[]", "[[]]", "range(3)",
    "[[1, 2], [3, 4]]", "((1, 2), (3, 4))", "[[[1], [2]], [[3], [4]]]", "np.array([[1, 2]])", "np.arange(6).reshape(2, 3)", "n")],
    "np.asfortranarray(1)", "np.asfortranarray(m)", "np.asfortranarray(A())", "np.asfortranarray([[1, 2], [3, 4]], float)", "np.asfortranarray([[1, 2], [3, 4]]).flags.owndata", "np.asfortranarray([[1, 2], [3, 4]]).base")

run("a matrix is no shape", *["np.%s" % a for a in ("zeros(m, like=m)", "zeros(m)", "ones(m)", "empty(m)", "full(m, 1)", "zeros((2, m))", "zeros((m, 2))", "zeros(np.matrix([2, 3]))", "zeros(n)", "zeros(np.array([[1]]))")], message=True)
