# MATLAB loops, compiled and interpreted

`loops.m` times twelve functions marked `%#jit`. It prints each one's name, the sum of its result from two calls,
and the two calls' times in seconds. The first call includes compiling. Run it both ways and compare:

    SAGEBRUSH_MATLAB_JIT=0 node dist/src/cli.js --matlab bench/matlab-jit/loops.m
    node dist/src/cli.js --matlab bench/matlab-jit/loops.m

The sums must be equal. `SAGEBRUSH_JIT_REPORT=1` adds, on stderr, what was compiled and what was not.

## Results

Medians of three runs each way, Dec 23 2026, Node 24.21 on an Intel Xeon at 2.80 GHz (a 16-core cloud machine). The
last column is the interpreted time over the second compiled call's.

| loop | interpreted | first call, compiled | second call, compiled | times faster |
| --- | --- | --- | --- | --- |
| sieve | 2466 ms | 20.7 ms | 4.0 ms | 618 |
| collatz | 880 ms | 6.4 ms | 1.7 ms | 530 |
| mandel | 168 ms | 4.2 ms | 0.6 ms | 289 |
| matmul | 1370 ms | 7.3 ms | 1.5 ms | 913 |
| lu | 2212 ms | 10.3 ms | 1.4 ms | 1603 |
| floyd | 1167 ms | 5.6 ms | 2.7 ms | 439 |
| lcs | 1665 ms | 4.9 ms | 1.7 ms | 991 |
| heat | 511 ms | 4.3 ms | 1.4 ms | 363 |
| bubble | 852 ms | 3.4 ms | 0.6 ms | 1352 |
| nbody | 341 ms | 9.9 ms | 3.4 ms | 99 |
| fib | 40 ms | 2.0 ms | 0.3 ms | 122 |
| simpson | 7287 ms | 144.0 ms | 128.1 ms | 57 |

## Integers and growing arrays

`integers.m` times eight more loops the same way (`integers.m` in place of `loops.m` above): appending with `x(end+1)`,
filling a new variable, and arithmetic in integer classes.

| loop | interpreted | first call, compiled | second call, compiled | times faster |
| --- | --- | --- | --- | --- |
| append | 976 ms | 19.9 ms | 7.25 ms | 135 |
| primes | 386 ms | 7.1 ms | 1.06 ms | 364 |
| intsum | 2779 ms | 3.1 ms | 0.79 ms | 3517 |
| satur | 945 ms | 2.1 ms | 0.32 ms | 2953 |
| hash | 2598 ms | 4.0 ms | 0.50 ms | 5195 |
| blur8 | 928 ms | 4.2 ms | 0.94 ms | 988 |
| fillnew | 186 ms | 7.3 ms | 3.97 ms | 47 |
| bits | 796 ms | 4.4 ms | 0.69 ms | 1153 |

## What may differ from the interpreter

Only the bits of a NaN, which `typecast` and `num2hex` show: its sign, its payload, and whether a signalling NaN (one
`typecast` made) has become a quiet one. JavaScript defines none of them, and the interpreter's own answer varies from
run to run.

## The numbl corpus

`SAGEBRUSH_MATLAB_JIT=force node scripts/test-numbl-corpus.mjs` runs the corpus (`upstream/numbl`) with every
function treated as marked. It must report what the same command reports without the variable.
