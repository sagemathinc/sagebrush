//! Input checks and scaling. All scaling is by powers of two, so it changes no digit (the square roots of the weights do
//! round: they enter the factor `r`, `c` and lengths only, and everything that is judged uses `a`, `b` and `wt`):
//! x_j = z_j 2^(dj + bs), and in the scaled problem the columns of W^(1/2) A and the rows of E and G have 2-norm
//! between 1/2 and 2 (zero columns and rows apart).

use crate::la::{ilogb, ldexp, norm, Qr, M};
use crate::{addressable, poll, Cancel, Error, Problem};

pub struct Scaled {
    pub p: usize,
    /// S A D and S b, n x p, S the powers of two in the square roots of the weights: the data, digit for digit
    pub a: M,
    pub b: Vec<f64>,
    /// S^-2 W, in [1, 4), exact; empty when all are 1. And its square roots, rounded.
    pub wt: Vec<f64>,
    pub mant: Vec<f64>,
    /// wt^(1/2) a, or its triangular factor when n > p; and the right-hand side that goes with it.
    pub r: M,
    pub c: Vec<f64>,
    /// Transposed: column i is row i of E (of G).
    pub et: M,
    pub f: Vec<f64>,
    pub gt: M,
    pub h: Vec<f64>,
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    /// Exponents: of the variables, the right-hand side, the rows of E and G.
    pub dj: Vec<i32>,
    /// The norms of the scaled columns (for a column of zeros see `zero_columns`).
    pub cn: Vec<f64>,
    pub bs: i32,
    pub er: Vec<i32>,
    pub gr: Vec<i32>,
    /// ||W^(1/2) b||, scaled
    pub bnorm: f64,
}

/// x 2^k where nothing may be lost: an entry or a side that became 0, or was rounded among the subnormal numbers, would
/// be another problem than the one given (a coefficient that is gone can turn a feasible problem into a contradiction).
fn kept(x: f64, k: i32) -> Result<f64, Error> {
    let y = ldexp(x, k);
    if y.abs() < f64::MIN_POSITIVE && ldexp(y, -k) != x {
        Err(Error::Range)
    } else {
        Ok(y)
    }
}

fn finite(name: &'static str, v: &[f64], cancel: Cancel) -> Result<(), Error> {
    const PART: usize = 8_000_000;
    for (k, part) in v.chunks(PART).enumerate() {
        if k > 0 {
            poll(cancel)?;
        }
        if let Some(i) = part.iter().position(|x| !x.is_finite()) {
            return Err(Error::NotFinite(name, k * PART + i));
        }
    }
    Ok(())
}

/// Finite, or the one infinity `ok`.
fn finite_or(name: &'static str, v: &[f64], ok: f64) -> Result<(), Error> {
    v.iter().position(|&x| !(x.is_finite() || x == ok)).map_or(Ok(()), |i| Err(Error::NotFinite(name, i)))
}

/// Rows of a constraint block times 2^dj, each then times the power of two that brings its norm to [1/2, 2].
/// The row's own exponents are combined before anything is multiplied, so no product leaves the range.
/// A row with the side -infinity is no constraint: it becomes a row of zeros, whatever its entries are.
fn scale_rows(m: &[f64], p: usize, sides: &[f64], dj: &[i32], cancel: Cancel) -> Result<(M, Vec<i32>), Error> {
    let rows = sides.len();
    let mut t = M::zeros(p, rows);
    let mut ex = vec![0i32; rows];
    for i in 0..rows {
        if i % 256 == 0 {
            poll(cancel)?;
        }
        if sides[i] == f64::NEG_INFINITY {
            continue;
        }
        let row = &m[i * p..(i + 1) * p];
        let Some(top) = row.iter().zip(dj).filter(|(x, _)| **x != 0.0).map(|(x, d)| ilogb(*x) + d).max() else { continue };
        let col = t.col_mut(i);
        for ((o, x), d) in col.iter_mut().zip(row).zip(dj) {
            *o = kept(*x, d - top)?;
        }
        let k = ilogb(norm(col));
        col.iter_mut().for_each(|x| *x = ldexp(*x, -k));
        ex[i] = -top - k;
    }
    Ok((t, ex))
}

/// Columns of zeros have no norm to go by: c_j is their largest |entry| in E and G, each over the norm of the rest of
/// its row (in the variables c_k x_k of the other columns); from rows with no other entries, the largest |entry|. Rows
/// with the side -infinity don't count.
fn zero_columns(q: &Problem, top: &[Option<i32>], dj: &mut [i32], cn: &mut [f64], cancel: Cancel) -> Result<(), Error> {
    let p = q.p;
    // c_j = mant 2^exp, the larger exponent first
    let mut best: Vec<[(i32, f64); 2]> = vec![[(i32::MIN, 0.0); 2]; p];
    for (m, sides) in [(q.e, q.f), (q.g, q.h)] {
        let mut rest = m.to_vec();
        for (k, x) in rest.iter_mut().enumerate() {
            if top[k % p].is_none() {
                *x = 0.0;
            }
        }
        let (t, ex) = scale_rows(&rest, p, sides, dj, cancel)?;
        for i in (0..sides.len()).filter(|&i| sides[i] > f64::NEG_INFINITY) {
            if i % 256 == 0 {
                poll(cancel)?;
            }
            let len = norm(&t.col(i).iter().zip(cn.iter()).map(|(x, c)| x / c).collect::<Vec<_>>());
            for j in (0..p).filter(|&j| top[j].is_none() && m[i * p + j] != 0.0) {
                let x = m[i * p + j].abs();
                let k = ilogb(x);
                let x = ldexp(x, -k) / if len > 0.0 { len } else { 1.0 };
                let e = ilogb(x);
                let v = (k + e + if len > 0.0 { ex[i] } else { 0 }, ldexp(x, -e));
                let slot = &mut best[j][usize::from(len == 0.0)];
                if v.0 > slot.0 || (v.0 == slot.0 && v.1 > slot.1) {
                    *slot = v;
                }
            }
        }
    }
    for j in 0..p {
        if let Some(&(e, m)) = best[j].iter().find(|v| v.1 > 0.0) {
            (dj[j], cn[j]) = (-e, m);
        }
    }
    Ok(())
}

/// v times the square roots of the weights (`mant` empty: all 1).
pub fn by(mut v: Vec<f64>, mant: &[f64]) -> Vec<f64> {
    v.iter_mut().zip(mant).for_each(|(v, m)| *v *= m);
    v
}
/// The same for every column of a.
pub fn times(mut a: M, mant: &[f64]) -> M {
    if !mant.is_empty() {
        a.d.chunks_exact_mut(mant.len()).for_each(|c| c.iter_mut().zip(mant).for_each(|(v, m)| *v *= m));
    }
    a
}
/// The norm of v with the weights.
pub fn weighted(v: &[f64], mant: &[f64]) -> f64 {
    if mant.is_empty() {
        norm(v)
    } else {
        norm(&by(v.to_vec(), mant))
    }
}

pub fn prepare(q: &Problem, cancel: Cancel) -> Result<Scaled, Error> {
    let (p, n) = (q.p, q.b.len());
    if p == 0 {
        return Err(Error::Shape("p"));
    }
    if !addressable(p) {
        return Err(Error::TooLarge("p"));
    }
    let (me, mg) = (q.f.len(), q.h.len());
    for (name, len, rows) in [("A", q.a.len(), n), ("E", q.e.len(), me), ("G", q.g.len(), mg)] {
        if rows.checked_mul(p) != Some(len) {
            return Err(Error::Shape(name));
        }
    }
    for (name, len, want) in [("w", q.w.len(), n), ("l", q.l.len(), p), ("u", q.u.len(), p)] {
        if len != 0 && len != want {
            return Err(Error::Shape(name));
        }
    }
    for (name, v) in [("A", q.a), ("b", q.b), ("w", q.w), ("E", q.e), ("f", q.f), ("G", q.g)] {
        finite(name, v, cancel)?;
    }
    finite_or("h", q.h, f64::NEG_INFINITY)?;
    finite_or("l", q.l, f64::NEG_INFINITY)?;
    finite_or("u", q.u, f64::INFINITY)?;
    if let Some(i) = q.w.iter().position(|&w| w <= 0.0) {
        return Err(Error::Weight(i));
    }
    // sqrt(w_i) = mant_i 2^sx_i with mant_i in [1, 2)
    let (mut mant, mut wt, mut sx) = (vec![1.0f64; q.w.len()], vec![1.0f64; q.w.len()], vec![0i32; n]);
    for (i, &w) in q.w.iter().enumerate() {
        let s = w.sqrt();
        sx[i] = ilogb(s);
        mant[i] = ldexp(s, -sx[i]);
        wt[i] = ldexp(w, -2 * sx[i]);
    }
    // Columns: the largest exponent first, then the norm.
    let mut top: Vec<Option<i32>> = vec![None; p];
    let pause = 2_000_000 / p + 1;
    for i in 0..n {
        if i % pause == 0 {
            poll(cancel)?;
        }
        for (t, x) in top.iter_mut().zip(&q.a[i * p..(i + 1) * p]) {
            if *x != 0.0 {
                let e = ilogb(*x) + sx[i];
                *t = Some(t.map_or(e, |t| t.max(e)));
            }
        }
    }
    poll(cancel)?;
    let mut a = M::zeros(n, p);
    for i in 0..n {
        if i % pause == 0 {
            poll(cancel)?;
        }
        for j in 0..p {
            if let Some(t) = top[j] {
                a.d[j * n + i] = kept(q.a[i * p + j], sx[i] - t)?;
            }
        }
    }
    let (mut dj, mut cn) = (vec![0i32; p], vec![1.0; p]);
    for j in 0..p {
        if j % (4_000_000 / n.max(1) + 1) == 0 {
            poll(cancel)?;
        }
        if let Some(t) = top[j] {
            let len = weighted(a.col(j), &mant);
            let k = ilogb(len);
            a.col_mut(j).iter_mut().for_each(|x| *x = ldexp(*x, -k));
            dj[j] = -t - k;
            cn[j] = ldexp(len, -k);
        }
    }
    if top.contains(&None) {
        zero_columns(q, &top, &mut dj, &mut cn, cancel)?;
    }
    let btop = (0..n).filter(|&i| q.b[i] != 0.0).map(|i| ilogb(q.b[i]) + sx[i]).max();
    let bs = btop.unwrap_or(0);
    let b: Vec<f64> = (0..n).map(|i| ldexp(q.b[i], sx[i] - bs)).collect();
    let (et, er) = scale_rows(q.e, p, q.f, &dj, cancel)?;
    let (gt, gr) = scale_rows(q.g, p, q.h, &dj, cancel)?;
    let f = q.f.iter().zip(&er).map(|(x, r)| kept(*x, r - bs)).collect::<Result<Vec<f64>, _>>()?;
    // A side too large for a double after scaling: "no constraint" stays no constraint, anything else is refused.
    let h = q.h.iter().zip(&gr).map(|(x, r)| kept(*x, r - bs)).collect::<Result<Vec<f64>, _>>()?;
    let lo = (0..p).map(|j| q.l.get(j).map_or(Ok(f64::NEG_INFINITY), |x| kept(*x, -dj[j] - bs))).collect::<Result<Vec<f64>, _>>()?;
    let hi = (0..p).map(|j| q.u.get(j).map_or(Ok(f64::INFINITY), |x| kept(*x, -dj[j] - bs))).collect::<Result<Vec<f64>, _>>()?;
    if f.iter().any(|x| !x.is_finite()) || h.iter().chain(&lo).any(|&x| x == f64::INFINITY) || hi.contains(&f64::NEG_INFINITY) {
        return Err(Error::Range);
    }
    let (r, c) = if n > p {
        let qr = Qr::new(times(a.clone(), &mant), cancel)?;
        let mut c = by(b.clone(), &mant);
        qr.tvec(&mut c, cancel)?;
        c.truncate(p);
        (qr.r(), c)
    } else {
        (times(a.clone(), &mant), by(b.clone(), &mant))
    };
    if r.d.iter().chain(&c).any(|x| !x.is_finite()) {
        return Err(Error::Range);
    }
    let bnorm = weighted(&b, &mant);
    Ok(Scaled { p, a, b, wt, mant, r, c, et, f, gt, h, lo, hi, dj, cn, bs, er, gr, bnorm })
}

/// The same problem in the variables z - at, its right-hand sides computed in doubled precision. (Iterative refinement
/// of the whole problem: Gleixner, Steffy, Wolter 2015, section 3.1.) What the method allows for rounding is then
/// measured by the size of the correction, not of the solution. `qr`: the factor of A when n > p, made on first use.
pub fn shift(s: &Scaled, at: &[f64], qr: &mut Option<Qr>, cancel: Cancel) -> Result<Scaled, Error> {
    let r = crate::certify::residual(s, at, cancel)?.0;
    let b: Vec<f64> = by(r.iter().map(|r| -r.0).collect(), &s.mant);
    let mut c = b.clone();
    if b.len() > s.p {
        if qr.is_none() {
            *qr = Some(Qr::new(times(s.a.clone(), &s.mant), cancel)?);
        }
        if let Some(q) = qr {
            q.tvec(&mut c, cancel)?;
        }
        c.truncate(s.p);
    }
    let side = |t: &M, i: usize, h: f64| if h.is_finite() { -crate::certify::slack(t.col(i), at, h) } else { h };
    Ok(Scaled {
        p: s.p,
        // only `ratios` reads A itself, and it is asked about the problem as given
        a: M::zeros(0, s.p),
        bnorm: norm(&b),
        b: Vec::new(),
        wt: Vec::new(),
        mant: Vec::new(),
        r: s.r.clone(),
        c,
        et: s.et.clone(),
        f: s.f.iter().enumerate().map(|(i, &f)| side(&s.et, i, f)).collect(),
        gt: s.gt.clone(),
        h: s.h.iter().enumerate().map(|(i, &h)| side(&s.gt, i, h)).collect(),
        lo: s.lo.iter().zip(at).map(|(l, z)| l - z).collect(),
        hi: s.hi.iter().zip(at).map(|(u, z)| u - z).collect(),
        dj: s.dj.clone(),
        cn: s.cn.clone(),
        bs: s.bs,
        er: s.er.clone(),
        gr: s.gr.clone(),
    })
}
