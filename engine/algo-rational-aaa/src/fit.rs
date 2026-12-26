//! The AAA iteration, the clean-up and the final error.

use crate::rational::{duplicate, scale_of, Rational, NEAR};
use crate::scalar::{ldexp, Scalar};
use crate::smallest::{smallest, Smallest};
use crate::types::{cancelled, filled, pass, AaaError, Cancel, Options, Polls, CHUNK};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CleanUp {
    /// Switched off, or there is no pole (m = 1).
    NotRun,
    /// No spurious pole was found.
    Clean,
    /// This many spurious poles were found; their support points were removed and the weights solved again.
    Removed(usize),
    /// This many were found, but without their support points the error grew by more than the spurious poles' share (their
    /// number times the clean-up tolerance times the largest |value|): the result before is returned.
    Undone(usize),
    /// The poles couldn't be found (`Rational::poles` gives the error), so nothing was looked at or removed.
    Failed,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Fit<T> {
    pub r: Rational<T>,
    /// The samples that are r's support points, in r's order.
    pub support: Vec<usize>,
    /// Samples that were chosen as support points but got weight 0 in the last weights: r needn't take their values.
    pub dropped: Vec<usize>,
    /// The largest error on the samples after each step.
    pub errors: Vec<f64>,
    /// The largest |f_i - r(z_i)|, computed from the r returned here on every sample.
    pub max_error: f64,
    /// The same divided by the largest |f_i|; 0 if all values are 0. (Also right when `max_error` underflows.)
    pub relative_error: f64,
    /// A bound for the exact largest error of r on the samples, rounding included; infinite if a sample is so near to a
    /// pole that nothing can be said.
    pub error_bound: f64,
    /// relative_error <= tol, these two numbers compared, for the r returned here.
    pub converged: bool,
    /// The steps ended because the error was small enough, not at the limit. (`converged` can differ after a clean-up.)
    pub reached: bool,
    pub clean_up: CleanUp,
}

struct Data<T> {
    z: Vec<T>,
    f: Vec<T>,
    ez: i32,
    ef: i32,
    /// largest |f|, scaled
    fmax: f64,
}

/// |f_i - r(z_i)|, a value that isn't finite counting as infinitely wrong.
fn error<T: Scalar>(f: T, r: T) -> f64 {
    let e = (f - r).abs();
    if e.is_nan() {
        f64::INFINITY
    } else {
        e
    }
}

impl<T: Scalar> Data<T> {
    /// Weights for the support points `s`: columns (f_i - f_s) / (z_i - z_s), rows the other samples.
    fn weights(&self, s: &[usize], work: &mut Vec<T>, cancel: Cancel) -> Result<Smallest<T>, AaaError> {
        let n = s.len();
        let mut free = filled(self.z.len(), true)?;
        for &s in s {
            free[s] = false;
        }
        work.clear();
        work.try_reserve_exact(n * (self.z.len() - n)).map_err(|_| AaaError::Memory)?;
        let mut polls = Polls::new(cancel);
        for &j in s {
            polls.did(4 * self.z.len())?;
            pass(self.z.len(), cancel, |i| {
                if free[i] {
                    let d = self.z[i] - self.z[j];
                    if d.abs() < NEAR {
                        return Err(AaaError::Spread { first: i.min(j), second: i.max(j) });
                    }
                    work.push((self.f[i] - self.f[j]).div(d));
                }
                Ok(())
            })?;
        }
        smallest(work, self.z.len() - n, n, cancel)
    }

    /// The approximant with these support points and weights (those with weight 0 left out), scaled data.
    fn rational(&self, s: &[usize], w: &[T]) -> (Rational<T>, Vec<usize>, Vec<usize>) {
        let kept: Vec<usize> = (0..s.len()).filter(|&j| w[j] != T::default()).collect();
        let pick = |v: &[T]| kept.iter().map(|&j| v[s[j]]).collect::<Vec<T>>();
        let (z, f) = (pick(&self.z), pick(&self.f));
        let weights: Vec<T> = kept.iter().map(|&j| w[j]).collect();
        let r = Rational { points: z.clone(), values: f.clone(), w: weights.clone(), weights, z, f, ez: 0, ef: 0 };
        let dropped = (0..s.len()).filter(|&j| w[j] == T::default()).map(|j| s[j]).collect();
        (r, kept.iter().map(|&j| s[j]).collect(), dropped)
    }

    /// The error at every sample, and the largest with the largest bound.
    fn errors(&self, r: &Rational<T>, e: &mut [f64], cancel: Cancel) -> Result<(f64, f64), AaaError> {
        let (mut worst, mut bound) = (0.0f64, 0.0f64);
        let mut polls = Polls::new(cancel);
        for (i, e) in e.iter_mut().enumerate() {
            if i % 1024 == 0 {
                cancelled(cancel)?;
            }
            polls.did(8 * r.z.len())?;
            let v = r.scaled(self.z[i]);
            *e = error(self.f[i], v.value);
            worst = worst.max(*e);
            // (the difference itself is rounded: at most 3 units roundoff with the modulus)
            bound = bound.max((*e + v.bound) * (1.0 + 1e-15));
        }
        Ok((worst, bound))
    }

    /// The approximant for the support points `s`, and its errors in `e`. If the smallest singular value is at
    /// rounding level, the one of the two weight vectors with the smaller largest error is taken.
    fn solve(&self, s: &[usize], work: &mut Vec<T>, e: &mut Vec<f64>, cancel: Cancel) -> Result<Step<T>, AaaError> {
        let w = self.weights(s, work, cancel)?;
        let (r, kept, dropped) = self.rational(s, &w.w);
        let (worst, bound) = self.errors(&r, e, cancel)?;
        let first = Step { r, kept, dropped, worst, bound };
        if let (Some(y), true) = (w.mixed, worst > 0.0) {
            let (r, kept, dropped) = self.rational(s, &y);
            let mut e2 = filled(e.len(), 0.0)?;
            let (worst, bound) = self.errors(&r, &mut e2, cancel)?;
            if worst < first.worst {
                *e = e2;
                return Ok(Step { r, kept, dropped, worst, bound });
            }
        }
        Ok(first)
    }
}

struct Step<T> {
    r: Rational<T>,
    /// the samples that are r's support points
    kept: Vec<usize>,
    dropped: Vec<usize>,
    worst: f64,
    bound: f64,
}

impl<T: Scalar> Data<T> {
    /// An error divided by the largest |f|: what every test against a tolerance uses, and `relative_error`.
    fn relative(&self, e: f64) -> f64 {
        if self.fmax > 0.0 {
            e / self.fmax
        } else {
            0.0
        }
    }
}

impl<T: Scalar> Data<T> {
    /// Checks the options and samples, and scales the samples.
    fn new(z: &[T], f: &[T], options: &Options, cancel: Cancel) -> Result<Data<T>, AaaError> {
        let m = z.len();
        if f.len() != m {
            return Err(AaaError::Length { points: m, values: f.len() });
        }
        if !(options.tol >= 0.0 && options.tol < f64::INFINITY) {
            return Err(AaaError::Option("the tolerance must be a finite number >= 0"));
        }
        if options.clean_up.is_some_and(|t| !(t >= 0.0 && t < f64::INFINITY)) {
            return Err(AaaError::Option("the clean-up tolerance must be a finite number >= 0"));
        }
        if options.mmax == 0 {
            return Err(AaaError::Option("at least one support point is needed"));
        }
        if m < 2 {
            return Err(AaaError::TooFew);
        }
        pass(m, cancel, |index| if z[index].finite() && f[index].finite() { Ok(()) } else { Err(AaaError::NotFinite { index }) })?;
        if let Some((first, second)) = duplicate(z, cancel)? {
            return Err(AaaError::Duplicate { first, second });
        }
        cancelled(cancel)?;
        let ez = scale_of(z);
        cancelled(cancel)?;
        let ef = scale_of(f);
        let mut d = Data { z: filled(m, T::default())?, f: filled(m, T::default())?, ez, ef, fmax: 0.0 };
        pass(m, cancel, |i| {
            d.z[i] = z[i].ldexp(-ez);
            d.f[i] = f[i].ldexp(-ef);
            d.fmax = d.fmax.max(d.f[i].abs());
            Ok(())
        })?;
        Ok(d)
    }

    /// The clean-up: the support points nearest to spurious poles are taken out once, and the weights solved again.
    fn clean(&self, now: Step<T>, options: &Options, work: &mut Vec<T>, cancel: Cancel) -> Result<(Step<T>, CleanUp), AaaError> {
        let (Some(tol), true) = (options.clean_up, now.kept.len() > 1) else {
            return Ok((now, CleanUp::NotRun));
        };
        let poles = match now.r.poles(cancel) {
            Ok(p) => p.list,
            Err(AaaError::NoConvergence | AaaError::Range) => return Ok((now, CleanUp::Failed)),
            Err(e) => return Err(e),
        };
        let mut drop = vec![false; now.kept.len()];
        let mut found = 0;
        for p in &poles {
            // (the distance to the nearest sample is the least of those to the chunks)
            let mut most = 0.0f64;
            for z in self.z.chunks(CHUNK) {
                cancelled(cancel)?;
                most = most.max(now.r.influence(p, z));
            }
            if self.relative(most) <= tol {
                found += 1;
                drop[p.support] = true;
            }
        }
        if found == 0 {
            return Ok((now, CleanUp::Clean));
        }
        let mut left: Vec<usize> = (0..now.kept.len()).filter(|&j| !drop[j]).map(|j| now.kept[j]).collect();
        if left.is_empty() {
            left.push(now.kept[0]);
        }
        let mut e = filled(self.z.len(), 0.0)?;
        let after = self.solve(&left, work, &mut e, cancel)?;
        if self.relative(after.worst) > options.tol.max(self.relative(now.worst)) + found as f64 * tol {
            Ok((now, CleanUp::Undone(found)))
        } else {
            Ok((after, CleanUp::Removed(found)))
        }
    }

    /// The same function for the data as they were given.
    fn finish(&self, z: &[T], f: &[T], now: Step<T>, errors: Vec<f64>, reached: bool, clean_up: CleanUp, tol: f64) -> Fit<T> {
        let Step { mut r, kept, dropped, worst, bound } = now;
        r.points = kept.iter().map(|&i| z[i]).collect();
        r.values = kept.iter().map(|&i| f[i]).collect();
        (r.ez, r.ef) = (self.ez, self.ef);
        let lift = |x: f64| ldexp(x, self.ef) + if self.ef < -900 && x > 0.0 { 1e-323 } else { 0.0 };
        Fit {
            r,
            support: kept,
            dropped,
            errors,
            max_error: ldexp(worst, self.ef),
            relative_error: self.relative(worst),
            error_bound: lift(bound),
            converged: self.relative(worst) <= tol,
            reached,
            clean_up,
        }
    }
}

/// The AAA approximation of the samples (z_i, f_i).
pub fn aaa<T: Scalar>(z: &[T], f: &[T], options: Options, cancel: Cancel) -> Result<Fit<T>, AaaError> {
    let d = Data::new(z, f, &options, cancel)?;
    let m = z.len();
    let mmax = options.mmax.min(m.div_ceil(2));

    // the mean, as the approximation before the first step; summed in blocks
    let sum = d.f.chunks(1024).map(|c| c.iter().fold(T::default(), |s, x| s + *x)).fold(T::default(), |s, x| s + x);
    let mean = sum.scale(1.0 / m as f64);
    let mut e: Vec<f64> = filled(m, 0.0)?;
    pass(m, cancel, |i| {
        e[i] = error(d.f[i], mean);
        Ok(())
    })?;
    let mut taken = filled(m, false)?;
    let mut support: Vec<usize> = Vec::new();
    let mut errors = Vec::new();
    // (the largest matrix's room at once: grown step by step, the old one and pieces too small would lie beside the new one)
    let mut work = Vec::new();
    work.try_reserve_exact(mmax.checked_mul(m - mmax).ok_or(AaaError::Memory)?).map_err(|_| AaaError::Memory)?;
    let (now, reached) = loop {
        cancelled(cancel)?;
        // the first sample with the largest error
        let mut next = usize::MAX;
        for i in 0..m {
            if !taken[i] && (next == usize::MAX || e[i] > e[next]) {
                next = i;
            }
        }
        taken[next] = true;
        support.push(next);
        let now = d.solve(&support, &mut work, &mut e, cancel)?;
        errors.push(ldexp(now.worst, d.ef));
        let reached = d.relative(now.worst) <= options.tol;
        if reached || support.len() >= mmax {
            break (now, reached);
        }
    };
    drop(e);
    let (now, clean_up) = d.clean(now, &options, &mut work, cancel)?;
    Ok(d.finish(z, f, now, errors, reached, clean_up, options.tol))
}

/// The clean-up alone, for an approximant of the samples with the support points `support` (indices of samples) and these
/// weights: what `aaa` does with `options` after its steps. `errors` of the result is empty, `mmax` isn't used.
pub fn clean_up<T: Scalar>(z: &[T], f: &[T], support: &[usize], weights: &[T], options: Options, cancel: Cancel) -> Result<Fit<T>, AaaError> {
    let d = Data::new(z, f, &options, cancel)?;
    if weights.len() != support.len() {
        return Err(AaaError::Length { points: support.len(), values: weights.len() });
    }
    let mut taken = filled(z.len(), false)?;
    for (index, (&s, w)) in support.iter().zip(weights).enumerate() {
        if s >= z.len() || !w.finite() {
            return Err(AaaError::NotFinite { index });
        }
        if std::mem::replace(&mut taken[s], true) {
            return Err(AaaError::Duplicate { first: support.iter().position(|&t| t == s).unwrap_or(0), second: index });
        }
    }
    let (r, kept, dropped) = d.rational(support, weights);
    if kept.is_empty() {
        return Err(AaaError::NoWeight);
    }
    let mut e = filled(z.len(), 0.0)?;
    let (worst, bound) = d.errors(&r, &mut e, cancel)?;
    drop(e);
    let reached = d.relative(worst) <= options.tol;
    let (now, clean_up) = d.clean(Step { r, kept, dropped, worst, bound }, &options, &mut Vec::new(), cancel)?;
    Ok(d.finish(z, f, now, Vec::new(), reached, clean_up, options.tol))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scalar::C64;

    #[test]
    fn no_value_is_infinitely_wrong() {
        assert_eq!(error(1.0, f64::NAN), f64::INFINITY);
        assert_eq!(error(1.0, f64::INFINITY), f64::INFINITY);
        assert_eq!(error(C64::ONE, C64::new(0.0, f64::NAN)), f64::INFINITY);
        assert_eq!(error(1.0, 3.0), 2.0);
    }
}
