# nu.quad-golub-welsch: Gauss, Gauss-Radau and Gauss-Lobatto rules

## 1. What is computed
Let $d\lambda$ be a positive measure with monic orthogonal polynomials
$$q_{j+1}(x) = (x-a_j)\,q_j(x) - b_j\,q_{j-1}(x),\quad q_{-1}=0,\ q_0=1,\qquad b_0=\int d\lambda>0,\ b_j>0 .$$
A rule has $N$ nodes $x_1<\dots<x_N$ and weights $w_i>0$ with $\sum_i w_i f(x_i)=\int f\,d\lambda$ for all polynomials $f$ up to a degree:

| `Ends` | prescribed nodes | exact up to degree | matrix |
|---|---|---|---|
| `Free` (Gauss) | none | $2N-1$ | $J$: diagonal $a_0..a_{N-1}$, off-diagonal $\sqrt{b_1}..\sqrt{b_{N-1}}$ |
| `One(c)` (Radau) | $c$ | $2N-2$ | $a_{N-1}$ replaced by $c-b_{N-1}\,q_{N-2}(c)/q_{N-1}(c)$ |
| `Two(c,d)` (Lobatto) | $c<d$ | $2N-3$ | $a_{N-1},b_{N-1}$ replaced by $A,B$ with $x\,q_{N-1}(x)=A\,q_{N-1}(x)+B\,q_{N-2}(x)$ at $x=c$ and $x=d$ |

The nodes are the eigenvalues of the matrix. With $\tilde q_j=q_j/\sqrt{b_1\cdots b_j}$ (from the changed $b$), $w_i=b_0\big/\sum_{j<N}\tilde q_j(x_i)^2$ (Golub and Welsch 1969, (2.3), (2.6)).
These degrees are for exact arithmetic; what the numbers returned reach is in section 5.

**Which weights are returned.** Always the ones from this sum, never those from eigenvector components of a QL iteration. No option.

`rule(weight, n, ends, mass, stop)`: a named weight.

| `Weight` | $d\lambda/dx$ | on | parameters |
|---|---|---|---|
| `Legendre`, `Chebyshev1`, `Chebyshev2` | $1$, $(1-x^2)^{-1/2}$, $(1-x^2)^{1/2}$ | $[-1,1]$ | |
| `Jacobi{s,t}` | $(1-x)^s(1+x)^t$ | $[-1,1]$ | $-1<s,t\le10^{10}$ |
| `Gegenbauer{alpha}` | $(1-x^2)^{\alpha-1/2}$; near $\alpha=-\frac12$ the exponent isn't a double, and the mass is $\approx 1/(\alpha+\frac12)$ | $[-1,1]$ | $-\frac12<\alpha\le10^{10}$ |
| `Laguerre{s}` | $x^s e^{-x}$ | $[0,\infty)$ | $-1<s\le10^{12}$ |
| `Hermite{s}` | $\lvert x\rvert^{2s}e^{-x^2}$ | $\mathbb R$ | $-\frac12<s\le10^{12}$ |
| `MeixnerPollaczek{lambda,phi}` | $\frac1{2\pi}e^{(2\varphi-\pi)x}\lvert\Gamma(\lambda+ix)\rvert^2$ | $\mathbb R$ | $0<\lambda\le10^{12}$, $10^{-60}\le\varphi<\pi$ |

The largest parameters are where double-double ends. Jacobi: a node can lie $(s+1)/t$ from an end of the interval, at least $10^{-26}$ for $t\le10^{10}$ and $s$ a double; at $10^{12}$ two of 3000 random Gauss rules had a wrong last node, and 1.7 % of the Radau rules ended in `NoConvergence`; at $10^{10}$ none of 14906 rules did either. The others: $\ln\Gamma(s)\approx s\ln s$, the logarithm of the total mass, is right to $6\cdot10^{-32}$ of itself, which at $10^{12}$ is still far below $u$, but no longer at $10^{15}$. Coefficients over about $2^{200}$ (an angle $\varphi$ near $10^{-60}$) are `Range(0)`.
Parameters are taken as the exact values of the doubles, with one exception: the double nearest to $\pi/2$ as `phi` means $\pi/2$ itself, so that this rule is symmetric.
Prescribed nodes: for Jacobi and Gegenbauer weights $c\le-1$ or $c\ge1$ (`One`), $c\le-1$ and $d\ge1$ (`Two`); for Laguerre `One(c)`, $c\le0$; none for the others. Anything else is `EndPoint`.

`rule_from_recurrence(a, b, ends, mass, stop)`: any recurrence, `b[0]` the total mass. Entries that a prescribed node replaces are checked like the others but have no influence. $-0$ among the $a_j$ is 0.
Coefficients don't show the support of the measure. So prescribed nodes are accepted when they lie outside all zeros of $q_{N-1}$ (`Two`: one on each side), that is, when they are the first or the last node of the rule; a point inside the support but outside these zeros is accepted. The signs are safe from rounding: an error bound is kept (3.3). `EndPoint` also refuses a point outside that is so close to a zero that the 384 bits of 3.3 don't suffice (a distance of about $10^{-80}$ of the largest entry), or that another node would lie beyond about $2^{200}$ times the largest entry. (An inner point can have a rule with positive weights as well; it isn't given here.)

`coefficients(weight, n)`: $a_j$, $b_j$, $b_0$ the total mass (infinite where it is over the largest double; never 0), and $\ln b_0$. For Jacobi, Laguerre and Hermite weights $a_j$ and $b_j$ ($j>0$) come from 384-bit numbers cut to 64 bits and then rounded: the nearest double except when the value is within $2^{-10}$ units in the last place of the middle between two. For Meixner-Pollaczek and for $b_0$ they come from double-double values with errors far below a unit in the last place.

`mass`: `Own`; `Unit` (weights divided by $b_0$; `b[0]` isn't looked at); `Log(l)` (total mass $e^l$, $|l|\le10^{15}$; `b[0]` isn't looked at).

## 2. The answer
- `nodes`, strictly ascending as doubles. `node_tails`: node + tail is the node to more than double precision; tails are at most half a unit in the last place. With a parameter within about $10^{-16}$ of $-1$ the first or last node can round to the end $\mp1$ itself; the tail shows the distance.
- `weights`. A weight outside the range of doubles is 0, subnormal or infinite; `out_of_range` counts these, and `log_weights` has the natural logarithm of every weight, always finite. `log_mass` is $\ln b_0$, `mass` is $b_0$ (infinite above the largest double).
- Prescribed nodes are returned as given, with tail 0.
- Exact symmetry: for the symmetric named weights, and for recurrences with $a_0=a_1=\dots=0$, with `Free` or `Two(-c,c)`, nodes, tails, weights and logarithms of $i$ and $N+1-i$ agree bit for bit (nodes with opposite signs), and the middle node of an odd rule is 0. If all $a_j$ are the same $m\ne0$, the weights are symmetric bit for bit and the nodes are $m\pm$ the same number, rounded.

## 3. Method
Double-double arithmetic (`dd.rs`, and the same operations on 8 nodes at a time in `lanes.rs`). Starting values: the eigenvalues of the matrix by implicit QR in double precision, without vectors. Then every node is refined alone by Rayleigh quotients, with the vector of polynomial values as the vector.

**3.1 Named weights with `Free` or the ends of their support** (not Meixner-Pollaczek): $J-c=LL^T$, $c$ an end of the support, has entries known in closed form as products and quotients of positive numbers:
$a_j-c=r_j+g_j$, $b_j=g_jr_{j-1}$, with $r_j=j+s+1$, $g_j=j$ (Laguerre, $c=0$),
$$r_j=\frac{2(j+t+1)(j+s+t+1)}{(2j+s+t+1)(2j+s+t+2)},\quad g_j=\frac{2j(j+s)}{(2j+s+t)(2j+s+t+1)}\quad(\text{Jacobi},c=-1).$$
The step is $v_j=q_j-g_jv_{j-1}$, $q_{j+1}=y\,v_j-r_jq_j$, $y=x-c$. Radau at $c$ is $r_{N-1}=0$. Lobatto on $[-1,1]$ is also $g_{N-1}=2(N-1+s)/(2N-2+s+t)$. Radau at $+1$ is the mirrored weight. Symmetric weights use the same step in $y=x^2$ with $r_k=b_{2k+1}$, $g_k=b_{2k}$ and half the size.
A node is accepted only in the interval between the right two eigenvalues of the leading block (counted by signs), and only if the value $q_N$ there comes from cancellation: at an eigenvalue of the leading block the Rayleigh correction is 0 too.

**3.2 All other cases** (recurrences, other prescribed nodes, Meixner-Pollaczek): the vector is computed from both ends and joined where the product of the two solutions is largest, which is where the residual $\gamma$ is smallest (the twisted factorization of Dhillon and Parlett). One direction alone fails for measures with vectors that fall off, for example Charlier's. Each node comes with the bound $|\gamma|/\lVert z\rVert$ for its distance to an eigenvalue; a node that has not converged within 12 evaluations, or whose interval meets a neighbour's, is found again by bisection with Sturm counts, then refined by up to 12 more evaluations. If that isn't enough either, the answer is an error, never the node as it stands.

**3.3 Prescribed nodes** other than those of 3.1. The changed entries come from $r_{j+1}=x-a_{j+1}-b_{j+1}/r_j$, $r_j=q_{j+1}(x)/q_j(x)$, in 384-bit arithmetic (`wide.rs`) from the exact inputs (for Jacobi and Laguerre weights: from the parameters). The point is outside the zeros exactly if all $r_j$ up to $j=N-2$ have the same sign. Beside a zero of $q_{N-1}$ digits cancel in the last $r_j$. A running error bound (first order) is kept, and the point is refused if it exceeds $10^{-33}$.
With $p=r_{N-2}(c)<0<q=r_{N-2}(d)$ the entries for two ends are $A=c+(d-c)\,q/(q-p)$, $B=-(d-c)\,pq/(q-p)$: no cancellation.

**3.4 Last test.** The weights must add up to the total mass, to $10^{-12}$ of it plus what close nodes allow ($10^{-30}\max|x_i|/\text{distance}$ of each weight); otherwise `NoConvergence`. This sees a wrong large weight. It doesn't see an error in a weight below $10^{-12}$ of the mass, errors that cancel in the sum, or wrong nodes with right weights; in 3.2 the intervals speak for the nodes, in 3.1 the sign counts.

## 4. Errors
`TooFew` ($N=0$, or $N=1$ with two ends), `TooMany` ($N>2^{30}$: $4j$ must fit into 32 bits), `Length`, `NotFinite(i)`, `NotPositive(i)`, `Parameter`, `EndPoint`, `Cancelled`, and
- `Coincide(i)`: nodes $i-1$ and $i$ (from 0) are the same double, or closer than about $10^{-28}\max(\lVert J\rVert,|x_i|)$ ($\lVert J\rVert$: section 5), where they aren't told apart. If there are several such pairs it is one of them. Nothing is merged.
- `Range(i)`: $b_i/m^2$ below about $10^{-240}$, $m$ the largest of $|a_j|$, $\sqrt{b_j}$ and the prescribed nodes; `Range(0)`: `Log(l)` with $|l|>10^{15}$, or a prescribed node of a named weight over about $2^{200}$.
- `NoConvergence`: over 40 QR sweeps per eigenvalue on average, over 400 rounds for one node (3.1), a node that doesn't settle after bisection (3.2), or weights that don't add up (3.4). Seen only where two nodes are closer than about $10^{-28}$ of the largest entry, in place of `Coincide`: $a=0,1,0$ with $b_1=3.6\cdot10^{-29}$, $b_2=2.6\cdot10^{-29}$ (distance $6.2\cdot10^{-29}$). The limits are tested by themselves.

For a recurrence, lengths and $N$ are checked first, then prescribed nodes for order, then the coefficients, then whether the prescribed nodes lie outside the zeros. No recursion.

## 5. Accuracy
$u=2^{-53}$. $\lVert J\rVert$: the largest of $|a_j|$ and $\sqrt{b_j}$, without the entries that were changed for a prescribed node.

**Proved** (assuming no overflow or underflow in the steps):
1. The matrices in the table of section 1 give the rules stated there: proofs in Golub and Welsch 1969, Golub 1973. (The closed forms of 3.1 are only checked: in exact rational arithmetic for $N\le7$ and several parameters, by `tools/formulas.py`.)
2. In 3.1 the sign counts are those of a matrix whose $r_j,g_j$ differ from the stored ones by relative errors below $14u^2$. A relative change $\eta$ of one $r_j$ or $g_j$ changes every eigenvalue by a factor within $(1+\eta)^{\pm1}$. So an accepted value before its last correction lies between the right two eigenvalues of the leading block, each known to a relative error of about $28Nu^2<4\cdot10^{-27}$. (A step has three products, each with a relative error up to $5u^2$, two differences, up to about $3u^2$, and exact scalings by powers of two. Write the errors as factors $1+e$ and put those of whole lines into positive scalings of $q_j$ and $v_j$: $r_j$ and $g_j$ each keep three factors, two of products and one of a difference. For a changed $r_j=l_j^2$: scale the columns $\ge j$ of $L$ by $(1+\eta)^{1/2}$ and the rows $>j$ by its inverse; only $l_j$ changes, and every singular value by at most the factor $(1+\eta)^{1/2}$. The same for $g_j$.)
3. In 3.2, if the $N$ intervals are disjoint, each has exactly one eigenvalue: no node is missed or found twice. This is proved for exact $\gamma$ and $\lVert z\rVert$ only: the rounding errors in $\gamma$ and $\lVert z\rVert$ are not bounded by a proof; $10^{-29}$ of the largest term of the residual (or of $\lVert J\rVert$, if that is larger) is added for them. It says nothing about the accuracy of the weights.
4. Prescribed nodes, order and symmetry as in section 2, by construction or by a check on the way out.

**Measured only**, no bounds (RESULTS.md): 499 rules of named weights against values computed with 70 digits, $N$ up to $10^4$ (for $N>64$ a sample of the nodes): nodes to 1 unit of $u$; node + tail to a relative error of $4\cdot10^{-26}$, but $10^{-22}$ for nodes near 0 of the Jacobi weight with $s,t\to-1$; weights to 3.2 units of $u$; logarithms to 2.1 units of $u\max(1,|\ln w|)$. For random recurrences a reviewer's program saw weights off by up to 5.6 units where no weaker case below applies, and logarithms by 4.3.

**Weaker cases.**
- In 3.2 the error of node + tail is absolute, below $10^{-31}\max(\lVert J\rVert,|x_i|)$ in the measurements and not growing with $N$: the smaller a node beside $\lVert J\rVert$, the fewer right digits, and below about $10^{-15}\lVert J\rVert$ the node itself isn't right to $u$. On $[-1,1]$ (3.1) the same holds for nodes near 0 unless the rule is symmetric; the size that counts there is that of the interval, 1, also where $\lVert J\rVert$ is far smaller (Jacobi, $s=t=10^{10}$, `One(1)`, $N=3$: $\lVert J\rVert=10^{-5}$, error $3.4\cdot10^{-33}$, that is $4.9\cdot10^{-28}$ of the node).
- Weights in 3.2 lose accuracy when two nodes are close: a relative error of about $10^{-31}\lVert J\rVert/\text{distance}$ (seen: up to 3.1 times that), so about $10^{-3}$ just before `Coincide`. Large weights are not spared, and the errors of two close nodes need not cancel: the sum of the weights, and so every integral, can be off by the same relative size (seen: $1.4\cdot10^{-5}$; with $N=4$ and entries up to $2.4\cdot10^{28}$ beside nodes 1.1 apart $7.4\cdot10^{-7}$; $1.2\cdot10^{-10}$ for a Charlier rule with a prescribed node $2.3\cdot10^{-27}$ from the next). The answer itself has no sign of it: compare the distances of the nodes with $\lVert J\rVert$. For a small weight the distance to the nearest zero of any $q_j$, $j<N$, counts in the same way (seen: $1.2\cdot10^{-14}$ for a weight of $10^{-140}$).
- A prescribed node near a zero of $q_{N-1}$ is no weaker case by itself: the changed entries are right to double-double. But it can lie close to another node.
- A node below $2.2\cdot10^{-308}$ is right to a subnormal unit only, and its tail is 0.
- The coefficients given are taken as exact: what rounding them has changed isn't undone. For Legendre from coefficients rounded to double, the weights are off by less than 1 unit of $u$ at $N=5$, 220 at $N=200$ and 1900 at $N=1000$, the nodes by less than 3.

**Same bits.** Only $+,-,\times,/$, comparisons and `sqrt` of doubles are used; ln, exp, $\ln\Gamma$, sin and cos are our own (`elem.rs`), and no fused multiply-add. The 384-bit numbers are integers. A hash over 60 rules was the same on x86-64, x86-64 with FMA and AVX-512 allowed, and wasm32.

## 6. Cost
$O(N^2)$ time, $O(N)$ memory (measured 0.9 kB per node with the answer). Two or three evaluations per node are typical, each $O(N)$. The bisection of 3.2 adds counts, $O(N)$ each: about 104 for one node alone, fewer for each of many, as they share brackets, and up to 800 (a limit) with a prescribed node far away. Worst case found: about 40 times the usual time (12 s for $N=2000$ with nearly all nodes $10^{-19}$ apart). It grows like $N^2$, so minutes at $N=10^4$ must be expected; `stop` ends it. A Legendre rule with $N=10^5$ took 150 s and was certified (nodes 1, 2, $N/2$, $N-1$, $N$). The 384-bit recurrence is $O(N)$. `stop` is asked before every QR sweep, every evaluation of 8 nodes, every count, every 512 steps of the 384-bit recurrence, every 4096 coefficients or logarithms, and every 16384 steps of an evaluation. It isn't asked during the input checks and the last test, $O(N)$; `coefficients` has no `stop`.

For large $N$ and named weights, methods with $O(1)$ work per node (asymptotic expansions) are faster; they aren't here.

## 7. The queue entry
All its formulas were checked and are right. Differences:
- It takes weights from the first components of the QL (or QR) vectors, with an optional polish. We always use the sum of section 1; tails and logarithms come with it.
- It names $10^{-14}$ relative accuracy for the weights, "except tiny Laguerre and Hermite weights". There is no such exception here.
- An end point "inside the hull" can't be recognised from coefficients (section 1).
- An erratum in a source: formula (11.16) for $\beta^L_{n+1}$ in Gautschi's lecture notes (PROVENANCE.md) lacks a square: the denominator must be $(2n+\alpha+\beta+1)(2n+\alpha+\beta+2)^2$. (Legendre, $n=0$: nodes $\pm1$ need $\beta=1$; as printed it gives 2.)
