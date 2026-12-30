//! Fast Hankel transform on logarithmic grids: Talman; Hamilton, Appendix B (SPEC.md section 5).

use crate::error::{all_finite, finite, poll, Cancel, Error};
use crate::fft::{mul, Fft};
use crate::special::{hankel_multiplier, C};
use crate::transform::Transform;
use std::f64::consts::{LN_2, PI};

/// Largest size of an order here. The logarithms of the gamma functions are about `mu ln mu`, their difference for a bias q only `q ln mu`:
/// at 1e6 about 1e-9 of a multiplier is lost.
const ORDER_MAX: f64 = 1e6;

/// So many samples are worked on between two cancel checks.
const BLOCK: usize = 1 << 18;

fn check(dln: f64, mu: f64, offset: f64, bias: f64) -> Result<(), Error> {
    if ![dln, mu, offset, bias].iter().all(|x| x.is_finite()) {
        return Err(Error::NonFinite);
    }
    // (the phases are multiples of 1/dln: with a smaller step no more than about seven digits of them are left; and squares of dln are formed)
    if !(1e-8..=1e150).contains(&dln) {
        return Err(Error::Domain("dln must lie in [1e-8, 1e150]"));
    }
    if mu.abs() > ORDER_MAX {
        return Err(Error::Domain("the order must lie in [-1e6, 1e6]"));
    }
    if bias.abs() > 1000.0 {
        return Err(Error::Domain("the bias must lie in [-1000, 1000]"));
    }
    Ok(())
}

/// `int a(r) J_mu(kr) k dr` for samples on a logarithmic grid, and its inverse on periodic samples.
#[derive(Debug, Clone)]
pub struct Fftlog {
    dln: f64,
    offset: f64,
    bias: f64,
    fft: Fft,
    /// u_m, m = 0..n/2
    u: Vec<C>,
    /// the mean may be lost (`without_the_mean`), and is in `forward`
    lenient: bool,
    pole: bool,
}

impl Fftlog {
    /// `r_j = r_c e^((j-jc) dln)`, `k_j = e^offset / r_(n-1-j)`, `jc = (n-1)/2`; power law bias `(kr)^bias`.
    pub fn new(n: usize, dln: f64, mu: f64, offset: f64, bias: f64, cancel: Cancel<'_>) -> Result<Fftlog, Error> {
        check(dln, mu, offset, bias)?;
        Fftlog::make(n, dln, mu, offset, bias, false, cancel)
    }

    /// As `new`, but a multiplier at frequency 0 that is infinite or zero loses that frequency in place of `Error::Singular`: the mean of the
    /// biased samples. `singular` tells for which direction that happened. SciPy's `fht` and `ifht` do the same, with a warning.
    pub fn without_the_mean(n: usize, dln: f64, mu: f64, offset: f64, bias: f64, cancel: Cancel<'_>) -> Result<Fftlog, Error> {
        Fftlog::make(n, dln, mu, offset, bias, true, cancel)
    }

    fn make(n: usize, dln: f64, mu: f64, offset: f64, bias: f64, lenient: bool, cancel: Cancel<'_>) -> Result<Fftlog, Error> {
        check(dln, mu, offset, bias)?;
        if n == 0 {
            return Err(Error::Length);
        }
        let (mut u, mut pole) = (Vec::with_capacity(n / 2 + 1), false);
        // an order far below 0 makes each multiplier a loop of its own
        let often = if mu < -100.0 { 1 } else { 1024 };
        for m in 0..=n / 2 {
            if m % often == 0 {
                poll(cancel)?;
            }
            let y = 2.0 * PI * (m as f64 / n as f64) / dln;
            let multiplier = hankel_multiplier(mu, bias, y);
            if lenient && m == 0 && multiplier == Err(Error::Singular) {
                pole = true;
                u.push((0.0, 0.0));
                continue;
            }
            let mut v = match multiplier? {
                None => (0.0, 0.0),
                Some((ln_abs, phase)) => {
                    let (s, c) = (phase + y * (LN_2 - offset)).sin_cos();
                    let a = finite(ln_abs.exp())?;
                    (a * c, a * s)
                }
            };
            if m == 0 || 2 * m == n {
                // (175): only the real part acts at the highest frequency
                let size = v.0.hypot(v.1);
                v = (if v.0.abs() <= 1e-13 * size { 0.0 } else { v.0 }, 0.0);
            }
            u.push(v);
        }
        Ok(Fftlog { dln, offset, bias, fft: Fft::new(n, cancel)?, u, lenient, pole })
    }

    pub fn len(&self) -> usize {
        self.fft.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Whether `forward` and `inverse` lose the mean (`without_the_mean`).
    pub fn singular(&self) -> (bool, bool) {
        (self.pole, !self.pole && self.u[0].0 == 0.0)
    }

    fn centred(&self, j: usize) -> f64 {
        (j as f64 - 0.5 * (self.len() - 1) as f64) * self.dln
    }

    fn apply(&self, a: &[f64], inverse: bool, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        let n = self.len();
        if a.len() != n {
            return Err(Error::Length);
        }
        let mut x: Vec<C> = a.iter().map(|&v| (v, 0.0)).collect();
        self.fft.forward(&mut x, cancel)?;
        for m in 0..n {
            if m % BLOCK == 0 {
                poll(cancel)?;
            }
            let (i, conj) = if m <= n / 2 { (m, 1.0) } else { (n - m, -1.0) };
            let (re, im) = (self.u[i].0, conj * self.u[i].1);
            x[m] = if inverse {
                // a_m = sum c_m / conj(u_m) ... : (179), (181)
                let s = re * re + im * im;
                if re == 0.0 && im == 0.0 {
                    if !(self.lenient && m == 0) {
                        return Err(Error::Singular);
                    }
                    (0.0, 0.0)
                } else if (1e-280..=1e280).contains(&s) {
                    mul(x[m], (re / s, im / s))
                } else {
                    // the squares are out of range, or have lost digits: divided by the larger part first
                    let size = f64::max(re.abs(), im.abs());
                    let (re, im) = (re / size, im / size);
                    let s = re * re + im * im;
                    let y = mul(x[m], (re / s, im / s));
                    (y.0 / size, y.1 / size)
                }
            } else {
                mul(x[m], (re, im))
            };
        }
        self.fft.forward(&mut x, cancel)?;
        poll(cancel)?;
        let w = 1.0 / n as f64;
        // sum_m x_m e^(-2 pi i m (j+1)/n)
        Ok((0..n).map(|j| x[(j + 1) % n].0 * w).collect())
    }

    /// Samples of `A(k)` from samples of `a(r)`.
    pub fn forward(&self, a: &[f64], cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        self.checked(a, false, cancel)
    }

    /// Samples of `a(r)` from samples of `A(k)`: undoes `forward`, with an error of about `eps max(a r^-q) r^q`.
    pub fn inverse(&self, a: &[f64], cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        self.checked(a, true, cancel)
    }

    fn checked(&self, a: &[f64], inverse: bool, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        all_finite(a)?;
        let c = self.unchecked(a, inverse, cancel)?;
        all_finite(&c)?;
        Ok(c)
    }

    /// `forward`, or `inverse`, where NaN and infinity in the samples or from an overflow are no error but go on into the result:
    /// one of them among the biased samples makes every value NaN.
    pub fn unchecked(&self, a: &[f64], inverse: bool, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        let bias = if inverse { self.bias } else { -self.bias };
        let (before, after) = if inverse { (self.offset, 0.0) } else { (0.0, self.offset) };
        let weigh = |v: &mut [f64], shift: f64| -> Result<(), Error> {
            if bias != 0.0 {
                for (j, v) in v.iter_mut().enumerate() {
                    if j % BLOCK == 0 {
                        poll(cancel)?;
                    }
                    *v *= (bias * (self.centred(j) + shift)).exp();
                }
            }
            Ok(())
        };
        let mut b = a.to_vec();
        weigh(&mut b, before)?;
        if all_finite(&b).is_err() {
            b.fill(f64::NAN);
            return Ok(b);
        }
        let mut c = self.apply(&b, inverse, cancel)?;
        weigh(&mut c, after)?;
        Ok(c)
    }
}

/// The value of `offset = ln(k_c r_c)` nearest to `initial` that makes the highest multiplier real: Hamilton (186).
pub fn low_ringing_offset(dln: f64, mu: f64, initial: f64, bias: f64) -> Result<f64, Error> {
    check(dln, mu, initial, bias)?;
    let Some((_, phase)) = hankel_multiplier(mu, bias, PI / dln)? else {
        return Err(Error::Singular);
    };
    let x = LN_2 + phase * dln / PI;
    Ok(x + dln * ((initial - x) / dln).round())
}

/// `(r_0, dln)` of a geometric grid, or `NotLogarithmic` if `ln r` of a point is off the straight line from the
/// first to the last point by more than `1e-6` of the mean step plus rounding.
pub fn log_grid(r: &[f64]) -> Result<(f64, f64), Error> {
    all_finite(r)?;
    let (Some(&first), Some(&last)) = (r.first(), r.last()) else {
        return Err(Error::Length);
    };
    if r.len() < 2 {
        return Err(Error::Length);
    }
    if first <= 0.0 || r.windows(2).any(|w| w[1] <= w[0]) {
        return Err(Error::NotLogarithmic);
    }
    let dln = (last.ln() - first.ln()) / (r.len() - 1) as f64;
    for (j, &x) in r.iter().enumerate() {
        let off = x.ln() - (first.ln() + j as f64 * dln);
        // `!(<=)`: a NaN from ln of a negative number is refused
        if !(off.abs() <= 1e-6 * dln + 1e-14 * (1.0 + first.ln().abs() + last.ln().abs())) {
            return Err(Error::NotLogarithmic);
        }
    }
    Ok((first, dln))
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LogOptions {
    /// Exponent q of the power law bias.
    pub bias: f64,
    /// `ln(k_c r_c)`.
    pub offset: f64,
    /// Move `offset` to the nearest low-ringing value.
    pub low_ringing: bool,
    /// Points added at each end by power laws.
    pub pad: usize,
    /// `aliasing` is set when an end value over the largest value (both biased) exceeds this.
    pub alias_tol: f64,
}

impl Default for LogOptions {
    fn default() -> Self {
        LogOptions { bias: 0.0, offset: 0.0, low_ringing: true, pad: 0, alias_tol: 1e-6 }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct LogTransform {
    /// The new grid (k for `log_transform`, r for `log_inverse`), increasing, same ratio.
    pub grid: Vec<f64>,
    pub values: Vec<f64>,
    /// The offset used.
    pub offset: f64,
    /// Biased end values over the largest biased value, input side (after padding).
    pub in_ends: f64,
    /// The same on the output side.
    pub out_ends: f64,
    /// `in_ends` or `out_ends` above `alias_tol`: periodic images may pollute the result.
    pub aliasing: bool,
}

/// Ends over maximum of `a_j e^(slope j)`.
fn ends(a: &[f64], slope: f64) -> f64 {
    let mid = 0.5 * a.len() as f64;
    let mut top = 0.0_f64;
    let at = |j: usize, v: f64| v.abs() * (slope * (j as f64 - mid)).exp();
    for (j, &v) in a.iter().enumerate() {
        top = top.max(at(j, v));
    }
    match (a.first(), a.last()) {
        (Some(&x), Some(&y)) if top > 0.0 => at(0, x).max(at(a.len() - 1, y)) / top,
        _ => 0.0,
    }
}

/// Lengthen by `pad` at both ends with the power law through the last two samples (0 if their signs differ).
fn extend(a: &[f64], pad: usize) -> Result<Vec<f64>, Error> {
    let n = a.len();
    let ratio = |x: f64, y: f64| if x * y > 0.0 || (x != 0.0 && x.signum() == y.signum() && y != 0.0) { x / y } else { 0.0 };
    let left = ratio(a[0], a[1]);
    let right = ratio(a[n - 1], a[n - 2]);
    let mut out = vec![0.0; n + 2 * pad];
    out[pad..pad + n].copy_from_slice(a);
    for i in 0..pad {
        out[pad - 1 - i] = out[pad - i] * left;
        out[pad + n + i] = out[pad + n + i - 1] * right;
    }
    all_finite(&out)?;
    Ok(out)
}

/// Shared by both directions: `values` on the grid `start e^(j dln)`.
fn run(t: Transform, start: f64, dln: f64, values: &[f64], opt: &LogOptions, inverse: bool, cancel: Cancel<'_>) -> Result<LogTransform, Error> {
    let form = t.form()?;
    let n = values.len();
    if n < 2 {
        return Err(Error::Length);
    }
    all_finite(values)?;
    if !opt.alias_tol.is_finite() || !start.is_finite() {
        return Err(Error::NonFinite);
    }
    if start <= 0.0 {
        return Err(Error::Domain("the grid must be positive"));
    }
    let total = opt.pad.checked_mul(2).and_then(|p| p.checked_add(n)).ok_or(Error::TooLarge)?;
    let offset = if opt.low_ringing { low_ringing_offset(dln, form.nu, opt.offset, opt.bias)? } else { opt.offset };
    let plan = Fftlog::new(total, dln, form.nu, offset, opt.bias, cancel)?;
    // F(x) = c k^(a-1) int f r^p J k dr, k = kscale x
    let scale = if inverse { form.kscale } else { 1.0 };
    let ln0 = start.ln() + scale.ln();
    let span = (n - 1) as f64 * dln;
    let far = |x: f64| !(x.abs() < 690.0);
    let ln_new = offset - ln0 - span;
    if far(ln0) || far(ln0 + span) || far(ln_new) || far(ln_new + span) {
        return Err(Error::Domain("the grid or its image leaves the range of f64"));
    }
    let x = |j: usize| ln0 + j as f64 * dln;
    let y = |j: usize| ln_new + j as f64 * dln;
    let mut a: Vec<f64> = if inverse {
        values.iter().enumerate().map(|(j, v)| v * ((1.0 - form.a) * x(j)).exp() / form.c).collect()
    } else {
        values.iter().enumerate().map(|(j, v)| v * (form.p * x(j)).exp()).collect()
    };
    all_finite(&a)?;
    poll(cancel)?;
    if opt.pad > 0 {
        a = extend(&a, opt.pad)?;
    }
    let b = if inverse { plan.inverse(&a, cancel)? } else { plan.forward(&a, cancel)? };
    // the biased sequences are the periodic ones
    let slope = opt.bias * dln * if inverse { 1.0 } else { -1.0 };
    poll(cancel)?;
    let in_ends = ends(&a, slope);
    poll(cancel)?;
    let out_ends = ends(&b, -slope);
    let (mut grid, mut out) = (Vec::with_capacity(n), Vec::with_capacity(n));
    for (j, v) in b[opt.pad..opt.pad + n].iter().enumerate() {
        if j % BLOCK == 0 {
            poll(cancel)?;
        }
        if inverse {
            grid.push(y(j).exp());
            out.push(v * (-form.p * y(j)).exp());
        } else {
            grid.push(y(j).exp() / form.kscale);
            out.push(form.c * v * ((form.a - 1.0) * y(j)).exp());
        }
    }
    all_finite(&out)?;
    Ok(LogTransform { grid, values: out, offset, in_ends, out_ends, aliasing: !(in_ends <= opt.alias_tol && out_ends <= opt.alias_tol) })
}

/// A transform of samples `f(r0 e^(j dln))`.
pub fn log_transform(t: Transform, r0: f64, dln: f64, f: &[f64], options: &LogOptions, cancel: Cancel<'_>) -> Result<LogTransform, Error> {
    run(t, r0, dln, f, options, false, cancel)
}

/// Undoes `log_transform` with the same transform and options: samples `F(k0 e^(j dln))` to f. Without padding f comes back with an
/// error of about `eps max(f r^(p-q)) / r^(p-q)` (SPEC.md section 5): on a wide grid no digit may be left at small r, and `aliasing` does
/// not show it. With padding the ends of the transform were cut off and f comes back only approximately.
pub fn log_inverse(t: Transform, k0: f64, dln: f64, values: &[f64], options: &LogOptions, cancel: Cancel<'_>) -> Result<LogTransform, Error> {
    run(t, k0, dln, values, options, true, cancel)
}
