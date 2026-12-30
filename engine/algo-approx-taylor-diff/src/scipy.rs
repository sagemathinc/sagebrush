//! `scipy.differentiate.derivative`'s rule (SPEC.md, section 5). Adapted from SciPy 1.18.1, `scipy/differentiate/_differentiate.py` and `scipy/_lib/_elementwise_iterative_method.py` (LICENSE-SCIPY.txt).

use crate::weights::fd_weights;
use crate::{widen, Error};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScipyOptions {
    pub atol: f64,
    pub rtol: f64,
    pub maxiter: usize,
    /// of the formula; an odd one is raised by 1
    pub order: usize,
    pub initial_step: f64,
    pub step_factor: f64,
    /// its sign: 0 central, > 0 steps to the right, < 0 to the left
    pub step_direction: f64,
}
impl Default for ScipyOptions {
    fn default() -> Self {
        ScipyOptions { atol: f64::MIN_POSITIVE, rtol: 1.4901161193847656e-8, maxiter: 10, order: 8, initial_step: 0.5, step_factor: 2.0, step_direction: 0.0 }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScipyStatus {
    /// 0
    Converged,
    /// -1: the error estimate grew tenfold
    ErrorIncrease,
    /// -2
    MaxIter,
    /// -3
    NonFinite,
    /// not SciPy's: x + h is too far from the h asked for
    StepLost,
}
impl ScipyStatus {
    /// SciPy's number; -5 for `StepLost`
    pub fn code(self) -> i32 {
        match self {
            ScipyStatus::Converged => 0,
            ScipyStatus::ErrorIncrease => -1,
            ScipyStatus::MaxIter => -2,
            ScipyStatus::NonFinite => -3,
            ScipyStatus::StepLost => -5,
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScipyEstimate {
    pub df: f64,
    pub error: f64,
    pub status: ScipyStatus,
    pub nit: usize,
    pub nfev: usize,
}

/// `f(x, out)` fills out[0..n] with the n functions at x; each output stops on its own.
pub fn scipy_derivative<E>(f: &mut dyn FnMut(f64, &mut [f64]) -> Result<(), E>, x: f64, n: usize, opts: &ScipyOptions, cancel: &dyn Fn() -> bool) -> Result<Vec<ScipyEstimate>, Error<E>> {
    let o = opts;
    if !(o.atol >= 0.0) {
        return Err(Error::Option("atol"));
    }
    if !(o.rtol >= 0.0) {
        return Err(Error::Option("rtol"));
    }
    if !(o.step_factor > 0.0 && o.step_factor.is_finite()) || o.step_factor == 1.0 {
        return Err(Error::Option("step_factor"));
    }
    if o.maxiter < 1 {
        return Err(Error::Option("maxiter"));
    }
    // (its half is an exponent, an i32)
    if !(1..=i32::MAX as usize).contains(&o.order) {
        return Err(Error::Order);
    }
    if o.step_direction.is_nan() {
        return Err(Error::Option("step_direction"));
    }
    let half = o.order.div_ceil(2);
    let c = o.step_factor;
    let central = o.step_direction == 0.0;
    let sign = if o.step_direction < 0.0 { -1.0 } else { 1.0 };
    let nan = |status, nit, nfev| ScipyEstimate { df: f64::NAN, error: f64::NAN, status, nit, nfev };
    // (as in SciPy, a step that isn't positive, or an x that isn't finite, gives NaN)
    if !(o.initial_step > 0.0 && o.initial_step.is_finite() && x.is_finite()) {
        return Ok(vec![nan(ScipyStatus::NonFinite, 1, 1 + 2 * half); n]);
    }
    // the stencil in units of the largest step: 1, 1/d, 1/d^2, ... with d = c, or sqrt(c) on one side
    let count = if central { half } else { 2 * half };
    let d = if central { c } else { c.sqrt() };
    let unit: Vec<f64> = (0..count).map(|i| d.powi(-(i as i32))).collect();
    let mut nodes = vec![0.0];
    nodes.extend(&unit);
    if central {
        nodes.extend(unit.iter().map(|u| -u));
    }
    let w = fd_weights(0.0, &nodes, 1, cancel).map_err(widen)?;
    let w = w.row(1);
    let mut f0 = vec![f64::NAN; n];
    if cancel() {
        return Err(Error::Cancelled);
    }
    f(x, &mut f0).map_err(Error::Callback)?;
    // values at x + step, the largest steps first; a second list for x - step (central)
    let mut plus: Vec<Vec<f64>> = Vec::new();
    let mut minus: Vec<Vec<f64>> = Vec::new();
    let mut out: Vec<ScipyEstimate> = vec![nan(ScipyStatus::MaxIter, 0, 1); n];
    let mut open = vec![true; n];
    let mut before = vec![f64::NAN; n]; // the last error
    let mut h = o.initial_step;
    let mut nfev = 1;
    for nit in 1..=o.maxiter {
        if !open.iter().any(|a| *a) {
            break;
        }
        let new = if nit == 1 { count } else if central { 1 } else { 2 };
        let mut lost = false;
        for i in count - new..count {
            let step = sign * h * unit[i];
            for (s, list) in [(step, &mut plus), (-step, &mut minus)].into_iter().take(if central { 2 } else { 1 }) {
                if cancel() {
                    return Err(Error::Cancelled);
                }
                let y = x + s;
                let mut v = vec![f64::NAN; n];
                nfev += 1;
                if y.is_finite() {
                    // (y - x is exact, or as good as)
                    lost |= !(((y - x) - s).abs() <= s.abs() * f64::EPSILON * 4294967296.0);
                    if !lost {
                        f(y, &mut v).map_err(Error::Callback)?;
                    }
                }
                list.push(v);
            }
        }
        // the formula's values are the newest `count`
        let skip = plus.len() - count;
        for i in (0..n).filter(|i| open[*i]).collect::<Vec<_>>() {
            let mut s = 0.0;
            // (SciPy's central weight at x is 0, and 0 * NaN is NaN)
            s += w[0] * f0[i];
            for j in 0..count {
                s += w[1 + j] * plus[skip + j][i];
                if central {
                    s += w[1 + count + j] * minus[skip + j][i];
                }
            }
            let df = sign * s / h;
            let r = &mut out[i];
            let error = (df - r.df).abs();
            (r.df, r.error, r.nit, r.nfev) = (df, error, nit, nfev);
            if lost {
                (r.df, r.error, r.status) = (f64::NAN, f64::NAN, ScipyStatus::StepLost);
                open[i] = false;
            } else if error < o.atol + o.rtol * df.abs() {
                r.status = ScipyStatus::Converged;
                open[i] = false;
            } else if !df.is_finite() {
                (r.df, r.status) = (f64::NAN, ScipyStatus::NonFinite);
                open[i] = false;
            } else if error > 10.0 * before[i] {
                r.status = ScipyStatus::ErrorIncrease;
                open[i] = false;
            }
            before[i] = error;
        }
        h /= c;
    }
    Ok(out)
}
