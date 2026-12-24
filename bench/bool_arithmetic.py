"""Bools in arithmetic: counting with sum() and +=, and comparisons, on a million items (#23494).

Run with a Sagebrush CLI, or CPython for reference: one line per loop, the best of five runs in milliseconds.  There is
no timing gate: compare runs made side by side.

    python3 bench/bool_arithmetic.py
"""
import time
N=1000000
bs=[i%3==0 for i in range(N)]
def t(f,k=5):
    b=9
    for _ in range(k):
        s=time.perf_counter(); f(); b=min(b,time.perf_counter()-s)
    return "%.1f"%(b*1e3)
def cnt():
    n=0
    for x in bs: n+=x
    return n
def cmp():
    n=0
    for x in bs:
        if x==1: n+=1
    return n
def gt():
    n=0
    for x in bs:
        if x>0: n+=1
    return n
def mul(): return [x*3 for x in bs]
def sb(): return [5-x for x in bs]
def gen(): return sum(x for x in bs)
ints=list(range(N))
def si(): return sum(ints)
def ai(): return [x+1 for x in ints]
fs=[i+0.5 for i in range(N)]
def af(): return [x+1 for x in fs]
for n,f in (("sum(bools)",lambda:sum(bs)),("sum(gen)",gen),("[x+1]",lambda:[x+1 for x in bs]),("n+=x",cnt),("x*3",mul),("5-x",sb),("x==1",cmp),("x>0",gt),("sum(ints)",si),("int+1",ai),("float+1",af)): print(n,t(f))
