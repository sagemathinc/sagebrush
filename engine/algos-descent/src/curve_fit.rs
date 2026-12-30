//! Curve fitting (engine/algo-descent-curve-fit), for lib/_packs/descent_curve_fit.py.

use ::curve_fit::{Data, Error, Errors, FitOptions, Loss, Model, Problem, Rows, Scale, Status};
use algohost::*;

fn code(e: Error) -> i32 {
    match e {
        // (a function of the caller's that raised is the host's to report, as Stop is)
        Error::Cancelled | Error::Model(_) => STOPPED,
        Error::TooLarge => MEMORY,
        Error::NonFiniteStart => own(0),
        Error::OutsideBounds { .. } => own(1),
        Error::NarrowBounds { .. } => own(2),
        Error::BadData { .. } => own(3),
        Error::BadSigma { .. } => own(4),
        Error::Option(_) => own(5),
        _ => HOST,
    }
}

/// The caller's model at all rows, which its functions know: no x goes through here.
struct Callers {
    derivative: bool,
}

impl Model for Callers {
    fn eval(&self, _: Rows, b: &[f64], out: &mut [f64]) -> Result<(), String> {
        callback(0, b, 1, out).ok_or_else(String::new)
    }

    fn jac_b(&self, _: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, String> {
        if self.derivative {
            callback(1, b, 1, out).ok_or_else(String::new)?;
        }
        Ok(self.derivative)
    }
}

/// Least squares with weights, in a box.  Arrays: y, its standard deviations or None, the start, the lower and the upper
/// bounds or None.  Numbers: 1 if the second function is there, 1 if the standard deviations are absolute, the
/// loss (0 squares, 1 soft L1, 2 Huber, 3 Cauchy), the residual where it begins to count, and how
/// long the first step may be, as a part of the start.  Functions, given b in
/// one row: the model at all rows; its derivative there, by columns (all of df/db_0 first).
/// Results: b, its covariance (NaN where there is none), [status (0 converged, 1 no more rows than parameters, 2 stalled,
/// 3 too many iterations), rank, parameters not at a bound, sum of squares, evaluations, derivatives, iterations, relative offset].
pub const FIT: Kernel = Kernel {
    name: "curve-fit",
    what: "Curve fitting",
    // n rows, p parameters, in doubles.
    // Matrices of n p: the correcting steps hold the last point's Jacobian and its QR, while the next one is judged: that
    // has the Jacobian, the one in the metric of the loss, the QR of its free columns, and the rows of the certificate.  6.
    // Vectors of n: at most 26 difference steps are held, one is tried with 4 more and compared with 1; the cleaned data are y, w
    // (grown by doubling: up to 3 times their length while they move), their row numbers and rounding errors; the search has
    // f, r, the trial's r, the weighted r and its errors; the last point and the next have 5 each, the QR a right side.  60.
    // Matrices of p p: two factorizations of 3, one being made of 4 more, the covariance and the correlation.  12, and 2 to spare.
    need: |_, len| {
        let &[n, _, p, ..] = len else { return Need::default() };
        let rows = n.max(p);
        Need {
            work: 8.0 * (6.0 * rows * p + 60.0 * rows + 14.0 * p * p + 100.0 * p) + 16384.0,
            largest: 8.0 * (rows * p).max(2.0 * rows),
            results: 8.0 * (p * p + p + 8.0).max(p + rows * p),
        }
    },
    run: |call| {
        let [derivative, absolute, loss, scale, radius] = call.numbers()?;
        let (y, sy, start) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?);
        let bounds = match (call.f64s_or_none(3)?, call.f64s_or_none(4)?) {
            (Some(lo), Some(hi)) if lo.len() == start.len() && hi.len() == start.len() => Some(lo.into_iter().zip(hi).collect()),
            (None, None) => None,
            _ => return Err(HOST),
        };
        let model = Callers { derivative: derivative != 0.0 };
        let mut problem = Problem::new(&model, Data { x: &[], k: 0, y: &y, sy: sy.as_deref() });
        let errors = if absolute != 0.0 { Errors::Absolute } else { Errors::Relative };
        let loss = *[Loss::Squared, Loss::SoftL1, Loss::Huber, Loss::Cauchy].get(loss as usize).ok_or(HOST)?;
        problem.options = FitOptions { errors, loss, scale: Scale::Fixed(scale), bounds, stop: &stop, radius, ..FitOptions::default() };
        let fit = problem.fit(&start).map_err(code)?;
        let status = match fit.status {
            Status::Converged => 0.0,
            Status::Interpolates => 1.0,
            Status::Stalled => 2.0,
            Status::IterationLimit => 3.0,
        };
        let p = start.len();
        call.give_f64s(fit.params)?;
        call.give(Array::F64(fit.covariance.map_or_else(|| vec![f64::NAN; p * p], |c| c.data)), &[p, p])?;
        call.give_f64s(vec![
            status,
            fit.rank as f64,
            fit.free as f64,
            fit.rss,
            fit.evaluations as f64,
            fit.jacobians as f64,
            fit.iterations as f64,
            fit.certificate.relative_offset,
        ])
    },
};
