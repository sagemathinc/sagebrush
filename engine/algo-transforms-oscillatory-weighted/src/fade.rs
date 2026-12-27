//! The Fourier integral with f faded out: a second way to its value, for cycles on which the epsilon algorithm can't be relied.
//!
//! If f is a sum of slowly changing functions times cos(p x) or sin(p x), the integral of f(x) phi((x - a)/X) cos(omega x) from a
//! to a + X differs from the whole one by about the size of the Fourier transform of phi' at X |omega +- p|, which falls fast
//! for a smooth phi with phi(0) = 1, phi(1) = 0. No cycle is compared with another one, so it doesn't matter that all of them
//! can have the same sign, as they do when omega + p is a multiple of omega. Two lengths X tell how good it is.
use crate::fourier::{Cycles, Part};
use crate::rules::Oscillatory;
use crate::{Error, Status};

/// The order of `fade`: so many derivatives, less one, are 0 at both ends.
const ORDER: u32 = 12;
/// The part of the length at which the second f is gone.
const SHORTER: f64 = 0.8;
/// So many values of f in a cycle are kept for its second integral.
const KEPT: usize = 4096;

/// 1 for t <= 0, 0 for t >= 1, and between them the smooth step 1 - I_t(m, m), I the regularized incomplete beta function,
/// m = ORDER: t^m sum_(k<m) binom(m-1+k, k) (1-t)^k is I_t(m, m).
fn fade(t: f64) -> f64 {
    let part = |t: f64| {
        let (mut term, mut sum) = (1.0, 1.0);
        for k in 1..ORDER {
            term *= (1.0 - t) * f64::from(ORDER - 1 + k) / f64::from(k);
            sum += term;
        }
        sum * t.powi(ORDER as i32)
    };
    match t {
        t if t <= 0.0 => 1.0,
        t if t >= 1.0 => 0.0,
        t if t < 0.5 => 1.0 - part(t),
        t => part(1.0 - t),
    }
}

/// The integral over the first `cycles` cycles with f faded out: the whole integral, and an estimate of the error; `Converged` if both
/// the difference of the two lengths and the errors of the cycles are within epsabs. `first`: the integral over the first cycle, where f
/// has hardly faded; it must be the same here.
pub(crate) fn faded<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, all: &Cycles, cycles: usize, first: f64, epsabs: f64) -> Result<Part, Error<E>> {
    let &Cycles { omega, sine, a, cycle, .. } = all;
    let long = cycles as f64 * cycle;
    let mut rule = Oscillatory::new(omega, sine);
    let mut known: Vec<(f64, f64)> = Vec::new();
    known.try_reserve_exact(KEPT).map_err(|_| Error::Memory)?;
    let mut r = Part { value: 0.0, abserr: 0.0, neval: 0, status: Status::Converged, nonfinite: 0 };
    let (mut other, mut share) = (0.0, 0.1 * epsabs);
    let (mut c1, mut c2) = (a, a + cycle);
    for i in 0..cycles {
        known.clear();
        let q = all.part(
            &mut |x| {
                let v = f(x)?;
                if known.len() < KEPT {
                    known.push((x, v));
                }
                Ok(v * fade((x - a) / long))
            },
            &mut rule,
            i == 0,
            c1,
            c2,
            share,
        )?;
        r.neval += q.neval;
        r.nonfinite += q.nonfinite;
        r.value += q.value;
        r.abserr += q.abserr;
        let mut good = q.status == Status::Converged && r.abserr <= epsabs;
        // (a cycle in which f oscillates fast can be wrong with a small estimate, here or there)
        good &= i > 0 || (q.value - first).abs() <= epsabs + 1e-6 * first.abs() || cycles < 12;
        if good && c1 - a < SHORTER * long {
            known.sort_unstable_by(|p, q| p.0.total_cmp(&q.0));
            let mut more = 0;
            let q = all.part(
                &mut |x| {
                    let v = if let Ok(at) = known.binary_search_by(|p| p.0.total_cmp(&x)) {
                        known[at].1
                    } else {
                        more += 1;
                        f(x)?
                    };
                    Ok(v * fade((x - a) / (SHORTER * long)))
                },
                &mut rule,
                i == 0,
                c1,
                c2,
                share,
            )?;
            r.neval += more;
            other += q.value;
            good = q.status == Status::Converged;
        }
        if !good {
            r.status = Status::NoConvergence;
            return Ok(r);
        }
        share *= 0.9;
        (c1, c2) = (c2, c2 + cycle);
    }
    let apart = (r.value - other).abs();
    if !(apart <= epsabs) {
        r.status = Status::NoConvergence;
    }
    r.abserr += apart;
    Ok(r)
}
