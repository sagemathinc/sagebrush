# MATLAB loops, compiled and interpreted

`loops.m` times twelve functions marked `%#jit`. It prints each one's name, the sum of its result from two calls,
and the two calls' times in seconds. The first call includes compiling. Run it both ways and compare:

    SAGEBRUSH_MATLAB_JIT=0 node dist/src/cli.js --matlab bench/matlab-jit/loops.m
    node dist/src/cli.js --matlab bench/matlab-jit/loops.m

The sums must be equal. `SAGEBRUSH_JIT_REPORT=1` adds, on stderr, what was compiled and what was not.

RESULTS
## The numbl corpus

`SAGEBRUSH_MATLAB_JIT=force node scripts/test-numbl-corpus.mjs` runs the corpus (`upstream/numbl`) with every
function treated as marked. It must report what the same command reports without the variable.
