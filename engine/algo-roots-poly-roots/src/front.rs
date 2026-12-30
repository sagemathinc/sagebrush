//! The conventions of NumPy, MATLAB and R (SPEC.md §6).
use crate::dd::{ldexp, cexp, Cd, Sp};
use crate::types::{poll, C64, Cancel, Error, Options, Roots};
use crate::roots_complex;
use core::cmp::Ordering;

/// `numpy.roots(p)`: highest power first; roots at 0 last. A real array if [`Roots::all_real`].
pub fn numpy_roots(p: &[C64], cancel: Cancel) -> Result<Roots, Error> {
    roots_complex(p, Options::default(), cancel)
}
/// MATLAB `roots(p)`: as [`numpy_roots`].
pub fn matlab_roots(p: &[C64], cancel: Cancel) -> Result<Roots, Error> {
    roots_complex(p, Options::default(), cancel)
}
fn sorted(r: Roots, f: impl Fn(&Roots, usize, usize) -> Ordering) -> Roots {
    let mut o: Vec<usize> = (0..r.roots.len()).collect();
    o.sort_by(|&a, &b| f(&r, a, b));
    r.reordered(&o)
}
/// `numpy.polynomial.polynomial.polyroots(c)`: lowest power first; sorted by real, then imaginary part.
pub fn numpy_polyroots(c: &[C64], cancel: Cancel) -> Result<Roots, Error> {
    let r = roots_complex(&c.iter().rev().copied().collect::<Vec<_>>(), Options::default(), cancel);
    let n = c.len();
    let r = r.map_err(|e| match e {
        Error::NonFinite { index } => Error::NonFinite { index: n - 1 - index },
        e => e,
    })?;
    // (partial_cmp: -0.0 and 0.0 are equal, as in NumPy)
    let c = |a: f64, b: f64| a.partial_cmp(&b).unwrap_or(Ordering::Equal);
    Ok(sorted(r, |r, i, j| c(r.roots[i].re, r.roots[j].re).then(c(r.roots[i].im, r.roots[j].im))))
}
/// R `polyroot(z)`: lowest power first; increasing modulus; of equal moduli (a conjugate pair), +im first.
pub fn r_polyroot(z: &[C64], cancel: Cancel) -> Result<Roots, Error> {
    let r = roots_complex(&z.iter().rev().copied().collect::<Vec<_>>(), Options::default(), cancel);
    let n = z.len();
    let r = r.map_err(|e| match e {
        Error::NonFinite { index } => Error::NonFinite { index: n - 1 - index },
        e => e,
    })?;
    Ok(sorted(r, |r, i, j| {
        let (a, b) = (r.roots[i], r.roots[j]);
        a.abs().total_cmp(&b.abs()).then(b.im.total_cmp(&a.im))
    }))
}

/// `numpy.poly(roots)`, MATLAB `poly(r)`: the monic polynomial with these roots, highest power first. Exactly real if
/// the roots are closed under conjugation (numpy.poly's convention, NumPy 2.5.1 `poly` in numpy/lib/_polynomial_impl.py). Coefficients beyond binary64 are infinite or 0.
pub fn poly_from_roots(roots: &[C64], cancel: Cancel) -> Result<Vec<C64>, Error> {
    if let Some(index) = roots.iter().position(|c| !c.is_finite()) {
        return Err(Error::NonFinite { index });
    }
    let n = roots.len();
    // every coefficient has its own exponent, so nothing overflows on the way
    let mut a: Vec<(Cd, i64)> = Vec::with_capacity(n + 1);
    a.push((Cd::from(C64::ONE), 0));
    for &r in roots {
        poll(cancel)?;
        let er = cexp(r);
        let m = C64::new(-ldexp(r.re, -er), -ldexp(r.im, -er));
        let (x, y) = (Sp::new(m.re), Sp::new(m.im));
        a.push((Cd::default(), 0));
        for k in (1..a.len()).rev() {
            let (u, eu) = a[k - 1];
            let t = (u.mul_c(x, y), eu + er);
            a[k] = add(a[k], t);
        }
    }
    // (+ 0.0: no negative zeros, which total_cmp would tell from zeros)
    let c0 = |r: &C64| C64::new(r.re + 0.0, r.im);
    let mut left: Vec<C64> = roots.iter().filter(|r| r.im > 0.0).map(c0).collect();
    let mut down: Vec<C64> = roots.iter().filter(|r| r.im < 0.0).map(|r| c0(&r.conj())).collect();
    let key = |a: &C64, b: &C64| a.re.total_cmp(&b.re).then(a.im.total_cmp(&b.im));
    left.sort_by(key);
    down.sort_by(key);
    let real = left == down;
    Ok(a.into_iter()
        .map(|(c, e)| {
            let h = c.hi();
            C64::new(ldexp(h.re, e), if real { 0.0 } else { ldexp(h.im, e) })
        })
        .collect())
}
fn add(a: (Cd, i64), b: (Cd, i64)) -> (Cd, i64) {
    let (ha, hb) = (a.0.hi(), b.0.hi());
    if ha.is_zero() {
        return b;
    }
    if hb.is_zero() {
        return a;
    }
    let e = (cexp(ha) + a.1).max(cexp(hb) + b.1);
    (a.0.shift(a.1 - e).add(b.0.shift(b.1 - e)), e)
}
