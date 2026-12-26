# nu.sf-wigner: Wigner 3j, 6j, 9j symbols, Clebsch-Gordan, Racah W and Gaunt coefficients

## 1. What is computed
Every angular momentum and projection is passed **doubled**, as the integer $2j$ or $2m$. The phases are those of Condon and Shortley.

| function | value | limit |
|---|---|---|
| `wigner_3j([j1,j2,j3],[m1,m2,m3])` | $\begin{pmatrix}j_1&j_2&j_3\\m_1&m_2&m_3\end{pmatrix}$, DLMF 34.2.4 | any $2j$ |
| `clebsch_gordan([j1,j2,j3],[m1,m2,m3])` | $\langle j_1m_1j_2m_2\vert j_3m_3\rangle=(-1)^{j_1-j_2+m_3}\sqrt{2j_3+1}\begin{pmatrix}j_1&j_2&j_3\\m_1&m_2&-m_3\end{pmatrix}$ | any $2j$ |
| `wigner_6j([j1,j2,j3],[l1,l2,l3])` | $\begin{Bmatrix}j_1&j_2&j_3\\l_1&l_2&l_3\end{Bmatrix}$, DLMF 34.4.2 | any $2j$ |
| `racah_w([a,b,c,d,e,f])` | $W(abcd;ef)=(-1)^{a+b+c+d}\begin{Bmatrix}a&b&e\\d&c&f\end{Bmatrix}$ | any $2j$ |
| `wigner_9j([row,row,row])` | $\sum_x(-1)^{2x}(2x+1)$ times three 6j symbols, DLMF 34.6.2 | any $2j$ |
| `gaunt([l1,l2,l3],[m1,m2,m3])` | $\int Y_{l_1m_1}Y_{l_2m_2}Y_{l_3m_3}\,d\Omega$, no factor conjugated, DLMF 34.3.22 | any $2l$ |
| `family_3j(j2,j3,m2,m3)` | the 3j symbols with $m_1=-m_2-m_3$ for all $j_1$, as doubles | $2j_2,2j_3\le1000000$ |

"Any" is any `i32`: the exact functions have no limit but that type's, and memory and time end a computation. The limit of a family is that of its whole numbers (4.6).

Mind the order of the arguments of `clebsch_gordan`: first the three $j$, then the three $m$.

**Exact values.** The first six return an `Exact`: $\pm s\sqrt n/q$, for Gaunt coefficients other than 0 $\pm s\sqrt n/(q\sqrt\pi)$ (`over_sqrt_pi`), with integers $s\ge0$, $q\ge1$, $\gcd(s,q)=1$, and $n\ge1$ squarefree; 0 is $0\sqrt1/1$ without a sign and without the factor $1/\sqrt\pi$, for all functions. This form is unique: $s^2n/q^2$ is a rational number $r$; $n$ is the product of the primes with an odd exponent in $r$, and then $s/q=\sqrt{r/n}$ in lowest terms. A nonzero value of the one kind never equals one of the other, as $\pi$ is irrational. So equal values have equal fields and `==` compares values ($n$ and $q$ can have common factors: $\sqrt2/2$). The integers are of the type `Nat`: `words()` gives 64-bit words, the lowest first; `Display` prints decimal digits.

**Doubles.** `to_f64` gives the double nearest to the exact value, of two equally near ones the one with an even last digit. A value of size at most $2^{-1075}$ gives 0 with the sign of the value. (Some 6j symbols within the limits are that small: section 3.5.)

## 2. Zeros and errors
A symbol is 0 if one of its triangles fails ($|a-b|\le c\le a+b$ and $a+b+c$ an integer; three $j$ whose sum isn't an integer count as this), if $m_1+m_2+m_3\ne0$ ($m_1+m_2\ne m_3$ for Clebsch-Gordan), or if $|m|>j$. Zeros that the selection rules don't show come out of the sums as exact zeros.

Errors, in this order:
1. for each $j$ in the order of the arguments: `Negative` ($2j<0$), `TooLarge` (above the limit of a family);
2. `Parity`: some $j-m$ isn't an integer; for `gaunt` also an odd $2l$;
3. `Cancelled`: `stop` returned true.

So an error of the first two kinds comes even if another selection rule would make the symbol 0. Any `i32` is allowed as an argument.

## 3. Method
### 3.1 3j symbols
Let $a=j_1+j_2-j_3$, $b=j_1-j_2+j_3$, $c=-j_1+j_2+j_3$, $J=j_1+j_2+j_3$, $x=j_1-m_1$, $y=j_2+m_2$. In DLMF 34.2.4 the six factorials under $(-1)^s$ are $s!(a-s)!\cdot(x-s)!(b-x+s)!\cdot(y-s)!(c-y+s)!$, hence
$$\begin{pmatrix}j_1&j_2&j_3\\m_1&m_2&m_3\end{pmatrix}=(-1)^{j_1-j_2-m_3}\Bigl(\frac{\prod_i(j_i+m_i)!\,(j_i-m_i)!}{a!\,b!\,c!\,(J+1)!}\Bigr)^{1/2}S,\qquad S=\sum_s(-1)^s\binom as\binom b{x-s}\binom c{y-s}.$$
All terms are integers. Each comes from the one before by a factor whose numerator and denominator are products of two numbers below $2^{63}$: one multiplication by a word and one exact division by a word, or two of each where a product isn't a word.

### 3.2 6j symbols
Let $a_0\ge a_1\ge a_2\ge a_3$ be the sums over the four triangles $(j_1j_2j_3),(j_1l_2l_3),(l_1j_2l_3),(l_1l_2j_3)$, in descending order, and $b_1,b_2,b_3$ the sums over $(j_1j_2l_1l_2),(j_2j_3l_2l_3),(j_3j_1l_3l_1)$. Every $b_i-a_k$ has the form $u+v-w$ for one of the triangles, so it is an integer $\ge0$. DLMF 34.4.2 becomes
$$\Delta\Delta\Delta\Delta\ \frac{(a_0+1)!}{\prod_{i=1}^3(b_i-a_i)!}\sum_{t=a_0}^{\min b_i}(-1)^t\binom{t+1}{a_0+1}\prod_{i=1}^3\binom{b_i-a_i}{t-a_i},\qquad \Delta(abc)^2=\frac{(a+b-c)!\,(a-b+c)!\,(-a+b+c)!}{(a+b+c+1)!},$$
again a sum of integers, with such factors from term to term.

### 3.3 9j symbols
In DLMF 34.6.2 the triangles that contain $x$ are $(j_{11}j_{33}x)$, $(j_{21}j_{32}x)$, $(j_{12}j_{23}x)$, each in two of the three 6j symbols: their $\Delta$ appear squared, and only the $\Delta$ of the six rows and columns stay under the root. Each term is an integer (the product of three sums as in 3.2) times a rational number, which is kept as exponents of primes. The sum is kept as an integer times a common factor; when a term has a smaller exponent of some prime, the factor is lowered.

### 3.4 Gaunt coefficients
Two 3j symbols and the root of $(2l_1+1)(2l_2+1)(2l_3+1)/4$; the $1/\sqrt\pi$ stays apart. If $l_1+l_2+l_3$ is odd, the value is 0 (DLMF 34.3.5).

### 3.5 Canonical form, sizes
Everything outside the sum is a rational number under a root, kept as exponents of the primes up to $J+1$, found by a sieve in every call (the largest factorial is $(J+1)!$, for the triangle with the largest $J$; all other factors are at most $J+1$, or the 4 of 3.4). The exponent of $p$ in $n!$ is $\sum_k\lfloor n/p^k\rfloor$. A prime with an odd exponent goes into $n$; the rest of its exponent, halved, goes into $s$ or, after the common factors with $S$ are divided out, into $q$.

Sizes, for $2j\le2000$. A product of binomials is at most 2 to the sum of the upper numbers, so $S\le2^J\le2^{3000}$ for 3j (Vandermonde's sum bounds the sum of all terms) and $S<1001\cdot2^{4001+3000}<2^{7011}$ for 6j ($t\le\min b_i\le\frac43\cdot3000$, and $\sum b_i=\sum a_k$). Seen in some 30000 values with arguments near the limits: $s$ up to 2741 bits, $n$ up to 3846, $q$ up to 3070. The integers are our own (`nat.rs`), with schoolbook products: the engine's integers, which have a known fault from about 256000 bits on (wasm32: 128000), aren't used in `src/`.

The smallest nonzero values known are $2^{-1002.6}$ (3j: $\frac12(2000,1000,1000;0,1000,-1000)$) and $2^{-2005.2}$ (6j: $\frac12\{1000,1000,2000;1000,1000,2000\}$), found by search, not proved smallest. So for 6j symbols the doubles can be subnormal or 0. Nothing in the program rests on these figures: 3.6 holds for every size.

### 3.6 Rounding
With $v=\sqrt{A/B}$, $A=s^2n$, $B=q^2$, the comparison of $v$ with $m2^e$ is that of $A$ with $Bm^22^{2e}$, in integers. A first guess in floating point is corrected by such comparisons until $m2^e\le v<(m+1)2^e$ with $2^{52}\le m<2^{53}$ or $e=-1074$; one more comparison, with $(m+\frac12)2^e$, rounds. For $v=\sqrt{A/(B\pi)}$, $\pi$ is enclosed between two integers over $2^k$ (Machin's formula, with a bound for the truncations), $k=64$ first; $k$ is doubled while the enclosure doesn't decide. That ends because $\pi$ is irrational: $A=Bm^22^{2e}\pi$ can't hold.

## 4. Families of 3j symbols in double precision
`Family`: `two_j1_min` is $2j_1$ of the first value, $j_{\min}=\max(|j_2-j_3|,|m_1|)$; then $j_1$ grows by 1 up to $j_2+j_3$. If $|m_2|>j_2$ or $|m_3|>j_3$ the list is empty (all symbols are 0).

**4.1 Recurrence** (DLMF 34.3.15; Luscombe and Luban, Table I). With $J=2j_1$ and all other arguments doubled too ($J_2$, $M_1$, ...):
$$J\alpha(J{+}2)\,f(J{+}2)-2(J{+}1)X(J)\,f(J)+(J{+}2)\alpha(J)\,f(J{-}2)=0,$$
$$X=(J_2(J_2{+}2)-J_3(J_3{+}2))M_1-J(J{+}2)(M_3-M_2),$$
$$\alpha(J)^2=(J^2-(J_2-J_3)^2)\,((J_2+J_3+2)^2-J^2)\,(J^2-M_1^2).$$
$X$ and $\alpha^2$ are computed as exact integers. For $J=0$ (only if $j_2=j_3$, $m_1=0$) the line says $0=0$; divided by $J(J+2)$ first it is $2\beta f(2)+2(M_3-M_2)f(0)=0$, $\beta^2=(2J_2+2)^2-4$.

**4.2 Both ends.** $\alpha$ is 0 at $j_{\min}$ and at $j_2+j_3+1$, and nowhere between, so each end value determines the solution, and it isn't 0. Where $|2(J+1)X|^2>4\,J(J+2)\alpha(J)\alpha(J+2)$ solutions grow or fall off (forbidden regions, at the ends); between, they oscillate. From an end inwards the wanted solution is the growing one, so an error stays small beside it. The two solutions are computed up to the middle of the oscillating part (if there is none: to the $j_1$ that comes nearest to it) and joined there by least squares over two neighbouring values, which can't both be 0.

**4.3 Scale and sign.** All steps are in double-double arithmetic (`dd.rs`), with a separate exponent (a multiple of 200) for every value: no overflow or underflow for any length of the forbidden regions. The scale comes from $\sum(2j_1+1)f^2=1$, the sign from that of the last value, $(-1)^{j_2-j_3-m_1}$. A value whose double-double number is multiplied by its scale is rounded once: values below the normal range are right to a unit of $2^{-1074}$, smaller ones are 0 with their sign.

**4.4 Zeros.** Inside the oscillating part a true 0 comes out of the recurrence as rounding error. Measured beside the next value: at most $7.5\cdot10^{-31}$ for $2j_2,2j_3\le60$ (all families; the largest at $(j_2,j_3,m_2,m_3)=\frac12(42,42,32,-40)$, $2j_1=28$), up to $10^{-28}$ near $2j=2000$ and up to $1.5\cdot10^{-25}\approx2^{-82.4}$ near $2j=200000$ (the largest in about 40000 zeros that were looked at there; the worst have $m_2=-j_2+1$). So size alone doesn't decide. A value below $2^{-30}$ of the next one is only a candidate; whether it is 0 is decided by the integer sum $S$ of 3.1, computed modulo $p_1=2^{61}-1$ and $p_2=2^{62}-57$:
- If $S\not\equiv0$ modulo one of them, then $S\ne0$: proved. The value stays as the recurrence gave it.
- If $S\equiv0$ modulo both, 0 is returned. This is not a proof: a nonzero $S$ divisible by $p_1p_2\approx2^{123}$ would be taken for 0. For a number without a reason to be divisible by them the chance is about $2^{-123}$.

(All factors in the steps from term to term are below $p_1$, so in $S=t_0\,n/d$ neither the first term $t_0$ nor $d$ is divisible by $p_1$ or $p_2$, and only $n$ is computed.) The bound $2^{-30}$ only has to lie above the rounding errors, which isn't proved; it is $2^{52}$ times the largest one measured. Raising it would change no answer and cost time. Where all $X(J)=0$ (all $m=0$, or $j_2=j_3$ and $m_2=m_3$), every second value is 0 by the recurrence itself, comes out as exactly 0, and isn't tested. Zeros are returned without a sign. In the forbidden region at the lower end one step makes values larger by a factor up to about $(j_2+j_3)^{1.5}<2^{28}$ (an estimate), so candidates there are rare at most, and harmless.

**4.5 Accuracy: measured, no proved bound.** RESULTS.md has the numbers. Apart from values next to a sign change (below), values in the normal range of doubles had a relative error below $2^{-53}$ in all comparisons with exact ones: up to $2j=2000$ every such value of 3695 families (all 3025 with $2j\le9$, 646 random, 24 chosen), for $2j$ up to 200000 a sample. Values below $2^{-1022}$ were right to one unit of $2^{-1074}$, and so 0 with the right sign where they are small enough: there is no relative accuracy there.

Next to a sign change the error is that of double-double arithmetic beside the neighbours. A value of size $\rho$ beside the next one loses relative accuracy when $\rho$ comes near $2^{53}$ times the rounding error of 4.4: from about $\rho=10^{-15}$ (2j = 60) to $10^{-9}$ (near $2j=200000$). Values as small as that are rare; a search for them found, as the worst, $f$ of $(j_2,j_3,m_2,m_3)=\frac12(97650,190788,-97646,93486)$ at $2j_1=166678$: $\rho=6.9\cdot10^{-12}$, error $35.8\cdot2^{-53}$. Should there be a nonzero value with $\rho$ below the rounding errors, it is returned as nonzero, but neither its digits nor its sign can be trusted; we know of none (the smallest $\rho$ met is that $6.9\cdot10^{-12}$).

**Same bits.** Only $+,-,\times,/$ of doubles are used, an integer square root, no fused multiply-add. A hash over exact values and families was the same on x86-64, x86-64 with `target-cpu=native`, and wasm32.

**4.6 The limit.** Let $D=1000000$ bound $2j_2$ and $2j_3$. Then in 4.1 $\alpha^2\le\frac4{27}(2D+2)^6<2^{123}$, within `i128` and the $2^{126}$ that the conversion to double-double asks for, and $|(J_2(J_2+2)-J_3(J_3+2))M_1|+J(J+2)|M_3-M_2|<8.1\cdot10^{18}<2^{63}$; in 4.4 the factors from term to term are below $2D^3=2\cdot10^{18}<p_1$. For $2j$ between 200000 and 1000000 the accuracy was measured against sums with 70 digits: 1720 values in the normal range, among them the smallest ones beside changes of sign, in 120 random families with $2j_2,2j_3\ge500000$ and at most 300 terms in the sum. All had a relative error below $2^{-53}$.

## 5. The check (`check/`) and why its sign is right
Independent of `src/`: no factorials, no single sums. $(J_1+J_2)^2\psi=j_3(j_3+1)\psi$ for $\psi=\sum c(m_1)\,|j_1m_1\rangle|j_2,m_3-m_1\rangle$ is a three-term equation in $m_1$ with off-diagonal entries that are roots of integers; written for $c$ times the product of those roots it is a recurrence in integers. It gives $c^2$ as a fraction and the signs up to a common one.

*The common sign: $c>0$ at the largest $m_1$.* For $m_3=j_3$ this is the convention, $\langle j_1j_1j_2,j_3{-}j_1|j_3j_3\rangle>0$. Going down with $J_-$ from $m$ to $m-1$, the largest $m_1$ is $\mu=\min(j_1,m-1+j_2)$. If $\mu=j_1$, only the term with $c_m(j_1)>0$ contributes. If $\mu=m-1+j_2<j_1$, then $m_2=-j_2$ there and two terms contribute, $c_1x+c_2x'$, with $x=c_m(\mu+1)>0$ and $x'=c_m(\mu)$, $c_1^2=(j_1-\mu)(j_1+\mu+1)$, $c_2^2=2j_2$. The last line of the equation for $m$ is $Bx+c_1c_2x'=0$ with $B=j_1(j_1+1)+j_2(j_2+1)-2j_2(\mu+1)-j_3(j_3+1)$, so the sum is $(c_1^2-B)x/c_1=(j_3(j_3+1)-m(m-1))x/c_1>0$.

6j symbols come from the recurrence, normalisation and sign of Luscombe and Luban, Table I; 9j symbols from three such vectors; families from 4.1 in exact integers. `exact` accepts exactly the canonical form of the value, if none of $s,n,q$ has more than 10000 bits (`TooLong`; right values are known up to 3846 bits), and takes $2j\le2000$ (9j: 400); `nearest` decides whether a double is the nearest one; `family` returns the relative error of each value and refuses wrong signs (also of values that underflow to 0, and $-0$ for a true 0), NaN and errors above a bound; subnormal values must be right to one unit of $2^{-1074}$. It uses the engine's `BigInt` (the longest number seen in the tests has 223670 bits, for the 6j symbol with all $2j=2000$, the product of one of 5152 and one of 218518 bits; with claims up to the limit it stays below 249000: below the 256000 bits from which the engine's fault is known on 64-bit machines; on wasm32, where it starts at 128000, `check/` should not be used above $2j=1000$).

## 6. Cost
3j and 6j: up to $\min(a,x,y)+1$ and $\min b_i-a_0+1$ terms ($O(j)$) of $O(j)$ bits, so $O(j^2)$ bit operations; 9j: up to $2j+1$ times three 6j sums, and the products. Families: $O(1)$ double-double operations per value, and for every candidate of 4.4 a sum of $O(j)$ terms modulo two words (at the limit, one with 99000 terms made no difference that could be measured beside 0.14 s for the family); memory: about 100 bytes per value. No table is kept between calls; nothing grows except with the arguments.

`stop` is asked before every 32 terms of a sum (so at least once per sum), once more at the end of a 9j symbol, and besides after every $2^{21}$ steps of work with single words wherever they are done: the sieve, exponents, sums, products, the canonical form, `to_f64`. In families it is asked once at the start, every 256 steps of the recurrence, once after the join, every 8192 values in the other passes, and every 4096 terms of a sum that decides a zero. If the selection rules decide, it isn't asked at all.

## 7. Proved and measured
Proved, given that the code does what sections 3 and 5 say: exact values, the canonical form, correct rounding (Gaunt included), the end of every loop. The formulas are those of DLMF; independently of it the tests confirm them from the definitions for small arguments.
Also proved: a value of a family below $2^{-30}$ of the next one is set to 0 only if $p_1p_2$ divides its sum. (Other zeros: every second value where all $X=0$, and values at most $2^{-1075}$.)
Measured only: everything else in section 4 about accuracy and zeros, the sizes and times.

## 8. The queue entry
All its formulas are right. Differences:
- Terms are products of binomials, computed one from another by exact division, instead of terms made of prime exponents over a common denominator. The prime exponents are used for everything outside the sum, for the first term, and in the sum over $x$ of a 9j symbol.
- `s` is given as a sign and a size.
- Gaunt coefficients aren't of the form $s\sqrt n/q$: the factor $1/\sqrt\pi$ is stated by `over_sqrt_pi`.
- Families go up to $2j=1000000$ and use double-double arithmetic inside.
- Only the family in $j_1$ that the entry names is there: none in $m$, none of 6j symbols.
