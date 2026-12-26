//! Trust-region Newton methods and adaptive cubic regularisation.

use crate::driver::{HvSource, Mat, Run};
use crate::subproblem::{self as sub, Matrix, Radius};
use crate::vecs::*;
use crate::*;

const EPS: f64 = f64::EPSILON;

/// Steps of an inner iteration.
pub(crate) fn inner(opt: &Options, n: usize, cap: usize) -> usize {
    opt.inner_steps.unwrap_or(n.saturating_mul(2).min(cap))
}

/// What a trial step came to.
enum Trial {
    Accepted(f64, Option<Status>),
    /// Whether f was finite there, and the size of its change (infinite if not).
    Rejected(bool, f64),
    /// The step or its predicted decrease is lost in rounding; the change of f, if x + p could be told from x.
    Lost(Option<f64>),
    Unbounded,
}

/// Try x + p, whose predicted decrease is `pred`; accept if the ratio is above `eta`.
fn trial(run: &mut Run, p: &[f64], pred: f64, eta: f64) -> Trial {
    let n = p.len();
    let xt: Vec<f64> = run.x.iter().zip(p).map(|(a, b)| a + b).collect();
    if xt == run.x || !(pred > 0.0) {
        return Trial::Lost(None);
    }
    if !inf_norm(&xt).is_finite() {
        return Trial::Rejected(false, f64::INFINITY);
    }
    let ft = run.ev.value(&xt);
    let mut gt = vec![0.0; n];
    if run.ev.unbounded {
        run.ev.gradient(&xt, &mut gt);
        if inf_norm(&gt).is_finite() {
            run.x = xt;
            run.g = gt;
            run.f = ft;
        }
        return Trial::Unbounded;
    }
    if !ft.is_finite() {
        return Trial::Rejected(false, f64::INFINITY);
    }
    let noise = 10.0 * EPS * run.f.abs();
    let rough = pred <= noise;
    let ratio = (run.f - ft) / pred;
    if if rough { ft > run.f + noise } else { !(ratio > eta) } {
        return if rough { Trial::Lost(Some((ft - run.f).abs())) } else { Trial::Rejected(true, (run.f - ft).abs()) };
    }
    run.ev.gradient(&xt, &mut gt);
    if !inf_norm(&gt).is_finite() {
        return Trial::Rejected(false, f64::INFINITY);
    }
    // (by a tenth at least: a wrong gradient can fall a little over steps so short that f says nothing)
    if rough && !(norm2(&gt) < 0.9 * norm2(&run.g)) {
        return Trial::Lost(Some((ft - run.f).abs()));
    }
    let sy = dot(p, &gt) - dot(p, &run.g);
    let step = Step {
        kind: StepKind::Ratio,
        f_old: run.f,
        f_new: ft,
        slope_old: dot(p, &run.g),
        slope_new: dot(p, &gt),
        alpha: 1.0,
        sy,
        stored: false,
    };
    let f_old = run.f;
    run.x = xt;
    run.g = gt;
    run.f = ft;
    let st = run.stepped(f_old, p, step);
    Trial::Accepted(if rough { 1.0 } else { ratio }, st)
}

fn forcing(gn: f64) -> f64 {
    gn.sqrt().min(0.1)
}

fn sub_status(e: Error) -> Result<Status, Error> {
    if e == Error::Cancelled { Ok(Status::Cancelled) } else { Err(e) }
}

pub(crate) fn trust_region(run: &mut Run) -> Result<Status, Error> {
    let (opt, n) = (run.opt, run.x.len());
    let method = opt.method;
    let dense = matches!(method, Method::TrustExact | Method::TrustDogleg);
    let mut radius = opt.warm.as_ref().and_then(|w| w.radius).or(opt.initial_radius);
    let mut radius_now = radius.take().unwrap_or((0.1 * norm2(&run.x)).max(1.0)).min(opt.max_radius);
    let mut h: Vec<f64> = Vec::new();
    let mut new_point = true;
    let mut hint = 0.0;
    // of f in the last step, if it was rejected
    let mut change = None;
    let status = loop {
        if let Some(s) = run.may_go_on() {
            // a stationary start still gets its Hessian looked at by the second-order check
            break s;
        }
        if new_point {
            if dense {
                h = run.ev.hessian(&run.x)?.ok_or(Error::HessianMissing)?.dense(n);
            } else if run.ev.source == HvSource::Unknown {
                run.ev.find_source(&run.x)?;
            } else {
                run.ev.at_new_point(&run.x)?;
            }
            new_point = false;
        }
        let gn = norm2(&run.g);
        let cancel = run.ev.cancel;
        let (x, g, ev) = (&run.x, &run.g, &mut run.ev);
        let mut op = |v: &[f64], out: &mut [f64]| ev.hv(x, g, v, out);
        let res = match method {
            Method::TrustExact => {
                let so = SubOptions { gap_rtol: 0.01, hint, cancel };
                sub::solve(Matrix::Dense(&h), g, Radius::Ball(radius_now), &so)
            }
            Method::TrustLanczos => {
                let lo = LanczosOptions {
                    tol: forcing(gn),
                    max_steps: inner(opt, n, 300),
                    restart: false,
                    max_doubles: opt.max_doubles,
                    cancel,
                };
                sub::trs_lanczos(&mut op, g, radius_now, &lo)
            }
            Method::TrustDogleg => match sub::trs_dogleg(&h, g, radius_now) {
                Ok(Some(s)) => Ok(s),
                Ok(None) => {
                    let mut op = |v: &[f64], out: &mut [f64]| {
                        for (o, row) in out.iter_mut().zip(h.chunks_exact(n)) {
                            *o = dot(row, v);
                        }
                        true
                    };
                    sub::trs_steihaug(&mut op, g, radius_now, forcing(gn), inner(opt, n, 1000), cancel)
                }
                Err(e) => Err(e),
            },
            _ => sub::trs_steihaug(&mut op, g, radius_now, forcing(gn), inner(opt, n, 1000), cancel),
        };
        let s = match res {
            Ok(s) => s,
            Err(Error::NonFiniteInput | Error::OutOfRange | Error::NotConverged) => break Status::LineSearchFailed,
            Err(e) => break sub_status(e)?,
        };
        hint = s.mu;
        let pn = norm2(&s.p);
        match trial(run, &s.p, -s.value, 1e-4) {
            Trial::Accepted(ratio, st) => {
                new_point = true;
                change = None;
                if ratio < 0.25 {
                    radius_now = 0.25 * pn;
                } else if ratio > 0.75 && pn >= 0.99 * radius_now {
                    radius_now = (2.0 * radius_now).min(opt.max_radius);
                }
                if let Some(s) = st {
                    break s;
                }
            }
            Trial::Rejected(_, c) => {
                radius_now = 0.25 * pn;
                change = Some(c);
            }
            Trial::Lost(c) => {
                // (steps can also be short because the products H v are bad: look at f itself too)
                break run.failure(c.or(change).unwrap_or(0.0), true);
            }
            Trial::Unbounded => break Status::Unbounded,
        }
        if !(radius_now > 0.0) {
            // no step is short enough
            break run.failure(change.unwrap_or(0.0), true);
        }
    };
    run.warm.radius = Some(radius_now);
    Ok(status)
}

pub(crate) fn cubic(run: &mut Run) -> Result<Status, Error> {
    let (opt, n) = (run.opt, run.x.len());
    // sigma has the units of f / x^3; the run works with f 2^-fs
    // without a given one: a tenth of the weight for which a step without curvature is as long as the first trust radius
    let r = (0.1 * norm2(&run.x)).max(1.0);
    let sigma = opt.warm.as_ref().and_then(|w| w.sigma).map_or(0.1 * norm2(&run.g) / r / r, |s| scale2(s, -run.ev.fs));
    let mut sigma = sigma.clamp(f64::MIN_POSITIVE, 1e300);
    let six = n.checked_mul(n).and_then(|v| v.checked_mul(6));
    let mut mat: Option<Vec<f64>> = None;
    let mut new_point = true;
    let mut first = true;
    let mut hint = 0.0;
    // of f in the last step, if it was rejected
    let mut change = None;
    let status = loop {
        if let Some(s) = run.may_go_on() {
            break s;
        }
        if new_point {
            if (first || mat.is_some()) && six.is_some_and(|v| v <= opt.max_doubles) {
                mat = run.ev.hessian(&run.x)?.map(|m: Mat| m.dense(n));
            }
            if mat.is_none() {
                if run.ev.source == HvSource::Unknown {
                    run.ev.find_source(&run.x)?;
                } else {
                    run.ev.at_new_point(&run.x)?;
                }
            }
            first = false;
            new_point = false;
        }
        let gn = norm2(&run.g);
        let cancel = run.ev.cancel;
        let (x, g, ev) = (&run.x, &run.g, &mut run.ev);
        let res = match &mat {
            Some(h) => {
                let so = SubOptions { gap_rtol: 0.001, hint, cancel };
                sub::solve(Matrix::Dense(h), g, Radius::Cubic(sigma), &so)
            }
            None => {
                let lo = LanczosOptions {
                    tol: forcing(gn),
                    max_steps: inner(opt, n, 300),
                    restart: false,
                    max_doubles: opt.max_doubles,
                    cancel,
                };
                sub::cubic_lanczos(&mut |v: &[f64], out: &mut [f64]| ev.hv(x, g, v, out), g, sigma, &lo)
            }
        };
        let s = match res {
            Ok(s) => s,
            Err(Error::NonFiniteInput | Error::OutOfRange | Error::NotConverged) => break Status::LineSearchFailed,
            Err(e) => break sub_status(e)?,
        };
        hint = s.mu;
        match trial(run, &s.p, -s.value, 0.1) {
            Trial::Accepted(ratio, st) => {
                new_point = true;
                change = None;
                if ratio > 0.9 {
                    sigma = (0.5 * sigma).min(norm2(&run.g) / r / r).max(f64::MIN_POSITIVE);
                }
                if let Some(s) = st {
                    break s;
                }
            }
            Trial::Rejected(finite, c) => {
                sigma *= if finite { 2.0 } else { 16.0 };
                change = Some(c);
            }
            Trial::Lost(c) => {
                // (steps can also be short because the products H v are bad: look at f itself too)
                break run.failure(c.or(change).unwrap_or(0.0), true);
            }
            Trial::Unbounded => break Status::Unbounded,
        }
        if !(sigma <= 1e300) {
            break Status::LineSearchFailed;
        }
    };
    run.warm.sigma = Some(sigma);
    Ok(status)
}
