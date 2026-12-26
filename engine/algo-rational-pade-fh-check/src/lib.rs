//! Independent checks, in exact rational arithmetic, of Pade approximants and Floater-Hormann values. Nothing is shared with
//! the pack's own code: approximants are found by elimination over Q and a gcd, interpolants are evaluated from the definition
//! (blended polynomials), not from the barycentric formula.
use sagebrush_bigint::{BigInt, BigRational};
pub type Q = BigRational;

pub fn int(n: i64) -> Q {
    Q::new(BigInt::from(n), BigInt::from(1))
}
/// The exact value of a finite double.
pub fn q(x: f64) -> Q {
    assert!(x.is_finite());
    let b = x.to_bits();
    let e = (b >> 52 & 0x7ff) as i64;
    let m = b & ((1 << 52) - 1);
    let (m, e) = if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) };
    let m = BigInt::from(if x < 0.0 { -(m as i64) } else { m as i64 });
    let two = |k: i64| BigInt::from(1) << (k as usize);
    if e >= 0 { Q::new(m * two(e), BigInt::from(1)) } else { Q::new(m, two(-e)) }
}
pub fn abs(x: &Q) -> Q {
    if *x < int(0) { -x.clone() } else { x.clone() }
}
fn trim(mut p: Vec<Q>) -> Vec<Q> {
    while p.last().is_some_and(|x| *x == int(0)) {
        p.pop();
    }
    p
}
fn divide(a: &[Q], b: &[Q]) -> (Vec<Q>, Vec<Q>) {
    let mut a = trim(a.to_vec());
    let mut s = vec![int(0); (a.len() + 1).saturating_sub(b.len())];
    while a.len() >= b.len() {
        let k = a.len() - b.len();
        let f = &a[a.len() - 1] / &b[b.len() - 1];
        for (i, x) in b.iter().enumerate() {
            a[k + i] = &a[k + i] - &(&f * x);
        }
        s[k] = f;
        a = trim(a);
    }
    (s, a)
}
/// f q - p, the first `len` coefficients.
fn residual(c: &[Q], a: &[Q], b: &[Q], len: usize) -> Vec<Q> {
    (0..len)
        .map(|j| {
            let mut s = a.get(j).map_or(int(0), |x| -x.clone());
            for (i, x) in b.iter().enumerate().take(j + 1) {
                s = &s + &(x * &c[j - i]);
            }
            s
        })
        .collect()
}
/// The approximant of type (m, n) as coprime (p, q), q(0) = 1; p empty for 0.
pub fn pade_exact(c: &[Q], m: usize, n: usize) -> (Vec<Q>, Vec<Q>) {
    // a null vector of the n x (n+1) Toeplitz matrix, by reduction to echelon form
    let mut rows: Vec<Vec<Q>> = (0..n).map(|i| (0..=n).map(|j| if m + 1 + i >= j { c[m + 1 + i - j].clone() } else { int(0) }).collect()).collect();
    let mut pivots = Vec::new();
    for col in 0..=n {
        let r = pivots.len();
        let Some(k) = (r..n).find(|k| rows[*k][col] != int(0)) else { continue };
        rows.swap(r, k);
        let top: Vec<Q> = rows[r].iter().map(|x| x / &rows[r][col]).collect();
        for (k, row) in rows.iter_mut().enumerate() {
            if k != r {
                let f = row[col].clone();
                for (x, y) in row.iter_mut().zip(&top) {
                    *x = &*x - &(&f * y);
                }
            }
        }
        rows[r] = top;
        pivots.push(col);
    }
    let free = (0..=n).find(|j| !pivots.contains(j)).unwrap();
    let mut b = vec![int(0); n + 1];
    b[free] = int(1);
    for (r, col) in pivots.iter().enumerate() {
        b[*col] = -rows[r][free].clone();
    }
    let b = trim(b);
    let a = trim(residual(c, &[], &b, m + 1));
    if a.is_empty() {
        return (a, vec![int(1)]);
    }
    let (mut g, mut h) = (a.clone(), b.clone());
    while !h.is_empty() {
        let r = divide(&g, &h).1;
        g = h;
        h = r;
    }
    let (a, b) = (divide(&a, &g).0, divide(&b, &g).0);
    let s = b[0].clone();
    (a.iter().map(|x| x / &s).collect(), b.iter().map(|x| x / &s).collect())
}
fn largest<'a>(v: impl IntoIterator<Item = &'a Q>) -> Q {
    v.into_iter().map(abs).fold(int(0), |s, x| if x > s { x } else { s })
}
/// Is a/b (ascending, b[0] = 1, last entries not 0) of type (m, n), with f b - a = 0 through z^(m+n-defect), each coefficient to
/// tol max|c| max|b| (n+1)?
pub fn check_order(c: &[f64], m: usize, n: usize, a: &[f64], b: &[f64], tol: f64) -> Result<(), String> {
    let c: Vec<Q> = c[..m + n + 1].iter().map(|x| q(*x)).collect();
    let (qa, qb): (Vec<Q>, Vec<Q>) = (a.iter().map(|x| q(*x)).collect(), b.iter().map(|x| q(*x)).collect());
    if b.first() != Some(&1.0) {
        return Err("q(0) is not 1".into());
    }
    let zero = a == [0.0];
    if a.is_empty() || a.len() > m + 1 || b.len() > n + 1 || b[b.len() - 1] == 0.0 || (a[a.len() - 1] == 0.0 && !zero) {
        return Err("degrees".into());
    }
    let defect = if zero { n } else { (m + 1 - a.len()).min(n + 1 - b.len()) };
    let limit = &(&q(tol) * &largest(&c)) * &(&largest(&qb) * &int(n as i64 + 1));
    for (j, e) in residual(&c, &qa, &qb, m + n + 1 - defect).iter().enumerate() {
        if abs(e) > limit {
            return Err(format!("coefficient {j} of f q - p"));
        }
    }
    Ok(())
}
/// Is a/b the exact approximant for these data: the same degrees, coefficients within tol of the largest?
pub fn check_exact(c: &[f64], m: usize, n: usize, a: &[f64], b: &[f64], tol: f64) -> Result<(), String> {
    let c: Vec<Q> = c[..m + n + 1].iter().map(|x| q(*x)).collect();
    let (p, r) = pade_exact(&c, m, n);
    let p = if p.is_empty() { vec![int(0)] } else { p };
    if (a.len(), b.len()) != (p.len(), r.len()) {
        return Err(format!("type ({}, {}), it should be ({}, {})", a.len() - 1, b.len() - 1, p.len() - 1, r.len() - 1));
    }
    for (x, y) in [(a, &p), (b, &r)] {
        let limit = &q(tol) * &largest(y);
        if x.iter().zip(y).any(|(x, y)| abs(&(&q(*x) - y)) > limit) {
            return Err("coefficients".into());
        }
    }
    Ok(())
}

/// p (v + s t), cut after t^k
fn linear(p: &[Q], v: &Q, s: &Q, k: usize) -> Vec<Q> {
    let mut r = vec![int(0); (p.len() + 1).min(k + 1)];
    for (i, x) in p.iter().enumerate() {
        r[i] = &r[i] + &(x * v);
        if i < k {
            r[i + 1] = &r[i + 1] + &(x * s);
        }
    }
    r
}
/// r^(k)(z) of the Floater-Hormann interpolant, by the paper's (7)-(9): sum mu_i p_i / sum mu_i as polynomials in x - z.
/// x increasing.
pub fn fh_exact(x: &[f64], f: &[f64], d: usize, z: f64, k: usize) -> Q {
    let n = x.len();
    let z = q(z);
    let x: Vec<Q> = x.iter().map(|x| &q(*x) - &z).collect();
    let (mut num, mut den) = (vec![int(0); k + 1], vec![int(0); k + 1]);
    for i in 0..n - d {
        let mut mu = vec![int(1)];
        for x in &x[..i] {
            mu = linear(&mu, &-x.clone(), &int(1), k);
        }
        for x in &x[i + d + 1..] {
            mu = linear(&mu, x, &int(-1), k);
        }
        // p_i in Lagrange form
        let mut p = vec![int(0); k + 1];
        for a in i..=i + d {
            let mut l = vec![q(f[a])];
            for b in (i..=i + d).filter(|b| *b != a) {
                let h = &x[a] - &x[b];
                l = linear(&l, &(&-x[b].clone() / &h), &(&int(1) / &h), k);
            }
            for (p, l) in p.iter_mut().zip(&l) {
                *p = &*p + l;
            }
        }
        for (a, m) in mu.iter().enumerate() {
            den[a] = &den[a] + m;
            for b in 0..=k - a {
                num[a + b] = &num[a + b] + &(m * &p[b]);
            }
        }
    }
    let mut s: Vec<Q> = Vec::new();
    for j in 0..=k {
        let mut v = num[j].clone();
        for l in 1..=j {
            v = &v - &(&den[l] * &s[j - l]);
        }
        s.push(&v / &den[0]);
    }
    (1..=k).fold(s[k].clone(), |v, j| &v * &int(j as i64))
}
/// |value - r^(k)(z)| <= bound?
pub fn check_fh(x: &[f64], f: &[f64], d: usize, z: f64, k: usize, value: f64, bound: f64) -> Result<(), String> {
    if !value.is_finite() || bound.is_nan() {
        return Err("not finite".into());
    }
    if bound.is_finite() && abs(&(&fh_exact(x, f, d, z, k) - &q(value))) > q(bound) {
        return Err("value".into());
    }
    Ok(())
}
/// Are w 2^e the paper's weights (18), each to relative error rel?
pub fn check_weights(x: &[f64], d: usize, w: &[f64], e: i64, rel: f64) -> Result<(), String> {
    let n = x.len();
    let x: Vec<Q> = x.iter().map(|x| q(*x)).collect();
    let two = Q::new(BigInt::from(1) << (e.unsigned_abs() as usize), BigInt::from(1));
    for k in 0..n {
        let mut s = int(0);
        for i in k.saturating_sub(d)..=k.min(n - 1 - d) {
            let mut t = if i % 2 == 0 { int(1) } else { int(-1) };
            for j in (i..=i + d).filter(|j| *j != k) {
                t = &t / &(&x[k] - &x[j]);
            }
            s = &s + &t;
        }
        let v = if e >= 0 { &q(w[k]) * &two } else { &q(w[k]) / &two };
        if abs(&(&v - &s)) > &q(rel) * &abs(&s) {
            return Err(format!("weight {k}"));
        }
    }
    Ok(())
}
