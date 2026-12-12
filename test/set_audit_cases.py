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
# (round 1: a live iterator keeps its position across an update that swaps the table; an operand 8 times larger
# intersected first; subset tests by stored hashes; the non-mutating symmetric difference asks the other set's member)
def drain_after(op):
    s = {1, 2, 3}
    it = iter(s); next(it)
    op(s)
    return list(it)
def ior(s): s |= set()
def isub(s): s -= set()
def ixor(s): s ^= set()
show("5 live iterator", lambda: [drain_after(f) for f in (lambda s: s.intersection_update(), ior, isub, ixor, lambda s: s.symmetric_difference_update({2, 20}))])
class LZ:
    def __hash__(self): return 0
    def __eq__(self, o): return False
class RZ:
    def __hash__(self): return 0
    def __eq__(self, o): return isinstance(o, LZ) or o is self
def diffupd(n):
    s = {LZ()}
    s.difference_update({RZ(), *range(1, n)})
    return len(s)
show("5 difference_update large operand", lambda: (diffupd(15), diffupd(16)))
class HX:
    bad = False
    def __hash__(self):
        if HX.bad: raise ValueError('rehashed')
        return 5
def subsets():
    x = HX(); a = {x}; b = frozenset([x])
    HX.bad = True
    try: return (a.issubset(b), a.issuperset(b), a <= b, a >= b)
    finally: HX.bad = False
show("5 subset stored hashes", subsets)
class LT:
    def __hash__(self): return 3
    def __eq__(self, o): return True
class RF:
    def __hash__(self): return 3
    def __eq__(self, o): return o is self
def symdiff():
    l, r = LT(), RF()
    s1 = {l}; s1 ^= {r}
    s2 = {l}; s2.symmetric_difference_update({r})
    return (len({l} ^ {r}), len({l}.symmetric_difference({r})), type(frozenset([l]) ^ {r}).__name__, len(s1), len(s2))
show("5 symmetric difference direction", symdiff)
# (final round: an intersection with an equal set keeps the table, so a live iterator goes on; a str and an equal str
# subclass instance with str's hash are one member, whichever set iterates)
def drain_after2(op):
    s = {1, 2, 3}
    it = iter(s); next(it)
    op(s)
    return list(it)
def iand(s): s &= {3, 2, 1}
show("6 equal-set intersection keeps the iterator", lambda: [drain_after2(f) for f in (iand, lambda s: s.intersection_update({3, 2, 1}))])
class Text(str):
    def __hash__(self): return super().__hash__()
    def __eq__(self, other): return super().__eq__(other)
show("6 str and str subclass", lambda: ({'a'} ^ {Text('a')}, {'a'}.symmetric_difference({Text('a')}), {'a'}.difference(set(), {Text('a'), *range(1, 16)}), {'a'}.difference(set(), {Text('a'), *range(1, 15)}), 'a' in {Text('a')}))
# (final check: a key whose __eq__ clears the container during a str lookup: no stale entry kept)
class TextClear(str):
    def __hash__(self): return super().__hash__()
    def __eq__(self, other):
        box[0].clear()
        return super().__eq__(other)
box = [None]
def clear_assign():
    c = {TextClear('a'): 1}; box[0] = c
    c['a'] = 2
    return (c.get('a'), list(c.values()), len(c))
def clear_discard():
    c = {TextClear('a')}; box[0] = c
    c.discard('a')
    return ('a' in c, len(c))
show("7 __eq__ clears during a str lookup", lambda: (clear_assign(), clear_discard()))
# (re-check: __eq__ that clears and re-inserts during a str lookup: the lookup restarted, as CPython's, so no duplicate
# or stale key is left)
class TextSwap(str):
    def __hash__(self): return super().__hash__()
    def __eq__(self, other):
        c = box[0]
        if isinstance(c, set):
            c.clear(); c.add(other)
        elif c[self] == 1:
            c.clear(); c[self] = 3
        return super().__eq__(other)
def swap_dict():
    c = {TextSwap('a'): 1}; box[0] = c
    c['a'] = 2
    del c['a']
    return (c.get('a'), len(c))
def swap_set():
    c = {TextSwap('a')}; box[0] = c
    c.discard('a')
    return ('a' in c, len(c))
def swap_get_pop():
    c = {TextSwap('a'): 1}; box[0] = c
    g = c.get('a')
    c2 = {TextSwap('a'): 1}; box[0] = c2
    return (g, c2.pop('a', 'missing'), len(c2))
show("re-inserted during a str lookup", lambda: (swap_dict(), swap_set(), swap_get_pop()))
