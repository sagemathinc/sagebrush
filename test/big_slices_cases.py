# Slice assignment and deletion of lists: 300,000 items at once, and every small slice.
N = 300000
R = list(range(N))


class L(list):
    pass


def show(*xs):
    print(*xs)


a = []; a[:] = range(N); show(len(a), a[-1], sum(a))
a = [1, 2, 3]; a[1:2] = R; show(len(a), a[:3], a[-2:], sum(a))
a = list(range(10)); a[5:5] = R; show(len(a), a[4:7], a[-6:])
a = R[:]; a[2:2] = a; show(len(a), a[:5], a[N:N+4], a[-1])
a = R[:]; a[:] = a; show(a == R)
a = R[:]; a[1:3] = (x for x in range(N)); show(len(a), a[:4], a[-1])
a = R[:]; a[N:] = R; show(a == R + R)
a = R[:]; a[5:N-5] = [7]; show(a)
a = L(); a[:] = R; show(type(a).__name__, a == R)
a = R[:]; del a[::2]; show(a == list(range(1, N, 2)))
a = R[:]; del a[::-3]; show(len(a), a[:4], a[-4:])
a = R[:]; del a[7:N-7:5]; show(len(a), a[:12], a[-9:], sum(a))
a = R[:]; it = iter(a); next(it); a[:] = R; show(next(it))

ends = [None, -9, -7, -6, -3, -1, 0, 1, 2, 5, 6, 7, 9]
total = []
for i in ends:
    for j in ends:
        for k in (None, 1, 2, 3, 7, -1, -2, -3, -7):
            a = list("abcdef"); del a[i:j:k]
            total.append("".join(a))
            if k in (None, 1):
                a = list("abcdef"); a[i:j:k] = "XY"
                total.append("".join(a))
show(" ".join(total))


# What is assigned: its iterator, its length hint and its errors, before the list changes.
def t(name, f):
    try: print(name,"->",f())
    except BaseException as e: print(name,"->",type(e).__name__,e)
class H:
    def __init__(s,d,h): s.d=iter(d); s.h=h
    def __iter__(s): return s
    def __next__(s): return next(s.d)
    def __length_hint__(s):
        if isinstance(s.h,Exception): raise s.h
        return s.h
class L(list):
    def __iter__(self): return iter(self[::2])
class LL(list):
    def __len__(self): raise ValueError("len")
class T(tuple):
    def __iter__(self): return iter((9,9))
class Bad:
    def __iter__(self): raise TypeError("mine")
class Bad2:
    def __iter__(self): return 5
class Bad3:
    __iter__=None
def asg(a,k,v):
    try: a[k]=v
    except BaseException as e: print(type(e).__name__,e,end=" ")
    return type(a).__name__,list.__repr__(a) if len(list.__repr__(a))<60 else (list.__len__(a),list.__getitem__(a,0),list.__getitem__(a,-1))
S=slice
for k in (S(None),S(None,None,2),S(1,3),S(3,1),S(None,None,-1)):
    for mk in (lambda:42, lambda:None, lambda:H([5,6],ValueError("bad")), lambda:H([5,6],-1), lambda:H([5,6],"x"), lambda:H([5,6],TypeError("te")), lambda:H([5,6],10), lambda:L([1,2,3,4]), lambda:T((1,2)), lambda:LL([1,2]), lambda:Bad(), lambda:Bad2(), lambda:Bad3(), lambda:{1:2,3:4}, lambda:"ab", lambda:(x for x in (1,2)), lambda:{5,6}, lambda:b"ab"):
        t(str(k)+str(type(mk()).__name__), lambda: asg([0,1,2,3],k,mk()))
for a in (L(range(6)),L(range(300000)),LL(range(4)),list(range(4)),list(range(20000))):
    for k in (S(None),S(1,3),S(None,None,-1),S(None,None,2)):
        t("self"+str(k), lambda: asg(a,k,a))
it=iter([2,3]); t("zero",lambda:asg([],S(None,None,0),it)); print(next(it,None))
def shrink(a,k,n,items):
    def g():
        del a[n:]
        yield from items
    return asg(a,k,g())
for k in (S(None),S(2,5),S(4,6),S(None,None,2),S(None,None,-1),S(5,1,-2)):
    for n in (0,1,3,5):
        t("shrink"+str(k)+str(n), lambda: shrink(list(range(6)),k,n,[7,8,9]))
def grow(a,k):
    def g():
        a.extend([50,51]); yield from (7,8,9)
    return asg(a,k,g())
for k in (S(None),S(2,5),S(None,None,2),S(-2,None)): t("grow"+str(k), lambda: grow(list(range(6)),k))
class I:
    def __init__(s,a): s.a=a
    def __index__(s): del s.a[2:]; return 1
a=list(range(6)); t("index",lambda: asg(a,S(I(a),4),[7,8,9]))
data=iter(range(150000)); t("big",lambda: asg([7],S(None),H(data,ValueError("bad hint"))))


class NoIter:
    def __next__(s): raise StopIteration


class Twice:
    def __init__(s, n): s.n = n
    def __iter__(s): print("iter", s.n); return Twice(s.n + 1)
    def __next__(s): raise StopIteration
    def __length_hint__(s): print("hint", s.n); return 1


class Gives:
    def __init__(s, it): s.it = it
    def __iter__(s): return s.it


class Z(zip):
    def __length_hint__(s): raise ValueError("zip hint")


for k in (S(None), S(None, None, 2)):
    t("noiter", lambda: asg([], k, Gives(NoIter())))
    t("twice", lambda: asg([], k, Twice(0)))
    t("zip", lambda: asg([1], k, Z([1, 2])))
