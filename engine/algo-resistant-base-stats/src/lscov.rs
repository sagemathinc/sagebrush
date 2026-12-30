//! Least squares with weights or a known covariance: MATLAB's `lscov`.

use crate::dd::{exponent, ldexp, max_abs};
use crate::linalg::{dot, norm2, Cholesky, Qr, EPS};
use crate::{empty, filled, gathered, room, room_for, sort_by, Cancel, Error};

const MANY: &str = "too many equations";

/// What is known of the errors of b.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub enum Weighting<'a> {
    /// Equal variances: minimizes r'r.
    #[default]
    None,
    /// Variances proportional to 1/w: minimizes r' diag(w) r.
    Weights(&'a [f64]),
    /// Covariance proportional to C (m by m, symmetric positive semidefinite): minimizes r' C^-1 r, and for a
    /// singular C = T T' the length of e with A x + T e = b.  `orthogonal` asks for that second formulation, which
    /// doesn't invert T, for a nonsingular C too.
    Covariance { c: &'a [f64], orthogonal: bool },
}

/// The solution for each column of b, with its estimated errors.
#[derive(Debug, Clone, PartialEq)]
pub struct LsCov {
    /// n by p.
    pub x: Vec<f64>,
    /// The standard errors of x, n by p.
    pub std_err: Vec<f64>,
    /// The mean squared error for each column of b.
    pub mse: Vec<f64>,
    /// The covariance matrix of x, n by n, when b has one column.
    pub covariance: Option<Vec<f64>>,
    /// The rank found for A (its rows of weight 0 left out).
    pub rank: usize,
    /// Which elements of x were free to differ from 0: `rank` of them.
    pub used: Vec<bool>,
}

struct Solved {
    /// rank by p, for the chosen columns in the order `cols`; column j over 2^power[j].
    x: Vec<f64>,
    power: Vec<i32>,
    /// The root of the mean squared error for each column of b (its square could underflow).
    rmse: Vec<f64>,
    /// w by rank, with F' F the covariance of x over the mean squared error; column i over 2^tall[i].
    f: Vec<f64>,
    tall: Vec<i32>,
    cols: Vec<usize>,
}

/// The columns of w by rank numbers, where `f[i * w + l]` stands for itself times 2^power[l], over powers of 2 of their own
/// (their squares could leave the range of numbers); and these powers.
fn columns_over_powers(f: &mut [f64], w: usize, r: usize, power: &[i32]) -> Vec<i32> {
    let mut tall = vec![0; r];
    for (e, row) in tall.iter_mut().zip(f.chunks_exact_mut(w.max(1))) {
        *e = row.iter().zip(power).filter(|(v, _)| **v != 0.0).map(|(&v, k)| exponent(v) + k).max().unwrap_or(0);
        row.iter_mut().zip(power).for_each(|(v, k)| *v = ldexp(*v, k - *e));
    }
    tall
}

/// Plain least squares on a matrix with columns `cols` of A.
fn plain(a: Vec<f64>, b: &[f64], m: usize, k: usize, p: usize, free: usize, cols: &[usize], cancel: Cancel) -> Result<Solved, Error> {
    // (rows by decreasing size, for stability with weights of very different size)
    let top = |i: usize| (0..k).fold(0.0f64, |s, j| s.max(a[j * m + i].abs()));
    let mut rows = gathered(m, (0..m).map(|i| (top(i), i)), MANY)?;
    sort_by(&mut rows, cancel, |u, v| v.0.total_cmp(&u.0))?;
    let s = gathered(a.len(), a.chunks_exact(m).flat_map(|c| rows.iter().map(move |&(_, i)| c[i])), MANY)?;
    drop(a);
    let mut q = Qr::new(s, m, k, 0.0, cancel)?;
    q.level();
    let r = q.rank;
    let (mut x, mut power, mut rmse, mut done) = (vec![0.0; r * p], vec![0; p], vec![0.0; p], 0);
    for j in 0..p {
        cancel.after(&mut done, m * (r + 1))?;
        let mut y = gathered(m, rows.iter().map(|&(_, i)| b[j * m + i]), MANY)?;
        q.qt(&mut y);
        rmse[j] = if free > 0 { norm2(&y[r..]) / (free as f64).sqrt() } else { 0.0 };
        power[j] = q.solve(&mut y, r);
        x[j * r..(j + 1) * r].copy_from_slice(&y[..r]);
    }
    let mut f = filled(0.0, r, r, "too many unknowns")?;
    let (mut col, mut scale) = (vec![0.0; r], vec![0; r]);
    for j in 0..r {
        cancel.after(&mut done, r * (j + 1))?;
        col.fill(0.0);
        col[j] = 1.0;
        scale[j] = q.solve(&mut col, j + 1);
        for (i, v) in col[..=j].iter().enumerate() {
            f[i * r + j] = *v;
        }
    }
    let tall = columns_over_powers(&mut f, r, r, &scale);
    Ok(Solved { x, power, rmse, f, tall, cols: q.perm[..r].iter().map(|&j| cols[j]).collect() })
}

/// The shortest e with A x + T e = b (C. C. Paige, 1979).
fn shortest(a: Vec<f64>, b: &[f64], m: usize, k: usize, p: usize, t: &Cholesky, cols: &[usize], cancel: Cancel) -> Result<Solved, Error> {
    let mut q = Qr::new(a, m, k, 0.0, cancel)?;
    q.level();
    let (k, r) = (q.rank, t.rank);
    let mut w = filled(0.0, m, r, "the covariance matrix is too large")?;
    // (its columns by decreasing size, as T2' is factored below: the rows of `plain` have the same reason)
    let element = |i: usize, j: usize| t.d[t.perm[i]] * t.l[j * m + i];
    let mut order: Vec<(f64, usize)> = (0..r).map(|j| ((0..m).fold(0.0f64, |s, i| s.max(element(i, j).abs())), j)).collect();
    order.sort_by(|u, v| v.0.total_cmp(&u.0));
    for (col, &(_, j)) in w.chunks_exact_mut(m).zip(&order) {
        cancel.check()?;
        for i in 0..m {
            col[t.perm[i]] = element(i, j);
        }
        q.qt(col);
    }
    // (Q'T = [T1; T2]: T2 e = the lower part of Q'b determines e)
    let rest = m - k;
    let mut g = filled(0.0, r, rest, "the covariance matrix is too large")?;
    let mut done = 0;
    for i in 0..rest {
        cancel.after(&mut done, r)?;
        for j in 0..r {
            g[i * r + j] = w[j * m + k + i];
        }
    }
    let size = if w.is_empty() { 0.0 } else { max_abs(&w) * m as f64 };
    let tol = if r == m { 0.0 } else { 16.0 * m as f64 * EPS };
    let z = Qr::new(g, r, rest, tol, cancel)?;
    let rho = z.rank;
    let (mut x, mut power, mut rmse) = (vec![0.0; k * p], vec![0; p], vec![0.0; p]);
    for j in 0..p {
        cancel.after(&mut done, (m + r) * (k + rho + 1))?;
        let mut y = b[j * m..(j + 1) * m].to_vec();
        q.qt(&mut y);
        let mut e = vec![0.0; r.max(rho)];
        for i in 0..rho {
            e[i] = y[k + z.perm[i]];
        }
        z.solve_transposed(&mut e);
        let length = norm2(&e[..rho]);
        let slack = 1e3 * m as f64 * EPS * (max_abs(&b[j * m..(j + 1) * m]) + size * length);
        for i in rho..rest {
            let (s, _) = z.r_column_dot(i, &e);
            if (y[k + z.perm[i]] - s).abs() > slack {
                return Err(Error::Inconsistent);
            }
        }
        rmse[j] = if rho > 0 { length / (rho as f64).sqrt() } else { 0.0 };
        z.q(&mut e);
        for i in 0..k {
            y[i] -= (0..r).map(|l| w[l * m + i] * e[l]).sum::<f64>();
        }
        power[j] = q.solve(&mut y, k);
        x[j * k..(j + 1) * k].copy_from_slice(&y[..k]);
    }
    // (x's error is R^-1 T1 (I - P) e, P the projector on the rows of T2)
    let wide = r - rho;
    let mut f = filled(0.0, wide, k, "too many unknowns")?;
    for i in 0..k {
        cancel.after(&mut done, r * (rho + 1))?;
        let mut row: Vec<f64> = (0..r).map(|l| w[l * m + i]).collect();
        z.qt(&mut row);
        f[i * wide..(i + 1) * wide].copy_from_slice(&row[rho..]);
    }
    let (mut col, mut scale) = (vec![0.0; k], vec![0; wide]);
    for l in 0..wide {
        cancel.after(&mut done, k * (k + 1))?;
        for (i, v) in col.iter_mut().enumerate() {
            *v = f[i * wide + l];
        }
        scale[l] = q.solve(&mut col, k);
        for (i, v) in col.iter().enumerate() {
            f[i * wide + l] = *v;
        }
    }
    let tall = columns_over_powers(&mut f, wide, k, &scale);
    Ok(Solved { x, power, rmse, f, tall, cols: q.perm[..k].iter().map(|&j| cols[j]).collect() })
}

/// The rows of `v` (columns of length m) times u_i > 0, all over 2^k so that the largest is near 2^600; and k.  The factors are
/// multiplied as numbers near 1, so that an element loses digits only when it ends some 2^1600 below the largest.
fn weighted_rows(v: &[f64], u: &[f64]) -> Result<(Vec<f64>, i32), Error> {
    let m = u.len();
    let power = |i: usize, a: f64| exponent(u[i % m]) + exponent(a);
    let top = v.iter().enumerate().filter(|(i, &a)| a != 0.0 && u[i % m] > 0.0).map(|(i, &a)| power(i, a)).max().unwrap_or(0);
    let near_one = |a: f64| ldexp(a, -exponent(a));
    let w = gathered(m, u.iter().map(|&a| near_one(a)), MANY)?;
    let k = top - 600;
    let rows = v.iter().enumerate().map(|(i, &a)| ldexp(w[i % m] * near_one(a), power(i, a) - k));
    Ok((gathered(v.len(), rows, MANY)?, k))
}

/// The least-squares solution x of A x = b (A is m by n, b is m by p, column-major) under a weighting, its standard
/// errors, its mean squared error and its covariance matrix.  When A has dependent columns, `rank` columns are
/// chosen and the other elements of x are 0.
pub fn lscov(a: &[f64], m: usize, n: usize, b: &[f64], p: usize, weighting: Weighting, cancel: Cancel) -> Result<LsCov, Error> {
    if m.checked_mul(n) != Some(a.len()) || m.checked_mul(p) != Some(b.len()) {
        return Err(Error::Shape("A must have m n elements and b m p"));
    }
    if m == 0 {
        return Err(Error::Shape("A must have rows"));
    }
    // (A without columns may have any number of rows)
    room_for::<(f64, usize)>(m, 1, MANY)?;
    room(n, p.max(1), "too many unknowns")?;
    room(n, if p == 1 { n } else { 1 }, "too many unknowns")?;
    let finite = |v: &[f64]| v.iter().all(|x| x.is_finite());
    if !finite(a) || !finite(b) {
        return Err(Error::NotFinite("A and b must be finite"));
    }
    match weighting {
        Weighting::Weights(w) => {
            if w.len() != m {
                return Err(Error::Shape("there must be one weight for each row"));
            }
            if w.iter().any(|v| !(*v >= 0.0 && v.is_finite())) {
                return Err(Error::Argument("the weights must be nonnegative and finite"));
            }
        }
        Weighting::Covariance { c, .. } => {
            if m.checked_mul(m) != Some(c.len()) {
                return Err(Error::Shape("C must be m by m"));
            }
            room(m, m, "the covariance matrix is too large")?;
            if !finite(c) {
                return Err(Error::NotFinite("C must be finite"));
            }
        }
        Weighting::None => {}
    }
    // (everything over powers of 2, put back at the end)
    let mut ka = exponent(max_abs(a));
    let ea = ka;
    let sa = gathered(a.len(), a.iter().map(|&v| ldexp(v, -ea)), MANY)?;
    let mut kb = Vec::with_capacity(p);
    let mut sb = empty(b.len(), 1, MANY)?;
    for c in b.chunks_exact(m) {
        let k = exponent(max_abs(c));
        kb.push(k);
        sb.extend(c.iter().map(|&v| ldexp(v, -k)));
    }
    // (the rank is A's own: neither weights nor a nonsingular C change it)
    let live = |i: usize| if let Weighting::Weights(w) = weighting { w[i] > 0.0 } else { true };
    let rows = gathered(a.len(), sa.iter().enumerate().filter(|&(i, _)| live(i % m)).map(|(_, &v)| v), MANY)?;
    let q = Qr::new(rows, (0..m).filter(|&i| live(i)).count(), n, m.max(n) as f64 * EPS, cancel)?;
    let cols = q.perm[..q.rank].to_vec();
    // (as large as A)
    drop(q);
    let k = cols.len();
    let choose = |a: &[f64]| gathered(k * m, cols.iter().flat_map(|&j| a[j * m..(j + 1) * m].iter().copied()), MANY);
    let free = m - k;
    let mut kw = 0;
    // (A and b by rows times u, each over its own power of 2: x and its errors follow from these, mse from that of b)
    let mut by_rows = |u: &[f64], sb: &mut Vec<f64>| -> Result<Vec<f64>, Error> {
        let (c, e) = weighted_rows(&choose(a)?, u)?;
        ka = e;
        for (j, y) in b.chunks_exact(m).enumerate() {
            let (y, e) = weighted_rows(y, u)?;
            sb[j * m..(j + 1) * m].copy_from_slice(&y);
            kb[j] = e;
        }
        Ok(c)
    };
    let s = match weighting {
        Weighting::None => {
            let chosen = choose(&sa)?;
            drop(sa);
            plain(chosen, &sb, m, k, p, free, &cols, cancel)?
        }
        Weighting::Weights(w) => {
            drop(sa);
            let u = gathered(m, w.iter().map(|v| v.sqrt()), MANY)?;
            let chosen = by_rows(&u, &mut sb)?;
            plain(chosen, &sb, m, k, p, free, &cols, cancel)?
        }
        Weighting::Covariance { c, orthogonal } => {
            let mut t = Cholesky::new(c, m, cancel)?;
            if orthogonal || t.rank < m {
                // (T over a power of 2, near the size of A and b)
                let h = exponent(max_abs(&t.d));
                kw = -2 * h;
                t.d.iter_mut().for_each(|d| *d = ldexp(*d, -h));
                shortest(choose(&sa)?, &sb, m, k, p, &t, &cols, cancel)?
            } else {
                let u: Vec<f64> = t.d.iter().map(|&d| ldexp(1.0, -exponent(d) + 1)).collect();
                let mut chosen = by_rows(&u, &mut sb)?;
                for v in chosen.chunks_exact_mut(m).chain(sb.chunks_exact_mut(m)) {
                    cancel.check()?;
                    t.whiten(v);
                }
                plain(chosen, &sb, m, k, p, free, &cols, cancel)?
            }
        }
    };
    let r = s.cols.len();
    let wide = if r > 0 { s.f.len() / r } else { 0 };
    let row = |i: usize| &s.f[i * wide..(i + 1) * wide];
    let size: Vec<f64> = (0..r).map(|i| norm2(row(i))).collect();
    let tall = &s.tall;
    let mut x = filled(0.0, n, p, "too many unknowns")?;
    let mut std_err = filled(0.0, n, p, "too many unknowns")?;
    for j in 0..p {
        for (i, &c) in s.cols.iter().enumerate() {
            x[j * n + c] = ldexp(s.x[j * r + i], s.power[j] + kb[j] - ka);
            std_err[j * n + c] = ldexp(s.rmse[j] * size[i], kb[j] - ka + tall[i]);
        }
    }
    let covariance = if p == 1 {
        let mut v = filled(0.0, n, n, "too many unknowns")?;
        let mut done = 0;
        let ke = exponent(s.rmse[0]);
        let e = ldexp(s.rmse[0], -ke);
        for (i, &c) in s.cols.iter().enumerate() {
            for (j, &d) in s.cols.iter().enumerate().take(i + 1) {
                cancel.after(&mut done, wide)?;
                let t = dot(row(i), row(j));
                let t = ldexp(e * e * t, 2 * (kb[0] - ka + ke) + tall[i] + tall[j]);
                v[c * n + d] = t;
                v[d * n + c] = t;
            }
        }
        Some(v)
    } else {
        None
    };
    let square = |e: f64, k: i32| {
        let i = exponent(e);
        let e = ldexp(e, -i);
        ldexp(e * e, 2 * (k + i) + kw)
    };
    let mse = s.rmse.iter().zip(&kb).map(|(&e, &k)| square(e, k)).collect();
    let mut used = vec![false; n];
    s.cols.iter().for_each(|&c| used[c] = true);
    Ok(LsCov { x, std_err, mse, covariance, rank: r, used })
}
