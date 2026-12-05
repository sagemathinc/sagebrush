M = matrix(ZZ, [[1, 2], [3, 4]]); f = ZZ['x']([2, 1, 0, 0, 0, 3]); P = Partition([3, 1])
for name, g in [("M.nrows()/M.ncols()", lambda: M.nrows() / M.ncols()), ("~M.rank()", lambda: ~M.rank()), ("f.exponents()[1]/f.exponents()[2]", lambda: f.exponents()[1] / f.exponents()[2]),
                ("list(P)[0]/int(2)", lambda: list(P)[0] / int(2)), ("type(list(P)[0])", lambda: type(list(P)[0]).__name__), ("sorted(P)[0]/int(2)", lambda: sorted(P)[0] / int(2)), ("a,b=P; a/int(2)", lambda: (lambda t: t[0] / int(2))(tuple(P))),
                ("sum(P)/int(5)", lambda: sum(P) / int(5)), ("max(P)/int(2)", lambda: max(P) / int(2)), ("dict(f.dict())", lambda: [type(k).__name__ for k in dict(f.dict())]), ("type(M.list()[0])", lambda: type(M.list()[0]).__name__), ("type(list(M)[0][0])", lambda: type(list(M)[0][0]).__name__), ("type(next(iter(srange(3))))", lambda: type(next(iter(srange(3)))).__name__)]:
    try:
        r = g(); print(name, "->", type(r).__name__, repr(r), flush=True)
    except Exception as e:
        print(name, "-> EXC", type(e).__name__, flush=True)
