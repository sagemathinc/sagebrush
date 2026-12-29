//! CARE: A^H X E + E^H X A - (E^H X B + S) R^-1 (B^H X E + S^H) + Q = 0. The first approximation is Laub's:
//! the ordered Schur form of the Hamiltonian matrix, after E and S are eliminated.

use crate::acc::{Acc, AccScalar};
use crate::dense::{all_finite, ct, hermitize, inverse, mul, sub, Lu};
use crate::reorder::to_front;
use crate::riccati::{drive, Candidate, Problem, Riccati, RiccatiInput, Time};
use crate::types::{Error, Scalar, Which};
use eig_dense::{Cancel, C64};

fn attempt<T: AccScalar>(pr: &Problem<T>, cancel: Cancel) -> Result<Candidate<T>, Error> {
    let (n, m) = (pr.n, pr.m);
    let Some((ri, _)) = inverse(&pr.r.h, m, cancel)? else {
        return Err(Error::SingularCoefficient(Which::R));
    };
    let red = pr.reduced(cancel)?;
    // A~ = A - B R^-1 S^H, G = B R^-1 B^H, Q~ = Q - S R^-1 S^H
    let bri = mul(&pr.b, &ri, n, m, m, cancel)?;
    let mut g = mul(&bri, &ct(&pr.b, n, m), n, m, n, cancel)?;
    hermitize(&mut g, n);
    let sh = ct(&red.s, n, m);
    let at = sub(&red.a, &mul(&bri, &sh, n, m, n, cancel)?);
    let mut qt = sub(&red.q, &mul(&red.s, &mul(&ri, &sh, m, m, n, cancel)?, n, m, n, cancel)?);
    hermitize(&mut qt, n);
    let nn = 2 * n;
    let mut h = vec![T::default(); nn * nn];
    for j in 0..n {
        for i in 0..n {
            h[i + j * nn] = at[i + j * n];
            h[n + i + (n + j) * nn] = -at[j + i * n].conj();
            h[i + (n + j) * nn] = -g[i + j * n];
            h[n + i + j * nn] = -qt[i + j * n];
        }
    }
    if !all_finite(&h) {
        return Err(Error::Overflow);
    }
    let x0 = stable_graph(&h, n, cancel)?;
    pr.refine(Acc::from(&x0), cancel)
}

/// U21 U11^-1 for an orthonormal basis [U11; U21] of the invariant subspace of the open left half plane.
fn stable_graph<T: Scalar>(h: &[T], n: usize, cancel: Cancel) -> Result<Vec<T>, Error> {
    let nn = 2 * n;
    let mut sf = T::schur(h, nn, cancel)?;
    let select: Vec<bool> = sf.w.iter().map(|w| w.re < 0.0).collect();
    if select.iter().filter(|&&s| s).count() != n {
        return Err(Error::NoStabilizingSolution);
    }
    if to_front(&mut sf.t, &mut sf.z, nn, &select, cancel)? != Some(n) {
        return Err(Error::NoStabilizingSolution);
    }
    let part = |r0: usize| -> Vec<T> { sf.z[..n * nn].chunks_exact(nn).flat_map(|c| c[r0..r0 + n].iter().copied()).collect() };
    let (u11, u21) = (part(0), part(n));
    let lu = Lu::new(ct(&u11, n, n), n, cancel)?;
    if lu.singular {
        return Err(Error::NoStabilizingSolution);
    }
    let mut x = lu.solve(&ct(&u21, n, n), n, cancel)?;
    if !all_finite(&x) {
        return Err(Error::NoStabilizingSolution);
    }
    hermitize(&mut x, n);
    Ok(x)
}

/// The stabilizing solution of the continuous-time algebraic Riccati equation, real data
/// (scipy.linalg.solve_continuous_are, MATLAB icare).
pub fn care(p: &RiccatiInput<f64>, cancel: Cancel) -> Result<Riccati<f64>, Error> {
    drive(Time::Continuous, p, cancel, attempt)
}

/// The same for complex data.
pub fn zcare(p: &RiccatiInput<C64>, cancel: Cancel) -> Result<Riccati<C64>, Error> {
    drive(Time::Continuous, p, cancel, attempt)
}
