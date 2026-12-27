# al.o-tsp-local: travelling salesman heuristics

Rust crate `tsp-local`, standard library only. A tour is built by one of four constructions, or given, and
improved by 2-opt, Or-opt, Lin-Kernighan style moves and seeded double-bridge kicks. The result is a
heuristic one: nothing is claimed about its distance to the optimum.

    solve(&Instance, &Options, cancel) -> Result<Solution, Error>
    tour_length(&Instance, Shape, &order) -> Result<Length, Error>

## Input
Cities are 0..n-1. D(i,j) is the cost.
- `Instance::points(dim, coords, Rounding::None)`: dim 2 or 3, coordinates row by row. D = Euclidean
  distance, computed in binary64. |coordinate| <= 2^1000, and
  <= MAX / (16 (n + 64)) with the largest f64 MAX, which is less from n = 2^20 - 63 on.
- `Instance::points(dim, coords, Rounding::Nearest)`: D = floor(e + 0.5) as an integer, where e is that
  computed distance. In the plane this is EUC_2D of TSPLIB 95 section 2.1; in space EUC_3D.
  |coordinate| <= 2^40, and <= 2^63 / (16 (n + 64)), which is less from n = 2^19 - 63 on. For integer coordinates and e < 2^24 it is the exact nearest integer: the squares
  are exact, and sqrt(m) is at least 1/(8e) away from any half-integer, which is more than its rounding.
- `Instance::matrix_i64(n, a)`, `Instance::matrix_f64(n, a)`: a[i*n + j] = D(i,j). It is
  symmetric if a[i*n+j] == a[j*n+i] for all i, j; otherwise asymmetric. The diagonal is checked like the
  other entries but never used.
- n <= 2^31 - 2 for points, whose edges are numbered in 32 bits, and n <= 2^16 for a matrix, whose sorted rows hold
  cities of 16 bits. These, the bounds of the entries and coordinates (no sum may overflow) and that of `max_depth` are those of the
  arithmetic; nothing else limits the size of a problem but memory.

Error cases: NaN, infinite or negative entries; NaN or infinite coordinates; wrong array length; n over
the limit; an entry above i64::MAX / (4(n + 64)), or above f64::MAX / (4(n + 64)), so that no sum can
overflow. Missing edges are not supported.

## Shape
- `Closed`: the length is the sum over the n cyclic edges. n = 0 and n = 1 have length 0; n = 2 has length
  D(0,1) + D(1,0).
- `Path { start, end }`: each end fixed or free; n - 1 edges, length 0 for n <= 1. An end that is out of
  range is an error, and so is start = end unless n = 1.

A path is handled as a closed tour with one more city, the joint J, with D(J,x) = D(x,J) = 0. A fixed end is
an edge at J which no move may remove. "2-opt move" and "segment" below are meant in this closed tour, J
counted as a city. A move that takes out the edge of a fixed end does not count, even if it puts that edge back. All 2-opt moves of the path (reversing any stretch, also at an end) and all its segment
insertions are included; segments that contain J add a few more moves, e.g. joining the two ends and
cutting elsewhere.

Form of the answer: closed and symmetric: starts at city 0, and the second city has a smaller index than the
last one (n >= 3). Closed and asymmetric: starts at 0. Path, symmetric with both ends free: the first index
is smaller than the last. Other paths: from start to end.

## Constructions
All ties are broken by index, so each result is a function of the input alone.
- `NearestNeighbor { from }`: go to the nearest unvisited city, ties to the smallest index. Begins at
  `from` (default 0). In a path a fixed start is the beginning and `from` must be absent; a fixed end is
  left for last, and `from` must differ from it (default: the smallest index that does).
- `Greedy`: take the edges in the order (D, i, j), with i < j if symmetric, and keep an edge if no city gets
  too many edges and no cycle closes; then close up. In a path a fixed end may have one edge only, and the
  two fragments with the fixed ends are joined last. For an asymmetric matrix the arcs i -> j are taken, with
  one arc in and one out per city.
- `Savings { hub }` (Clarke and Wright), symmetric only: pairs of cities other than the hub in the order of
  decreasing saving (D(i,hub) + D(hub,j)) - D(i,j), ties to the smallest (i,j), i < j; accepted under the
  conditions of `Greedy`; hub default 0. In a path the hub is J, whose edges cost 0, so the
  savings are -D(i,j) and the result is that of `Greedy`; `hub` must then be absent.
- `CheapestInsertion { from }`: starts with the one city `from` (default 0) and inserts the city k at the
  edge i -> j with the smallest (D(i,k) + D(k,j)) - D(i,j); ties to the edge made last, then to the
  smallest k. An insertion makes i -> k and then k -> j. The tour has a direction while it is built, from
  the loop `from` -> `from` of length 0 on. In a path it starts with J and the fixed ends, J first, and `from`
  must be absent if there is a fixed end. (The rule "newest edge" does not rule out cubic time: see Cost.)
- `Given(order)`: a permutation; for a path it must begin and end at the fixed ends.
Savings and cheapest-insertion costs of f64 instances are compared as computed, in the order of operations shown.

## Improvement
`improve` is one of
- `None`;
- `TwoOpt`: replace edges (a,b), (c,d) by (a,c), (b,d), reversing the stretch between;
- `OrOpt`: take out a segment of 1, 2 or 3 consecutive cities and put it between two neighbouring cities
  elsewhere, in both orientations;
- `TwoOptOrOpt`: both;
- `LinKernighan`: chains of exchanges, at most `max_depth` (at least 3, default 50; for f64 costs at most 2000: guarantee 5) long, each keeping a
  Hamiltonian path with a fixed end t1, under the gain criterion of Lin and Kernighan section 1; the best
  closed tour in the chain is taken. A chain does not take out an edge it has added. Alternatives are tried on the first levels only. At the first
  level the other neighbour of t3 is also tried, which gives the 3-exchanges that are not a sequence of two such
  steps. Then the moves of `TwoOptOrOpt` are tried on the same city. With fewer than 8 cities (J counted) it is
  the same as `TwoOptOrOpt`.
For an asymmetric matrix only `None` and `OrOpt` are allowed, and segments keep their orientation.

The search looks at the `neighbors` nearest cities of each city (default 10, at least 1, more than n - 1
means n - 1; the n * neighbors entries of 4 bytes must fit an array, isize::MAX bytes, checked where the lists are used: a symmetric instance and an `improve` other than `None`) and uses a queue of cities in place of don't-look bits.
With `certify`, and always if neighbors >= n - 1, if the matrix is asymmetric or if n < 8, the
search is followed by a scan of the whole neighbourhood, repeated until it finds nothing.
For f64 a gain must exceed a threshold proportional to the length (guarantee 5). When a search from the lists has made the tour
less than half as long, it is done again with the new threshold; the same after a kick.

`kicks` = m: after the first local optimum, m times: a double bridge (paper, section 3.5: A1 A2 A3 A4 to
A2 A1 A4 A3) at a random place, with three of the four segments at most 30 long; a local search from the
eight cities concerned; back to the old tour if the new one is longer (f64: unless it is shorter by more
than the threshold below). With n + (1 if path) < 8 there are no kicks. A double bridge that would cut
the edge of a fixed end is skipped, but counted. The random numbers are SplitMix64
started at `seed`; same input, options and seed give the same answer. Points and a matrix of their distances
have the same neighbour lists. With a certificate they can still give different tours, also of different length, when distances are equal: the
certifying scan meets the cities in the order of the k-d tree for points and by index for a matrix, and of equal gains it takes the first.

## Output
`order`, `length` and `start_length` (both recomputed from the input; `Length::Int` exact, `Length::Real`), `class`,
`moves` (improving moves of the local searches kept; a double bridge is not counted, so a tour can be shorter with `moves` = 0), `kicks` (done), `stopped`.
- class `Unimproved`: improve = None, or stopped by `cancel`;
- `NeighborLists`: the search from the lists ended, with a threshold of at most 1e-12 * length; not a certificate, and
  with the queue even a move within the lists can be left;
- `TwoOpt`, `OrOpt`, `TwoOptOrOpt`: certified as below.

`cancel` is polled in every loop of more than O(n) steps. True during the construction gives the error `Cancelled`; in
the improvement it gives the tour reached, or the one before the current kick, with `stopped = true` and
class `Unimproved`. That holds for every poll that said true, also one whose search ended by itself just then. The longest gaps measured at the largest sizes are in RESULTS.md. Not
interruptible: the constructors of `Instance`, one split of the k-d tree (the first passes over all points), and `tour_length`.

## What is guaranteed
1. `order` is a permutation in the form above and has the fixed ends.
2. `length` of an integer instance is exact. For f64 matrices the relative error is at most 2^-52 (compensated
   sum of n <= 2^16 terms >= 0). For points each D has relative error at most 4 * 2^-53 (one rounded
   subtraction per axis, squares, sum, root; scaled if they would underflow or overflow), so the length
   has at most 6 * 2^-53 for n <= 2^26 (beyond, (n 2^-53)^2 of the sum comes on top), unless the distances themselves are subnormal.
3. The length is never larger than `start_length`.
4. With a certified class, no move of that neighbourhood gains more than eps, where eps = 0 for integers and
   1e-12 * length for f64. The computed gain must exceed eps/2 for a move to be made; a gain has 6
   terms, each at most the length for a move that improves, so its error is below 3e-15 * length.
5. The search ends: every improving move makes the tour strictly shorter. A computed gain must exceed the threshold
   t = 0.5e-12 * B, where B is a bound for the length of the present tour: the length at the start of a search or scan (at
   its last repetition), and after a double bridge, whose new edges can be longer than the whole old tour, the old length plus the new edges, until the length is
   less than half of that; then the length again, and the cities touched are searched again. A move or
   chain removes edges of the present tour, so all partial sums of its gain are at most B, and it has at most 4004 terms
   (a chain of 2000 exchanges, with its closing edge); its rounding error is thus below 4004 * 2^-53 * B < 4.5e-13 * B < t. Sums of numbers so small that t
   underflows are exact. For integers t = 0 and gains are exact.

Why the certifying scan may skip moves, for points. It asks a k-d tree for the cities c nearer to b
than some radius. D is any symmetric cost here; the triangle inequality is not used.
- 2-opt: the gain is (D(a,b) - D(b,d)) + (D(c,d) - D(a,c)) when (a,b), (c,d) become (a,c), (b,d). If
  it is positive, one bracket is. So it is enough to take each city b, each of its tour neighbours a, and the c
  with D(b,c) < D(a,b).
- Segment s..e between p and q, put between c and d with s next to c: the gain is
  D(p,s) + D(e,q) + D(c,d) - D(p,q) - D(s,c) - D(e,d). The scan covers D(s,c) < D(p,s), D(e,d) < D(e,q),
  D(s,c) < D(c,d) and D(e,d) < D(c,d). If none holds, then D(c,d) <= D(e,d), so the gain is at most
  R - D(s,c) with R = D(p,s) + D(e,q) - D(p,q), and likewise at most R - D(e,d). A positive gain then needs
  D(s,c) < R, and the cities within R of s are covered too (within R of e if s is J).
For matrices the same scan goes through all cities c. An asymmetric matrix has all segment moves evaluated.

## Cost
n = number of cities, k = neighbors. Points: the k-d tree makes constructions and scans about n log n for
evenly spread points; the worst case is quadratic or, for savings and insertion with many shared candidates,
cubic. Points in only two different places make savings and insertion quadratic (n = 100000: more than 40 s). For n <= 2000 greedy and savings sort all pairs instead. Matrices: n^2 for nearest neighbour,
n^2 log n for greedy and savings, n^2 for cheapest insertion in ordinary cases and n^3 at worst, which random entries from a few values, e.g. 0, 1, 2, come near (RESULTS.md); n^2 per
certifying scan. Lin-Kernighan looks at up to k^2 pairs of neighbours at each city, which shows with long lists, and then follows chains of up to
`max_depth` steps with k cities each: about 40 * max_depth * k steps for one city at worst. Points on many scales come near that, since nearly every step keeps the gain positive. A 2-opt step costs up to n/2 for the reversal. The number of improving moves has no
polynomial bound (paper, section 3.1). Memory: n * k * 4 bytes for the lists; about 500 n bytes for the rest (the binding's `need` has the sum); n^2 bytes for greedy on a
symmetric matrix, twice that if asymmetric.

## Differences from the entry
- Cheapest insertion breaks ties by the newest edge first (the entry names no rule).
- An `OrOpt` or `TwoOpt` certificate covers its own neighbourhood only; `LinKernighan` is certified for 2-opt and
  Or-opt, not for its own chains.
- The steps since a kick are kept in a list to take them back. Once it has 1000 + n of them it is replaced by the tour
  it leads back to, so that memory stays a multiple of n.

## Not provided
Exact search, Hamiltonicity, lower bounds (other packs); missing edges; Christofides; the 4-exchanges of Lin
and Kernighan with a non-feasible third step.
