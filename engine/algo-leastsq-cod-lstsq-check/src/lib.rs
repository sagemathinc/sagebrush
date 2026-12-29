//! Checks a pivoted QR factorization, a complete orthogonal decomposition, a rank and a least-squares solution from their
//! definitions, sharing no code with the pack.
//!
//! Range. Every number, an entry or a norm, has a power of two of its own beside a significand (as in the pack la.precond's check/, written anew). So nothing
//! overflows or underflows, nothing is flushed because something else is large, and a test means the same at every scale. In a sum, terms
//! under 2^-1022 of its largest are left out, far less than its rounding error. Anything that isn't finite is refused.
//! Precision. Every inner product is summed with the rounding errors of its sums and products kept beside it: see `Dd`.
//! Nothing the pack claims is used as an allowance: norms, singular values and what was dropped are computed here.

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

/// A sum and, apart, the sum of its rounding errors: Algorithm 5.3 (Dot2) of Ogita, Rump and Oishi, "Accurate sum and dot product" (2005), with the
/// two small differences that PROVENANCE.md names.
#[derive(Clone, Copy, Default)]
struct Dd(f64, f64);
impl Dd {
    /// TwoSum, their Algorithm 3.1; the error is added up as in their Algorithm 4.1
    fn add(&mut self, x: f64) {
        let s = self.0 + x;
        let b = s - self.0;
        self.1 += (self.0 - (s - b)) + (x - b);
        self.0 = s;
    }
    /// plus a b: TwoProductFMA, their Algorithm 3.5, and `add`
    fn add_prod(&mut self, a: f64, b: f64) {
        let p = a * b;
        self.add(p);
        self.1 += a.mul_add(b, -p);
    }
    fn get(self) -> f64 {
        self.0 + self.1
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
        let mut s = Dd::default();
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
            let (mut re, mut im) = (Dd(first.0 .0 * f, 0.0), Dd(first.0 .1 * f, 0.0));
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

/// A P = Q R: Q (m x c, c >= min(m, n)) with orthonormal columns, R upper trapezoidal, and for **every column** the residual at
/// most tol times that column's norm. Returns the largest such ratio.
pub fn qr(a: &M, q: &M, r: &M, p: &[usize], tol: f64) -> Result<f64, String> {
    need(q.rows == a.rows && r.cols == a.cols && q.cols == r.rows && q.cols >= a.rows.min(a.cols), || "the shapes aren't a QR factorization's".into())?;
    permutation(p, a.cols)?;
    for j in 0..r.cols {
        need(r.col(j).iter().skip(j + 1).all(|z| *z == (0.0, 0.0)), || format!("R has an entry below the diagonal in column {j}"))?;
    }
    orthonormal(q, tol, "Q")?;
    let mut worst = 0.0f64;
    for (j, pj) in p.iter().enumerate() {
        let (aj, rj) = (a.column(*pj), r.column(j));
        let e = minus(&aj, q, &rj).norm().over(aj.norm());
        need(e <= tol, || format!("column {j}: A P - Q R is {e:e} of the column"))?;
        worst = worst.max(e);
    }
    Ok(worst)
}

/// Businger and Golub's property: |R_kk|^2 >= (1 - slack) sum_{i=k..j} |R_ij|^2 for all j > k. Returns the largest ratio less 1.
/// `floor` is an allowance added to |R_kk|, for the last rounding of entries near 2^-1074; 0 for matrices without them.
pub fn pivots(r: &M, slack: f64, floor: f64) -> Result<f64, String> {
    let mut worst = 0.0f64;
    for k in 0..r.rows.min(r.cols) {
        let d = r.piece(k, k, k + 1);
        for j in k + 1..r.cols {
            let y = r.piece(j, k, r.rows.min(j + 1)).norm();
            let x = y.over(d.norm());
            need(x * x <= 1.0 + slack || y.at_most(d.norm().plus(Ext::new(floor, 0))), || format!("R's column {j} has a longer part from row {k} on than the pivot: {x:e}"))?;
            worst = worst.max(x * x - 1.0);
        }
    }
    Ok(worst)
}

/// A complete orthogonal decomposition: Q m x m, T r x r, Z n x n.
pub struct CodParts<'a> {
    pub q: &'a M,
    pub t: &'a M,
    pub z: &'a M,
    pub p: &'a [usize],
}

/// A P = Q [[T, 0], [0, 0]] Z + E: Q and Z unitary, T upper triangular with no zero on its diagonal, and E, **computed here**, as large as
/// `dropped` claims, to tol ||A||. Returns ||E|| / ||A||.
pub fn cod(a: &M, c: &CodParts, dropped: Ext, tol: f64) -> Result<f64, String> {
    let (m, n, r) = (a.rows, a.cols, c.t.rows);
    need((c.q.rows, c.q.cols, c.z.rows, c.z.cols, c.t.cols) == (m, m, n, n, r) && r <= m.min(n), || "the shapes aren't a decomposition's".into())?;
    permutation(c.p, n)?;
    orthonormal(c.q, tol, "Q")?;
    orthonormal(c.z, tol, "Z")?;
    for j in 0..r {
        need(c.t.col(j)[j] != (0.0, 0.0), || format!("T_{j}{j} = 0"))?;
        need(c.t.col(j)[j + 1..].iter().all(|z| *z == (0.0, 0.0)), || "T isn't triangular".into())?;
    }
    // T (Z's first r rows)
    let tz = mul(false, c.t, &c.z.select(r, 0..n));
    let e = minus(&a.select(m, c.p.iter().copied()), &c.q.select(m, 0..r), &tz).norm();
    let slack = a.norm().times(Ext::new(tol, 0));
    need(e.at_most(dropped.plus(slack)) && dropped.at_most(e.plus(slack)), || format!("what is dropped is {:e} of A, claimed {:e}", e.over(a.norm()), dropped.over(a.norm())))?;
    Ok(e.over(a.norm()))
}

/// What [`solution`] measured.
#[derive(Clone, Copy, Debug)]
pub struct Optimality {
    /// ||A^H r|| / (||A|| ||r||): small unless r is itself rounding error
    pub cosine: f64,
    /// ||A^H r|| / (||A|| (||r|| + ||A|| ||x||))
    pub backward: f64,
}

/// Is x (n x s) a least-squares solution of A x = b, for the matrix as given? For every column, r = b - A x computed here:
/// ||A^H r|| <= tol ||A|| (||r|| + ||A|| ||x||), as holds for the exact solution of a problem within tol or so of this one.
pub fn solution(a: &M, b: &M, x: &M, tol: f64) -> Result<Optimality, String> {
    need(b.rows == a.rows && x.rows == a.cols && x.cols == b.cols, || "the shapes don't fit".into())?;
    let mut w = Optimality { cosine: 0.0, backward: 0.0 };
    let na = a.norm();
    for j in 0..b.cols {
        let xj = x.column(j);
        let r = minus(&b.column(j), a, &xj);
        let g = mul(true, a, &r).norm();
        let o = Optimality { cosine: g.over(na.times(r.norm())), backward: g.over(na.times(r.norm().plus(na.times(xj.norm())))) };
        need(o.backward <= tol, || format!("column {j}: not a least-squares solution, {:e}", o.backward))?;
        w = Optimality { cosine: w.cosine.max(o.cosine), backward: w.backward.max(o.backward) };
    }
    Ok(w)
}

/// tol (||b|| + sum over j of ||a_j|| |x_j|), every column at its own size, and sum ||a_j|| 2^-1074 for x's entries being rounded to multiples of 2^-1074
/// (at most half of that in each part, twice; the larger errors that an x under 2^-1022 can have from the way to it aren't allowed for)
fn by_size(a: &M, b: &M, x: &M, tol: f64) -> Ext {
    let sum = |f: &dyn Fn(usize) -> Ext| (0..a.cols).fold(Ext::ZERO, |s, j| s.plus(a.column(j).norm().times(f(j))));
    b.norm().plus(sum(&|j| x.piece(0, j, j + 1).norm())).times(Ext::new(tol, 0)).plus(sum(&|_| Ext::new(1.5, -1074)))
}

/// Is x a least-squares solution of A x = b with **every column of A at its own size**? For r = b - A x and each j,
/// |a_j^H r| <= ||a_j|| tol (||b|| + sum ||a_i|| |x_i|), as holds for a solution by Householder QR at full column rank: it is exact for columns
/// a_j + d_j with ||d_j|| <= c u ||a_j||, and a b that near. [`solution`] is weaker: a small column can hide in it.
pub fn solution_by_columns(a: &M, b: &M, x: &M, tol: f64) -> Result<(), String> {
    need(b.rows == a.rows && x.rows == a.cols && x.cols == b.cols, || "the shapes don't fit".into())?;
    for j in 0..b.cols {
        let (bj, xj) = (b.column(j), x.column(j));
        let (g, slack) = (mul(true, a, &minus(&bj, a, &xj)), by_size(a, &bj, &xj, tol));
        for i in 0..a.cols {
            let (e, most) = (g.piece(0, i, i + 1).norm(), a.column(i).norm().times(slack));
            need(e.at_most(most), || format!("right-hand side {j}: the residual along column {i} is {:e} of what is allowed", e.over(most)))?;
        }
    }
    Ok(())
}

/// Are the claimed residual norms ||b - A x|| for **this** x? To tol (||b|| + sum ||a_j|| |x_j|).
pub fn true_residuals(a: &M, b: &M, x: &M, claimed: &[f64], tol: f64) -> Result<(), String> {
    need(b.rows == a.rows && x.rows == a.cols && x.cols == b.cols && claimed.len() == b.cols, || "the shapes don't fit".into())?;
    for (j, c) in claimed.iter().enumerate() {
        need(c.is_finite() && *c >= 0.0, || format!("column {j}: {c} isn't a norm"))?;
        let (bj, xj, c) = (b.column(j), x.column(j), Ext::new(*c, 0));
        let r = minus(&bj, a, &xj).norm();
        let slack = by_size(a, &bj, &xj, tol);
        need(r.at_most(c.plus(slack)) && c.at_most(r.plus(slack)), || format!("column {j}: ||b - A x|| is {:e} of b, claimed {:e}", r.over(bj.norm()), c.over(bj.norm())))?;
    }
    Ok(())
}

/// Is x the solution of least norm for the decomposition's truncated matrix A' = Q1 Q1^H A? `q1` is given as an orthonormal basis of its range and
/// `null` as one of its null space (n x (n - r)). Checked: that both are orthonormal, A' null = 0, Q1^H (b - A x) = 0 and null^H x = 0. Tolerances:
/// tol ||A||, tol (||A|| ||x|| + ||b||) and tol ||x||.
/// **Not checked: that A' has rank r** (that `q1` spans no more than its range, and `null` all of its null space); that is for [`rank`]. If it has, only one x has
/// these properties; if the rank is too large, many have, and all are accepted. It isn't refused here since a matrix can have the rank r and be as near to one of lower rank as rounding
/// errors are, and the rank is the caller's choice.
pub fn min_norm(a: &M, b: &M, x: &M, q1: &M, null: &M, tol: f64) -> Result<(), String> {
    need(b.rows == a.rows && x.rows == a.cols && x.cols == b.cols && q1.rows == a.rows && null.rows == a.cols && q1.cols + null.cols == a.cols, || "the shapes don't fit".into())?;
    orthonormal(q1, tol, "the range's basis")?;
    orthonormal(null, tol, "the null space's basis")?;
    let na = a.norm();
    let t = Ext::new(tol, 0);
    let g = mul(true, q1, &mul(false, a, null)).norm();
    need(g.at_most(na.times(t)), || "the basis isn't of the null space".into())?;
    for j in 0..b.cols {
        let (bj, xj) = (b.column(j), x.column(j));
        let r = minus(&bj, a, &xj);
        let g = mul(true, q1, &r).norm();
        let scale = na.times(xj.norm()).plus(bj.norm());
        need(g.at_most(scale.times(t)), || format!("column {j}: the residual isn't orthogonal to the range: {:e}", g.over(scale)))?;
        let h = mul(true, null, &xj).norm();
        need(h.at_most(xj.norm().times(t)), || format!("column {j}: x has a part in the null space: {:e} of it", h.over(xj.norm())))?;
    }
    Ok(())
}

/// Are these the residual norms ||b - Q1 Q1^H b||, one for each column of b, `q1` an orthonormal basis of the range? To tol ||b||. (That `q1` is orthonormal is checked. That it
/// spans the range of a matrix isn't: no matrix is given.)
pub fn residual_norms(b: &M, q1: &M, claimed: &[f64], tol: f64) -> Result<(), String> {
    need(b.rows == q1.rows && claimed.len() == b.cols, || "the shapes don't fit".into())?;
    orthonormal(q1, tol, "the range's basis")?;
    for (j, c) in claimed.iter().enumerate() {
        need(c.is_finite() && *c >= 0.0, || format!("column {j}: {c} isn't a norm"))?;
        let (bj, c) = (b.column(j), Ext::new(*c, 0));
        let r = minus(&bj, q1, &mul(true, q1, &bj)).norm();
        let slack = bj.norm().times(Ext::new(tol, 0));
        need(r.at_most(c.plus(slack)) && c.at_most(r.plus(slack)), || format!("column {j}: the residual's norm is {:e} of b's, claimed {:e}", r.over(bj.norm()), c.over(bj.norm())))?;
    }
    Ok(())
}

/// The singular values, descending, by one-sided Jacobi rotations (Hestenes) on the matrix or its conjugate transpose. For small matrices.
pub fn singular_values(a: &M) -> Vec<Ext> {
    let a = if a.rows >= a.cols {
        a.clone()
    } else {
        let (mut d, mut x) = (vec![NIL; a.d.len()], vec![0; a.d.len()]);
        for j in 0..a.cols {
            for i in 0..a.rows {
                let z = a.d[i + j * a.rows];
                d[j + i * a.cols] = (z.0, -z.1);
                x[j + i * a.cols] = a.x[i + j * a.rows];
            }
        }
        M { rows: a.cols, cols: a.rows, d, x }
    };
    let mut c: Vec<M> = (0..a.cols).map(|j| a.column(j)).collect();
    for _ in 0..60 {
        let mut done = true;
        for i in 0..c.len() {
            for j in i + 1..c.len() {
                if c[i].norm() < c[j].norm() {
                    c.swap(i, j);
                    // (a pair that a swap brings together may not have been met in this sweep)
                    done = false;
                }
                let (x, y) = (c[i].norm(), c[j].norm());
                if y.m == 0.0 {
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
            break;
        }
    }
    let mut s: Vec<Ext> = c.iter().map(|c| c.norm()).collect();
    s.sort_by(|a, b| b.partial_cmp(a).expect("ordered"));
    s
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

/// Is `rank` what the condition rule says of R, at tau? With exact condition numbers from [`singular_values`]:
/// cond(R(1:rank, 1:rank)) <= loose / tau, and cond of the next leading part at least (1 - 1e-6) / tau.
/// The second is a theorem (the estimate never exceeds the condition number); the first allows the estimate to be too low by a factor of
/// `loose`, which is a heuristic.
pub fn rank(r: &M, rank: usize, tau: f64, loose: f64) -> Result<(), String> {
    let k = r.rows.min(r.cols);
    need(rank <= k, || "the rank is over min(m, n)".into())?;
    need(tau.is_finite() && tau >= 0.0 && loose.is_finite() && loose >= 0.0, || "not a tolerance".into())?;
    let ends = |l: usize| {
        let s = singular_values(&r.select(l, 0..l));
        (s[l - 1], s[0])
    };
    let t = |x: f64| Ext::new(x, 0);
    if rank > 0 {
        let (lo, hi) = ends(rank);
        need(hi.times(t(tau)).at_most(lo.times(t(loose))) && lo > Ext::ZERO, || format!("rank {rank} is too large: 1 / cond is {:e}, the tolerance {tau:e}", lo.over(hi)))?;
    }
    if rank < k {
        let (lo, hi) = ends(rank + 1);
        need(lo.times(t(1.0 - 1e-6)).at_most(hi.times(t(tau))), || format!("rank {rank} is too small: 1 / cond of the next part is {:e}", lo.over(hi)))?;
    }
    Ok(())
}
