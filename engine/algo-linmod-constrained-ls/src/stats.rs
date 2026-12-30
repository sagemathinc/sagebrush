//! Statistical output for fits with equality constraints only: s^2, the covariance matrix, the F test of the
//! constraints (Stata [R] cnsreg, Methods and formulas, for s^2 and the covariance).

use crate::la::{ldexp, norm, product, qr_pivoted, uinverse, usolve, M};
use crate::certify::distance;
use crate::prep::{shift, weighted, Scaled};
use crate::primal::{equalities, size, RANK_TOL};
use crate::{Cancel, Error, Problem, Solution, Status};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NoStats {
    /// The problem has inequality constraints or bounds: the usual standard errors are not valid at a boundary, so
    /// none are given.
    Inequalities,
    /// No optimal point.
    NotSolved,
    /// The coefficients are not determined by the data and the constraints.
    NotIdentified,
    /// n - p + rank E is not positive.
    NoDegreesOfFreedom,
}

impl std::fmt::Display for NoStats {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            NoStats::Inequalities => "no standard errors: with inequality constraints or bounds the usual ones are not valid at a boundary",
            NoStats::NotSolved => "no standard errors: the problem has no computed solution",
            NoStats::NotIdentified => "no standard errors: the coefficients are not determined by the data and the constraints",
            NoStats::NoDegreesOfFreedom => "no standard errors: n - p + rank E is not positive",
        })
    }
}

#[derive(Clone, Debug)]
pub struct Stats {
    /// Weighted sum of squared residuals.
    pub ssr: f64,
    /// n - p + rank E
    pub df: usize,
    pub s2: f64,
    /// p x p, row-major
    pub cov: Vec<f64>,
    pub std_errors: Vec<f64>,
    /// The F test of the constraints against the free fit: (F, numerator df, denominator df, P(F' > F)). None when
    /// the constraints restrict nothing the data determine, or the free fit has no residual degrees of freedom or fits
    /// the data exactly up to rounding.
    pub f_test: Option<(f64, usize, usize, f64)>,
}

/// x 2^e; refused where that is infinite, or so small that digits worth more than `keep` are lost.
fn back(x: f64, keep: f64, e: i32) -> Result<f64, Error> {
    let y = ldexp(x, e);
    if y.is_finite() && (y.abs() >= f64::MIN_POSITIVE || (ldexp(y, -e) - x).abs() <= keep) {
        Ok(y)
    } else {
        Err(Error::Range)
    }
}

pub fn compute(q: &Problem, s: &Scaled, sol: &Solution, cancel: Cancel) -> Result<Result<Stats, NoStats>, Error> {
    if q.h.iter().chain(q.l).chain(q.u).any(|x| x.is_finite()) {
        return Ok(Err(NoStats::Inequalities));
    }
    if sol.status != Status::Optimal {
        return Ok(Err(NoStats::NotSolved));
    }
    let (n, p) = (s.b.len(), s.p);
    let null = equalities(s, (0..p).collect(), vec![0.0; p], cancel)?;
    let c = null.indep.len();
    let k = p - c;
    let at = product(&s.r, &null.t, cancel)?;
    let (f, perm, rank) = qr_pivoted(at, RANK_TOL * size(s), cancel)?;
    if rank < k {
        return Ok(Err(NoStats::NotIdentified));
    }
    if n + c <= p {
        return Ok(Err(NoStats::NoDegreesOfFreedom));
    }
    let df = n + c - p;
    let z: Vec<f64> = sol.x.iter().zip(&s.dj).map(|(x, d)| ldexp(*x, -d - s.bs)).collect();
    let ssr = distance(s, &sol.x, cancel)?.powi(2);
    let s2 = ssr / df as f64;
    // half = T P R^-1, covariance s2 half half'
    let half = if k > 0 { product(&null.t.cols(&perm), &uinverse(&f.a, k, cancel)?, cancel)? } else { M::zeros(p, 0) };
    let ht = half.t();
    let gram = product(&half, &ht, cancel)?;
    let mut cov = vec![0.0; p * p];
    let sd = s2.sqrt();
    let len: Vec<f64> = (0..p).map(|i| norm(ht.col(i))).collect();
    for i in 0..p {
        for j in 0..p {
            // (symmetric to the last bit)
            let (i1, j1) = (i.min(j), i.max(j));
            cov[i * p + j] = back(gram.at(i1, j1) * s2, 1e-14 * len[i] * len[j] * s2, s.dj[i1] + s.dj[j1] + 2 * s.bs)?;
        }
    }
    let std_errors = (0..p).map(|i| back(sd * len[i], 0.0, s.dj[i] + s.bs)).collect::<Result<Vec<_>, _>>()?;
    // The free fit, from the constrained one: the gain is |Q'(b - A x)|^2 over the column space of A.
    let (fa, order, ra) = qr_pivoted(s.r.clone(), RANK_TOL * size(s), cancel)?;
    let mut e = shift(s, &z, &mut None, cancel)?.c;
    fa.tvec(&mut e, cancel)?;
    let gain = norm(&e[..ra]).powi(2);
    let (d1, d2) = (ra - k.min(ra), n - ra);
    let f_test = if d1 > 0 && d2 > 0 {
        let mut y = e[..ra].to_vec();
        usolve(&fa.a, ra, &mut y);
        let mut x = z.clone();
        for (&j, y) in order.iter().zip(&y) {
            x[j] += y;
        }
        for (x, d) in x.iter_mut().zip(&s.dj) {
            *x = ldexp(*x, d + s.bs);
        }
        let free = distance(s, &x, cancel)?;
        x.iter_mut().zip(&s.dj).for_each(|(x, d)| *x = ldexp(*x, -d - s.bs));
        // A free fit that is exact up to rounding leaves nothing to measure the constraints by.
        let terms = weighted(&s.a.abs_mul(&x), &s.mant);
        if free <= 1e-13 * s.bnorm.max(terms) {
            None
        } else {
            let f = (gain / d1 as f64) / (free * free / d2 as f64);
            Some((f, d1, d2, tails::f_sf(f, d1 as f64, d2 as f64)))
        }
    } else {
        None
    };
    Ok(Ok(Stats { ssr: back(ssr, 0.0, 2 * s.bs)?, df, s2: back(s2, 0.0, 2 * s.bs)?, cov, std_errors, f_test }))
}
