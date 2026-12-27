//! Weighted windows. A value's weight changes whenever the window moves, so every window is computed on its own.
use crate::num::{Dd, Exact, Real, Xd};
use crate::slide::{certain, error, exact_sum, largest, matters, within};
use crate::{Error, Infinite, Missing, Options, Poll, CHUNK};

/// W = sum of the weights of the values in the window, m = weighted mean, n = number of values with a weight other than 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WeightedStat {
    /// sum of w x
    Sum,
    /// sum of w x / W; NaN if W is exactly 0
    Mean,
    /// (sum of w (x-m)^2 / W) n/(n - ddof); weights >= 0
    Var { ddof: usize },
    Std { ddof: usize },
}

/// Row i = 0, step, 2 step, ...: weights[k] belongs to input row i - before + k; positions outside the input are left out.
/// `min_periods` counts the values that aren't missing, whatever their weight. O(rows * weights.len()).
pub fn weighted(x: &[f64], weights: &[f64], before: usize, step: usize, stat: WeightedStat, opts: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    if step == 0 {
        return Err(Error::Step);
    }
    let spread = matches!(stat, WeightedStat::Var { .. } | WeightedStat::Std { .. });
    let mut poll = Poll::new(&mut *cancel, u64::MAX);
    // (of the caller's weights: SPEC.md promises exact sums then for every window, whichever weights fall on a value)
    let mut negative = false;
    for (k, c) in weights.chunks(CHUNK).enumerate() {
        poll.work(c.len())?;
        if let Some(i) = c.iter().position(|w| !w.is_finite() || (spread && *w < 0.0)) {
            return Err(Error::Weight { index: k * CHUNK + i });
        }
        negative |= c.iter().any(|w| *w < 0.0);
    }
    let mut plain = within(weights, 100, 100, &mut poll)?;
    for c in x.chunks(CHUNK) {
        poll.work(c.len())?;
        plain &= c.iter().all(|v| !v.is_finite() || *v == 0.0 || (2f64.powi(-250) <= v.abs() && v.abs() <= 2f64.powi(250)));
    }
    // Whether the rounding errors of a sum can hide that it overflows
    let risky = !plain && !negative && stat == WeightedStat::Sum && {
        let n = x.len().min(weights.len()) as f64;
        matters(error(Xd::of(largest(x, &mut poll)?).mul(Xd::of(largest(weights, &mut poll)?)), n * (3.0 * n + 7.0)))
    };
    let how = How { stat, negative, risky };
    let poll = Poll::new(cancel, opts.max_work);
    if plain {
        run::<Dd>(x, weights, before, step, how, opts, poll)
    } else {
        run::<Xd>(x, weights, before, step, how, opts, poll)
    }
}

/// What holds for the whole call
#[derive(Clone, Copy)]
struct How {
    stat: WeightedStat,
    /// Some weight is negative: the sums are exact
    negative: bool,
    /// No weight is, and rounding errors can hide an overflow
    risky: bool,
}

fn run<R: Real>(x: &[f64], weights: &[f64], before: usize, step: usize, how: How, opts: &Options, mut poll: Poll) -> Result<Vec<f64>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(x.len().div_ceil(step)).map_err(|_| Error::Memory)?;
    for i in (0..x.len()).step_by(step) {
        poll.work(1)?;
        // the part of the window inside the input
        let skip = before.saturating_sub(i).min(weights.len());
        let from = (i + skip).saturating_sub(before).min(x.len());
        let (w, v) = (&weights[skip..], &x[from..]);
        let len = w.len().min(v.len());
        out.push(window::<R>(&v[..len], &w[..len], how, opts, &mut poll)?);
    }
    Ok(out)
}

fn window<R: Real>(x: &[f64], w: &[f64], how: How, opts: &Options, poll: &mut Poll) -> Result<f64, Error> {
    let How { stat, negative, risky } = how;
    let (mut values, mut missing, mut plus, mut minus, mut n) = (0usize, false, false, false, 0usize);
    // the centre: the finite value of the largest weight
    let (mut centre, mut most) = (0.0, 0.0);
    for (x, w) in x.chunks(CHUNK).zip(w.chunks(CHUNK)) {
        poll.work(x.len())?;
        for (&x, &w) in x.iter().zip(w) {
            if x.is_nan() || (x.is_infinite() && opts.infinite == Infinite::AsMissing) {
                missing = true;
                continue;
            }
            values += 1;
            if w == 0.0 {
                continue;
            }
            n += 1;
            if x.is_infinite() {
                plus |= (x > 0.0) == (w > 0.0);
                minus |= (x > 0.0) != (w > 0.0);
            } else if w > most {
                (centre, most) = (x, w);
            }
        }
    }
    if x.len() < opts.min_rows || values < opts.min_periods || (missing && opts.missing == Missing::Propagate) {
        return Ok(f64::NAN);
    }
    let spread = matches!(stat, WeightedStat::Var { .. } | WeightedStat::Std { .. });
    if spread && (plus || minus) || plus && minus {
        return Ok(f64::NAN);
    }
    let (mut s0, mut s1, mut s2) = (R::ZERO, R::ZERO, R::ZERO);
    // (weights of both signs can cancel beyond any fixed precision; a variance has none)
    let mut signed = negative.then(|| (Exact::new(), Exact::new()));
    for (x, w) in x.chunks(CHUNK).zip(w.chunks(CHUNK)) {
        poll.work(x.len())?;
        for (&x, &w) in x.iter().zip(w) {
            if x.is_nan() || w == 0.0 || (x.is_infinite() && opts.infinite == Infinite::AsMissing) {
                continue;
            }
            let r = R::of(w);
            if let Some((of_w, of_wx)) = &mut signed {
                of_w.add(w, 1.0);
                if x.is_finite() {
                    of_wx.add(w, x);
                }
                continue;
            }
            s0 = s0.add(r);
            if x.is_infinite() {
                continue;
            }
            if spread {
                let d = R::diff(x, centre);
                let wd = r.mul(d);
                s1 = s1.add(wd);
                s2 = s2.add(wd.mul(d));
            } else {
                s1 = s1.add(r.mul(R::of(x)));
            }
        }
        // (carried, so that a window may have any number of rows)
        if let Some((of_w, of_wx)) = &mut signed {
            of_w.tidy();
            of_wx.tidy();
        }
    }
    if let Some((of_w, of_wx)) = signed {
        (s0, s1) = (of_w.total(), of_wx.total());
    }
    let inf = if plus { f64::INFINITY } else { f64::NEG_INFINITY };
    let ddof = match stat {
        WeightedStat::Sum if plus || minus => return Ok(inf),
        WeightedStat::Sum => {
            let v = s1.to_f64();
            if v.is_finite() && !risky {
                return Ok(v);
            }
            // The window's own bound: the largest term
            let mut most = 0.0f64;
            for (x, w) in x.chunks(CHUNK).zip(w.chunks(CHUNK)) {
                poll.work(x.len())?;
                most = x.iter().zip(w).filter(|(x, _)| x.is_finite()).fold(most, |m, (x, w)| m.max((x * w).abs()));
            }
            let n = n as f64;
            // (a product that underflows can't matter: where the largest term is below 1 the sum is far from overflowing)
            if !negative && most.is_finite() && certain(s1.wide(), error(Xd::of(most), n * (3.0 * n + 7.0))) {
                return Ok(v);
            }
            // (no infinity is left here but the ones that count as missing)
            let terms = w.iter().zip(x).map(|(w, x)| if x.is_finite() { (*w, *x) } else { (0.0, 0.0) });
            return exact_sum(terms, poll);
        }
        _ if s0.is_zero() => return Ok(f64::NAN),
        WeightedStat::Mean if plus || minus => return Ok(if s0.positive() { inf } else { -inf }),
        // (0 over a negative W is not -0)
        WeightedStat::Mean if s1.is_zero() => return Ok(0.0),
        WeightedStat::Mean => return Ok(s1.div(s0).to_f64()),
        WeightedStat::Var { ddof } | WeightedStat::Std { ddof } => ddof,
    };
    if n == 1 && ddof == 1 && opts.single_is_zero {
        return Ok(0.0);
    }
    if n <= ddof {
        return Ok(f64::NAN);
    }
    let v = s0.mul(s2).sub(s1.mul(s1)).mul(R::of(n as f64)).div(s0.mul(s0).mul(R::of((n - ddof) as f64)));
    Ok(if matches!(stat, WeightedStat::Std { .. }) { v.sqrt() } else { v }.to_f64())
}
