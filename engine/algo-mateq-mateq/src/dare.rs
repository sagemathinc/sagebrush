//! DARE: A^H X A - E^H X E - (A^H X B + S) (R + B^H X B)^-1 (B^H X A + S^H) + Q = 0. The first approximation
//! comes from the structure-preserving doubling algorithm (SDA), which never inverts A. A singular R is
//! handled by a shift X = tau I + Y, which gives a DARE for Y with R + tau B^H B in place of R.

use crate::acc::{Acc, AccScalar};
use crate::dense::{add, all_finite, ct, ctmul, fro, hermitize, identity, inverse, mul, sub, Lu};
use crate::riccati::{drive, Candidate, Problem, Reduced, Riccati, RiccatiInput, Time};
use crate::types::{poll, Error};
use eig_dense::{Cancel, C64};

fn attempt<T: AccScalar>(pr: &Problem<T>, cancel: Cancel) -> Result<Candidate<T>, Error> {
    let red = pr.reduced(cancel)?;
    let (fq, fr, fb) = (fro(&red.q), fro(&pr.r.h), fro(&pr.b));
    let unit = if fq > 0.0 { fq } else { 1.0 };
    let ratio = if fb > 0.0 && fr > 0.0 { fr / fb / fb } else { unit };
    let mut first: Option<Error> = None;
    for tau in [0.0, ratio, unit, 32.0 * unit, unit / 32.0] {
        let r = match doubling(pr, &red, tau, cancel) {
            Ok(Some(x0)) => pr.refine(Acc::from(&x0), cancel),
            Ok(None) => Err(Error::NoStabilizingSolution),
            Err(e) => Err(e),
        };
        match r {
            Ok(x) => return Ok(x),
            Err(Error::Cancelled) => return Err(Error::Cancelled),
            // (the most informative refusal is kept)
            Err(e) => {
                if first.is_none() || first == Some(Error::NoStabilizingSolution) {
                    first = Some(e);
                }
            }
        }
    }
    Err(first.unwrap_or(Error::NoStabilizingSolution))
}

/// The SDA for the equation shifted by tau I. None when it breaks down or doesn't converge.
fn doubling<T: AccScalar>(pr: &Problem<T>, red: &Reduced<T>, tau: f64, cancel: Cancel) -> Result<Option<Vec<T>>, Error> {
    let (n, m) = (pr.n, pr.m);
    let id = identity::<T>(n);
    let (mut q, mut r, mut s) = (red.q.clone(), pr.r.h.clone(), red.s.clone());
    if tau != 0.0 {
        let times = |x: Vec<T>| -> Vec<T> { x.iter().map(|v| v.scale(tau)).collect() };
        q = add(&q, &times(sub(&ctmul(&red.a, &red.a, n, n, n, cancel)?, &id)));
        r = add(&r, &times(ctmul(&pr.b, &pr.b, m, n, m, cancel)?));
        s = add(&s, &times(ctmul(&red.a, &pr.b, n, n, m, cancel)?));
        hermitize(&mut r, m);
    }
    let (ri, rc) = match inverse(&r, m, cancel) {
        Ok(Some(x)) => x,
        Ok(None) | Err(Error::Overflow) => return Ok(None),
        Err(e) => return Err(e),
    };
    if rc < 1e-13 {
        return Ok(None);
    }
    let bri = mul(&pr.b, &ri, n, m, m, cancel)?;
    let mut g = mul(&bri, &ct(&pr.b, n, m), n, m, n, cancel)?;
    hermitize(&mut g, n);
    let sh = ct(&s, n, m);
    let mut a = sub(&red.a, &mul(&bri, &sh, n, m, n, cancel)?);
    let mut h = sub(&q, &mul(&s, &mul(&ri, &sh, m, m, n, cancel)?, n, m, n, cancel)?);
    hermitize(&mut h, n);
    for _ in 0..70 {
        poll(cancel)?;
        if !(all_finite(&a) && all_finite(&g) && all_finite(&h)) {
            return Ok(None);
        }
        // W = I + G H; A <- A W^-1 A, G <- G + A W^-1 G A^H, H <- H + A^H H W^-1 A
        let lu = Lu::new(add(&id, &mul(&g, &h, n, n, n, cancel)?), n, cancel)?;
        if lu.singular {
            return Ok(None);
        }
        let wa = lu.solve(&a, n, cancel)?;
        let wg = lu.solve(&g, n, cancel)?;
        let mut dh = ctmul(&a, &mul(&h, &wa, n, n, n, cancel)?, n, n, n, cancel)?;
        let mut g2 = add(&g, &mul(&mul(&a, &wg, n, n, n, cancel)?, &ct(&a, n, n), n, n, n, cancel)?);
        hermitize(&mut dh, n);
        hermitize(&mut g2, n);
        a = mul(&a, &wa, n, n, n, cancel)?;
        g = g2;
        h = add(&h, &dh);
        if fro(&dh) <= f64::EPSILON * fro(&h) {
            if tau != 0.0 {
                h = add(&h, &id.iter().map(|v| v.scale(tau)).collect::<Vec<T>>());
            }
            return Ok(if all_finite(&h) { Some(h) } else { None });
        }
    }
    Ok(None)
}

/// The stabilizing solution of the discrete-time algebraic Riccati equation, real data
/// (scipy.linalg.solve_discrete_are, MATLAB idare).
pub fn dare(p: &RiccatiInput<f64>, cancel: Cancel) -> Result<Riccati<f64>, Error> {
    drive(Time::Discrete, p, cancel, attempt)
}

/// The same for complex data.
pub fn zdare(p: &RiccatiInput<C64>, cancel: Cancel) -> Result<Riccati<C64>, Error> {
    drive(Time::Discrete, p, cancel, attempt)
}
