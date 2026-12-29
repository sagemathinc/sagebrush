//! Checks a strong rank-revealing QR factorization, an interpolative, a two-sided and a CUR decomposition from their definitions, sharing no code with
//! the pack.
//!
//! Range. Every number, an entry or a norm, has a power of two of its own beside a significand. So nothing overflows or underflows, and a
//! test means the same at every scale. In a sum, terms under 2^-1022 of its largest are left out, far less than its rounding error. Anything that isn't finite is refused.
//! Precision. Every inner product is summed as if in twice the working precision (Ogita, Rump and Oishi 2005, algorithm 5.3).
//! Nothing the pack claims is used as an allowance: norms, singular values, bases and errors are computed here.
//! (`Ext`, `M`, the sums and the Jacobi rotation are from check/ of the pack nu.la-cod-lstsq; the checks are new.)

use std::cmp::Ordering;

/// (re, im); real matrices have im = 0.
pub type Z = (f64, f64);

/// m 2^e with m = 0 or 1 <= |m| < 2: a number whose size can't overflow.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ext {
    m: f64,
    e: i64,
}
impl Ext {
    pub const ZERO: Ext = Ext { m: 0.0, e: 0 };
    /// x 2^e for a finite x >= 0; panics for any other
    pub fn new(x: f64, e: i64) -> Ext {
        assert!(x.is_finite() && x >= 0.0, "a norm must be finite: {x}");
        if x == 0.0 {
            return Ext::ZERO;
        }
        let (mut m, mut e) = (x, e);
        while m < 1e-300 {
            m *= 2f64.powi(200);
            e -= 200;
        }
        let k = ((m.to_bits() >> 52) & 0x7ff) as i64 - 1023;
        Ext { m: f64::from_bits((m.to_bits() & !(0x7ff << 52)) | (1023 << 52)), e: e + k }
    }
    pub fn times(self, o: Ext) -> Ext {
        Ext::new(self.m * o.m, self.e + o.e)
    }
    pub fn plus(self, o: Ext) -> Ext {
        if self.m == 0.0 {
            return o;
        }
        if o.m == 0.0 {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        Ext::new(a.m + b.m * pow2(b.e - a.e), a.e)
    }
    /// self / o as a double (infinite if o is 0 and self isn't)
    pub fn over(self, o: Ext) -> f64 {
        if self.m == 0.0 {
            return 0.0;
        }
        if o.m == 0.0 {
            return f64::INFINITY;
        }
        let q = self.m / o.m;
        match self.e - o.e {
            d if d > 1022 => f64::INFINITY,
            d => q * pow2(d),
        }
    }
    pub fn at_most(self, o: Ext) -> bool {
        self.partial_cmp(&o).is_some_and(|c| c != Ordering::Greater)
    }
}
impl PartialOrd for Ext {
    fn partial_cmp(&self, o: &Ext) -> Option<Ordering> {
        if self.m == 0.0 || o.m == 0.0 {
            return self.m.partial_cmp(&o.m);
        }
        Some(self.e.cmp(&o.e).then(self.m.partial_cmp(&o.m)?))
    }
}
/// 2^e; 0 under 2^-1022
fn pow2(e: i64) -> f64 {
    match e {
        e if e < -1022 => 0.0,
        e if e > 1023 => f64::INFINITY,
        e => f64::from_bits(((e + 1023) as u64) << 52),
    }
}

/// Algorithm 3.1 (TwoSum, Knuth's) of Ogita, Rump and Oishi 2005: x = fl(a + b) and y with x + y = a + b exactly.
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}
/// Their algorithm 3.5 (TwoProductFMA): x = fl(a b) and y with x + y = a b exactly.
fn two_product(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    (x, a.mul_add(b, -x))
}
/// The running sums p and s of their algorithm 5.3 (Dot2). It starts from zeros, or from a first term in `p`.
#[derive(Clone, Copy, Default)]
struct Dot2 {
    p: f64,
    s: f64,
}
impl Dot2 {
    /// one step of the loop, for the term a b
    fn add_prod(&mut self, a: f64, b: f64) {
        let (h, r) = two_product(a, b);
        let (p, q) = two_sum(self.p, h);
        (self.p, self.s) = (p, self.s + (q + r));
    }
    fn get(self) -> f64 {
        self.p + self.s
    }
}

/// A matrix by columns: entry k is 2^x[k] d[k], with the larger part of d[k] in [1, 2), or d[k] = 0.
#[derive(Clone, Debug)]
pub struct M {
    pub rows: usize,
    pub cols: usize,
    d: Vec<Z>,
    x: Vec<i64>,
}
/// z 2^e in that form
fn entry(z: Z, e: i64) -> (Z, i64) {
    let big = z.0.abs().max(z.1.abs());
    if big == 0.0 {
        return ((0.0, 0.0), 0);
    }
    let k = Ext::new(big, 0).e;
    // (two factors: 2^-k itself may be out of range)
    let h = -k / 2;
    let (f, g) = (pow2(h), pow2(-k - h));
    ((z.0 * f * g, z.1 * f * g), e + k)
}
const NIL: Z = (0.0, 0.0);
impl M {
    pub fn new(rows: usize, cols: usize, a: &[Z]) -> Result<M, String> {
        if a.len() != rows * cols {
            return Err("the wrong number of entries".into());
        }
        if a.iter().any(|z| !z.0.is_finite() || !z.1.is_finite()) {
            return Err("an entry isn't finite".into());
        }
        let (d, x) = a.iter().map(|z| entry(*z, 0)).unzip();
        Ok(M { rows, cols, d, x })
    }
    fn col(&self, j: usize) -> &[Z] {
        &self.d[j * self.rows..(j + 1) * self.rows]
    }
    /// rows from..to of column j
    fn piece(&self, j: usize, from: usize, to: usize) -> M {
        let r = j * self.rows + from..j * self.rows + to;
        M { rows: to - from, cols: 1, d: self.d[r.clone()].to_vec(), x: self.x[r].to_vec() }
    }
    fn column(&self, j: usize) -> M {
        self.piece(j, 0, self.rows)
    }
    /// the first `rows` rows of some columns
    fn select(&self, rows: usize, cols: impl Iterator<Item = usize>) -> M {
        let mut m = M { rows, cols: 0, d: vec![], x: vec![] };
        for j in cols {
            let c = self.piece(j, 0, rows);
            m.d.extend(c.d);
            m.x.extend(c.x);
            m.cols += 1;
        }
        m
    }
    pub fn norm(&self) -> Ext {
        let Some(top) = self.d.iter().zip(&self.x).filter(|(z, _)| **z != NIL).map(|(_, x)| *x).max() else { return Ext::ZERO };
        let mut s = Dot2::default();
        for (z, x) in self.d.iter().zip(&self.x).filter(|(z, _)| **z != NIL) {
            let f = pow2(x - top);
            s.add_prod(z.0 * f, z.0 * f);
            s.add_prod(z.1 * f, z.1 * f);
        }
        Ext::new(s.get().max(0.0).sqrt(), top)
    }
}

/// A^H B (`adj`) or A B
fn mul(adj: bool, a: &M, b: &M) -> M {
    let (r, k) = if adj { (a.cols, a.rows) } else { (a.rows, a.cols) };
    assert_eq!(k, b.rows);
    sums(r, b.cols, None, if adj { 1 } else { a.rows }, if adj { a.rows } else { 1 }, if adj { -1.0 } else { 1.0 }, 1.0, a, b)
}
/// C - A B, each entry one sum
fn minus(c: &M, a: &M, b: &M) -> M {
    assert_eq!((c.rows, c.cols, a.cols), (a.rows, b.cols, b.rows));
    sums(c.rows, c.cols, Some(c), a.rows, 1, 1.0, -1.0, a, b)
}
/// Entries c_ij + sign * sum over l of a[i * down + l * along] b_lj, a's imaginary part times `conj`.
#[allow(clippy::too_many_arguments)]
fn sums(r: usize, cols: usize, c: Option<&M>, along: usize, down: usize, conj: f64, sign: f64, a: &M, b: &M) -> M {
    let mut m = M { rows: r, cols, d: Vec::with_capacity(r * cols), x: Vec::with_capacity(r * cols) };
    for j in 0..cols {
        let (bd, bx) = (b.col(j), &b.x[j * b.rows..(j + 1) * b.rows]);
        for i in 0..r {
            let first = c.map_or((NIL, 0), |c| (c.d[i + j * r], c.x[i + j * r]));
            let mut top = if first.0 == NIL { i64::MIN } else { first.1 };
            for l in 0..b.rows {
                let p = i * down + l * along;
                if bd[l] != NIL && a.d[p] != NIL {
                    top = top.max(a.x[p] + bx[l]);
                }
            }
            if top == i64::MIN {
                m.d.push(NIL);
                m.x.push(0);
                continue;
            }
            let f = if first.0 == NIL { 0.0 } else { pow2(first.1 - top) };
            let (mut re, mut im) = (Dot2 { p: first.0 .0 * f, s: 0.0 }, Dot2 { p: first.0 .1 * f, s: 0.0 });
            for l in 0..b.rows {
                let p = i * down + l * along;
                let (x, y) = (a.d[p], bd[l]);
                if x == NIL || y == NIL {
                    continue;
                }
                let f = sign * pow2(a.x[p] + bx[l] - top);
                let (y, xi) = ((y.0 * f, y.1 * f), x.1 * conj);
                re.add_prod(x.0, y.0);
                re.add_prod(-xi, y.1);
                im.add_prod(x.0, y.1);
                im.add_prod(xi, y.0);
            }
            let (z, e) = entry((re.get(), im.get()), top);
            m.d.push(z);
            m.x.push(e);
        }
    }
    m
}

/// ||Q^H Q - I||_F
pub fn orthogonality(q: &M) -> f64 {
    let g = mul(true, q, q);
    let mut s = 0.0;
    for j in 0..g.cols {
        for i in 0..g.rows {
            let (z, f) = (g.d[i + j * g.rows], pow2(g.x[i + j * g.rows]));
            let one = if i == j { 1.0 } else { 0.0 };
            s += (z.0 * f - one).powi(2) + (z.1 * f).powi(2);
        }
    }
    s.sqrt()
}

fn need(ok: bool, what: impl FnOnce() -> String) -> Result<(), String> {
    if ok {
        Ok(())
    } else {
        Err(what())
    }
}
fn orthonormal(q: &M, tol: f64, name: &str) -> Result<f64, String> {
    let o = orthogonality(q);
    need(o <= tol, || format!("{name} isn't orthonormal: {o:e}"))?;
    Ok(o)
}
fn permutation(p: &[usize], n: usize) -> Result<(), String> {
    let mut seen = vec![false; n];
    need(p.len() == n && p.iter().all(|j| *j < n && !std::mem::replace(&mut seen[*j], true)), || "not a permutation".into())
}


impl M {
    /// Some columns, all rows.
    pub fn cols_at(&self, c: &[usize]) -> M {
        self.select(self.rows, c.iter().copied())
    }
    pub fn adjoint(&self) -> M {
        let (mut d, mut x) = (vec![NIL; self.d.len()], vec![0; self.d.len()]);
        for j in 0..self.cols {
            for i in 0..self.rows {
                let z = self.d[i + j * self.rows];
                d[j + i * self.cols] = (z.0, -z.1);
                x[j + i * self.cols] = self.x[i + j * self.rows];
            }
        }
        M { rows: self.cols, cols: self.rows, d, x }
    }
    pub fn rows_at(&self, r: &[usize]) -> M {
        self.adjoint().cols_at(r).adjoint()
    }
    fn beside(&self, o: &M) -> M {
        assert_eq!(self.rows, o.rows);
        M { rows: self.rows, cols: self.cols + o.cols, d: [&self.d[..], &o.d].concat(), x: [&self.x[..], &o.x].concat() }
    }
    fn above(&self, o: &M) -> M {
        self.adjoint().beside(&o.adjoint()).adjoint()
    }
    fn eye(k: usize) -> M {
        let mut m = M { rows: k, cols: k, d: vec![NIL; k * k], x: vec![0; k * k] };
        (0..k).for_each(|i| m.d[i + i * k] = (1.0, 0.0));
        m
    }
    /// The entries' moduli
    fn moduli(&self) -> Vec<Ext> {
        (0..self.d.len()).map(|i| Ext::new(self.d[i].0.hypot(self.d[i].1), self.x[i])).collect()
    }
}
fn t(x: f64) -> Ext {
    Ext::new(x, 0)
}
/// claimed and x differ by at most slack?
fn near(claimed: f64, x: Ext, slack: Ext) -> bool {
    claimed.is_finite() && claimed >= 0.0 && x.at_most(t(claimed).plus(slack)) && t(claimed).at_most(x.plus(slack))
}
/// Half a unit of the last place at the bottom of the range, a few times: what a claimed norm may be off by because it is a double.
const LAST: Ext = Ext { m: 1.0, e: -1073 };

/// The factorization's parts: Q m x m, R11 k x k, R12 k x (n - k), R22 (m - k) x (n - k), and the permutation.
pub struct Parts<'a> {
    pub q: &'a M,
    pub r11: &'a M,
    pub r12: &'a M,
    pub r22: &'a M,
    pub p: &'a [usize],
}

/// A P = Q [R11 R12; 0 R22]: Q unitary to tol, R11 upper triangular, and **every column** right to tol times its norm.
pub fn factorization(a: &M, f: &Parts, tol: f64) -> Result<f64, String> {
    let (m, n, k) = (a.rows, a.cols, f.r11.cols);
    need(
        k <= m.min(n) && (f.q.rows, f.q.cols) == (m, m) && f.r11.rows == k && (f.r12.rows, f.r12.cols) == (k, n - k) && (f.r22.rows, f.r22.cols) == (m - k, n - k),
        || "the shapes aren't a factorization's".into(),
    )?;
    permutation(f.p, n)?;
    for j in 0..k {
        need(f.r11.col(j)[j + 1..].iter().all(|z| *z == NIL), || format!("R11 has an entry below the diagonal in column {j}"))?;
    }
    orthonormal(f.q, tol, "Q")?;
    let zero = M { rows: m - k, cols: k, d: vec![NIL; (m - k) * k], x: vec![0; (m - k) * k] };
    let r = f.r11.beside(f.r12).above(&zero.beside(f.r22));
    let mut worst = 0.0f64;
    for (j, pj) in f.p.iter().enumerate() {
        let aj = a.column(*pj);
        let e = minus(&aj, f.q, &r.column(j)).norm();
        need(e.at_most(aj.norm().times(t(tol)).plus(LAST.times(t((4 * m) as f64)))), || format!("column {j}: A P - Q R is {:e} of the column", e.over(aj.norm())))?;
        if e > LAST.times(t((4 * m) as f64)) {
            worst = worst.max(e.over(aj.norm()));
        }
    }
    Ok(worst)
}

/// The two inequalities of a strong rank-revealing factorization, with g = (1 + f^2 k (n - k))^(1/2) and singular values computed here:
/// sigma_i(R11) g >= sigma_i(A) and sigma_j(R22) <= g sigma_{k+j}(A), each to tol ||A||. Returns the largest sigma_i(A) / sigma_i(R11) and
/// sigma_j(R22) / sigma_{k+j}(A) over i, j whose sigma(A) is over 1e4 tol ||A||.
pub fn bounds(a: &M, r11: &M, r22: &M, f: f64, tol: f64) -> Result<(f64, f64), String> {
    let (k, n) = (r11.cols, a.cols);
    need(f.is_finite() && f >= 1.0, || "f must be a number from 1 on".into())?;
    let g = (1.0 + f * f * k as f64 * (n - k) as f64).sqrt();
    let (s, s1, s2) = (singular_values(a)?, singular_values(r11)?, singular_values(r22)?);
    let top = s.first().copied().unwrap_or(Ext::ZERO);
    let slack = top.times(t(tol));
    let seen = top.times(t(1e4 * tol));
    let at = |i: usize| s.get(i).copied().unwrap_or(Ext::ZERO);
    let mut w = (1.0f64, 1.0f64);
    for i in 0..k {
        need(at(i).at_most(s1[i].times(t(g)).plus(slack.times(t(g)))), || format!("sigma_{i}(R11) is {:e} of A's, under 1/{g:.3}", s1[i].over(at(i))))?;
        if at(i) > seen {
            w.0 = w.0.max(at(i).over(s1[i]));
        }
    }
    for (j, x) in s2.iter().enumerate() {
        need(x.at_most(at(k + j).times(t(g)).plus(slack.times(t(g)))), || format!("sigma_{j}(R22) is {:e} times A's, over {g:.3}", x.over(at(k + j))))?;
        if at(k + j) > seen {
            w.1 = w.1.max(x.over(at(k + j)));
        }
    }
    Ok(w)
}

/// An orthonormal basis of the columns of a, by Gram and Schmidt (SPEC.md, "Small loops") with each step done three times. (A column that depends on those before gives a basis vector of
/// rounding error's direction.)
pub fn basis(a: &M) -> M {
    let mut q = M { rows: a.rows, cols: 0, d: vec![], x: vec![] };
    for j in 0..a.cols {
        let v = apart(&q, &a.column(j));
        let n = v.norm();
        if n == Ext::ZERO {
            continue;
        }
        let u = M { x: v.x.iter().map(|x| x - n.e).collect(), d: v.d.iter().map(|z| (z.0 / n.m, z.1 / n.m)).collect(), ..v };
        // (its entries' form again)
        let (d, x) = u.d.iter().zip(&u.x).map(|(z, e)| entry(*z, *e)).unzip();
        q = q.beside(&M { rows: a.rows, cols: 1, d, x });
    }
    q
}
/// v less its part in the span of the orthonormal q
fn apart(q: &M, v: &M) -> M {
    let mut v = v.clone();
    for _ in 0..3 {
        if q.cols > 0 {
            v = minus(&v, q, &mul(true, q, &v));
        }
    }
    v
}

/// The largest factor by which one interchange, a chosen column i for another column j, changes the volume of the chosen columns, from distances:
/// dist(a_j, span of the others chosen) / dist(a_i, the same span). (Gu and Eisenstat's Lemma 3.1 says it is rho_ij.)
pub fn best_interchange(a: &M, idx: &[usize], k: usize) -> Result<f64, String> {
    permutation(idx, a.cols)?;
    let mut best = 0.0f64;
    for i in 0..k {
        let others: Vec<usize> = (0..k).filter(|l| *l != i).map(|l| idx[l]).collect();
        let q = basis(&a.cols_at(&others));
        let own = apart(&q, &a.column(idx[i])).norm();
        need(own > Ext::ZERO, || format!("chosen column {i} depends on the others"))?;
        for j in k..a.cols {
            best = best.max(apart(&q, &a.column(idx[j])).norm().over(own));
        }
    }
    Ok(best)
}

/// idx is a permutation, |T| <= f (1 + 1e-10), and T is right **for these columns**: every column of A[:, rest] - A[:, J] T is orthogonal to A[:, J], to
/// tol ||a_i|| (||a_j|| + sum ||a_l|| |T_lj|) for each chosen a_i. (A T from a sketch isn't meant to pass the last.)
/// This allows T_ij an error of tol ||a_j|| / ||a_i||: beside a much larger a_j, the entry for a tiny chosen column isn't determined by A to better than a rounding error
/// of a_j, so a wrong one passes there.
pub fn coefficients(a: &M, idx: &[usize], k: usize, tm: &M, f: f64, tol: f64) -> Result<(), String> {
    permutation(idx, a.cols)?;
    need(k <= a.rows.min(a.cols) && (tm.rows, tm.cols) == (k, a.cols - k), || "T has the wrong shape".into())?;
    need(!f.is_nan(), || "f is NaN".into())?;
    if f.is_finite() {
        need(tm.moduli().iter().all(|x| x.at_most(t(f * (1.0 + 1e-10)))), || "an entry of T is over f".into())?;
    }
    let c = a.cols_at(&idx[..k]);
    let norms: Vec<Ext> = (0..k).map(|i| c.column(i).norm()).collect();
    for j in 0..a.cols - k {
        let (aj, tj) = (a.column(idx[k + j]), tm.column(j));
        let e = minus(&aj, &c, &tj);
        let size = tj.moduli().iter().zip(&norms).fold(aj.norm(), |s, (x, n)| s.plus(x.times(*n)));
        for (i, n) in norms.iter().enumerate() {
            let g = mul(true, &c.column(i), &e).norm();
            need(g.at_most(n.times(size).times(t(tol)).plus(n.times(LAST).times(t((4 * a.rows) as f64)))), || format!("column {j}: A[:, J] T isn't its projection: {:e} along chosen column {i}", g.over(n.times(size))))?;
        }
    }
    Ok(())
}

/// What is claimed about the bound on the interchanges.
#[derive(Clone, Copy, Debug)]
pub struct Bounded {
    pub strong: bool,
    /// the largest rho_ij = (|W_ij|^2 + r_i^2 c_j^2)^(1/2)
    pub rho: f64,
    /// (1 + sum rho_ij^2)^(1/2)
    pub g_measured: f64,
    /// 1 / ||R11^-1||_F
    pub sigma_low: f64,
}
/// The claims against R: W = R11^-1 R12 and R11^-1 by substitution here, each inner product as in twice the precision, then the norms r_i and c_j. `strong` must be true
/// exactly if rho is at most f (1 + 2^-34). The numbers must agree to 4 tol b, b the largest row sum of |R11^-1| |R11|: an error of tol |R11| in the triangle changes
/// W and R11^-1 by at most that much, relative to their largest entries and row norms. Ok(false) if that is over 1/10 (rounding errors decide W then): then only what is
/// claimed is compared with itself.
pub fn bounded(r11: &M, r12: &M, r22: &M, c: Bounded, f: f64, tol: f64) -> Result<bool, String> {
    let (k, rest) = (r11.cols, r12.cols);
    need(r11.rows == k && r12.rows == k && r22.cols == rest, || "the shapes don't fit".into())?;
    need(f >= 1.0, || "f must be from 1 on".into())?;
    need(c.rho.is_finite() && c.rho >= 0.0 && c.g_measured >= 1.0 && c.sigma_low >= 0.0, || format!("not numbers of this kind: {c:?}"))?;
    let limit = f * (1.0 + pow2(-34));
    need(c.strong == (c.rho <= limit), || format!("strong is {}, rho {:e}, f {f:e}", c.strong, c.rho))?;
    if k == 0 {
        return need(c.rho == 0.0 && c.g_measured == 1.0 && c.sigma_low == f64::INFINITY, || format!("k = 0, but {c:?}")).map(|_| true);
    }
    need((0..k).all(|i| r11.col(i)[i] != NIL), || "R11 has a zero on its diagonal".into())?;
    let up = r11.adjoint();
    let (x, w) = (substitute(&up, &M::eye(k)), substitute(&up, r12));
    let sum = |v: &mut dyn Iterator<Item = Ext>| v.fold(Ext::ZERO, |s, x| s.plus(x));
    let (ax, ar) = (x.moduli(), r11.moduli());
    let b = (0..k).map(|i| sum(&mut (i..k).map(|l| ax[i + l * k].times(sum(&mut (l..k).map(|j| ar[l + j * k])))))).fold(Ext::ZERO, |a, b| if b > a { b } else { a });
    let slack = 4.0 * tol * b.over(t(1.0));
    if slack > 0.1 {
        return Ok(false);
    }
    let xh = x.adjoint();
    let r: Vec<Ext> = (0..k).map(|i| xh.column(i).norm()).collect();
    let (mut top, mut all) = (Ext::ZERO, t(1.0));
    let square = |x: Ext| x.times(x);
    for (j, m) in w.moduli().chunks_exact(k).enumerate() {
        let cj = r22.column(j).norm();
        for (m, r) in m.iter().zip(&r) {
            let rho = square(*m).plus(square(r.times(cj)));
            all = all.plus(rho);
            top = if rho > top { rho } else { top };
        }
    }
    let same = |claimed: f64, x: Ext| x.at_most(t(claimed * (1.0 + slack))) && t(claimed).at_most(x.times(t(1.0 + slack)));
    // (squares of rho and g, whose own size is in range: compared as quotients)
    let root = |claimed: f64, x: Ext| claimed == 0.0 && x == Ext::ZERO || claimed > 0.0 && (square(t(claimed)).over(x).sqrt() - 1.0).abs() <= slack;
    need(root(c.rho, top), || format!("rho is {:e}, claimed {:e}", top.over(t(1.0)).sqrt(), c.rho))?;
    need(root(c.g_measured, all), || format!("g measured is {:e}, claimed {:e}", all.over(t(1.0)).sqrt(), c.g_measured))?;
    let low = x.norm();
    need(same(1.0, low.times(t(c.sigma_low))), || format!("1 / ||R11^-1|| isn't {:e}", c.sigma_low))?;
    Ok(true)
}
/// R^-1 B by substitution from the last row up; `up` is R^H, whose column i holds row i of R (conjugated).
fn substitute(up: &M, b: &M) -> M {
    let k = b.rows;
    let mut w = b.clone();
    for j in 0..b.cols {
        for i in (0..k).rev() {
            let p = i + j * k;
            let own = w.piece(j, i, i + 1);
            let s = if i + 1 < k { minus(&own, &up.piece(i, i + 1, k).adjoint(), &w.piece(j, i + 1, k)) } else { own };
            // s / r_ii = s u / |u|^2 for u = conj(r_ii)
            let (z, u) = (s.d[0], up.col(i)[i]);
            let n = u.0 * u.0 + u.1 * u.1;
            let q = ((z.0 * u.0 - z.1 * u.1) / n, (z.0 * u.1 + z.1 * u.0) / n);
            (w.d[p], w.x[p]) = entry(q, s.x[0] - up.x[i + i * k]);
        }
    }
    w
}

/// What is claimed about the size of a difference: Frobenius norm, that relative to A's, and a lower estimate of the 2-norm.
#[derive(Clone, Copy, Debug)]
pub struct Claim {
    pub fro: f64,
    pub rel: f64,
    pub estimate: f64,
}
/// Is the claim right for this difference e? The estimate must not be over the 2-norm; it must be at least a quarter of it.
fn claim(a: &M, e: &M, c: Claim, size: Ext, tol: f64) -> Result<(), String> {
    let (n, na) = (e.norm(), a.norm());
    let slack = size.plus(na).times(t(tol)).plus(LAST);
    need(near(c.fro, n, slack), || format!("the error is {:e} of A, claimed {:e}", n.over(na), t(c.fro.abs().min(f64::MAX)).over(na)))?;
    if na > Ext::ZERO {
        need(near(c.rel, Ext::new(n.over(na), 0), t(size.over(na)).plus(t(1.0)).times(t(tol))), || format!("the relative error is {:e}, claimed {:e}", n.over(na), c.rel))?;
    } else {
        need(c.rel == 0.0, || "A = 0 has no error".into())?;
    }
    need(c.estimate.is_finite() && c.estimate >= 0.0, || "not an estimate".into())?;
    let two = if e.rows == 0 || e.cols == 0 { Ext::ZERO } else { singular_values(e)?[0] };
    need(t(c.estimate).at_most(two.plus(slack)), || "the estimate is over the 2-norm".into())?;
    need(two.times(t(0.25)).at_most(t(c.estimate).plus(slack)), || "the estimate is under a quarter of the 2-norm".into())
}
/// Is the claimed error that of A[:, rest] ~ A[:, J] T?
pub fn interp_error(a: &M, idx: &[usize], k: usize, tm: &M, c: Claim, tol: f64) -> Result<Ext, String> {
    permutation(idx, a.cols)?;
    need(k <= a.cols && (tm.rows, tm.cols) == (k, a.cols - k), || "T has the wrong shape".into())?;
    let s = a.cols_at(&idx[..k]);
    let e = minus(&a.cols_at(&idx[k..]), &s, tm);
    claim(a, &e, c, s.norm().times(tm.norm()), tol)?;
    Ok(e.norm())
}

/// The two-sided decomposition: `core` is A[I, J], bit for bit; |S|, |T| <= f (1 + 1e-10); S and T are right for these rows and columns, to 4 tol as in [`coefficients`]; the
/// claimed error is that of [I; S] core [I T].
#[allow(clippy::too_many_arguments)]
pub fn skeleton(a: &M, rows: &[usize], cols: &[usize], core: &M, s: &M, tm: &M, f: f64, c: Claim, tol: f64) -> Result<Ext, String> {
    let k = core.rows;
    permutation(rows, a.rows)?;
    permutation(cols, a.cols)?;
    need(core.cols == k && k <= a.rows.min(a.cols) && (s.rows, s.cols) == (a.rows - k, k) && (tm.rows, tm.cols) == (k, a.cols - k), || "the shapes don't fit".into())?;
    let own = a.cols_at(&cols[..k]).rows_at(&rows[..k]);
    need(own.d == core.d && own.x == core.x, || "the core isn't a part of A".into())?;
    for (m, name) in [(s, "S"), (tm, "T")] {
        need(m.moduli().iter().all(|x| x.at_most(t(f * (1.0 + 1e-10)))), || format!("an entry of {name} is over f"))?;
    }
    // S and T belong to these rows and columns: T = C^+ A for C = A[:, J], and S^H = (C[I, :]^H)^+ C^H
    coefficients(a, cols, k, tm, f, 4.0 * tol).map_err(|e| format!("T: {e}"))?;
    coefficients(&a.cols_at(&cols[..k]).adjoint(), rows, k, &s.adjoint(), f, 4.0 * tol).map_err(|e| format!("S: {e}"))?;
    let (left, right) = (M::eye(k).above(s), M::eye(k).beside(tm));
    let e = minus(&a.rows_at(rows).cols_at(cols), &mul(false, &left, core), &right);
    claim(a, &e, c, left.norm().times(core.norm()).times(right.norm()), tol)?;
    Ok(e.norm())
}

/// A signed integer of a fixed length: two's complement, 64 bits at a time, the lowest first.
struct Fixed(Vec<u64>);
impl Fixed {
    /// += (or -=) mag 2^shift
    fn add(&mut self, minus: bool, mag: &[u64], shift: u64) {
        let (at, by) = ((shift / 64) as usize, shift % 64);
        let mut carry = minus as u64;
        for i in at..self.0.len() {
            let part = |l: usize| mag.get(l).copied().unwrap_or(0);
            let l = i - at;
            let mut x = part(l) << by;
            if by > 0 && l > 0 {
                x |= part(l - 1) >> (64 - by);
            }
            if minus {
                x = !x;
            }
            let s = self.0[i] as u128 + x as u128 + carry as u128;
            (self.0[i], carry) = (s as u64, (s >> 64) as u64);
        }
    }
    /// sign and size
    fn parts(&self) -> (bool, Vec<u64>) {
        let minus = self.0.last().is_some_and(|x| x >> 63 == 1);
        let mut m = Fixed(vec![0; self.0.len()]);
        m.add(minus, &self.0, 0);
        while m.0.last() == Some(&0) {
            m.0.pop();
        }
        (minus, m.0)
    }
}
/// |x| as an integer times a power of two
fn whole(x: f64, e: i64) -> Option<(bool, u64, i64)> {
    if x == 0.0 {
        return None;
    }
    let y = Ext::new(x.abs(), e);
    Some((x < 0.0, (y.m.to_bits() & ((1 << 52) - 1)) | (1 << 52), y.e - 52))
}
/// The size times one 64-bit number
fn scaled(m: &[u64], y: u64) -> Vec<u64> {
    let mut carry = 0u128;
    let mut r: Vec<u64> = m.iter().map(|x| { carry += *x as u128 * y as u128; let l = carry as u64; carry >>= 64; l }).collect();
    r.push(carry as u64);
    r
}
/// A - X Y Z **without any rounding** but that of each entry of the answer: sums of integers times one power of two.
pub fn exact_difference(a: &M, x: &M, y: &M, z: &M) -> M {
    assert_eq!((a.rows, a.cols, x.cols, y.cols), (x.rows, z.cols, y.rows, z.rows));
    // the least and the largest exponent of a matrix's parts, None for zero
    let span = |m: &M| {
        let e: Vec<i64> = m.d.iter().zip(&m.x).flat_map(|(z, e)| [whole(z.0, *e), whole(z.1, *e)]).flatten().map(|w| w.2).collect();
        e.iter().min().map(|lo| (*lo, e.iter().max().unwrap() + 53))
    };
    let (Some(ex), Some(ey), Some(ez)) = (span(x), span(y), span(z)) else { return a.clone() };
    let ea = span(a).unwrap_or(ex);
    // (each complex product is two real ones: 2 l terms)
    let extra = |l: usize| 2 + (4 * l as i64 + 4).ilog2() as i64;
    let one = ex.0 + ey.0;
    let len1 = ((ex.1 + ey.1 - one + extra(x.cols)) / 64 + 2) as usize;
    let two = (one + ez.0).min(ea.0);
    let top = (ex.1 + ey.1 + extra(x.cols) + ez.1 + extra(y.cols)).max(ea.1);
    let len2 = ((top - two) / 64 + 2) as usize;
    let part = |m: &M, i: usize, j: usize| { let p = i + j * m.rows; [whole(m.d[p].0, m.x[p]), whole(m.d[p].1, m.x[p])] };
    // re = re re - im im, im = re im + im re
    const HOW: [[(usize, usize, bool); 2]; 2] = [[(0, 0, false), (1, 1, true)], [(0, 1, false), (1, 0, false)]];
    let mut out = M { rows: a.rows, cols: a.cols, d: vec![NIL; a.d.len()], x: vec![0; a.d.len()] };
    for i in 0..a.rows {
        let v: Vec<[(bool, Vec<u64>); 2]> = (0..y.cols).map(|j| HOW.map(|how| {
            let mut s = Fixed(vec![0; len1]);
            for l in 0..x.cols {
                let (p, q) = (part(x, i, l), part(y, l, j));
                for (u, w, minus) in how {
                    if let (Some(p), Some(q)) = (p[u], q[w]) {
                        let t = p.1 as u128 * q.1 as u128;
                        s.add(minus ^ p.0 ^ q.0, &[t as u64, (t >> 64) as u64], (p.2 + q.2 - one) as u64);
                    }
                }
            }
            s.parts()
        })).collect();
        for j in 0..a.cols {
            let own = part(a, i, j);
            let r: Vec<(f64, i64)> = (0..2).map(|c| {
                let mut s = Fixed(vec![0; len2]);
                if let Some((minus, m, e)) = own[c] {
                    s.add(minus, &[m], (e - two) as u64);
                }
                for (l, v) in v.iter().enumerate() {
                    let q = part(z, l, j);
                    for (u, w, minus) in HOW[c] {
                        if let Some(q) = q[w] {
                            s.add(!(minus ^ v[u].0 ^ q.0), &scaled(&v[u].1, q.1), (one + q.2 - two) as u64);
                        }
                    }
                }
                let (minus, m) = s.parts();
                let l = m.len();
                let hi = if l == 0 { 0 } else { (m[l - 1] as u128) << 64 | if l > 1 { m[l - 2] as u128 } else { 0 } };
                (if minus { -(hi as f64) } else { hi as f64 }, two + 64 * (l as i64 - 2))
            }).collect();
            let top = r.iter().filter(|r| r.0 != 0.0).map(|r| Ext::new(r.0.abs(), r.1).e).max();
            if let Some(top) = top {
                let f = |(x, e): (f64, i64)| if x == 0.0 { 0.0 } else { let y = Ext::new(x.abs(), e); (y.m * pow2(y.e - top)).copysign(x) };
                (out.d[i + j * a.rows], out.x[i + j * a.rows]) = entry((f(r[0]), f(r[1])), top);
            }
        }
    }
    out
}

/// What [`cur`] found: ||A - C U R||, ||A - C C^+ A||, ||A - A R^+ R||, and the size ||C|| ||U|| ||R|| that rounding errors are relative to.
pub struct CurErrors {
    pub error: Ext,
    pub by_columns: Ext,
    pub by_rows: Ext,
    pub size: Ext,
}
/// Is the claimed error of a product of three factors, `e` the exact difference, `size` the product of their norms, k the largest number of terms, **not below** the true
/// one but for the last rounding? It may be over it by 2^-8 of it and 192 (k + 1)^2 2^-106 (||A|| + size), what the pack says of itself.
fn never_below(a: &M, e: &M, c: Claim, k: usize, size: Ext) -> Result<(), String> {
    let (n, na) = (e.norm(), a.norm());
    let over = n.times(t(1.0 / 256.0)).plus(if k == 0 { Ext::ZERO } else { na.plus(size).times(t(192.0 * ((k + 1) * (k + 1)) as f64)).times(Ext::new(1.0, -106)) });
    need(c.fro >= 0.0 && c.fro.is_finite() && c.rel >= 0.0 && c.rel.is_finite() && c.estimate >= 0.0 && c.estimate.is_finite(), || format!("not numbers of this kind: {c:?}"))?;
    let last = |x: Ext| x.times(t(1.0 - 1e-14));
    need(last(n).at_most(t(c.fro).plus(LAST)), || format!("the error is {:e} of A, claimed less: {:e}", n.over(na), t(c.fro).over(na)))?;
    need(last(t(c.fro)).at_most(n.plus(over).plus(LAST)), || format!("the error is {:e} of A, claimed far more: {:e}", n.over(na), t(c.fro).over(na)))?;
    if na > Ext::ZERO {
        need(last(n).at_most(na.times(t(c.rel).plus(LAST))) && last(na.times(t(c.rel))).at_most(n.plus(over).plus(na.times(LAST))), || format!("the relative error is {:e}, claimed {:e}", n.over(na), c.rel))?;
    } else {
        need(c.rel == 0.0, || "A = 0 has no error".into())?;
    }
    let two = if e.rows == 0 || e.cols == 0 { Ext::ZERO } else { singular_values(e)?[0] };
    let slack = over.plus(n.times(t(1e-12))).plus(LAST);
    need(t(c.estimate).at_most(two.plus(slack)), || "the estimate is over the 2-norm".into())?;
    need(two.times(t(0.25)).at_most(t(c.estimate).plus(slack)), || "the estimate is under a quarter of the 2-norm".into())
}
/// A ~ C U R, C = A[:, cols], R = A[rows, :]: the claimed error is not below that of the numbers given, computed **exactly**, and hardly over it; C^H (A - C U R) R^H = 0 (so U is the best in the Frobenius norm);
/// and ||A - C U R||^2 <= ||A - C C^+ A||^2 + ||A - A R^+ R||^2. The last two to tol (||A|| + ||C|| ||U|| ||R||), tested against bases computed here.
pub fn cur(a: &M, cols: &[usize], rows: &[usize], u: &M, c: Claim, tol: f64) -> Result<CurErrors, String> {
    let distinct = |p: &[usize], n: usize| {
        let mut s = p.to_vec();
        s.sort_unstable();
        s.dedup();
        s.len() == p.len() && s.iter().all(|i| *i < n)
    };
    need(distinct(cols, a.cols) && distinct(rows, a.rows), || "an index is out of range or there twice".into())?;
    need((u.rows, u.cols) == (cols.len(), rows.len()), || "U has the wrong shape".into())?;
    let (cm, rm) = (a.cols_at(cols), a.rows_at(rows));
    let size = cm.norm().times(u.norm()).times(rm.norm());
    let e = exact_difference(a, &cm, u, &rm);
    never_below(a, &e, c, cols.len().max(rows.len()), size)?;
    let slack = a.norm().plus(size).times(t(tol));
    let g = mul(false, &mul(true, &cm, &e), &rm.adjoint()).norm();
    need(g.at_most(cm.norm().times(rm.norm()).times(slack)), || format!("U isn't C^+ A R^+: {:e}", g.over(cm.norm().times(rm.norm()).times(a.norm()))))?;
    let left = |b: &M, a: &M| if b.cols == 0 { a.clone() } else { minus(a, b, &mul(true, b, a)) };
    let ec = left(&basis(&cm), a).norm();
    let er = left(&basis(&rm.adjoint()), &a.adjoint()).norm();
    // (the square root of the sum of squares, by way of the larger)
    let hi = if ec > er { ec } else { er };
    let both = if hi == Ext::ZERO { hi } else { hi.times(t(ec.over(hi).hypot(er.over(hi)))) };
    need(e.norm().at_most(both.plus(slack)), || "the error is over that of both projections".into())?;
    Ok(CurErrors { error: e.norm(), by_columns: ec, by_rows: er, size })
}

/// The rank of an integer matrix (rows of numbers), exactly: Bareiss's elimination without fractions. None if a number passes 2^126.
pub fn integer_rank(rows: &[Vec<i64>]) -> Option<usize> {
    let mut a: Vec<Vec<i128>> = rows.iter().map(|r| r.iter().map(|x| *x as i128).collect()).collect();
    let (m, n) = (a.len(), a.first().map_or(0, |r| r.len()));
    let (mut rank, mut prev) = (0, 1i128);
    for c in 0..n {
        let Some(p) = (rank..m).find(|i| a[*i][c] != 0) else { continue };
        a.swap(rank, p);
        for i in rank + 1..m {
            for j in c + 1..n {
                let x = a[rank][c].checked_mul(a[i][j])?.checked_sub(a[i][c].checked_mul(a[rank][j])?)?;
                a[i][j] = x / prev;
            }
            a[i][c] = 0;
        }
        prev = a[rank][c];
        rank += 1;
    }
    Some(rank)
}

/// The singular values, descending, by one-sided Jacobi rotations (Hestenes; the larger column of a pair first: de Rijk) on the matrix or its conjugate transpose. For small matrices.
/// A sweep that exchanged two columns isn't the last: a pair may have been passed over (without this the values of 384 of the 19683 3 x 3 matrices with entries
/// -1, 0, 1 were wrong). A column under 1e-30 ||A|| is left as it is, so a value that small is right to 1e-30 ||A|| only.
/// An error if 60 sweeps don't end it, or if the sum of the squares isn't ||A||_F^2.
pub fn singular_values(a: &M) -> Result<Vec<Ext>, String> {
    let a = if a.rows >= a.cols { a.clone() } else { a.adjoint() };
    let mut c: Vec<M> = (0..a.cols).map(|j| a.column(j)).collect();
    let mut settled = false;
    let tiny = a.norm().times(t(1e-30));
    for _ in 0..60 {
        let mut done = true;
        for i in 0..c.len() {
            for j in i + 1..c.len() {
                if c[i].norm() < c[j].norm() {
                    c.swap(i, j);
                    done = false;
                }
                let (x, y) = (c[i].norm(), c[j].norm());
                if y.at_most(tiny) {
                    continue;
                }
                let g = mul(true, &c[i], &c[j]);
                let cos = g.norm().over(x.times(y));
                if cos <= 1e-15 {
                    continue;
                }
                done = false;
                // the rotation for [x^2, |g|; |g|, y^2]: t = tan, from zeta = (y^2 - x^2) / (2 |g|) <= 0
                let q = y.over(x);
                let ph = (g.d[0].0 / g.d[0].0.hypot(g.d[0].1), g.d[0].1 / g.d[0].0.hypot(g.d[0].1));
                // t = q s, s = 2 cos / (h + sqrt(h^2 + 4 cos^2 q^2)), h = 1 - q^2 >= 0; q may be under the range as a double, so y / q and x q are
                // formed with its exponent apart
                let h = 1.0 - q * q;
                let s = 2.0 * cos / (h + (h * h + 4.0 * cos * cos * q * q).sqrt());
                let (qm, qe) = (y.m / x.m, y.e - x.e);
                let cs = 1.0 / (1.0 + (s * q) * (s * q)).sqrt();
                let g = |sign: f64, im: f64| (sign * ph.0 * cs * s * qm, im * ph.1 * cs * s * qm);
                // new x column: cs (x + t conj(ph) y); new y column: cs (y - t ph x)
                let (ci, cj) = (c[i].clone(), c[j].clone());
                c[i] = combine(&ci, cs, &cj, g(1.0, -1.0), qe);
                c[j] = combine(&cj, cs, &ci, g(-1.0, -1.0), qe);
            }
        }
        if done {
            settled = true;
            break;
        }
    }
    need(settled, || "the singular values didn't settle".into())?;
    let mut s: Vec<Ext> = c.iter().map(|c| c.norm()).collect();
    s.sort_by(|a, b| b.partial_cmp(a).expect("ordered"));
    let (n, top) = (a.norm(), s.first().copied().unwrap_or(Ext::ZERO));
    let sum = s.iter().map(|x| x.over(top)).filter(|x| x.is_finite()).fold(0.0f64, |t, x| t.hypot(x));
    need(top.times(t(sum)).at_most(n.times(t(1.0 + 1e-12))) && n.at_most(top.times(t(sum * (1.0 + 1e-12)))), || "the singular values don't add up".into())?;
    Ok(s)
}
/// x f + y g 2^e
fn combine(x: &M, f: f64, y: &M, g: Z, e: i64) -> M {
    let mut m = M { rows: x.rows, cols: 1, d: vec![], x: vec![] };
    for l in 0..x.rows {
        let ((a, ea), (b, eb)) = ((x.d[l], x.x[l]), (y.d[l], y.x[l] + e));
        let top = if a == NIL { eb } else if b == NIL { ea } else { ea.max(eb) };
        let (p, q) = (if a == NIL { 0.0 } else { f * pow2(ea - top) }, if b == NIL { 0.0 } else { pow2(eb - top) });
        let g = (g.0 * q, g.1 * q);
        let (z, k) = entry((a.0 * p + (b.0 * g.0 - b.1 * g.1), a.1 * p + (b.0 * g.1 + b.1 * g.0)), top);
        m.d.push(z);
        m.x.push(k);
    }
    m
}
