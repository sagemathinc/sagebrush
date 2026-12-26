# Provenance

- D. S. Johnson, L. A. McGeoch, The Traveling Salesman Problem: A Case Study in Local Optimization, in Aarts and
  Lenstra (eds.), Local Search in Combinatorial Optimization, Wiley 1997, 215-310; the authors' text at
  https://www.csc.kth.se/utbildning/kth/kurser/DD2440/avalg14/TSP-JohMcg97.pdf. Section 2.2 (nearest neighbour,
  greedy, savings), 2.3 (the Held-Karp formula used in RESULTS.md), 2.4 (k-d trees, one queue entry per
  city), 3.1 (number of moves), 3.3 (neighbour lists, don't-look bits as a queue, the argument that one
  of the two brackets of a 2-opt gain is positive), 3.5 (Or-opt, double bridge), 4.2 (Lin-Kernighan search on a path
  with a fixed end), 6.1 and 6.2 (kicks with the eight cities in the queue; keep the shorter tour), tables 1, 3, 7, 15.
- S. Lin, B. W. Kernighan, An Effective Heuristic Algorithm for the Traveling-Salesman Problem, Operations Research
  21(2), 1973, 498-516; https://www.cs.princeton.edu/~bwk/btl.mirror/tsp.pdf. Section 1: gain criterion, steps 1 to 7,
  the alternate x2 (figure 4), backtracking on the first levels only.
- D. J. Rosenkrantz, R. E. Stearns, P. M. Lewis, An Analysis of Several Heuristics for the Traveling Salesman Problem,
  SIAM J. Computing 6, 1977, 563-581. Section 4, (4.3): the definition of cheapest insertion.
- G. Reinelt, TSPLIB 95. Section 2.1: EUC_2D, EUC_3D and nint.
- G. L. Steele, D. Lea, C. H. Flood, Fast Splittable Pseudorandom Number Generators, OOPSLA 2014. Figure 17:
  the constants of SplitMix64 (mix64variant13).
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988,
  https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf. For the compensated sum (`sum` for f64 in `src/lib.rs`): each addition t = fl(s + x)
  with its error by Algorithm 1.1 (FastTwoSum, due to Dekker), exact because the larger number comes first ((1.1));
  the errors are added up and added at the end, which is Algorithm 4.1 (the paper calls the two forms mathematically
  identical). Proposition 4.5: relative error at most 2^-53 + (n 2^-53)^2, up to terms of higher order, for numbers >= 0.
  The code was written before this paper was opened and compared with it afterwards.
- Documentation read for MERGE.md, not code: M. Hahsler, K. Hornik, reference manual of the R package TSP, page `solve_TSP`,
  https://cran.r-project.org/web/packages/TSP/refman/TSP.html; MathWorks, "Traveling Salesman Problem: Solver-Based",
  https://www.mathworks.com/help/optim/ug/travelling-salesman-problem.html (title and summary only); the docstrings of NetworkX 3.7.
- `tests/fixed/data.rs`: computed by our own `check/reference.py` with mpmath (60 digits) and NumPy as calculators.
- NetworkX 3.6.1 as a black box: lengths and times in RESULTS.md (`check/compare_networkx.py`).

The covering argument for segment moves and the error bounds in SPEC.md are our own. No source code of another
TSP program was opened.
