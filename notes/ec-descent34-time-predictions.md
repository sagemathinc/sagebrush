# 3-descent and 4-descent: effort predictions and actuals

Predicted Dec 22 2026, before any code. Shares of the whole line (A1 to A5).

| Category | Predicted | Actual |
|---|---|---|
| Research (papers: CFOSS I-III, SS, MSS, CFS, Fisher) | 15% | |
| Benchmark and harness (corpus, oracle tables, checker) | 15% | |
| Running benchmarks (Magma 2.18 oracle runs) | 5% | |
| Implementing | 30% | |
| Tests (forced paths, mutants, negative runs) | 10% | |
| Performance | 5% | |
| Review, CI and integration | 20% | |

Notes:

- Full 3-descent depends on degree-8 class groups. If those are too slow, implementing and performance grow, and A4 waits for the subexponential class groups from workstream H.
- The Magma oracle is 2.18. Its `ThreeDescent` on 5077a1 (rank 3) is recorded as ">120 s (did not finish)" (first probe, Dec 22), never as a time; the reference times for F5 may be partial.
