//! Independent check of a solver's answer. Shares nothing with src/: it takes plain data, builds the matrices
//! densely, decides definiteness by an elimination in
//! about 31 digits, and finds eigenvalues by the cyclic Jacobi method. For small and medium problems (blocks to about 150).
#![allow(dead_code)]

/// one element: matrix (0 = C), block, row, column (0-based), value; off-diagonal ones stand for both triangles
pub type Item = (usize, usize, usize, usize, f64);

/// block sizes; true = diagonal block
pub type Shape = Vec<(usize, bool)>;

#[derive(Clone)]
pub struct Data {
    pub shape: Shape,
    pub b: Vec<f64>,
    pub items: Vec<Item>,
}

/// dense symmetric matrices per block, as rows
pub type Mat = Vec<Vec<Vec<f64>>>;

fn empty(shape: &Shape) -> Mat {
    shape.iter().map(|&(n, _)| vec![vec![0.0; n]; n]).collect()
}

/// from the solver's layout (column-major or diagonal)
pub fn unpack(shape: &Shape, x: &[Vec<f64>]) -> Option<Mat> {
    if x.len() != shape.len() {
        return None;
    }
    let mut out = empty(shape);
    for ((&(n, diag), x), m) in shape.iter().zip(x).zip(out.iter_mut()) {
        if x.len() != if diag { n } else { n * n } {
            return None;
        }
        for i in 0..n {
            if diag {
                m[i][i] = x[i];
            } else {
                for j in 0..n {
                    m[i][j] = x[i + j * n];
                }
            }
        }
    }
    Some(out)
}

/// An exact sum: doubles that don't overlap, in increasing order (Shewchuk's grow-expansion, as in Python's fsum).
#[derive(Clone, Default)]
pub struct Exact(Vec<f64>);

impl Exact {
    pub fn add(&mut self, v: f64) {
        let mut x = v;
        let mut out = Vec::with_capacity(self.0.len() + 1);
        for &y in &self.0 {
            let (a, b) = if x.abs() < y.abs() { (y, x) } else { (x, y) };
            let hi = a + b;
            let lo = b - (hi - a);
            if lo != 0.0 {
                out.push(lo);
            }
            x = hi;
        }
        out.push(x);
        self.0 = out;
    }
    /// a b as the exact sum of four products of halves (no overflow or underflow in the tests' range)
    pub fn add_product(&mut self, a: f64, b: f64) {
        let split = |v: f64| {
            let c = 134_217_729.0 * v;
            let h = c - (c - v);
            (h, v - h)
        };
        let ((p, q), (r, s)) = (split(a), split(b));
        for v in [p * r, p * s, q * r, q * s] {
            self.add(v);
        }
    }
    pub fn value(&self) -> f64 {
        self.0.iter().sum()
    }
}

/// eigenvalues of a symmetric matrix by cyclic Jacobi rotations
pub fn jacobi(m: &[Vec<f64>]) -> Vec<f64> {
    let n = m.len();
    let mut a = m.to_vec();
    for _ in 0..60 {
        let off: f64 = (0..n).map(|i| (0..i).map(|j| a[i][j] * a[i][j]).sum::<f64>()).sum();
        let all: f64 = a.iter().flatten().map(|v| v * v).sum();
        if off <= 1e-34 * all || off == 0.0 {
            break;
        }
        for p in 0..n {
            for q in p + 1..n {
                if a[p][q] == 0.0 {
                    continue;
                }
                let theta = (a[q][q] - a[p][p]) / (2.0 * a[p][q]);
                let t = if theta.abs() > 1e150 { 0.5 / theta } else { theta.signum() / (theta.abs() + (theta * theta + 1.0).sqrt()) };
                let c = 1.0 / (t * t + 1.0).sqrt();
                let s = t * c;
                for k in 0..n {
                    let (x, y) = (a[k][p], a[k][q]);
                    a[k][p] = c * x - s * y;
                    a[k][q] = s * x + c * y;
                }
                for k in 0..n {
                    let (x, y) = (a[p][k], a[q][k]);
                    a[p][k] = c * x - s * y;
                    a[q][k] = s * x + c * y;
                }
            }
        }
    }
    (0..n).map(|i| a[i][i]).collect()
}

pub fn least_eigenvalue(shape: &Shape, m: &Mat) -> f64 {
    let mut low = f64::INFINITY;
    for (&(n, diag), m) in shape.iter().zip(m) {
        let l = if diag { (0..n).map(|i| m[i][i]).fold(f64::INFINITY, f64::min) } else { jacobi(m).into_iter().fold(f64::INFINITY, f64::min) };
        low = low.min(l);
    }
    low
}

fn asymmetric(m: &Mat) -> bool {
    m.iter().any(|b| (0..b.len()).any(|i| (0..i).any(|j| b[i][j] != b[j][i])))
}

fn norm(m: &Mat) -> f64 {
    m.iter().flatten().flatten().map(|v| v * v).sum::<f64>().sqrt()
}

fn dot(a: &Mat, b: &Mat) -> f64 {
    a.iter().flatten().flatten().zip(b.iter().flatten().flatten()).map(|(x, y)| x * y).sum()
}

/// Double-double numbers (hi + lo, about 31 digits), for the elimination in `Data::psd`. The operations are the usual
/// ones from TwoSum and Dekker's product.
type Dd = (f64, f64);
fn two_sum(a: f64, b: f64) -> Dd {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}
fn dd_mul(a: Dd, b: Dd) -> Dd {
    let split = |v: f64| {
        let c = 134_217_729.0 * v;
        let h = c - (c - v);
        (h, v - h)
    };
    let p = a.0 * b.0;
    let ((ah, al), (bh, bl)) = (split(a.0), split(b.0));
    let e = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
    two_sum(p, e + a.0 * b.1 + a.1 * b.0)
}
fn dd_sub(a: Dd, b: Dd) -> Dd {
    let (s, e) = two_sum(a.0, -b.0);
    let (t, f) = two_sum(a.1, -b.1);
    let (s, e) = two_sum(s, e + t);
    two_sum(s, e + f)
}
fn dd_div(a: Dd, b: Dd) -> Dd {
    let q = a.0 / b.0;
    let r = dd_sub(a, dd_mul((q, 0.0), b));
    let q2 = r.0 / b.0;
    let r = dd_sub(r, dd_mul((q2, 0.0), b));
    let (s, e) = two_sum(q, q2);
    two_sum(s, e + r.0 / b.0)
}

/// How far b'y may be from 1, or <C, X> from -1, when the terms have the sum `size` of absolute values: their rounding, but
/// never more than `most`. (Without that limit terms of 1e16 that cancel let 0 pass as 1.)
fn rounding(size: f64, most: f64) -> f64 {
    (1e-15 * (1.0 + size)).min(most)
}

/// a matrix with exact elements
type ExactMat = Vec<Vec<Vec<Exact>>>;
fn exactly(m: &Mat) -> ExactMat {
    m.iter().map(|b| b.iter().map(|r| r.iter().map(|v| Exact(vec![*v])).collect()).collect()).collect()
}

impl Data {
    /// Is M + t I + rel diag(M) psd? For a diagonal block by the signs. For a dense one by elimination in about 31 digits:
    /// a pivot must be positive, or 0 with zeros beside it. Errors are relative to each diagonal element, not to |M|.
    fn psd(&self, m: &ExactMat, t: f64, rel: f64) -> bool {
        self.shape.iter().zip(m).all(|(&(n, diag), m)| {
            let mut a: Vec<Vec<Dd>> = vec![vec![(0.0, 0.0); n]; n];
            for i in 0..n {
                for j in 0..=i {
                    let mut e = m[i][j].clone();
                    if i == j {
                        e.add(t);
                        e.add(rel * m[i][i].value());
                    }
                    let hi = e.value();
                    e.add(-hi);
                    a[i][j] = (hi, e.value());
                }
            }
            for k in 0..n {
                let d = a[k][k];
                if diag || d.0 == 0.0 {
                    if !(d.0 >= 0.0) || !diag && (k + 1..n).any(|i| a[i][k].0 != 0.0) {
                        return false;
                    }
                    continue;
                }
                if !(d.0 > 0.0) {
                    return false;
                }
                for i in k + 1..n {
                    let f = dd_div(a[i][k], d);
                    for j in k + 1..=i {
                        a[i][j] = dd_sub(a[i][j], dd_mul(f, a[j][k]));
                    }
                }
            }
            true
        })
    }
    /// A Cholesky factorization of order n in doubles that completes shows M + rel diag(M) psd (backward error
    /// (n + 1) u sqrt(m_ii m_jj) per element, so n (n + 1) u; in practice much less, and 1e-15 n is allowed here)
    fn slack_of_cholesky(&self) -> f64 {
        1e-15 * self.shape.iter().map(|s| s.0).max().unwrap_or(1) as f64
    }
    /// C - sum y_i A_i, or without C, exact
    fn exact_slack(&self, c: bool, y: &[f64]) -> ExactMat {
        let mut out: ExactMat = exactly(&empty(&self.shape));
        for &(k, b, i, j, v) in &self.items {
            if k == 0 && !c {
                continue;
            }
            for (i, j) in if i == j { vec![(i, j)] } else { vec![(i, j), (j, i)] } {
                out[b][i][j].add_product(v, if k == 0 { 1.0 } else { -y[k - 1] });
            }
        }
        out
    }
    /// is C - sum y_i A_i psd, without any allowance?
    pub fn dual_feasible(&self, y: &[f64]) -> bool {
        self.psd(&self.exact_slack(true, y), 0.0, 0.0)
    }

    /// (<C, X>, <A_1, X>, ...)
    fn products(&self, x: &Mat) -> Vec<f64> {
        let mut out = vec![0.0; self.b.len() + 1];
        for &(k, b, i, j, v) in &self.items {
            out[k] += if i == j { v * x[b][i][i] } else { v * (x[b][i][j] + x[b][j][i]) };
        }
        out
    }
    /// c C - sum y_i A_i
    pub fn slack(&self, c: f64, y: &[f64]) -> Mat {
        let mut out = empty(&self.shape);
        for &(k, b, i, j, v) in &self.items {
            let t = if k == 0 { c * v } else { -y[k - 1] * v };
            out[b][i][j] += t;
            if i != j {
                out[b][j][i] += t;
            }
        }
        out
    }
    /// norms of C, A_1, ...
    pub fn norms(&self) -> Vec<f64> {
        let mut s = vec![0.0; self.b.len() + 1];
        for &(k, _, i, j, v) in &self.items {
            s[k] += if i == j { v * v } else { 2.0 * v * v };
        }
        s.iter().map(|v: &f64| v.sqrt()).collect()
    }
    /// beta and gamma of SPEC.md, section 3
    pub fn units(&self) -> (f64, f64) {
        let c = self.norms()[0];
        (self.primal_scale(), if c == 0.0 { 1.0 } else { c })
    }
    fn primal_scale(&self) -> f64 {
        let a = self.norms();
        let v = self.b.iter().zip(&a[1..]).map(|(b, a)| (b / a) * (b / a)).sum::<f64>().sqrt();
        if v == 0.0 { 1.0 } else { v }
    }

    /// e1, e3, e5, e6 (DIMACS), the relative residuals rp and rd, |b|/|a| times |C|, <C, X> and b'y, every sum exact
    pub fn measures(&self, x: &Mat, y: &[f64], s: &Mat) -> [f64; 9] {
        let a = self.norms();
        let mut p: Vec<Exact> = std::iter::once(Exact::default()).chain(self.b.iter().map(|b| Exact(vec![-b]))).collect();
        let mut rd: Vec<Vec<Vec<Exact>>> = s.iter().map(|m| m.iter().map(|r| r.iter().map(|v| Exact(vec![-v])).collect()).collect()).collect();
        for &(k, b, i, j, v) in &self.items {
            for (i, j) in if i == j { vec![(i, j)] } else { vec![(i, j), (j, i)] } {
                p[k].add_product(v, x[b][i][j]);
                rd[b][i][j].add_product(v, if k == 0 { 1.0 } else { -y[k - 1] });
            }
        }
        let (mut dual, mut xs, mut gap) = (Exact::default(), Exact::default(), p[0].clone());
        for (b, y) in self.b.iter().zip(y) {
            dual.add_product(*b, *y);
            gap.add_product(-b, *y);
        }
        x.iter().flatten().flatten().zip(s.iter().flatten().flatten()).for_each(|(x, s)| xs.add_product(*x, *s));
        let root = |v: &mut dyn Iterator<Item = f64>| v.map(|v| v * v).sum::<f64>().sqrt();
        let e1 = root(&mut p[1..].iter().map(Exact::value)) / (1.0 + self.b.iter().fold(0.0f64, |m, v| m.max(v.abs())));
        let rp = root(&mut p[1..].iter().zip(&a[1..]).map(|(r, a)| r.value() / a)) / self.primal_scale();
        let parts: Vec<f64> = rd.iter().map(|m| root(&mut m.iter().flatten().map(Exact::value))).collect();
        let cmax = self.items.iter().filter(|e| e.0 == 0).fold(0.0f64, |m, e| m.max(e.4.abs()));
        let c = if a[0] == 0.0 { 1.0 } else { a[0] };
        let den = 1.0 + p[0].value().abs() + dual.value().abs();
        [e1, parts.iter().sum::<f64>() / (1.0 + cmax), gap.value() / den, xs.value() / den, rp, root(&mut parts.into_iter()) / c, self.primal_scale() * c, p[0].value(), dual.value()]
    }

    /// Do the tolerances of SPEC.md, section 3, hold for (X, y, S)? Residuals and gaps relative to the data, X and
    /// S psd up to a few rounding errors of each diagonal element, and the identity
    /// <C,X> - b'y = <X,S> + <X, Rd> - rp'y. This says nothing about the error of the value: see `check_value`.
    pub fn check_optimal(&self, x: &[Vec<f64>], y: &[f64], s: &[Vec<f64>], tol: f64) -> Result<(f64, f64), String> {
        let x = unpack(&self.shape, x).ok_or("shape of X")?;
        let s = unpack(&self.shape, s).ok_or("shape of S")?;
        if y.len() != self.b.len() {
            return Err("length of y".into());
        }
        if asymmetric(&x) || asymmetric(&s) {
            return Err("not symmetric".into());
        }
        let [e1, e3, e5, e6, rp, rd, unit, pobj, dobj] = self.measures(&x, y, &s);
        if !(rp <= tol && e1 <= tol) {
            return Err(format!("primal residual {rp:e} {e1:e}"));
        }
        if !(rd <= tol && e3 <= tol) {
            return Err(format!("dual residual {rd:e} {e3:e}"));
        }
        for (name, m) in [("X", &x), ("S", &s)] {
            if !self.psd(&exactly(m), 0.0, self.slack_of_cholesky()) {
                return Err(format!("least eigenvalue of {name}: {:e}", least_eigenvalue(&self.shape, m)));
            }
        }
        // relative to 1 + |<C,X>| + |b'y| and also to the units of the data
        let size = 1.0 + pobj.abs() + dobj.abs();
        let (gap, xs) = ((e5 * size).abs(), (e6 * size).abs());
        if !(gap.max(xs) <= tol * (unit.min(1.0) + pobj.abs() + dobj.abs())) {
            return Err(format!("gap {gap:e}, <X,S> {xs:e}"));
        }
        let a = self.norms();
        let mut res = self.slack(1.0, y);
        for (r, s) in res.iter_mut().flatten().flatten().zip(s.iter().flatten().flatten()) {
            *r -= s;
        }
        let ry: f64 = self.products(&x)[1..].iter().zip(&self.b).zip(y).map(|((p, b), y)| (b - p) * y).sum();
        let identity = dot(&x, &s) + dot(&x, &res) - ry;
        let round = 1e-13 * (norm(&x) * (norm(&s) + a[0]) + y.iter().zip(&a[1..]).map(|(y, a)| (y * a).abs()).sum::<f64>() * norm(&x) + size);
        if !((pobj - dobj - identity).abs() <= round) {
            return Err(format!("gap identity off by {:e}", pobj - dobj - identity));
        }
        Ok((pobj, dobj))
    }

    /// Is `value` at most 10 tol (relative) above the value of a feasible point of the dual problem? `inner` is a
    /// strictly feasible y; the point is searched on the segment from y to it. A value that is too low is not noticed here.
    pub fn check_value(&self, value: f64, y: &[f64], inner: &[f64], tol: f64) -> Result<(), String> {
        if y.len() != self.b.len() || inner.len() != self.b.len() {
            return Err("length of y".into());
        }
        let a = self.norms();
        let unit = self.primal_scale() * if a[0] == 0.0 { 1.0 } else { a[0] };
        let at = |t: f64| -> Vec<f64> { y.iter().zip(inner).map(|(y, i)| if t == 1.0 { *i } else { y + t * (i - y) }).collect() };
        let feasible = |t: f64| self.dual_feasible(&at(t));
        let (mut bad, mut t) = (0.0f64, 0.0f64);
        while !feasible(t) {
            if t >= 1.0 {
                return Err("the inner point is not feasible".into());
            }
            (bad, t) = (t, if t == 0.0 { 1e-15 } else { (4.0 * t).min(1.0) });
        }
        // nearer to the first feasible point
        for _ in 0..12 {
            let mid = 0.5 * (bad + t);
            if feasible(mid) { t = mid } else { bad = mid }
        }
        let low: f64 = self.b.iter().zip(&at(t)).map(|(b, z)| b * z).sum();
        let room = 10.1 * tol * (unit.min(1.0) + 2.0 * value.abs());
        if value - low <= room { Ok(()) } else { Err(format!("value {value:e}, but the bound is {low:e}")) }
    }

    /// b'y = 1 up to the rounding of y, and -sum y_i A_i + t I psd: exact sums, and the pivots in about 31 digits. There is
    /// no allowance relative to the norm of the matrix: one large element must not hide a violation elsewhere.
    pub fn check_primal_infeasible(&self, y: &[f64], t: f64) -> Result<(), String> {
        if y.len() != self.b.len() || !(t >= 0.0) {
            return Err("length of y, or the shortfall".into());
        }
        let (mut by, mut size) = (Exact(vec![-1.0]), 0.0);
        for (b, y) in self.b.iter().zip(y) {
            by.add_product(*b, *y);
            size += (b * y).abs();
        }
        // for t = 0 any b'y > 0 is a proof
        if !(by.value().abs() <= rounding(size, if t == 0.0 { 0.5 } else { 1e-6 })) {
            return Err(format!("b'y - 1 = {:e}", by.value()));
        }
        if self.psd(&self.exact_slack(false, y), t, 0.0) { Ok(()) } else { Err(format!("-A*(y) + {t:e} I is not psd")) }
    }

    /// X psd up to a few rounding errors (which must be below t), <C, X> = -1 up to the rounding of X,
    /// ||(<A_i, X> / ||A_i||)|| <= t, all sums exact
    pub fn check_dual_infeasible(&self, x: &[Vec<f64>], t: f64) -> Result<(), String> {
        let x = unpack(&self.shape, x).ok_or("shape of X")?;
        if asymmetric(&x) {
            return Err("not symmetric".into());
        }
        let mut p = vec![Exact::default(); self.b.len() + 1];
        p[0].add(1.0);
        let mut size = 0.0;
        for &(k, b, i, j, v) in &self.items {
            for (i, j) in if i == j { vec![(i, j)] } else { vec![(i, j), (j, i)] } {
                p[k].add_product(v, x[b][i][j]);
                size += if k == 0 { (v * x[b][i][j]).abs() } else { 0.0 };
            }
        }
        let a = self.norms();
        let r = p[1..].iter().zip(&a[1..]).map(|(p, a)| (p.value() / a) * (p.value() / a)).sum::<f64>().sqrt();
        if !(p[0].value().abs() <= rounding(size, 1e-6)) {
            return Err(format!("<C,X> + 1 = {:e}", p[0].value()));
        }
        if !(r <= t * (1.0 + 1e-9)) {
            return Err(format!("||A(X)|| = {r:e}"));
        }
        // the allowance for the factorization of a dense block must not be more than the shortfall accounts for: otherwise a
        // violation in X as large as <C, X> itself could hide beside large elements
        let large = self.shape.iter().zip(&x).filter(|(s, _)| !s.1).flat_map(|(_, m)| m.iter().enumerate().map(|(i, r)| r[i] * r[i])).sum::<f64>().sqrt();
        if !(1e-15 * large <= t * (1.0 + 1e-9)) {
            return Err(format!("the rounding of X, {:e}, is above the shortfall", 1e-15 * large));
        }
        if self.psd(&exactly(&x), 0.0, self.slack_of_cholesky()) { Ok(()) } else { Err("X is not psd".into()) }
    }

    /// a claimed lower bound for the optimal value against a feasible X (its value is an upper bound)
    pub fn check_bound(&self, bound: f64, value_of_feasible: f64) -> Result<(), String> {
        if bound <= value_of_feasible { Ok(()) } else { Err(format!("bound {bound:e} above the value {value_of_feasible:e} of a feasible point")) }
    }
}

/// A fixed pseudorandom sequence (splitmix64), for the tests.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    /// in [-1, 1)
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}
