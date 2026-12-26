//! QAWF: one cycle after another with `qawo`, and Wynn's epsilon algorithm. Adapted from QUADPACK's dqawfe and SciPy
//! 1.18.1's scipy/integrate/__quadpack.c (dqawfe). Our own: `first_cycle`, the sum of cycles, the shifted table.
use crate::adapt::{push, qawo, settle};
use crate::rules::Oscillatory;
use crate::{Error, Fourier, FourierOptions, Integral, Options, Status, FOURIER_PHASE_MAX};
use quad_adaptive_gk::{qagi, Epsilon, Range};

/// A sum of cycles below this part (2^-10) of its last cycle has cancelled.
const CANCELLED: f64 = 1.0 / 1024.0;

/// The first cycle [a, end], when it is long: `qawo` on [a, a + 1], [a + 1, a + 2], [a + 2, a + 4], ... . The nodes of one
/// rule for the whole cycle can all lie where f has already died out. Not in QUADPACK.
#[allow(clippy::too_many_arguments)]
fn first_cycle<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, omega: f64, sine: bool, a: f64, end: f64, epsabs: f64, limit: usize, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    let mut cuts = Vec::new();
    push(&mut cuts, a)?;
    let mut length = 1.0;
    while a + length < end {
        // (a + 1 can be a)
        if a + length > cuts[cuts.len() - 1] {
            push(&mut cuts, a + length)?;
        }
        length *= 2.0;
    }
    push(&mut cuts, end)?;
    let o = Options { epsabs: epsabs / (cuts.len() - 1) as f64, epsrel: 0.0, limit };
    let mut r = Integral::zero();
    for w in cuts.windows(2) {
        // the moments belong to the length of the piece
        let q = qawo(f, &mut Oscillatory::new(omega, sine), w[0], w[1], &o, cancel)?;
        r.value += q.value;
        r.abserr += q.abserr;
        r.neval += q.neval;
        r.nonfinite += q.nonfinite;
        if r.status == Status::Converged {
            r.status = q.status;
        }
    }
    settle(r.value, &mut r.abserr, &mut r.status);
    Ok(r)
}

/// omega >= 0, from a to infinity.
pub(crate) fn qawf<E>(f: &mut impl FnMut(f64) -> Result<f64, E>, a: f64, omega: f64, sine: bool, o: &FourierOptions, cancel: &dyn Fn() -> bool) -> Result<Fourier, Error<E>> {
    let mut r = Fourier {
        value: 0.0,
        abserr: 0.0,
        neval: 0,
        status: Status::Converged,
        extrapolated: false,
        nonfinite: 0,
        cycle: 0.0,
        rslst: vec![],
        erlst: vec![],
        ierlst: vec![],
    };
    if omega == 0.0 {
        if !sine {
            let q = qagi(f, Range::Above(a), &Options { epsabs: o.epsabs, epsrel: 0.0, limit: o.limit }, cancel).map_err(|e| match e {
                quad_adaptive_gk::Error::Integrand(e) => Error::Integrand(e),
                quad_adaptive_gk::Error::Cancelled => Error::Cancelled,
                quad_adaptive_gk::Error::Memory => Error::Memory,
                quad_adaptive_gk::Error::Tolerance => Error::Tolerance,
                quad_adaptive_gk::Error::BadLimit => Error::BadLimit,
                _ => Error::Bound,
            })?;
            (r.value, r.abserr, r.neval, r.extrapolated, r.nonfinite) = (q.value, q.abserr, q.neval, q.extrapolated, q.nonfinite);
            r.status = match q.status {
                quad_adaptive_gk::Status::Converged => Status::Converged,
                quad_adaptive_gk::Status::Limit => Status::Limit,
                quad_adaptive_gk::Status::Roundoff => Status::Roundoff,
                quad_adaptive_gk::Status::BadIntegrand => Status::BadIntegrand,
                quad_adaptive_gk::Status::NoConvergence => Status::NoConvergence,
                quad_adaptive_gk::Status::Divergent => Status::Divergent,
            };
        }
        settle(r.value, &mut r.abserr, &mut r.status);
        push(&mut r.rslst, r.value)?;
        push(&mut r.erlst, r.abserr)?;
        push(&mut r.ierlst, r.status)?;
        return Ok(r);
    }
    // an odd number of half periods, so that the cycles of a monotonous f alternate
    let cycle = (2.0 * omega.floor() + 1.0) * std::f64::consts::PI / omega;
    if !(omega * f64::max(a.abs(), (a + cycle).abs()) <= FOURIER_PHASE_MAX) || !(a + cycle > a && (a + cycle).is_finite()) {
        return Err(Error::Omega);
    }
    r.cycle = cycle;
    let mut rule = Oscillatory::new(omega, sine);
    let p1 = 1.0 - 0.9;
    let least = if o.epsabs > f64::MIN_POSITIVE / p1 { o.epsabs * p1 } else { o.epsabs };
    let (mut eps, mut fact) = (least, 1.0);
    let (mut c1, mut c2) = (a, a + cycle);
    let mut table = Epsilon::new();
    // the sum of the cycles (QUADPACK takes it from the epsilon table, which can have f64::MAX there)
    let mut sum = 0.0;
    let (mut errsum, mut correc, mut ktmin) = (0.0, 0.0, 0);
    let (mut value, mut abserr) = (0.0, 0.0);
    // 50 times the last cycle; with errsum the error of the sum
    let mut more = 0.0;
    let mut direct = false;
    // what is added to the sums in the table. The epsilon algorithm's test for irregular behaviour takes a sum near 0, as
    // in 2, 0, 2, 0, for a breakdown; away from 0 there is none
    let mut shift = 0.0;
    for i in 0..o.limlst {
        if !c2.is_finite() || !(omega * f64::max(c1.abs(), c2.abs()) <= crate::PHASE_MAX) {
            return Err(Error::Omega);
        }
        // (from omega = 1 on no cycle is longer than 3 pi)
        let q = if i == 0 && omega < 1.0 {
            first_cycle(f, omega, sine, c1, c2, eps, o.limit, cancel)?
        } else {
            qawo(f, &mut rule, c1, c2, &Options { epsabs: eps * fact, epsrel: 0.0, limit: o.limit }, cancel)?
        };
        r.neval += q.neval;
        r.nonfinite += q.nonfinite;
        push(&mut r.rslst, q.value)?;
        push(&mut r.erlst, q.abserr)?;
        push(&mut r.ierlst, q.status)?;
        fact *= 0.9;
        errsum += q.abserr;
        more = 50.0 * q.value.abs();
        let tail = errsum + more;
        if i >= 5 && tail <= o.epsabs {
            direct = true;
            break;
        }
        correc = f64::max(correc, q.abserr);
        if q.status != Status::Converged {
            eps = f64::max(least, correc * p1);
            r.status = Status::BadCycle;
        }
        if i >= 5 && r.status == Status::BadCycle && tail <= 10.0 * correc {
            direct = true;
            break;
        }
        sum += q.value;
        let mut anew = false;
        if shift == 0.0 && i > 0 && sum.abs() < CANCELLED * q.value.abs() {
            shift = 4.0 * r.rslst.iter().fold(0.0, |m, v| f64::max(m, v.abs()));
            table = Epsilon::new();
            let mut s = 0.0;
            for v in &r.rslst[..i] {
                s += v;
                table.push(s + shift);
            }
            anew = true;
        }
        let (reseps, abseps) = table.push(sum + shift);
        let reseps = reseps - shift;
        if i >= 2 {
            if i + 1 == o.limlst {
                r.status = Status::Limit;
            }
            ktmin += 1;
            if ktmin >= 15 && abserr <= 0.001 * tail {
                r.status = Status::NoConvergence;
            }
            if !(abseps > abserr && i != 2 && !anew) {
                (value, abserr, ktmin) = (reseps, abseps, 0);
                if abserr + 10.0 * correc <= o.epsabs || abserr <= o.epsabs && 10.0 * correc >= o.epsabs {
                    break;
                }
            }
            if r.status != Status::Converged && r.status != Status::BadCycle {
                break;
            }
        }
        (c1, c2) = (c2, c2 + cycle);
    }
    if !direct {
        abserr += 10.0 * correc;
        if r.status != Status::Converged {
            if value != 0.0 && sum != 0.0 || !(abserr > errsum) && sum != 0.0 {
                if abserr / value.abs() > (errsum + more) / sum.abs() {
                    direct = true;
                } else if r.status != Status::BadCycle {
                    abserr += more;
                }
            } else if abserr > errsum {
                direct = true;
            }
        }
    }
    if direct {
        (value, abserr) = (sum, errsum + more);
    }
    (r.value, r.abserr, r.extrapolated) = (value, abserr, !direct);
    settle(r.value, &mut r.abserr, &mut r.status);
    Ok(r)
}
