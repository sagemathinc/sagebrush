//! An independent checker for the results of `qz`: it shares no code with src/, recomputes every residual from
//! the matrices with compensated dot products, and never reads a residual or a flag the pack claims.
//!
//! Matrices are column-major, entries as `[re, im]`. Every function returns `Err(reason)` for a result that must
//! be refused; a NaN or an infinity anywhere is a reason.

pub type Z = [f64; 2];

/// A square matrix.
#[derive(Clone, Debug, PartialEq)]
pub struct Mat {
    pub n: usize,
    pub d: Vec<Z>,
}

impl Mat {
    pub fn real(n: usize, a: &[f64]) -> Mat {
        Mat { n, d: a.iter().map(|&x| [x, 0.0]).collect() }
    }
    pub fn complex(n: usize, a: &[Z]) -> Mat {
        Mat { n, d: a.to_vec() }
    }
    pub fn at(&self, i: usize, j: usize) -> Z {
        self.d[i + j * self.n]
    }
    fn good(&self, n: usize, name: &str) -> Result<(), String> {
        if self.n != n || self.d.len() != n * n {
            return Err(format!("{name}: wrong size"));
        }
        if self.d.iter().flatten().any(|x| !x.is_finite()) {
            return Err(format!("{name}: a NaN or an infinity"));
        }
        Ok(())
    }
    /// (the matrix with its largest component in [1/2, 1), the power of 2 taken out)
    fn scaled(&self) -> (Mat, i32) {
        let m = self.d.iter().flatten().fold(0.0f64, |m, x| m.max(x.abs()));
        let e = if m > 0.0 { binary_exponent(m) } else { 0 };
        (self.times_power(-e), e)
    }
    fn times_power(&self, e: i32) -> Mat {
        Mat { n: self.n, d: self.d.iter().map(|z| [times_power(z[0], e), times_power(z[1], e)]).collect() }
    }
    fn adjoint(&self) -> Mat {
        let n = self.n;
        let mut d = vec![[0.0; 2]; n * n];
        for j in 0..n {
            for i in 0..n {
                let z = self.at(i, j);
                d[j + i * n] = [z[0], -z[1]];
            }
        }
        Mat { n, d }
    }
}

/// e with 2^(e-1) <= x < 2^e, x > 0, by halving and doubling with exact factors
fn binary_exponent(mut x: f64) -> i32 {
    let mut e = 0;
    let steps = [(512, 2f64.powi(512)), (64, 2f64.powi(64)), (8, 256.0), (1, 2.0)];
    for (k, f) in steps {
        while x >= f {
            x /= f;
            e += k;
        }
    }
    for (k, f) in steps {
        while x * f < 2.0 {
            x *= f;
            e -= k;
        }
    }
    e + 1
}

fn times_power(mut x: f64, mut e: i32) -> f64 {
    while e >= 512 {
        x *= 2f64.powi(512);
        e -= 512;
    }
    // (going down, everything but the last factor is exact unless the result is far below 2^-1074)
    while e <= -512 {
        x *= 2f64.powi(-512);
        e += 512;
    }
    x * 2f64.powi(e)
}

/// Error-free sum (Knuth; algorithm 3.1 of Ogita, Rump and Oishi 2005).
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}

/// A running sum of products in twice the working precision (algorithm 5.3 there, Dot2, with the product's error
/// by a fused multiply-add, algorithm 3.5).
#[derive(Clone, Copy, Default)]
struct Sum {
    s: f64,
    e: f64,
}
impl Sum {
    fn add(&mut self, a: f64, b: f64) {
        let p = a * b;
        let r = a.mul_add(b, -p);
        let (s, q) = two_sum(self.s, p);
        self.s = s;
        self.e += q + r;
    }
    fn value(self) -> f64 {
        self.s + self.e
    }
}

/// sum over k of x_k y_k + first
fn dot(first: Z, xy: impl Iterator<Item = (Z, Z)>) -> Z {
    let (mut r, mut i) = (Sum { s: first[0], e: 0.0 }, Sum { s: first[1], e: 0.0 });
    for (x, y) in xy {
        r.add(x[0], y[0]);
        r.add(-x[1], y[1]);
        i.add(x[0], y[1]);
        i.add(x[1], y[0]);
    }
    [r.value(), i.value()]
}

fn size(z: Z) -> f64 {
    z[0].hypot(z[1])
}
/// (NaN when an entry is a NaN or an infinity: f64::max would drop it)
fn frobenius(x: &[Z]) -> f64 {
    if x.iter().flatten().any(|v| !v.is_finite()) {
        return f64::NAN;
    }
    let m = x.iter().flatten().fold(0.0f64, |m, v| m.max(v.abs()));
    if m == 0.0 {
        return 0.0;
    }
    let e = binary_exponent(m);
    let mut s = Sum::default();
    for v in x.iter().flatten() {
        let v = times_power(*v, -e);
        s.add(v, v);
    }
    times_power(s.value().sqrt(), e)
}

/// ||A - Q S Z^H|| / ||A|| (Frobenius; ||Q S Z^H|| when A = 0). A and S are divided by the same power of 2.
pub fn residual(a: &Mat, q: &Mat, s: &Mat, z: &Mat) -> f64 {
    let n = a.n;
    let (a1, e) = a.scaled();
    let s1 = s.times_power(-e);
    // rows of Q, then rows of Q S, so that the sums run along columns
    let qh = q.adjoint();
    let conj = |z: Z| [z[0], -z[1]];
    let mut sum = Vec::with_capacity(n * n);
    let zh = z.adjoint();
    for i in 0..n {
        let qi: Vec<Z> = (0..n).map(|k| conj(qh.at(k, i))).collect();
        let row: Vec<Z> = (0..n).map(|k| dot([0.0; 2], qi.iter().copied().zip(s1.d[k * n..(k + 1) * n].iter().copied()))).collect();
        for j in 0..n {
            // (Q S)_ik conj(Z_jk)
            let v = a1.at(i, j);
            sum.push(dot([-v[0], -v[1]], row.iter().copied().zip(zh.d[j * n..(j + 1) * n].iter().copied())));
        }
    }
    let (r, d) = (frobenius(&sum), frobenius(&a1.d));
    if d > 0.0 {
        r / d
    } else {
        r
    }
}

/// ||Q^H Q - I||
pub fn orthogonality(q: &Mat) -> f64 {
    let n = q.n;
    let mut v = Vec::with_capacity(n * n);
    for j in 0..n {
        for i in 0..n {
            let one = if i == j { [-1.0, 0.0] } else { [0.0; 2] };
            v.push(dot(one, (0..n).map(|k| ([q.at(k, i)[0], -q.at(k, i)[1]], q.at(k, j)))));
        }
    }
    frobenius(&v)
}

/// What the checker measured.
#[derive(Clone, Copy, Debug)]
pub struct Measured {
    pub a: f64,
    pub b: f64,
    pub q: f64,
    pub z: f64,
}

fn tolerance(tol: f64) -> Result<(), String> {
    if tol > 0.0 && tol <= 1e-6 {
        Ok(())
    } else {
        Err(format!("a tolerance of {tol} can't refuse anything sensibly"))
    }
}

/// A generalized Schur form: A = Q S Z^H, B = Q T Z^H with every residual at most `tol`, unitary Q and Z, the
/// shape of S and T, the standard form of the diagonal blocks, and (alpha, beta) belonging to them. `real`: a real
/// form, 2 x 2 blocks allowed.
#[allow(clippy::too_many_arguments)]
pub fn schur(a: &Mat, b: &Mat, s: &Mat, t: &Mat, q: &Mat, z: &Mat, alpha: &[Z], beta: &[f64], real: bool, tol: f64) -> Result<Measured, String> {
    tolerance(tol)?;
    let n = a.n;
    for (m, name) in [(a, "A"), (b, "B"), (s, "S"), (t, "T"), (q, "Q"), (z, "Z")] {
        m.good(n, name)?;
        if real && m.d.iter().any(|x| x[1] != 0.0) {
            return Err(format!("{name} isn't real"));
        }
    }
    if alpha.len() != n || beta.len() != n || alpha.iter().flatten().chain(beta).any(|x| !x.is_finite()) {
        return Err("alpha, beta: wrong length, a NaN or an infinity".into());
    }
    let zero = [0.0; 2];
    for j in 0..n {
        for i in j + 1..n {
            if t.at(i, j) != zero {
                return Err(format!("T({i},{j}) isn't 0"));
            }
            if s.at(i, j) != zero && !(real && i == j + 1) {
                return Err(format!("S({i},{j}) isn't 0"));
            }
        }
    }
    let mut i = 0;
    while i < n {
        if i + 1 < n && s.at(i + 1, i) != zero {
            if i + 2 < n && s.at(i + 2, i + 1) != zero {
                return Err(format!("overlapping blocks at {i}"));
            }
            block(s, t, alpha, beta, i)?;
            i += 2;
            continue;
        }
        let (x, y) = (s.at(i, i), t.at(i, i));
        // (a zero of T with the wrong sign makes the quotient -infinity)
        if y[0] == 0.0 && (y[0].is_sign_negative() || beta[i].is_sign_negative()) {
            return Err(format!("T({i},{i}) or beta is -0"));
        }
        if y[1] != 0.0 || !(y[0] >= 0.0) || (y[0] == 0.0 && (x[1] != 0.0 || !(x[0] >= 0.0))) {
            return Err(format!("the signs of S, T at {i}: {x:?}, {y:?}"));
        }
        if alpha[i] != x || beta[i] != y[0] {
            return Err(format!("(alpha, beta) at {i} isn't the diagonal"));
        }
        i += 1;
    }
    let m = Measured { a: residual(a, q, s, z), b: residual(b, q, t, z), q: orthogonality(q), z: orthogonality(z) };
    for (v, name) in [(m.a, "A - Q S Z^H"), (m.b, "B - Q T Z^H"), (m.q, "Q^H Q - I"), (m.z, "Z^H Z - I")] {
        if !(v <= tol) {
            return Err(format!("{name}: {v:e} > {tol:e}"));
        }
    }
    Ok(m)
}

/// A real 2 x 2 block at i: T diagonal, t1 >= t2 > 0, complex eigenvalues, and its pairs (alpha, beta).
fn block(s: &Mat, t: &Mat, alpha: &[Z], beta: &[f64], i: usize) -> Result<(), String> {
    let (t1, t2) = (t.at(i, i)[0], t.at(i + 1, i + 1)[0]);
    if t.at(i, i + 1)[0] != 0.0 || !(t2 > 0.0) || !(t1 >= t2 * (1.0 - 1e-14)) {
        return Err(format!("the block of T at {i} isn't standard: {t1:e} {:e} {t2:e}", t.at(i, i + 1)[0]));
    }
    // both divided by powers of 2
    let e = |v: &[f64]| v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let sv = [s.at(i, i)[0], s.at(i, i + 1)[0], s.at(i + 1, i)[0], s.at(i + 1, i + 1)[0]];
    let (es, et) = (binary_exponent(e(&sv)), binary_exponent(t1));
    let [a, b, c, d] = sv.map(|x| times_power(x, -es));
    let (u, v) = (times_power(t1, -et), times_power(t2, -et));
    // the spacing 2^-1074 of subnormal entries, in the scaled block (tiny otherwise)
    let least = times_power(f64::from_bits(1), -es) + times_power(f64::from_bits(1), -et);
    // the discriminant of det(S - w T)
    let (p, q) = (a * v - d * u, 4.0 * b * c * u * v);
    // (p is known to a rounding error of its two terms)
    let dp = 1e-15 * ((a * v).abs() + (d * u).abs()) + 4.0 * least;
    if !(p * p + q <= 1e-13 * (p * p + q.abs()) + 2.0 * dp * p.abs() + dp * dp) {
        return Err(format!("the block at {i} has real eigenvalues"));
    }
    if !(alpha[i][1] > 0.0) || !(alpha[i + 1][1] < 0.0) || !(beta[i] > 0.0) || !(beta[i + 1] > 0.0) {
        return Err(format!("the signs of the pair at {i}"));
    }
    for k in 0..2 {
        // det(beta S - alpha T) = 0 beside the size of its terms
        let (x, y) = (alpha[i + k].map(|x| times_power(x, -es)), times_power(beta[i + k], -et));
        let m = |f: f64, g: f64| [y * f - x[0] * g, -x[1] * g];
        let (z1, z2) = (m(a, u), m(d, v));
        let bc = y * b * (y * c);
        let r = [z1[0] * z2[0] - z1[1] * z2[1] - bc, z1[0] * z2[1] + z1[1] * z2[0]];
        // (each factor against its largest possible terms)
        let w = (y + size(x) * u) * (y + size(x) * v);
        if !(size(r) <= (1e-13 + 16.0 * least) * w) {
            return Err(format!("(alpha, beta) at {} isn't an eigenvalue of its block", i + k));
        }
    }
    // the diagonal of the triangular form: |b1| = ||T x|| / ||x|| with (beta S - alpha T) x = 0; b1 b2 = t1 t2
    let (x, y) = (alpha[i].map(|x| times_power(x, -es)), times_power(beta[i], -et));
    let r1 = [[y * a - x[0] * u, -x[1] * u], [y * b, 0.0]];
    let r2 = [[y * c, 0.0], [y * d - x[0] * v, -x[1] * v]];
    let r = if size(r1[0]) + size(r1[1]) >= size(r2[0]) + size(r2[1]) { r1 } else { r2 };
    let len = size(r[0]).hypot(size(r[1]));
    let b1 = (size(r[1]) * u).hypot(size(r[0]) * v) / len;
    let b2 = u * v / b1;
    // (one unit of the last place of subnormal entries)
    let tiny = 4.0 * times_power(f64::from_bits(1), -et);
    // (r has rounding errors of about 1e-16: where S is nearly w T, x is not determined)
    let near = |x: f64, y: f64| (x - y).abs() <= (1e-10 + (1e-14 + 16.0 * least) / len) * y + tiny;
    if !near(times_power(beta[i], -et), b1) || !near(times_power(beta[i + 1], -et), b2) {
        return Err(format!("beta of the pair at {i}: {:e} {:e}, not {:e} {:e}", beta[i], beta[i + 1], times_power(b1, et), times_power(b2, et)));
    }
    Ok(())
}

/// Eigenvectors as columns: ||beta A x - alpha B x|| <= tol (|beta| ||A|| + |alpha| ||B||) ||x|| for every column
/// (`left`: beta A^H y = conj(alpha) B^H y), and their normalization: 2-norm 1, or (`max`) largest |re| + |im| 1;
/// one of the largest entries real and positive. Returns the largest quotient.
#[allow(clippy::too_many_arguments)]
pub fn vectors(a: &Mat, b: &Mat, alpha: &[Z], beta: &[f64], v: &Mat, left: bool, max: bool, tol: f64) -> Result<f64, String> {
    tolerance(tol)?;
    let n = a.n;
    for (m, name) in [(a, "A"), (b, "B"), (v, "V")] {
        m.good(n, name)?;
    }
    if alpha.len() != n || beta.len() != n || alpha.iter().flatten().chain(beta).any(|x| !x.is_finite()) {
        return Err("alpha, beta: wrong length, a NaN or an infinity".into());
    }
    let ((a1, ea), (b1, eb)) = (a.scaled(), b.scaled());
    let (na, nb) = (frobenius(&a1.d), frobenius(&b1.d));
    // rows as columns
    let (ra, rb) = if left { (a1, b1) } else { (a1.adjoint(), b1.adjoint()) };
    let conj = |z: Z| [z[0], -z[1]];
    let mut worst = 0.0f64;
    for j in 0..n {
        let x = &v.d[j * n..(j + 1) * n];
        let len = frobenius(x);
        let big = x.iter().fold(0.0f64, |m, z| m.max(z[0].abs() + z[1].abs()));
        if !((if max { big } else { len }) - 1.0).abs().le(&1e-12) {
            return Err(format!("vector {j} isn't normalized: {len} {big}"));
        }
        let top = x.iter().fold(0.0f64, |m, z| m.max(size(*z)));
        if !x.iter().any(|z| z[1] == 0.0 && z[0] >= top * (1.0 - 1e-5)) {
            return Err(format!("vector {j}: no largest entry is positive"));
        }
        // the pair in the scaled problem, its larger part in [1/2, 1)
        let m = alpha[j][0].abs().max(alpha[j][1].abs());
        if m == 0.0 && beta[j] == 0.0 {
            continue;
        }
        let e1 = if m > 0.0 { binary_exponent(m) - ea } else { -5000 };
        let e2 = if beta[j] > 0.0 { binary_exponent(beta[j]) - eb } else { -5000 };
        let e = e1.max(e2);
        let al = alpha[j].map(|x| times_power(x, -ea - e));
        let be = times_power(beta[j], -eb - e);
        let al = if left { conj(al) } else { al };
        let mut r = Vec::with_capacity(n);
        for i in 0..n {
            let ax = dot([0.0; 2], x.iter().enumerate().map(|(k, z)| (conj(ra.at(k, i)), *z)));
            let bx = dot([0.0; 2], x.iter().enumerate().map(|(k, z)| (conj(rb.at(k, i)), *z)));
            r.push([be * ax[0] - (al[0] * bx[0] - al[1] * bx[1]), be * ax[1] - (al[0] * bx[1] + al[1] * bx[0])]);
        }
        let q = frobenius(&r);
        let q = if q == 0.0 { 0.0 } else { q / ((be * na + size(al) * nb) * len) };
        if !(q <= tol) {
            return Err(format!("vector {j}: residual {q:e} > {tol:e}"));
        }
        worst = worst.max(q);
    }
    Ok(worst)
}

/// w = alpha / beta by the rule of SciPy.
pub fn quotients(alpha: &[Z], beta: &[f64], w: &[Z]) -> Result<(), String> {
    if alpha.len() != w.len() || beta.len() != w.len() {
        return Err("lengths".into());
    }
    for j in 0..w.len() {
        let (a, b, q) = (alpha[j], beta[j], w[j]);
        let ok = if b == 0.0 && a == [0.0; 2] {
            q[0].is_nan()
        } else if b == 0.0 {
            q == [f64::INFINITY, 0.0]
        } else {
            // both divided by powers of 2, so that no step overflows; alpha and beta are multiples of 2^-1074 and may
            // have been rounded to that after w was computed
            let m = a[0].abs().max(a[1].abs());
            let (ea, eb) = (if m > 0.0 { binary_exponent(m) } else { 0 }, binary_exponent(b));
            let b1 = times_power(b, -eb);
            let (ua, ub) = (times_power(f64::from_bits(1), -ea), times_power(f64::from_bits(1), -eb));
            (0..2).all(|k| {
                let e = times_power(a[k], -ea) / b1;
                let d = e.abs() * (4e-16 + 2.0 * ub) + 2.0 * ua;
                // the smallest and the largest quotient, scaled back (monotone, rounded outwards by a unit)
                let (lo, hi) = (times_power(e - d, ea - eb), times_power(e + d, ea - eb));
                let u = f64::from_bits(1);
                q[k] >= lo - u && q[k] <= hi + u
            })
        };
        if !ok {
            return Err(format!("w[{j}] = {q:?} for {a:?} / {b:e}"));
        }
    }
    Ok(())
}

/// 1 / ||M^-1||_F for M = sin(x) A/||A|| - cos(x) B/||B||, by Gauss and Jordan's elimination with row exchanges: a
/// lower bound of M's smallest singular value, at most sqrt(n) below it.
pub fn smallest(a: &Mat, b: &Mat, x: f64) -> f64 {
    let n = a.n;
    let ((a1, _), (b1, _)) = (a.scaled(), b.scaled());
    let f = |m: &Mat, c: f64| {
        let d = frobenius(&m.d);
        if d > 0.0 { c / d } else { 0.0 }
    };
    let (wa, wb) = (f(&a1, x.sin()), f(&b1, x.cos()));
    let mul = |p: Z, q: Z| [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
    // rows [M | I]
    let mut m: Vec<Vec<Z>> = (0..n)
        .map(|i| {
            let mut r: Vec<Z> = (0..n).map(|j| [wa * a1.at(i, j)[0] - wb * b1.at(i, j)[0], wa * a1.at(i, j)[1] - wb * b1.at(i, j)[1]]).collect();
            r.extend((0..n).map(|j| if i == j { [1.0, 0.0] } else { [0.0; 2] }));
            r
        })
        .collect();
    for k in 0..n {
        let p = (k..n).max_by(|&i, &j| size(m[i][k]).total_cmp(&size(m[j][k]))).unwrap_or(k);
        m.swap(k, p);
        let d = size(m[k][k]);
        if d == 0.0 {
            return 0.0;
        }
        let inv = [m[k][k][0] / d / d, -m[k][k][1] / d / d];
        m[k].iter_mut().for_each(|z| *z = mul(*z, inv));
        let row = m[k].clone();
        for (i, r) in m.iter_mut().enumerate() {
            if i != k {
                let l = r[k];
                r.iter_mut().zip(&row).for_each(|(z, y)| {
                    let t = mul(l, *y);
                    *z = [z[0] - t[0], z[1] - t[1]];
                });
            }
        }
    }
    let inv: Vec<Z> = m.iter().flat_map(|r| r[n..].iter().copied()).collect();
    if inv.iter().flatten().any(|x| !x.is_finite()) {
        return 0.0;
    }
    1.0 / frobenius(&inv)
}

/// Checks a verdict on singularity at eleven points of the checker's own (six of them near the axes, where the
/// smallest singular value can peak): "regular" is refused when every point is below `tol` / 10, "singular" when a
/// point is above 10 n `tol`.
pub fn verdict(a: &Mat, b: &Mat, singular: bool, tol: f64) -> Result<f64, String> {
    let n = a.n;
    if n == 0 {
        return if singular { Err("an empty pencil isn't singular".into()) } else { Ok(1.0) };
    }
    let best = [0.31, 0.93, 1.44, 2.05, 2.71, 0.04, 0.02, 1.53, 1.61, 3.1, 3.13].into_iter().map(|x| smallest(a, b, x)).fold(0.0f64, f64::max);
    if singular && best > 10.0 * n as f64 * tol {
        return Err(format!("called singular, but at distance {best:e}"));
    }
    if !singular && best < tol / 10.0 {
        return Err(format!("called regular, but {best:e} at every point"));
    }
    Ok(best)
}

/// The order after sorting: the first `count` of the flags are true, the others false.
pub fn sorted(flags: &[bool], count: usize) -> Result<(), String> {
    match flags.iter().enumerate().find(|(i, f)| **f != (*i < count)) {
        Some((i, _)) => Err(format!("position {i} is on the wrong side")),
        None => Ok(()),
    }
}
