//! Outliers: by the median, the mean, the quartiles, percentiles, Grubbs' test, the generalized extreme Studentized
//! deviate test, and moving windows.

use crate::basic::{mad_about, median_of, spread_of, MAD_SCALE};
use crate::dd::{ldexp, Exact};
use crate::moving::{means, medians, spans, Moments, Window};
use crate::quantile::{of_sorted, sorted};
use crate::tdist::t_upper_quantile;
use crate::{empty, room_for, sort_by, Cancel, Error, NanFlag};

/// How outliers are found.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Method {
    /// More than `factor` (3) scaled median absolute deviations from the median.
    Median,
    /// More than `factor` (3) standard deviations from the mean.
    Mean,
    /// More than `factor` (1.5) interquartile ranges outside the quartiles.
    Quartiles,
    /// Below the first or above the second percentile.
    Percentiles(f64, f64),
    /// Grubbs' test, repeated until it finds nothing; `factor` is its significance level (0.05).
    Grubbs,
    /// The generalized extreme Studentized deviate test for at most this many outliers (a tenth of the number of
    /// elements, rounded, by default); `factor` is its significance level (0.05).
    Gesd(Option<usize>),
    /// As `Median`, over each element's window.
    MovMedian(Window),
    /// As `Mean`, over each element's window.
    MovMean(Window),
}

/// The outliers, and the thresholds: one value each, or one for each element with a moving method.
#[derive(Debug, Clone, PartialEq)]
pub struct Outliers {
    pub flags: Vec<bool>,
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
    /// The median or mean the thresholds lie around; none for quartiles and percentiles.
    pub center: Option<Vec<f64>>,
}

/// Grubbs' two-sided critical value for n values at significance level alpha:
/// (n - 1)/sqrt(n) sqrt(t^2/(n - 2 + t^2)), t the upper alpha/(2n) point of the t distribution with n - 2 degrees of
/// freedom.
pub fn grubbs_critical(n: usize, alpha: f64) -> Result<f64, Error> {
    if n < 3 {
        return Err(Error::Argument("the test needs three values"));
    }
    if !(0.0..=1.0).contains(&alpha) {
        return Err(Error::Argument("the significance level must be between 0 and 1"));
    }
    let nf = n as f64;
    let r = (nf - 2.0).sqrt() / t_upper_quantile(alpha / (2.0 * nf), nf - 2.0)?;
    Ok((nf - 1.0) / nf.sqrt() / (1.0 + r * r).sqrt())
}

/// Sorted values, for the moments of any run of them in O(log n) steps.  A node's moments come from its own values
/// alone (their mean in two words), so a run keeps its digits whatever lies beside it.
struct Runs {
    v: Vec<(f64, usize)>,
    tree: Vec<Moments>,
    /// The same over 2^`SHIFT`, for runs with a value above `LARGE`; empty when there is none.
    small: Vec<Moments>,
    /// The same times 2^`RAISE`, for runs with no value above `TINY`; empty when there is none.
    raised: Vec<Moments>,
    size: usize,
}

/// Beyond this a difference, or its product with a root of n, could overflow.
const LARGE: f64 = 1e270;
const SHIFT: i32 = 64;
/// Below this the spread of values can be a subnormal number, which has few digits.
const TINY: f64 = 1e-250;
const RAISE: i32 = 200;

/// The moments of the values (over 2^`shift`) below each node of a binary tree, the leaves from `size` on.
fn moment_tree(v: &[(f64, usize)], size: usize, shift: i32, cancel: Cancel) -> Result<Vec<Moments>, Error> {
    let mut tree = empty(size, 2, MANY)?;
    while tree.len() < 2 * size {
        cancel.check()?;
        tree.resize((tree.len() + (1 << 16)).min(2 * size), Moments::default());
    }
    for (i, a) in v.iter().enumerate() {
        cancel.every(i)?;
        tree[size + i] = Moments::one(ldexp(a.0, -shift));
    }
    for i in (1..size).rev() {
        cancel.every(i)?;
        tree[i] = tree[2 * i].with(tree[2 * i + 1]);
    }
    Ok(tree)
}

const MANY: &str = "too many elements for this test";

impl Runs {
    fn new(x: &[f64], cancel: Cancel) -> Result<Runs, Error> {
        room_for::<Moments>(x.len().checked_next_power_of_two().ok_or(Error::TooLarge(MANY))?, 2, MANY)?;
        // (-0 as 0, for equal values stay in their order)
        let mut v: Vec<(f64, usize)> = x.iter().copied().enumerate().filter(|(_, a)| !a.is_nan()).map(|(i, a)| (a + 0.0, i)).collect();
        sort_by(&mut v, cancel, |a, b| a.0.total_cmp(&b.0))?;
        let top = v.iter().map(|a| a.0.abs()).filter(|a| a.is_finite()).fold(0.0, f64::max);
        let size = v.len().next_power_of_two();
        let tree = moment_tree(&v, size, 0, cancel)?;
        let small = if top > LARGE { moment_tree(&v, size, SHIFT, cancel)? } else { Vec::new() };
        let tiny = v.iter().any(|a| a.0 != 0.0 && a.0.abs() <= TINY);
        let raised = if tiny { moment_tree(&v, size, -RAISE, cancel)? } else { Vec::new() };
        Ok(Runs { v, tree, small, raised, size })
    }

    /// The moments of the values lo..hi over 2^shift, and the shift.
    fn moments(&self, lo: usize, hi: usize) -> (Moments, i32) {
        let large = |i: usize| self.v[i].0.abs() > LARGE;
        let tiny = |i: usize| self.v[i].0.abs() <= TINY;
        let (tree, shift) = if !self.small.is_empty() && hi > lo && (large(lo) || large(hi - 1)) {
            (&self.small, SHIFT)
        } else if !self.raised.is_empty() && hi > lo && tiny(lo) && tiny(hi - 1) {
            (&self.raised, -RAISE)
        } else {
            (&self.tree, 0)
        };
        let (mut l, mut r, mut m) = (lo + self.size, hi + self.size, Moments::default());
        while l < r {
            if l & 1 == 1 {
                m = m.with(tree[l]);
                l += 1;
            }
            if r & 1 == 1 {
                r -= 1;
                m = m.with(tree[r]);
            }
            l /= 2;
            r /= 2;
        }
        (m, shift)
    }

}

/// One step of the generalized extreme Studentized deviate test.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GesdStep {
    /// The element taken out at this step.
    pub index: usize,
    /// R_i, its distance from the mean over the standard deviation.
    pub statistic: f64,
    /// lambda_i.
    pub critical: f64,
}

/// The run of sorted values that is left while the farthest from the mean are taken out one by one.
struct Peel<'a> {
    runs: &'a Runs,
    lo: usize,
    hi: usize,
    /// The exact sum of the run's finite values.
    sum: Exact,
    alpha: f64,
}

impl<'a> Peel<'a> {
    fn new(runs: &'a Runs, alpha: f64, cancel: Cancel) -> Result<Peel<'a>, Error> {
        let mut sum = Exact::new();
        for (i, a) in runs.v.iter().enumerate() {
            cancel.every(i)?;
            if a.0.is_finite() {
                sum.add(a.0, false);
            }
        }
        Ok(Peel { runs, lo: 0, hi: runs.v.len(), sum, alpha })
    }

    /// Takes out the value farthest from the mean, an end of the run: the upper one on a tie, which is decided in exact
    /// arithmetic.  None when under three values are left, all are equal, or one is infinite.
    fn step(&mut self) -> Result<Option<GesdStep>, Error> {
        let (lo, hi) = (self.lo, self.hi);
        if hi - lo < 3 {
            return Ok(None);
        }
        let (m, shift) = self.runs.moments(lo, hi);
        let s = m.std();
        if !(s > 0.0 && s.is_finite()) {
            return Ok(None);
        }
        let critical = grubbs_critical(hi - lo, self.alpha)?;
        let (low, high) = (self.runs.v[lo], self.runs.v[hi - 1]);
        // (high - mean >= mean - low)
        let (value, index) = if self.sum.at_most_half_of(hi - lo, low.0, high.0) {
            self.hi -= 1;
            high
        } else {
            self.lo += 1;
            low
        };
        self.sum.add(value, true);
        Ok(Some(GesdStep { index, statistic: m.above(ldexp(value, -shift)).abs() / s, critical }))
    }
}

fn gesd_steps(runs: &Runs, r: usize, alpha: f64, cancel: Cancel) -> Result<Vec<GesdStep>, Error> {
    let mut left = Peel::new(runs, alpha, cancel)?;
    let mut out = Vec::new();
    while out.len() < r {
        cancel.every(out.len())?;
        let Some(s) = left.step()? else { break };
        out.push(s);
    }
    Ok(out)
}

/// The steps of the generalized extreme Studentized deviate test for up to `r` outliers (NaN left out): fewer when
/// under three values, or only equal ones, are left.  The number of outliers is the last step whose statistic is
/// above its critical value.
pub fn gesd_table(x: &[f64], r: usize, alpha: f64, cancel: Cancel) -> Result<Vec<GesdStep>, Error> {
    if !(0.0..=1.0).contains(&alpha) {
        return Err(Error::Argument("the significance level must be between 0 and 1"));
    }
    gesd_steps(&Runs::new(x, cancel)?, r, alpha, cancel)
}

/// factor times the spread d; a factor of 0 leaves no room, also beside an infinite spread.
fn room_beside(factor: f64, d: f64) -> f64 {
    if factor == 0.0 && !d.is_nan() { 0.0 } else { factor * d }
}

fn thresholds(x: &[f64], c: Vec<f64>, d: Vec<f64>, factor: f64) -> Outliers {
    let w = |d: f64| room_beside(factor, d);
    let lower: Vec<f64> = c.iter().zip(&d).map(|(c, &d)| c - w(d)).collect();
    let upper: Vec<f64> = c.iter().zip(&d).map(|(c, &d)| c + w(d)).collect();
    flagged(x, lower, upper, Some(c))
}

fn flagged(x: &[f64], lower: Vec<f64>, upper: Vec<f64>, center: Option<Vec<f64>>) -> Outliers {
    let one = lower.len() == 1;
    let flags = x
        .iter()
        .enumerate()
        .map(|(i, &v)| {
            let k = if one { 0 } else { i };
            v < lower[k] || v > upper[k]
        })
        .collect();
    Outliers { flags, lower, upper, center }
}

fn find(x: &[f64], method: Method, factor: Option<f64>, samples: Option<&[f64]>, cancel: Cancel) -> Result<Outliers, Error> {
    let known = || -> Vec<f64> { x.iter().copied().filter(|v| !v.is_nan()).collect() };
    Ok(match method {
        Method::Median => {
            let mut v = known();
            let c = median_of(&mut v);
            let d = MAD_SCALE * mad_about(&mut v, c);
            thresholds(x, vec![c], vec![d], factor.unwrap_or(3.0))
        }
        Method::Mean => {
            let s = spread_of(&known());
            thresholds(x, vec![s.mean], vec![s.std], factor.unwrap_or(3.0))
        }
        Method::Quartiles => {
            let s = sorted(x, cancel)?;
            let q = |p| of_sorted(&s, p);
            let (a, b) = (q(0.25), q(0.75));
            let w = room_beside(factor.unwrap_or(1.5), b - a);
            flagged(x, vec![a - w], vec![b + w], None)
        }
        Method::Percentiles(p, q) => {
            if !(0.0 <= p && p < q && q <= 100.0) {
                return Err(Error::Argument("the percentiles must be two increasing values between 0 and 100"));
            }
            if factor.is_some() {
                return Err(Error::Argument("the percentiles take no threshold factor"));
            }
            let s = sorted(x, cancel)?;
            let at = |p: f64| vec![of_sorted(&s, p / 100.0)];
            flagged(x, at(p), at(q), None)
        }
        Method::Grubbs | Method::Gesd(_) => tests(x, method, factor.unwrap_or(0.05), cancel)?,
        Method::MovMedian(w) => {
            let s = spans(x.len(), w, samples)?;
            let (c, mut d) = medians(x, &s, None, NanFlag::Omit, true, cancel)?;
            d.iter_mut().for_each(|v| *v *= MAD_SCALE);
            thresholds(x, c, d, factor.unwrap_or(3.0))
        }
        Method::MovMean(w) => {
            let s = spans(x.len(), w, samples)?;
            let (c, d) = means(x, &s, NanFlag::Omit, cancel)?;
            thresholds(x, c, d, factor.unwrap_or(3.0))
        }
    })
}

fn tests(x: &[f64], method: Method, alpha: f64, cancel: Cancel) -> Result<Outliers, Error> {
    if !(0.0..=1.0).contains(&alpha) {
        return Err(Error::Argument("the significance level must be between 0 and 1"));
    }
    // (at level 0 the critical value is the largest that a statistic can have, and rounding must not decide)
    let beyond = |statistic: f64, critical: f64| alpha > 0.0 && statistic > critical;
    let mut flags = vec![false; x.len()];
    let runs = Runs::new(x, cancel)?;
    let (mut lo, mut hi) = (0, runs.v.len());
    let gone: Vec<usize> = if let Method::Gesd(most) = method {
        if most == Some(0) {
            return Err(Error::Argument("the largest number of outliers must be positive"));
        }
        let steps = gesd_steps(&runs, most.unwrap_or((x.len() + 5) / 10), alpha, cancel)?;
        let k = steps.iter().rposition(|s| beyond(s.statistic, s.critical)).map_or(0, |k| k + 1);
        steps[..k].iter().map(|s| s.index).collect()
    } else {
        // (one step at a time, up to the first that isn't significant)
        let mut gone = Vec::new();
        let mut left = Peel::new(&runs, alpha, cancel)?;
        while let Some(s) = left.step()? {
            cancel.every(gone.len())?;
            if !beyond(s.statistic, s.critical) {
                break;
            }
            gone.push(s.index);
        }
        gone
    };
    gone.iter().for_each(|&i| flags[i] = true);
    // (what is left is a run of the sorted values)
    while lo < hi && flags[runs.v[lo].1] {
        lo += 1;
    }
    while hi > lo && flags[runs.v[hi - 1].1] {
        hi -= 1;
    }
    let (m, shift) = runs.moments(lo, hi);
    let w = if hi - lo >= 3 { grubbs_critical(hi - lo, alpha)? * m.std() } else { f64::NAN };
    // (the thresholds from both words of the center)
    let at = |w: f64| vec![ldexp(m.mean() + (m.low() + w), shift)];
    Ok(Outliers { flags, lower: at(-w), upper: at(w), center: Some(at(0.0)) })
}

/// Which elements are outliers, and the thresholds.  NaN is left out and never an outlier.
pub fn is_outlier(
    x: &[f64], method: Method, factor: Option<f64>, samples: Option<&[f64]>, cancel: Cancel,
) -> Result<Outliers, Error> {
    if factor.is_some_and(|f| !(f >= 0.0 && f.is_finite())) {
        return Err(Error::Argument("the threshold factor must be nonnegative and finite"));
    }
    if samples.is_some() {
        // (they matter to the moving methods only, but must be right)
        crate::moving::check_samples(samples.unwrap_or(&[]), x.len())?;
    }
    let mut r = find(x, method, factor, samples, cancel)?;
    // (the two tests scale by themselves)
    if !matches!(method, Method::Grubbs | Method::Gesd(_)) && x.iter().any(|v| v.is_finite() && v.abs() > LARGE)
        && r.lower.iter().chain(&r.upper).any(|v| !v.is_finite())
    {
        // (a difference may have overflowed: those thresholds, and the comparisons with them, again on smaller data;
        // everything else keeps its digits)
        let y: Vec<f64> = x.iter().map(|&v| ldexp(v, -SHIFT)).collect();
        let s = find(&y, method, factor, samples, cancel)?;
        let one = r.lower.len() == 1;
        for (i, f) in r.flags.iter_mut().enumerate() {
            let k = if one { 0 } else { i };
            let below = if r.lower[k].is_finite() { x[i] < r.lower[k] } else { y[i] < s.lower[k] };
            *f = below || if r.upper[k].is_finite() { x[i] > r.upper[k] } else { y[i] > s.upper[k] };
        }
        let again = |v: &mut [f64], u: &[f64]| {
            v.iter_mut().zip(u).filter(|(v, _)| !v.is_finite()).for_each(|(v, &u)| *v = ldexp(u, SHIFT));
        };
        again(&mut r.lower, &s.lower);
        again(&mut r.upper, &s.upper);
        if let (Some(c), Some(d)) = (&mut r.center, &s.center) {
            again(c, d);
        }
    }
    Ok(r)
}
