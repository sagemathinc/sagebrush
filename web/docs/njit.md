<!-- description: How to make a Python loop over numbers and NumPy arrays run 10 to 80 times faster with @njit, with measured times, what is compiled and what is not, and how to see why. -->
# Faster loops with @njit

Python loops over numbers are slow, here and everywhere. If you write `@njit` above such a function, Sagebrush compiles it, and it often runs 10 to 80 times faster. The result stays the same.

## How to use it {#use}

In a Python notebook:

```python
from numba import njit
import math, numpy as np

@njit
def energy(x, y):
    s = 0.0
    for i in range(len(x)):
        for j in range(i):
            dx, dy = x[i] - x[j], y[i] - y[j]
            s += 1 / math.sqrt(dx * dx + dy * dy)
    return s

energy(np.random.rand(1000), np.random.rand(1000))
```

The first call compiles the function for the types of its arguments. That takes some milliseconds. The later calls are fast: this function runs about 19 times faster than without the mark. Only functions you mark are compiled.

In a Sage notebook, write `s = float(0)` for `s = 0.0`: there `0.0` is one of Sage's own real numbers, which are not compiled.

`numba` here is Sagebrush's own small version of the package, with the same decorators, so a program written for numba runs unchanged. There is one thread: `prange` is `range`.

## How much faster {#times}

| function | ordinary, ms | with `@njit`, ms | times faster |
| --- | ---: | ---: | ---: |
| add up an array | 5.07 | 0.224 | 22.7 |
| moving average | 16.4 | 0.941 | 17.4 |
| histogram | 126 | 1.37 | 92.3 |
| matrix product by three loops | 413 | 9.03 | 45.7 |
| heat equation on a grid | 1020 | 27.4 | 37.2 |
| prime numbers with a sieve | 724 | 11 | 65.6 |
| Julia set | 26.9 | 1.19 | 22.6 |
| Black-Scholes prices | 8.35 | 0.903 | 9.2 |
| Collatz sequences | 5.63 | 1.82 | 3.1 |
| `a[1:-1] = (a[:-2] + a[1:-1] + a[2:]) / 3` | 3.94 | 2.39 | 1.6 |
| power iteration with `a @ v` | 16.5 | 16.4 | 1.0 |

These times are from the command line version on a server with Intel processors (December 2026). Your computer will give other times, and similar ratios. All 63 functions are in [the full table](https://github.com/sagemathinc/sagebrush/blob/master/bench/njit/coverage.md), also those that gain nothing.

## What is compiled {#what}

- **Values:** ints, floats, bools, tuples of them, and NumPy arrays with one or two dimensions of float64, float32, int64, int32 or bool.
- **Code:** `for` over ranges and arrays, `while`, `if`, arithmetic, indexing and slices, `math` and common NumPy functions, operations on whole arrays, random numbers, and calls of other functions marked with `@njit`.

Not compiled: lists, dicts, sets, strings, complex numbers, comprehensions, `try`, `with` and printing. Such a function runs as ordinary Python, with the same result as without `@njit`.

A loop at the top of a cell can't be marked. Put it into a function.

## Why is my function not faster? {#why}

Ask for the report after you have called it:

```python
import numba
numba._sagebrush_report()
```

It lists each marked function, how many of its calls ran compiled, and for the others the line and the reason, for example:

```
smooth: 0 compiled calls, 3 calls as ordinary Python, 0 undone
  (array(float64, 1d), int): runs as ordinary Python. Line 4: lists are not supported
    out = []
```

Marking doesn't help where NumPy already does the work: a single `a.sum()` or `a @ b` is as fast without it. The same holds for integers past 2<sup>53</sup>.

## Is the result the same? {#same}

Yes. If a compiled call meets something it can't answer exactly, such as an index out of range or a division by zero, everything it did is undone and Python runs the call instead. Errors and warnings are then the ones you get without `@njit`. One small exception: two equal numbers that Python returns as the same object can be two objects.

## fastmath: speed for the last digits {#fastmath}

`exp`, `sin`, `log` and `**` take most of the time in some loops, because Sagebrush computes them exactly as Python does. With

```python
@njit(fastmath=True)
```

the browser's own versions are used. They can differ from Python's in the last digits. Such a difference can grow where numbers cancel, and it can turn a comparison the other way. It is off unless you ask for it.

Milliseconds for 20,000 rounds:

| loop | unmarked | `@njit` | `@njit(fastmath=True)` |
| --- | ---: | ---: | ---: |
| Simpson's rule for `exp(-x) * sin(x)` | 14.1 | 10.9 | 0.54 |
| `np.sin(a[i]) * np.cos(a[i]) + np.exp(-a[i])` | 177 | 23.2 | 1.5 |
| `atan2`, `tanh` and `log10` | 20.9 | 15.0 | 1.3 |
| `(1/r)**12 - (1/r)**6` | 8.2 | 5.1 | 1.3 |
| `(i*0.001)**1.5` | 3.2 | 2.6 | 0.72 |
| Black-Scholes (`math.log`, `math.erf`) | 13.2 | 5.5 | 4.6 |
