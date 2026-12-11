# Audit B1538 (set methods with several operands) as CPython 3.14.10: iterators consumed only as far as needed,
# intersection_update atomic, difference_update live, set operands by their stored members and hashes, the member
# CPython keeps, the __eq__ CPython asks, iterators seeing in-place changes. test/set-audit.test.ts; the .out is CPython's.
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
def t1():
    i = iter([1, 2]); a = ({1}.issubset(i), next(i, None))
    j = iter([1, 1]); b = sorted({1}.intersection(j, j))
    return a, b
show("1 overconsume", t1)
def t2():
    s = {1, 2}; s.intersection_update([1], (1 if 2 in s else 0 for _ in [0])); r = set(s)
    s2 = {1, 2}
    try: s2.intersection_update([1], None)
    except TypeError: pass
    return r, s2
show("2 intersection_update", t2)
def t3():
    s = {1, 2}; s.difference_update((x for x in [1, 2] if x == 1 or 1 not in s), []); return s
show("3 difference_update", t3)
class S(set):
    def __iter__(self): yield 2
class F(frozenset):
    def __iter__(self): yield 2
show("5 set subclass", lambda: (sorted({1}.difference([], S([1]))), sorted(set().union(S([1]), [])), sorted(set().union(F([1]), [])), sorted({1}.intersection(S([1]))), {1}.issubset(S([1])), {2}.isdisjoint(S([1]))))
show("6 kept", lambda: (type(next(iter({1}.intersection({1.0}, {True})))).__name__, type(next(iter({1} & {True}))).__name__, type(next(iter({True} & {1, 5}))).__name__))
def t8():
    s = {1}; i = iter(s); s.intersection_update([], [])
    try: return next(i)
    except RuntimeError as e: return str(e)
show("8 stale", t8)
class K:
    def __init__(self, a): self.a = a
    def __hash__(self): return 42
    def __eq__(self, o): return self.a
show("9 eq direction", lambda: (len({K(True)}.difference({K(False)}, [])), len({K(True)} - {K(False)}), len({K(False)}.difference({K(True)}, []))))
def t10():
    s = {1}; i = iter(s); list(i); s.update([2], []); return next(i, None)
show("10 exhausted", t10)
class H:
    ok = True
    def __hash__(self):
        if not H.ok: raise ValueError('rehashed')
        return 5
    def __eq__(self, o): return self is o
def t11():
    x = H(); s = {x}; H.ok = False
    try: return len(s.union([], [])), len(s.copy()), len(s | set()), len(s & {x}), len(s - set()), len(s ^ set()), len(frozenset(s).union())
    finally: H.ok = True
show("11 rehash", t11)
show("issuperset/isdisjoint early", lambda: [(lambda i: ({1, 2}.issuperset(i), next(i, None)))(iter([1, 3, 2])), (lambda i: ({1}.isdisjoint(i), next(i, None)))(iter([2, 1, 5])), (lambda i: (set().issubset(i), next(i, None)))(iter([1, 2]))])
show("ops", lambda: (sorted({1, 2, 3} - {2}), sorted({1, 2} ^ {2, 3}), sorted({1, 2} | {3}), sorted({1, 2, 3}.symmetric_difference([3, 4])), sorted({1,2}.difference({1}, [2])), {1,2} <= {1,2,3}, {1}.intersection(), {1}.difference()))
def t12():
    s = {1, 2, 3, 4, 5, 6, 7, 8, 9}; s -= {1}; s &= {2, 3, 4}; s ^= {4, 10}; s |= {11}; return sorted(s)
show("inplace", t12)
def t13():
    s = {1, 2}; i = iter(s); s &= {1, 2}; return list(i)
show("inplace same size iter", t13)
