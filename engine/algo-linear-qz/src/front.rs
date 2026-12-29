//! The public routines: scaling, checks of the input, the order of the steps, and the residuals of the result.

use crate::c64::C64;
use crate::hess;
use crate::pencil::Pencil;
use crate::qz::iterate;
use crate::regular::regularity;
use crate::scalar::{norm, Scalar};
use crate::types::{check_square, exponent, ldexp, Backward, Cancel, EigOpts, Normalize, QzError, Regularity, LIFT, ULP};
use crate::vecs::schur_vectors;

/// A = Q S Z^H, B = Q T Z^H. All matrices are n x n, column-major. SPEC.md says what S and T look like.
#[derive(Clone, Debug, PartialEq)]
pub struct Schur<F> {
    pub n: usize,
    pub s: Vec<F>,
    pub t: Vec<F>,
    pub q: Vec<F>,
    pub z: Vec<F>,
    /// the eigenvalues are alpha[j] / beta[j], in the order of the diagonal; beta >= 0
    pub alpha: Vec<C64>,
    pub beta: Vec<f64>,
    pub regularity: Regularity,
    /// computed from the matrices above
    pub backward: Backward,
}

/// Eigenvalues without a decomposition: nothing here is checked by a residual.
#[derive(Clone, Debug, PartialEq)]
pub struct Eigvals {
    pub alpha: Vec<C64>,
    pub beta: Vec<f64>,
    /// the quotients, by the rule of [`values`]
    pub w: Vec<C64>,
    pub regularity: Regularity,
}

/// Eigenvalues and eigenvectors.
#[derive(Clone, Debug, PartialEq)]
pub struct Eig {
    pub n: usize,
    pub alpha: Vec<C64>,
    pub beta: Vec<f64>,
    /// the quotients, by the rule of [`values`]
    pub w: Vec<C64>,
    /// right eigenvectors, beta A x = alpha B x, as columns; empty when not asked for
    pub vr: Vec<C64>,
    /// left eigenvectors, beta y^H A = alpha y^H B, as columns; empty when not asked for
    pub vl: Vec<C64>,
    /// ||beta A x - alpha B x|| / ((|beta| ||A|| + |alpha| ||B||) ||x||), from the returned vectors
    pub residual_right: Vec<f64>,
    pub residual_left: Vec<f64>,
    /// condition numbers in the chordal metric (SPEC.md); only with both kinds of vectors
    pub condition: Vec<f64>,
    pub regularity: Regularity,
    /// of the Schur form behind the vectors
    pub backward: Backward,
}

/// The result of a reordering.
#[derive(Clone, Debug, PartialEq)]
pub struct Reordered<F> {
    pub schur: Schur<F>,
    /// how many rows were selected; `reorder`: how many have the largest cluster number
    pub selected: usize,
    /// the 0-based position of the first exchange that was refused: the form is a valid one, but sorted only in
    /// part
    pub failed: Option<usize>,
    /// no exchange was refused, and (ordqz) the first `selected` eigenvalues, as they are now, are those in the
    /// region
    pub complete: bool,
}

/// The largest accepted residual of a finished result.
fn bound(n: usize) -> f64 {
    100.0 * n.max(10) as f64 * ULP
}

/// The scaled problem and its Hessenberg-triangular or Schur form.
struct Work<F> {
    p: Pencil<F>,
    /// A 2^-ea and B 2^-eb, largest entries in [2^LIFT, 2^(LIFT+1))
    a: Vec<F>,
    b: Vec<F>,
    ea: i32,
    eb: i32,
    regularity: Regularity,
}

fn scaled<F: Scalar>(a: &[F]) -> Result<(Vec<F>, i32), QzError> {
    if a.iter().any(|x| !x.finite()) {
        return Err(QzError::NonFinite);
    }
    let m = a.iter().fold(0.0f64, |m, x| m.max(x.largest()));
    let e = if m > 0.0 { exponent(m) - LIFT } else { 0 };
    Ok((a.iter().map(|x| x.shift(-e)).collect(), e))
}

fn identity<F: Scalar>(n: usize) -> Vec<F> {
    let mut q = vec![F::ZERO; n * n];
    q.iter_mut().step_by(n + 1).for_each(|x| *x = F::ONE);
    q
}

fn run<F: Scalar>(a: &[F], b: &[F], n: usize, vectors: bool, cancel: Cancel) -> Result<Work<F>, QzError> {
    check_square(n, a.len())?;
    check_square(n, b.len())?;
    let (a, ea) = scaled(a)?;
    let (b, eb) = scaled(b)?;
    if cancel() {
        return Err(QzError::Cancelled);
    }
    let (q, z) = if vectors { (identity(n), identity(n)) } else { (Vec::new(), Vec::new()) };
    let mut p = Pencil { n, h: a.clone(), t: b.clone(), q, z };
    let (lo, hi) = hess::isolate(&mut p);
    hess::hessenberg_triangular(&mut p, lo, hi, cancel)?;
    let regularity = regularity(&p, cancel)?;
    iterate(&mut p, lo, hi, vectors, cancel)?;
    p.standard_signs(0, n, vectors);
    Ok(Work { p, a, b, ea, eb, regularity })
}

/// The residuals of A = Q S Z^H, B = Q T Z^H from scratch.
fn residuals<F: Scalar>(n: usize, a: &[F], b: &[F], s: &[F], t: &[F], q: &[F], z: &[F], cancel: Cancel) -> Result<Backward, QzError> {
    let rel = |m: &[F], x: &[F]| -> Result<f64, QzError> {
        let qx = F::product(n, false, q, false, x, cancel)?;
        let mut y = F::product(n, false, &qx, true, z, cancel)?;
        y.iter_mut().zip(m).for_each(|(u, v)| *u = *v - *u);
        let (d, r) = (norm(m), norm(&y));
        Ok(if d > 0.0 { r / d } else { r })
    };
    let unit = |m: &[F]| -> Result<f64, QzError> {
        let mut y = F::product(n, true, m, false, m, cancel)?;
        y.iter_mut().step_by(n + 1).for_each(|x| *x = *x - F::ONE);
        Ok(norm(&y))
    };
    Ok(Backward { a: rel(a, s)?, b: rel(b, t)?, q: unit(q)?, z: unit(z)? })
}

/// (alpha, beta) scaled back. Neither the sign of a nonzero imaginary part (`real`: it marks a pair of a real pencil)
/// nor a beta > 0 is lost by underflow: beta = 0 means that the computed eigenvalue is infinite.
fn pairs_back(al: &[C64], be: &[f64], ea: i32, eb: i32, real: bool) -> (Vec<C64>, Vec<f64>) {
    let mark = |z: C64, o: C64| if real && o.im != 0.0 && z.im == 0.0 { C64::new(z.re, f64::from_bits(1).copysign(o.im)) } else { z };
    let some = |x: f64, o: f64| if o > 0.0 { x.max(f64::from_bits(1)) } else { x };
    (al.iter().map(|z| mark(z.shift(ea), *z)).collect(), be.iter().map(|x| some(ldexp(*x, eb), *x)).collect())
}

/// How often [`settle`] may round and repair. (Two or three times is usual.)
const ROUNDS: usize = 10;

/// S and T as they are returned, scaled back: `w.p` becomes a form whose entries are representable there and that
/// still is in standard form. Entries that become subnormal are rounded; where this makes a 0 on T's diagonal or
/// spoils a 2 x 2 block, that block is finished again.
fn settle<F: Scalar>(w: &mut Work<F>, cancel: Cancel) -> Result<(Vec<F>, Vec<F>), QzError> {
    let shift = |m: &[F], e: i32| -> Vec<F> { m.iter().map(|x| x.shift(e)).collect() };
    for _ in 0..ROUNDS {
        let (s, t) = (shift(&w.p.h, w.ea), shift(&w.p.t, w.eb));
        if !s.iter().chain(&t).all(|x| x.finite()) {
            return Err(QzError::Overflow);
        }
        let (h, u) = (shift(&s, -w.ea), shift(&t, -w.eb));
        if h == w.p.h && u == w.p.t {
            return Ok((s, t));
        }
        (w.p.h, w.p.t) = (h, u);
        let (n, mut i) = (w.p.n, 0);
        while i < n {
            let two = w.p.pair(i);
            if two && !w.p.standard_block(i) {
                iterate(&mut w.p, i, i + 2, true, cancel)?;
            }
            i += 1 + usize::from(two);
        }
        w.p.standard_signs(0, n, true);
    }
    Err(QzError::Inaccurate)
}

/// S and T scaled back, and everything checked again on what is returned.
fn finish<F: Scalar>(w: Work<F>, cancel: Cancel) -> Result<Schur<F>, QzError> {
    finish_with(w, 0.0, cancel)
}

/// `slack`: how far from orthogonal the Q and Z were that the caller gave.
fn finish_with<F: Scalar>(mut w: Work<F>, slack: f64, cancel: Cancel) -> Result<Schur<F>, QzError> {
    let n = w.p.n;
    let (s, t) = settle(&mut w, cancel)?;
    let (al, be) = w.p.pairs();
    let (alpha, beta) = pairs_back(&al, &be, w.ea, w.eb, F::REAL);
    if !(alpha.iter().all(|x| x.is_finite()) && beta.iter().all(|x| x.is_finite())) {
        return Err(QzError::Overflow);
    }
    // (w.p holds exactly S and T as returned, but for the powers of 2)
    let backward = residuals(n, &w.a, &w.b, &w.p.h, &w.p.t, &w.p.q, &w.p.z, cancel)?;
    if !(backward.max() <= bound(n) + 4.0 * slack) {
        return Err(QzError::Inaccurate);
    }
    Ok(Schur { n, s, t, q: w.p.q, z: w.p.z, alpha, beta, regularity: w.regularity, backward })
}

/// The real generalized Schur form of a real pencil (scipy.linalg.qz, output='real'; MATLAB qz(A, B, "real")
/// with Q transposed).
pub fn qz(a: &[f64], b: &[f64], n: usize, cancel: Cancel) -> Result<Schur<f64>, QzError> {
    finish(run(a, b, n, true, cancel)?, cancel)
}

/// The complex generalized Schur form (output='complex'; MATLAB's default).
pub fn zqz(a: &[C64], b: &[C64], n: usize, cancel: Cancel) -> Result<Schur<C64>, QzError> {
    finish(run(a, b, n, true, cancel)?, cancel)
}

/// alpha / beta by SciPy's rule: infinity (+0i) for beta = 0, alpha != 0; NaN for (0, 0), with a NaN imaginary
/// part only when some alpha isn't real. MATLAB's quotients are the same but for the sign of zeros and the
/// imaginary parts beside NaN.
pub fn values(alpha: &[C64], beta: &[f64]) -> Vec<C64> {
    quotients(alpha, beta, 0)
}

fn quotients(al: &[C64], be: &[f64], e: i32) -> Vec<C64> {
    let real = al.iter().all(|z| z.im == 0.0);
    al.iter()
        .zip(be)
        .map(|(&a, &b)| {
            if b == 0.0 {
                if a == C64::ZERO {
                    C64::new(f64::NAN, if real { 0.0 } else { f64::NAN })
                } else {
                    C64::new(f64::INFINITY, 0.0)
                }
            } else {
                // both near 1 first, then one exact scaling: a quotient in range is found when beta is subnormal
                let eb = if b.is_finite() { exponent(b) } else { 0 };
                let m = a.re.abs().max(a.im.abs());
                let ea = if m > 0.0 && m.is_finite() { exponent(m) } else { 0 };
                a.shift(-ea).unscale(ldexp(b, -eb)).shift(ea - eb + e)
            }
        })
        .collect()
}

/// (alpha, beta, w) of the scaled pairs. A pair is multiplied as a whole by a power of 2 when alpha or beta would
/// overflow, or would be subnormal and lose digits, as far as the other one leaves room for it.
fn report(al: &[C64], be: &[f64], ea: i32, eb: i32, real: bool) -> Result<(Vec<C64>, Vec<f64>, Vec<C64>), QzError> {
    // no NaN may leave as a result (the quotient of a pair (0, 0) is made by `quotients`)
    if !(al.iter().all(|x| x.is_finite()) && be.iter().all(|x| x.is_finite())) {
        return Err(QzError::Inaccurate);
    }
    let w = quotients(al, be, ea - eb);
    let (mut alpha, mut beta) = pairs_back(al, be, ea, eb, real);
    for j in 0..alpha.len() {
        // the exponents alpha and beta should have
        let m = al[j].re.abs().max(al[j].im.abs());
        let e: Vec<i32> = [(m, ea), (be[j], eb)].iter().filter(|x| x.0 > 0.0).map(|x| exponent(x.0) + x.1).collect();
        let (Some(&low), Some(&high)) = (e.iter().min(), e.iter().max()) else { continue };
        let k = if high > 1023 {
            // (no lower than necessary when that would cost the small one digits)
            if low + 1020 - high < -1022 { 1023 - high } else { 1020 - high }
        } else if low < -1022 {
            (-960 - low).min(1020 - high).max(0)
        } else {
            continue;
        };
        let (x, y) = pairs_back(&al[j..j + 1], &be[j..j + 1], ea + k, eb + k, real);
        (alpha[j], beta[j]) = (x[0], y[0]);
    }
    Ok((alpha, beta, w))
}

fn eigvals_of<F: Scalar>(a: &[F], b: &[F], n: usize, cancel: Cancel) -> Result<Eigvals, QzError> {
    let w = run(a, b, n, false, cancel)?;
    let (al, be) = w.p.pairs();
    let (alpha, beta, v) = report(&al, &be, w.ea, w.eb, F::REAL)?;
    Ok(Eigvals { alpha, beta, w: v, regularity: w.regularity })
}

/// The eigenvalues of a real pencil (scipy.linalg.eigvals(a, b)).
pub fn eigvals(a: &[f64], b: &[f64], n: usize, cancel: Cancel) -> Result<Eigvals, QzError> {
    eigvals_of(a, b, n, cancel)
}

/// The eigenvalues of a complex pencil.
pub fn zeigvals(a: &[C64], b: &[C64], n: usize, cancel: Cancel) -> Result<Eigvals, QzError> {
    eigvals_of(a, b, n, cancel)
}

/// Unit 2-norm, and the first of the largest entries real and positive.
fn normalize(v: &mut [C64]) {
    let d = norm(v);
    if !(d > 0.0 && d.is_finite()) {
        return;
    }
    v.iter_mut().for_each(|x| *x = x.unscale(d));
    let m = v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    // (entries within 2^-20 count as equal, so that rounding doesn't choose)
    if let Some(i) = v.iter().position(|x| x.abs() >= m * (1.0 - 1e-6)) {
        let x = v[i];
        if x.im == 0.0 {
            if x.re < 0.0 {
                v.iter_mut().for_each(|y| *y = -*y);
            }
        } else {
            let u = x.unit().conj();
            v.iter_mut().for_each(|y| *y = *y * u);
            v[i] = C64::new(v[i].re, 0.0);
        }
    }
}

fn eig_of<F: Scalar>(a: &[F], b: &[F], n: usize, opts: EigOpts, cancel: Cancel) -> Result<Eig, QzError> {
    vectors_of(run(a, b, n, true, cancel)?, opts, cancel)
}

fn vectors_of<F: Scalar>(w: Work<F>, opts: EigOpts, cancel: Cancel) -> Result<Eig, QzError> {
    let n = w.p.n;
    let backward = residuals(n, &w.a, &w.b, &w.p.h, &w.p.t, &w.p.q, &w.p.z, cancel)?;
    if !(backward.max() <= bound(n)) {
        return Err(QzError::Inaccurate);
    }
    vectors_from(&w, opts, backward, cancel)
}

/// The vectors from a finished form with the residuals `backward`.
fn vectors_from<F: Scalar>(w: &Work<F>, opts: EigOpts, backward: Backward, cancel: Cancel) -> Result<Eig, QzError> {
    let n = w.p.n;
    let (al, be) = w.p.pairs();
    let (alpha, beta, v) = report(&al, &be, w.ea, w.eb, F::REAL)?;
    let mut out = Eig {
        n,
        alpha,
        beta,
        w: v,
        vr: Vec::new(),
        vl: Vec::new(),
        residual_right: Vec::new(),
        residual_left: Vec::new(),
        condition: Vec::new(),
        regularity: w.regularity,
        backward,
    };
    let (na, nb) = (norm(&w.a), norm(&w.b));
    // residuals from the vectors as they are returned
    let residual = |x: &[C64], ax: &[C64], bx: &[C64], conj: bool| -> Result<Vec<f64>, QzError> {
        let mut r = Vec::with_capacity(n);
        for j in 0..n {
            let size = al[j].abs().max(be[j]);
            if size == 0.0 {
                r.push(0.0);
                continue;
            }
            let (f, g) = (al[j].unscale(size), be[j] / size);
            let f = if conj { f.conj() } else { f };
            let c = j * n..(j + 1) * n;
            let d: Vec<C64> = ax[c.clone()].iter().zip(&bx[c.clone()]).map(|(u, v)| u.scale(g) - f * *v).collect();
            let v = norm(&d);
            // (exactly 0 also where A = 0 or B = 0 makes the divisor 0)
            let v = if v == 0.0 { 0.0 } else { v / ((g * na + f.abs() * nb) * norm(&x[c])) };
            if !(v <= bound(n)) {
                return Err(QzError::Inaccurate);
            }
            r.push(v);
        }
        Ok(r)
    };
    let mut products = None;
    for left in [false, true] {
        if !(if left { opts.left } else { opts.right }) {
            continue;
        }
        let y = schur_vectors(&w.p, &al, &be, left, cancel)?;
        let mut x = F::times_c(n, if left { &w.p.q } else { &w.p.z }, &y, cancel)?;
        drop(y);
        if n > 0 {
            x.chunks_exact_mut(n).for_each(normalize);
        }
        if opts.normalize == Normalize::Max && n > 0 {
            for v in x.chunks_exact_mut(n) {
                let m = v.iter().fold(0.0f64, |m, z| m.max(z.abs1()));
                if m > 0.0 {
                    v.iter_mut().for_each(|z| *z = z.unscale(m));
                }
            }
        }
        if cancel() {
            return Err(QzError::Cancelled);
        }
        if left {
            // A^H y, B^H y
            let h = |m: &[F]| {
                let mut t = vec![F::ZERO; n * n];
                for j in 0..n {
                    for i in 0..n {
                        t[j + i * n] = m[i + j * n].conj();
                    }
                }
                t
            };
            let (ay, by) = (F::times_c(n, &h(&w.a), &x, cancel)?, F::times_c(n, &h(&w.b), &x, cancel)?);
            out.residual_left = residual(&x, &ay, &by, true)?;
            out.vl = x;
        } else {
            let (ax, bx) = (F::times_c(n, &w.a, &x, cancel)?, F::times_c(n, &w.b, &x, cancel)?);
            out.residual_right = residual(&x, &ax, &bx, false)?;
            out.vr = x;
            products = Some((ax, bx));
        }
    }
    if let (true, Some((ax, bx))) = (opts.left, products) {
        for j in 0..n {
            let c = j * n..(j + 1) * n;
            let y = &out.vl[c.clone()];
            let dot = |v: &[C64]| y.iter().zip(v).fold(C64::ZERO, |s, (a, b)| s + a.conj() * *b).abs();
            let f = |d: f64, m: f64| if m > 0.0 { d / m } else { 0.0 };
            let d = f(dot(&ax[c.clone()]), na).hypot(f(dot(&bx[c.clone()]), nb));
            out.condition.push(norm(y) * norm(&out.vr[c]) / d);
        }
    }
    Ok(out)
}

/// Eigenvalues and eigenvectors of a real pencil (scipy.linalg.eig(a, b), MATLAB eig(A, B, "qz")).
pub fn eig(a: &[f64], b: &[f64], n: usize, opts: EigOpts, cancel: Cancel) -> Result<Eig, QzError> {
    eig_of(a, b, n, opts, cancel)
}

/// Eigenvalues and eigenvectors of a complex pencil.
pub fn zeig(a: &[C64], b: &[C64], n: usize, opts: EigOpts, cancel: Cancel) -> Result<Eig, QzError> {
    eig_of(a, b, n, opts, cancel)
}

/// Eigenvectors of a real pencil in the real layout of dggev and of MATLAB's qz(A, B, "real"): a conjugate pair
/// j, j+1 (imaginary part of alpha[j] > 0) gives the columns re x_j, im x_j.
pub fn pack_pairs(v: &[C64], alpha: &[C64], n: usize) -> Result<Vec<f64>, QzError> {
    check_square(n, v.len())?;
    if alpha.len() != n {
        return Err(QzError::BadLength);
    }
    let mut out = vec![0.0; n * n];
    let mut j = 0;
    while j < n {
        let pair = alpha[j].im > 0.0 && j + 1 < n;
        for i in 0..n {
            out[i + j * n] = v[i + j * n].re;
            if pair {
                out[i + (j + 1) * n] = v[i + j * n].im;
            }
        }
        j += 1 + usize::from(pair);
    }
    Ok(out)
}

/// The regions of the named sort orders. SciPy's and MATLAB's differ on the boundary and at infinity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Region {
    /// SciPy 'lhp': beta != 0 and re(lambda) < 0
    Lhp,
    /// SciPy 'rhp': beta != 0 and re(lambda) > 0
    Rhp,
    /// SciPy 'iuc': beta != 0 and |lambda| < 1
    Iuc,
    /// SciPy 'ouc': |lambda| > 1, infinity included
    Ouc,
    /// MATLAB 'lhp': real(e) < 0
    MatlabLhp,
    /// MATLAB 'rhp': real(e) >= 0; infinity counts as +Inf
    MatlabRhp,
    /// MATLAB 'udi': abs(e) < 1
    MatlabUdi,
    /// MATLAB 'udo': abs(e) >= 1, infinity included
    MatlabUdo,
}

impl Region {
    /// Is alpha / beta in the region? beta >= 0; (0, 0) is in none.
    pub fn holds(self, alpha: C64, beta: f64) -> bool {
        if beta == 0.0 {
            return alpha != C64::ZERO && matches!(self, Region::Ouc | Region::MatlabRhp | Region::MatlabUdo);
        }
        // |alpha| against beta, both divided by the same power of 2
        let m = alpha.re.abs().max(alpha.im.abs()).max(beta);
        let e = if m.is_finite() && m > 0.0 { exponent(m) } else { 0 };
        let (r, b) = (alpha.shift(-e).abs(), ldexp(beta, -e));
        match self {
            Region::Lhp | Region::MatlabLhp => alpha.re < 0.0,
            Region::Rhp => alpha.re > 0.0,
            Region::MatlabRhp => alpha.re >= 0.0,
            Region::Iuc | Region::MatlabUdi => r < b,
            Region::Ouc => r > b,
            Region::MatlabUdo => r >= b,
        }
    }
}

type Select<'a> = &'a dyn Fn(C64, f64) -> bool;

fn ordqz_of<F: Scalar>(a: &[F], b: &[F], n: usize, select: Select, cancel: Cancel) -> Result<Reordered<F>, QzError> {
    let mut w = run(a, b, n, true, cancel)?;
    let chosen = |s: &[F], al: &[C64], be: &[f64]| -> Vec<bool> {
        let pair = |i: usize| i + 1 < n && s[i + 1 + i * n] != F::ZERO;
        let mut c: Vec<bool> = al.iter().zip(be).map(|(&x, &y)| select(x, y)).collect();
        for i in 0..n {
            if pair(i) {
                // a conjugate pair stays together: one chosen, both chosen (dtgsen)
                let both = c[i] || c[i + 1];
                (c[i], c[i + 1]) = (both, both);
            }
        }
        c
    };
    // the pairs as `qz` returns them
    settle(&mut w, cancel)?;
    let (al, be) = w.p.pairs();
    let (al, be) = pairs_back(&al, &be, w.ea, w.eb, F::REAL);
    let first = chosen(&w.p.h, &al, &be);
    let selected = first.iter().filter(|x| **x).count();
    let mut key: Vec<usize> = first.iter().map(|&x| usize::from(x)).collect();
    let failed = crate::reorder::sort(&mut w.p, &mut key, cancel)?;
    let schur = finish(w, cancel)?;
    let now = chosen(&schur.s, &schur.alpha, &schur.beta);
    let complete = failed.is_none() && now.iter().enumerate().all(|(i, &x)| x == (i < selected));
    Ok(Reordered { schur, selected, failed, complete })
}

/// The real generalized Schur form with the eigenvalues for which `select(alpha, beta)` holds at the top
/// (scipy.linalg.ordqz). `&|a, b| Region::Lhp.holds(a, b)` is the predicate of a named order.
pub fn ordqz(a: &[f64], b: &[f64], n: usize, select: &dyn Fn(C64, f64) -> bool, cancel: Cancel) -> Result<Reordered<f64>, QzError> {
    ordqz_of(a, b, n, select, cancel)
}

/// The same for complex pencils.
pub fn zordqz(a: &[C64], b: &[C64], n: usize, select: &dyn Fn(C64, f64) -> bool, cancel: Cancel) -> Result<Reordered<C64>, QzError> {
    ordqz_of(a, b, n, select, cancel)
}

/// Is (s, t) quasi-triangular: t upper triangular, s with isolated entries on its first subdiagonal (none when
/// `complex`), zero below?
fn is_schur<F: Scalar>(s: &[F], t: &[F], n: usize, complex: bool) -> bool {
    for j in 0..n {
        let (cs, ct) = (&s[j * n..(j + 1) * n], &t[j * n..(j + 1) * n]);
        if ct[j + 1..].iter().any(|x| *x != F::ZERO) || cs.iter().skip(j + 2).any(|x| *x != F::ZERO) {
            return false;
        }
        if j + 1 < n && cs[j + 1] != F::ZERO && (complex || (j > 0 && s[j + (j - 1) * n] != F::ZERO)) {
            return false;
        }
    }
    true
}

/// Brings the 2 x 2 blocks of a quasi-triangular pair to standard form and T's diagonal to >= 0.
fn standard<F: Scalar>(p: &mut Pencil<F>, cancel: Cancel) -> Result<(), QzError> {
    let mut i = 0;
    while i < p.n {
        if p.pair(i) {
            iterate(p, i, i + 2, true, cancel)?;
            i += 2;
        } else {
            i += 1;
        }
    }
    let n = p.n;
    p.standard_signs(0, n, true);
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn reorder_of<F: Scalar>(s: &[F], t: &[F], q: &[F], z: &[F], n: usize, clusters: &[usize], complex: bool, cancel: Cancel) -> Result<Reordered<F>, QzError> {
    for m in [s, t, q, z] {
        check_square(n, m.len())?;
    }
    if clusters.len() != n {
        return Err(QzError::BadLength);
    }
    if q.iter().chain(z).any(|x| !x.finite()) {
        return Err(QzError::NonFinite);
    }
    let (s1, ea) = scaled(s)?;
    let (t1, eb) = scaled(t)?;
    if !is_schur(s, t, n, complex) {
        return Err(QzError::BadArgument);
    }
    // the pencil these factors stand for
    let of = |m: &[F]| F::product(n, false, &F::product(n, false, q, false, m, cancel)?, true, z, cancel);
    let (a, b) = (of(&s1)?, of(&t1)?);
    // the caller's Q and Z may be less orthogonal than ours: that much is not held against the result
    let given = residuals(n, &a, &b, &s1, &t1, q, z, cancel)?;
    let slack = given.max();
    if !(slack <= 1e-3) {
        return Err(QzError::BadArgument);
    }
    let mut p = Pencil { n, h: s1, t: t1, q: q.to_vec(), z: z.to_vec() };
    let regularity = regularity(&p, cancel)?;
    let mut key = clusters.to_vec();
    for i in 0..n {
        if p.pair(i) {
            let k = key[i].max(key[i + 1]);
            (key[i], key[i + 1]) = (k, k);
        }
    }
    standard(&mut p, cancel)?;
    let top = key.iter().max().copied().unwrap_or(0);
    let selected = key.iter().filter(|k| **k == top).count();
    let failed = crate::reorder::sort(&mut p, &mut key, cancel)?;
    let w = Work { p, a, b, ea, eb, regularity };
    let schur = finish_with(w, slack, cancel)?;
    Ok(Reordered { schur, selected, failed, complete: failed.is_none() })
}

/// MATLAB's ordqz(AA, BB, Q, Z, clusters) for a real pair, with Q as in A = Q S Z^T (MATLAB's Q transposed):
/// larger cluster numbers go to the top, a conjugate pair takes the larger of its two numbers. ordqz(...,
/// select) is the case of clusters 1 and 0.
pub fn reorder(s: &[f64], t: &[f64], q: &[f64], z: &[f64], n: usize, clusters: &[usize], cancel: Cancel) -> Result<Reordered<f64>, QzError> {
    reorder_of(s, t, q, z, n, clusters, false, cancel)
}

/// The same for a complex pair.
pub fn zreorder(s: &[C64], t: &[C64], q: &[C64], z: &[C64], n: usize, clusters: &[usize], cancel: Cancel) -> Result<Reordered<C64>, QzError> {
    reorder_of(s, t, q, z, n, clusters, true, cancel)
}

fn ordeig_of<F: Scalar>(s: &[F], t: &[F], n: usize, complex: bool, cancel: Cancel) -> Result<(Vec<C64>, Vec<f64>, Vec<C64>), QzError> {
    check_square(n, s.len())?;
    check_square(n, t.len())?;
    let (h, ea) = scaled(s)?;
    let (u, eb) = scaled(t)?;
    if !is_schur(s, t, n, complex) {
        return Err(QzError::BadArgument);
    }
    let mut p = Pencil { n, h, t: u, q: Vec::new(), z: Vec::new() };
    standard(&mut p, cancel)?;
    let (al, be) = p.pairs();
    report(&al, &be, ea, eb, F::REAL)
}

/// The eigenvalues (alpha, beta, alpha/beta) of a real quasi-triangular pair in the order of its diagonal
/// (MATLAB ordeig(AA, BB)).
pub fn ordeig(s: &[f64], t: &[f64], n: usize, cancel: Cancel) -> Result<(Vec<C64>, Vec<f64>, Vec<C64>), QzError> {
    ordeig_of(s, t, n, false, cancel)
}

/// The same for a complex triangular pair.
pub fn zordeig(s: &[C64], t: &[C64], n: usize, cancel: Cancel) -> Result<(Vec<C64>, Vec<f64>, Vec<C64>), QzError> {
    ordeig_of(s, t, n, true, cancel)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    const A: [f64; 9] = [1.0, 2.0, -1.0, 0.5, 3.0, 1.0, 2.0, -2.0, 1.0];
    const B: [f64; 9] = [2.0, 0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 1.0, 3.0];

    /// What underflow must not change: beta = 0 means an infinite eigenvalue, and in a real pencil the sign of an
    /// imaginary part marks a pair. A complex pencil has no pairs, and nothing is added there.
    #[test]
    fn signs_survive_underflow() {
        let al = [C64::new(1.0, 1e-300), C64::new(1.0, -1e-300), C64::new(1.0, 0.0)];
        let (a, b) = pairs_back(&al, &[1e-300, 0.0, 1.0], -600, -600, true);
        assert!(a[0].im > 0.0 && a[1].im < 0.0 && a[2].im == 0.0);
        assert!(b[0] > 0.0 && b[1] == 0.0 && b[2] == ldexp(1.0, -600));
        let (a, _) = pairs_back(&al, &[1.0; 3], -600, -600, false);
        assert!(a.iter().all(|z| z.im == 0.0));
    }
    /// alpha overflows and beta is near the least normal number: the pair is made smaller by no more than alpha needs.
    #[test]
    fn a_pair_is_scaled_down_no_more_than_necessary() {
        let x = 1.0 + 3.0 * ULP;
        let (a, b, _) = report(&[C64::new(1.5, 0.0)], &[x], 1026, -1018, true).unwrap();
        assert_eq!((a[0], b[0]), (C64::new(ldexp(1.5, 1023), 0.0), ldexp(x, -1021)));
    }

    /// A finished form that is off by more than the bound is withheld, whichever residual shows it.
    #[test]
    fn damaged_results_are_withheld() {
        let fresh = || run(&A, &B, 3, true, &never).unwrap();
        assert!(finish(fresh(), &never).is_ok());
        type Damage = fn(&mut Work<f64>, f64);
        let ways: [Damage; 4] = [|w, d| w.p.h[6] *= 1.0 + d, |w, d| w.p.t[6] *= 1.0 + d, |w, d| w.p.q[0] += d, |w, d| w.p.z[0] += d];
        for (i, damage) in ways.into_iter().enumerate() {
            // (the bound is 2.2e-13)
            let mut w = fresh();
            damage(&mut w, 1e-11);
            assert_eq!(finish(w, &never).err(), Some(QzError::Inaccurate), "way {i}");
            let mut w = fresh();
            damage(&mut w, 1e-15);
            assert!(finish(w, &never).is_ok(), "way {i}");
            let mut w = fresh();
            damage(&mut w, f64::NAN);
            assert!(finish(w, &never).is_err(), "way {i}, NaN");
            // `reorder` allows for the caller's factors, four times their own error
            let mut w = fresh();
            damage(&mut w, 1e-11);
            assert!(finish_with(w, 1e-11, &never).is_ok(), "way {i}");
            // the same test in `eig`
            let mut w = fresh();
            damage(&mut w, 1e-11);
            assert_eq!(vectors_of(w, EigOpts::default(), &never).err(), Some(QzError::Inaccurate), "way {i}, eig");
        }
    }

    #[test]
    fn a_nan_is_not_lost_in_the_maximum() {
        for k in 0..4 {
            let v: Vec<f64> = (0..4).map(|i| if i == k { f64::NAN } else { 1.0 }).collect();
            assert!(Backward { a: v[0], b: v[1], q: v[2], z: v[3] }.max().is_nan());
        }
        assert_eq!(report(&[C64::new(f64::NAN, 0.0)], &[1.0], 0, 0, true).err(), Some(QzError::Inaccurate));
        assert_eq!(report(&[C64::ONE], &[f64::NAN], 0, 0, true).err(), Some(QzError::Inaccurate));
    }

    /// Vectors that don't belong to the pencil are withheld by their own residual.
    #[test]
    fn wrong_vectors_are_withheld() {
        for left in [false, true] {
            let mut w = run(&A, &B, 3, true, &never).unwrap();
            // the scaled input is changed, the form and its residual (taken before) are not
            let opts = EigOpts { left, right: !left, ..Default::default() };
            let before = residuals(3, &w.a, &w.b, &w.p.h, &w.p.t, &w.p.q, &w.p.z, &never).unwrap();
            assert!(vectors_from(&w, opts, before, &never).is_ok());
            w.a[4] *= 1.0 + 1e-11;
            assert_eq!(vectors_from(&w, opts, before, &never).err(), Some(QzError::Inaccurate), "left {left}");
        }
    }

    /// The four numbers of `Backward`, by hand: A = diag(3, 4) against S = diag(3, 4.5), B = diag(0, 2) against T = diag(1.5, 2),
    /// Q = Z = I; then Q = diag(1, 1.5) and Z = diag(2, 1).
    #[test]
    fn residuals_by_hand() {
        let d = |x: f64, y: f64| [x, 0.0, 0.0, y];
        let r = residuals(2, &d(3.0, 4.0), &d(0.0, 2.0), &d(3.0, 4.5), &d(1.5, 2.0), &d(1.0, 1.0), &d(1.0, 1.0), &never).unwrap();
        assert_eq!((r.a, r.b, r.q, r.z), (0.1, 0.75, 0.0, 0.0));
        let r = residuals(2, &d(1.0, 0.0), &d(1.0, 0.0), &d(0.0, 0.0), &d(0.0, 0.0), &d(1.0, 1.5), &d(2.0, 1.0), &never).unwrap();
        assert_eq!((r.a, r.b, r.q, r.z), (1.0, 1.0, 1.25, 3.0));
        assert_eq!((bound(3), bound(10), bound(20)), (1000.0 * ULP, 1000.0 * ULP, 2000.0 * ULP));
    }

    /// The residual of a vector, by hand: A = diag(1, 2), B = I, then a11 changed by d after the form was made. For the
    /// first pair A x - x = d e1, so it is d / (||A|| + ||B||) = d / (sqrt(5) + sqrt(2)).
    #[test]
    fn residual_of_a_vector_by_hand() {
        let mut w = run(&[1.0, 0.0, 0.0, 2.0], &[1.0, 0.0, 0.0, 1.0], 2, true, &never).unwrap();
        let ok = residuals(2, &w.a, &w.b, &w.p.h, &w.p.t, &w.p.q, &w.p.z, &never).unwrap();
        let d = 512.0 * ULP;
        w.a[0] *= 1.0 + d;
        let e = vectors_from(&w, EigOpts { left: true, right: true, normalize: Normalize::Max }, ok, &never).unwrap();
        let want = d / (5f64.sqrt() + 2f64.sqrt());
        for r in [&e.residual_right, &e.residual_left] {
            assert!((r[0] / want - 1.0).abs() < 1e-12 && r[1] == 0.0, "{r:?}, expected {want:e}");
        }
    }

    /// `reorder` allows four times the error of the caller's factors: Q = 1 + d has ||Q^2 - 1|| = 2 d.
    #[test]
    fn slack_is_counted_four_times() {
        let make = || {
            let mut w = run(&[3.0], &[2.0], 1, true, &never).unwrap();
            w.p.q[0] += 3e-9;
            w
        };
        assert_eq!(finish_with(make(), 1.4e-9, &never).err(), Some(QzError::Inaccurate));
        assert!(finish_with(make(), 1.6e-9, &never).is_ok());
    }
}
