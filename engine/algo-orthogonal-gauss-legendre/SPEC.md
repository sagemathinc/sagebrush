# nu.quad-gauss-legendre: Gauss-Legendre rules, each node in constant time

## 1. What is computed
For $1\le n<2^{52}$: the zeros $x_1<\dots<x_n$ of the Legendre polynomial $P_n$ and the weights
$$w_k=\frac{2}{(1-x_k^2)\,P_n'(x_k)^2}>0,\qquad \sum_k w_kf(x_k)=\int_{-1}^1f\quad\text{for polynomials of degree}\le2n-1 .$$
(The degree is for exact numbers; section 5 has the errors of the numbers returned.) For each node also
- `angle`: $t_k\in(0,\pi)$ with $x_k=-\cos t_k$;
- `gap`: $1-|x_k|=2\sin^2(t/2)$, $t$ the angle from the nearer end, with a small error relative to itself. Near the ends `x` in f64 has lost this.

| call | gives |
|---|---|
| `Rule::new(n)` | the rule; a few numbers, no table of nodes |
| `rule.node(k)` | node $k$, $1\le k\le n$: `x`, `weight`, `angle`, `gap` |
| `rule.for_each(first, last, stop, f)` | calls `f(k, node)` in order; allocates nothing |
| `rule.fill(first, nodes, weights, stop)` | writes into two slices of the caller |
| `rule.table(first, last, ends, limit, stop)` | vectors; with `ends` also angles and gaps |
| `rule(n, limit, stop)` | all nodes and weights |

Indices are `u64`, also where `usize` has 32 bits. All these ways give the same bits for the same $n$ and $k$.

## 2. Errors and limits
`Zero` ($n=0$); `TooMany` ($n\ge2^{52}$: from there on $n+\frac12$ and $4k-1$ are no longer exact in f64); `Range` (not $1\le$ `first` $\le$ `last` $\le n$; in `fill` an empty slice is allowed, with `first` up to $n+1$); `Length` (slices of different lengths); `Memory(b)`: the vectors need `b` = 16 bytes per node, 32 with `ends`, and that is above `limit` (checked before anything is allocated) or the allocation fails; `Cancelled`.

`stop` is asked before the first node and then every 4096 nodes of the range; for $n\le100$ before each node. (An empty `fill` and `node(k)` don't ask.) 4096 nodes took below 2 ms (RESULTS.md); the time of the caller's `f` comes on top. After `Cancelled`, `fill` leaves its slices partly written.

## 3. Method
$N=n+\frac12$, $w=1/N^2$, $k\le(n+1)/2$; the other half is the mirror image.

**Bessel.** $Y(s)=\sqrt s\,J_0(Ns)$ solves $Y''+(N^2+\frac1{4s^2})Y=0$, and $y(t)=\sqrt{\sin t}\,P_n(\cos t)$ solves $y''+(N^2+\frac1{4\sin^2t})y=0$. A change of variable $t=t(s)$ turns one equation into the other if
$$t'^2\Bigl(N^2+\frac1{4\sin^2t}\Bigr)+\tfrac12\{t,s\}=N^2+\frac1{4s^2},\qquad \{t,s\}=\frac{t'''}{t'}-\frac32\Bigl(\frac{t''}{t'}\Bigr)^2 .\tag{1}$$
As a series, $t=s\,(1+wG_1(s^2)+w^2G_2(s^2)+\dots)$; (1) gives $G_m$ from $G_1..G_{m-1}$ by one integration. The zeros $s=j_k/N$ of $Y$ go to the zeros of $P_n$ ($j_k$: the zeros of $J_0$). This is Bogaert's series (2.24), found another way.

**The weight** follows from the same map. $y=t'^{1/2}\,Y$ (the factor 1 comes from $P_n(1)=1$), so $\sin t\,(dP_n/dt)^2=j_kJ_1(j_k)^2N/t'$, and
$$w_k=\frac{2\sin t_k}{N^2}\cdot\frac{t'(s)}{s\,J_1(j_k)^2}=\frac\pi N\,\sin t_k\cdot t'(s)\cdot j'(b),\qquad s=\frac{j_k}N,\quad j'(b)=\frac2{\pi j_kJ_1(j_k)^2}.\tag{2}$$
There are only positive factors, and two of them are near 1; Bogaert's second family of functions $W_m$ isn't needed. (In words: the weight is the derivative of the node with respect to its index $k$, taken as a real number in both series.)

**Zeros of $J_0$.** $k\le40$: a table of $j_k$ (two f64) and $j'-1$. Beyond: with $b=(k-\frac14)\pi$, the same method with $\cos$ in place of $J_0$ gives McMahon's series $j(b)=b\,(1+H_1b^{-2}+\dots+H_6b^{-12})$, and $j'(b)$ is its derivative.

**$n>100$.** $G_1..G_4$, as polynomials in $s^2$ of degree 17, 14, 11, 8, are added up once per $n$; then each node costs a fixed number of operations. $j_k$, $s$, $t$, $\sin t$, $\cos t$ and the weight are carried as sums of two f64 (`dd.rs`), the small corrections in f64.

**$n\le100$.** The same formulas give a start, then at most two Newton steps in $t$ with $P_n$ from the three-term recurrence in double-double: $O(n)$ per node.

sin and cos are our own Taylor series on $[0,\pi/4]$. Near the middle $\cos t$ is computed as $\sin(\pi/2-t)$, so small $x$ have a small relative error too.

## 4. Order, symmetry, coinciding nodes
- $x_{n+1-k}=-x_k$, $w_{n+1-k}=w_k$ and equal gaps, bit for bit, by construction. The middle node of an odd rule is $+0$. Angles: $t_{n+1-k}$ is $\pi-t_k$ rounded.
- **For $n\le3.3\cdot10^8$ all nodes are different numbers, in increasing order.** The smallest distance is $x_2-x_1\approx12.34/N^2$, there above $1.02\cdot2^{-53}$; the grid of f64 near $\pm1$ has the step $2^{-53}$. (This uses the measured error of `x`, below 0.51 units.)
- For larger $n$ neighbours near the ends can be the same number; the order wasn't reversed in any test. At $n=10^9$ there are 5 equal neighbouring pairs on each side, all among the first dozen nodes.
- From $n=228\,233\,013$ on, $x_1$ rounds to $-1$ and $x_n$ to $1$: an integrand that is infinite there must use `gap`. At $n=10^9$ this holds for three nodes on each side.
- `gap` and `angle` stay different and increasing (tested for the first 200 000 nodes, up to $n=10^9$).

## 5. Accuracy
### Proved: the error of the formulas
For $n>100$, all $k$ up to the middle, exact arithmetic with the polynomials in `tables.rs`, and exact $j_k$ and $j'$:

| $n$ | relative error of $t_k$ | relative error of $w_k$ |
|---|---|---|
| 101 | $2.5\cdot10^{-20}$ | $1.8\cdot10^{-17}$ |
| 200 | $1.2\cdot10^{-22}$ | $1.6\cdot10^{-19}$ |
| 1000 | $2.7\cdot10^{-24}$ | $1.9\cdot10^{-20}$ |
| $10^6$ | $2.7\cdot10^{-30}$ | $1.9\cdot10^{-23}$ |

and less for larger $n$. ($2^{-53}=1.1\cdot10^{-16}$.) On top come the errors of $j_k$ and $j'$, which don't fall with $n$: for $k>40$ below $5\cdot10^{-23}$ (step 4 below: nearly all of it is the bound for the terms left out; rounding $H_1..H_6$ to f64 adds less than $2\cdot10^{-26}$); for $k\le40$ below $10^{-31}$ for $j_k$ and $1.8\cdot10^{-18}$ for $j'$, by rounding the table. The proof:

1. Put the polynomials of `tables.rs` into (1). The difference of the two sides, divided by $N^2$, is a function $r(s)$. `tools/prove.py` bounds $|r|\le\varepsilon$ for $0\le s^2\le2.4676$ in rational arithmetic, with every term it cuts counted; $\varepsilon/w$ falls with $n$. The interval reaches past $t=\pi/2$.
2. $U(\tau)=t'^{-1/2}\,\sqrt N\,y(t)$, $\tau=Ns$, solves $U''+(1+\frac1{4\tau^2}+r)U=0$ and behaves like $\sqrt\tau$ at 0. $\sqrt\tau J_0(c\tau)$ solves the equation with $c^2$ for $1+r$. By Sturm's comparison with $c^2=1\pm\varepsilon$ the $k$-th zero of $U$ lies between $j_k/\sqrt{1+\varepsilon}$ and $j_k/\sqrt{1-\varepsilon}$. So $s$, and with it $t_k$, is right to a relative $0.51\,\varepsilon$.
3. Weights: with $Y=\sqrt\tau J_0$ and $B=\sqrt\tau Y_0$, $U=Y-\int_0^\tau K r\,U$ with $K=\frac\pi2\,(Y(\sigma)B(\tau)-B(\sigma)Y(\tau))$. $\tau(J_0^2+Y_0^2)\le\frac2\pi$ (DLMF 10.18.17 with its remark on the remainder) gives $|K|\le1$, so $|U|\le\sqrt{2/\pi}\,e^{\varepsilon\tau}$. The same remark for order 1, and $J_0^2+Y_0^2$ falling (Nicholson's integral, DLMF 10.9.30), give $Y'^2+B'^2\le\frac2\pi(1+\frac5{8\tau^2})$, while $|Y'(j_k)|\ge\sqrt{2/\pi}$ from the Wronskian. Together: $U'(j_k)$ is $Y'(j_k)$ to a relative $1.06\,\varepsilon j_k$, and (2) is right to a relative $2.2\,\varepsilon\cdot N\pi/2$, moving the zero included.
4. McMahon's series, $k>40$, in the same way against $\cos(b-\frac\pi4)$ from infinity: the kernel is a sine, and the error is at most the integral $E$ of $|g|$ from $b$ to infinity, $g$ the defect of the six-term series. $E<2.2\cdot10^{-23}$: with exact $H_i$ the relative errors are below $2\cdot10^{-25}$ for $j_k$ and $5\cdot10^{-23}$ for $j'$. $U$ then has exactly one zero near each $(k-\frac14)\pi$ from $b=40.5\pi$ on, and `tools/derive.py` counts 40 zeros of $J_0$ below.
5. The table of zeros agrees with mpmath's to 100 digits before it is rounded (a comparison, not a proof).

### Measured: the numbers returned
Rounding errors are not bounded by a proof. Against values with more than 50 digits from other formulas (RESULTS.md), in units in the last place of the number returned (0.5 is what rounding alone gives): **the largest errors found are 0.505 for `x`, 0.552 for weights (at $k=1$), 0.501 for angles and 0.514 for gaps.** Larger ones may exist. (For $n$ from $2\cdot10^9$ to $2^{52}-1$ 264 nodes were compared, `tests/far.txt`: none above 0.51. The check of section 7 goes to $10^9$.) So for `x`: at most $0.26\cdot2^{-52}$ absolute, and also a small relative error, for small $x$ too; for weights at most $1.07\cdot2^{-53}$ relative. The goals of the entry were $2^{-52}$ and $4\cdot2^{-52}$. For $n\le100$ there is no proof at all, but all 2550 nodes were compared.

**Same bits.** Only $+,-,\times,/$, comparisons and conversions of integers are used; no function of the platform, no fused multiply-add (`dd.rs`, a shared file, has a branch with one behind a feature `std`; this crate has no such feature). A hash over 39 416 nodes was the same on x86-64, x86-64 built for the machine's own extensions, and wasm32.

## 6. Cost
$n>100$: constant time per node, about 0.16 µs per node of a whole rule and 0.3 µs for a node alone. `table` without `ends` copies a node whose mirror image is in the range; `for_each`, `fill` and `table` with `ends` compute both. $n\le100$: up to 8 µs per node. Memory: the vectors only.

## 7. The check (`check/`)
It shares no code with `src/`. Every node is computed a second time by Newton's method from a guess in closed form (Hale and Townsend (3.4)), $P_n$ from the recurrence ($n\le100$), the finite series at $x=1$ ($n>100$, first 8 nodes) or Stieltjes' series (the others). Accepted: $|x-x'|\le4\cdot10^{-16}$, weights to $3\cdot10^{-15}$, angles and gaps to $10^{-15}$ relative. For whole rules also order, symmetry, moments up to degree 100 and $\sum w\cos(ax)$ for five $a\le n/2$.

It refuses one node (or a symmetric pair) moved by $10^{-13}$, wherever it is. The sums alone would not: moving a pair by $10^{-13}$ among $10^5$ nodes passes them. **What it can't see:** errors below its limits, so not whether a number is right to the last bit; its own weights are off by up to $2\cdot10^{-15}$ relative, so a weight wrong by $4\cdot10^{-15}$ can pass; a mistake in the formulas for $P_n$ that `src/` happens to share (for whole rules the sums speak against one); for ranges, anything about the nodes outside.

## 8. The entry and the papers
- Differences from the entry: weights by (2) instead of the series $W_m$; for $n\le100$ Newton starts from the expansion, not from Tricomi's guess; the check uses the series at $x=1$ near the ends instead of the formula with Bessel functions, so it needs no Bessel functions.
- The entry's shortened weight formula is right.
- Bogaert's printed $F_1..F_5$, $W_1..W_3$, (4.1), (4.4), (4.5) agree with our derivation. **In $W_4$ and $W_5$ (his Appendix B) 29 coefficients (9 and 20) are not the exact ones**: they are fractions close to them, as if made from decimals. For example the coefficient of $u^3$ in $Q_{4,5}$ is $-27/8192$, printed as $-19906471/6039797760$, off by a relative $4\cdot10^{-6}$. At the three points compared, $W_4$ and $W_5$ are off by a relative $10^{-10}$ or less: harmless in double precision with $n>100$. `tools/paper.py solve` lists them all. We use none of these functions. His Appendix C was not compared.
