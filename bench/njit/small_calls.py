# What does marking cost a function that is over in no time? The time of one call, unmarked and marked.
# node dist/src/cli.js bench/njit/small_calls.py
import time
import numpy as np
from _njit import dispatcher as njit

A = np.array([1.0, 2.0, 3.5])


def square(x): return x * x
def add(x, y): return x * 2.0 + y
def branch(x): return x if x > 0 else -x
def four(a, b, c, d): return a + b * c - d
def first(a): return a[0]
def a_list(x): return [x]
def total(a): return a.sum()
def loop_of_3(x):
    s = 0
    for i in range(3):
        s += i * x
    return s
def refused_loop(x):
    s = []
    for i in range(3):
        s.append(i * x)
    return s
def array_of_3(a):
    s = 0.0
    for i in range(len(a)):
        s += a[i]
    return s


def runner(n):
    # (a caller of its own for every measurement: V8 compiles it for the one function it calls)
    names = ", ".join("abcd"[:n])
    space = {}
    exec(f"def run(f, v, count):\n    {names}{',' if n == 1 else ''} = v\n    for i in range(count): f({names})", space)
    return space["run"]


def best(f, args, count=20000):
    run, t = runner(len(args)), 1.0
    for _ in range(12):
        start = time.perf_counter()
        run(f, args, count)
        t = min(t, time.perf_counter() - start)
    return t / count * 1e9


print("| function | loop | unmarked, ns | marked, ns |\n| --- | --- | ---: | ---: |")
for f, *args in ((square, 7), (add, 1.5, 2), (branch, -3), (four, 1, 2, 3, 4), (first, A), (a_list, 3), (total, A),
                 (loop_of_3, 3), (refused_loop, 3), (array_of_3, A)):
    print(f"| {f.__name__} | {'yes' if 'loop' in f.__name__ or f is array_of_3 else 'no'} | {best(f, args):.0f} | {best(njit(f), args):.0f} |")
