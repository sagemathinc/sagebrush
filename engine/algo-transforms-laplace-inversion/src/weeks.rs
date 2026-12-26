//! Weeks' method: a series of Laguerre functions whose coefficients come from F on a circle.

use crate::{c64, damped, eval, split_delay, Error, Inversion, Options, Status, C64};
use std::f64::consts::PI;

/// f(t) = e^(sigma t) sum_{n<N} a_n e^(-bt) L_n(2bt).
#[derive(Debug, Clone, PartialEq)]
pub struct Weeks {
    pub sigma: f64,
    pub b: f64,
    pub coefficients: Vec<C64>,
    /// sum of |a_n| for N <= n < 2N.
    pub tail: f64,
    /// Rounding of the coefficient sum: 4 eps sum_{n<N} |a_n|.
    pub rounding: f64,
    pub evaluations: usize,
    delay: f64,
    /// the larger of `stretch` for the singularities that were listed and `slow_tail`; infinite if the outermost node has the largest |F|
    stretch: f64,
}

/// N ln|w| for a singularity p of F, w = (p - sigma - b)/(p - sigma + b): the generating function sum a_n w^n is singular
/// there, so p adds a part to a_n that falls like |w|^(-n).
fn decay(p: C64, sigma: f64, b: f64, n: usize) -> f64 {
    let q = c64(p.re - sigma + b, p.im).abs();
    if q == 0.0 {
        return f64::INFINITY; // w = infinity
    }
    // |p - sigma - b|^2 = |p - sigma + b|^2 + 4 b (sigma - Re p)
    0.5 * n as f64 * (4.0 * (b / q) * ((sigma - p.re) / q)).ln_1p()
}

/// How much longer than N <= n < 2N the tail of the series is: a part that falls like r^n has 1/(1 - r^N) times as much
/// over all n >= N. For the slowest of the listed singularities.
fn stretch(singularities: &[C64], sigma: f64, b: f64, n: usize) -> f64 {
    let far = |p: &C64| {
        let s = 1.0 / -(-decay(*p, sigma, b, n)).exp_m1();
        if s >= 1.0 {
            s
        } else {
            f64::INFINITY
        }
    };
    singularities.iter().map(far).fold(1.0, f64::max)
}

/// The same for coefficients that fall like a power of n, as with a branch point of F at infinity: the sums over N/2 <= n < N,
/// N <= n < 2N, 2N <= n < 4N, ... then fall by one ratio r, and all from N on have 1/(1 - r) times the first of them. 1 if the
/// tail is rounding only.
fn slow_tail(half: f64, tail: f64, noise: f64) -> f64 {
    if tail <= noise {
        1.0
    } else if tail < half {
        1.0 / (1.0 - tail / half)
    } else {
        f64::INFINITY
    }
}

/// Least `decay` of a listed singularity: below that its part of a_n does not fall enough over N terms to be seen.
const RESOLVED: f64 = 2.0;

/// In place radix-2 transform: x_k -> sum_j x_j e^(-2 pi i j k / n).
fn fft(x: &mut [C64]) {
    let n = x.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            x.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let half = len / 2;
        for k in 0..half {
            let w = c64(0.0, -2.0 * PI * k as f64 / len as f64).exp();
            for s in (k..n).step_by(len) {
                let (u, v) = (x[s], x[s + half] * w);
                x[s] = u + v;
                x[s + half] = u - v;
            }
        }
        len *= 2;
    }
}

/// a_0..a_{2N-1} from 2N midpoints of the circle, and whether |F| is largest at the outermost node: then all that makes f
/// oscillate may lie still farther out, where no node is (e^(-c/s) for large c t). Also if all are 0: F may have underflowed.
fn coefficients(f: &mut dyn FnMut(C64) -> C64, n: usize, sigma: f64, b: f64, real: bool, count: &mut usize) -> Result<(Vec<C64>, bool), Error> {
    let m = 2 * n;
    let mut x = vec![C64::ZERO; m];
    let (mut outer, mut inner) = ((0.0, 0.0), (0f64, 0f64));
    for j in 0..n {
        // w = e^(i th): 2b F/(1 - w) = b (1 + i cot(th/2)) F(sigma + i b cot(th/2))
        let th = (j as f64 + 0.5) * PI / n as f64;
        let c = 1.0 / (0.5 * th).tan();
        let z = c64(sigma, b * c);
        let up = eval(f, z, 0, count)?;
        let down = if real { up.conj() } else { eval(f, z.conj(), 0, count)? };
        if j == 0 {
            outer = (up.abs(), down.abs());
        } else {
            inner = (inner.0.max(up.abs()), inner.1.max(down.abs()));
        }
        x[j] = up * c64(b, b * c);
        x[m - 1 - j] = down * c64(b, -b * c);
    }
    fft(&mut x);
    for (k, a) in x.iter_mut().enumerate() {
        // the nodes start half a step after 0
        *a = (*a * c64(0.0, -PI * k as f64 / m as f64).exp()).scale(1.0 / m as f64);
        if real {
            a.im = 0.0;
        }
    }
    Ok((x, outer.0 >= inner.0 || outer.1 >= inner.1))
}

fn check_n(opts: &Options) -> Result<usize, Error> {
    let n = opts.n.unwrap_or(32);
    // (the 2N complex numbers of the largest N take 2^31 bytes, the most that one array has in a 32-bit address space)
    if !(4..=1 << 26).contains(&n) || !n.is_power_of_two() {
        return Err(Error::BadParameter("number of Laguerre terms: a power of two, 4..=2^26"));
    }
    Ok(n)
}

/// The expansion with given sigma > s0 and b > 0; `opts.n` is N (default 32).
pub fn weeks_expand(f: &mut dyn FnMut(C64) -> C64, sigma: f64, b: f64, opts: &Options) -> Result<Weeks, Error> {
    let s0 = opts.validate(&[])?;
    let n = check_n(opts)?;
    if !(sigma > s0 && sigma.is_finite() && b > 0.0 && b.is_finite()) {
        return Err(Error::BadParameter("need sigma > abscissa and b > 0"));
    }
    opts.check_cancel()?;
    let mut evaluations = 0;
    let (mut a, unseen) = coefficients(f, n, sigma, b, opts.real, &mut evaluations)?;
    let size = |x: &[C64]| x.iter().map(|z| z.abs()).sum::<f64>();
    let (half, tail) = (size(&a[n / 2..n]), size(&a[n..]));
    a.truncate(n);
    let rounding = 4.0 * f64::EPSILON * a.iter().map(|x| x.abs()).sum::<f64>();
    let slow = slow_tail(half, tail, n as f64 * rounding);
    let stretch = if unseen { f64::INFINITY } else { stretch(opts.singularities, sigma, b, n).max(slow) };
    Ok(Weeks { sigma, b, coefficients: a, tail, rounding, evaluations, delay: opts.delay, stretch })
}

/// Chooses sigma and b for times up to t_max by minimising the estimated total error, then expands.
pub fn weeks_search(f: &mut dyn FnMut(C64) -> C64, t_max: f64, opts: &Options) -> Result<Weeks, Error> {
    let s0 = opts.validate(&[t_max])?;
    let n = check_n(opts)?;
    let t = t_max - opts.delay;
    if t <= 0.0 {
        return Err(Error::BadParameter("t_max must be larger than the delay"));
    }
    let mut count = 0;
    // u = ln((sigma - s0) t), v = ln(b t); the logarithm of the error
    let mut cost = |u: f64, v: f64, count: &mut usize| -> Result<f64, Error> {
        opts.check_cancel()?;
        let s = u.exp() / t;
        let (a, unseen) = coefficients(f, n, s0 + s, v.exp() / t, opts.real, count)?;
        let part = |x: &[C64]| x.iter().map(|z| z.abs()).sum::<f64>();
        let total = part(&a[n..]) * stretch(opts.singularities, s0 + s, v.exp() / t, n) + f64::EPSILON * part(&a[..n]);
        Ok(if unseen || total.is_nan() { f64::INFINITY } else { total.ln() + u.exp() })
    };
    let (ulo, uhi) = (0.02f64.ln(), 25f64.ln());
    let (vlo, vhi) = (0.25f64.ln(), (4.0 * n as f64).ln());
    let (nu, nv) = (7, 9);
    let (du, dv) = ((uhi - ulo) / (nu - 1) as f64, (vhi - vlo) / (nv - 1) as f64);
    let mut best = (f64::INFINITY, ulo, vlo);
    for i in 0..nu {
        for j in 0..nv {
            let (u, v) = (ulo + i as f64 * du, vlo + j as f64 * dv);
            let c = cost(u, v, &mut count)?;
            if c < best.0 {
                best = (c, u, v);
            }
        }
    }
    // golden sections in turn, in shrinking brackets
    let g = 0.6180339887498949;
    let mut width = (du, dv);
    for _ in 0..3 {
        for axis in 0..2 {
            let w = if axis == 0 { width.0 } else { width.1 };
            let mid = if axis == 0 { best.1 } else { best.2 };
            let (mut lo, mut hi) = (mid - w, mid + w);
            for _ in 0..4 {
                let (x, y) = (hi - g * (hi - lo), lo + g * (hi - lo));
                let at = |p: f64, b: (f64, f64, f64)| if axis == 0 { (p, b.2) } else { (b.1, p) };
                let ((xu, xv), (yu, yv)) = (at(x, best), at(y, best));
                let (cx, cy) = (cost(xu, xv, &mut count)?, cost(yu, yv, &mut count)?);
                if cx < best.0 {
                    best = (cx, xu, xv);
                }
                if cy < best.0 {
                    best = (cy, yu, yv);
                }
                if cx < cy {
                    hi = y;
                } else {
                    lo = x;
                }
            }
        }
        width = (width.0 * 0.4, width.1 * 0.4);
    }
    let mut w = weeks_expand(f, s0 + best.1.exp() / t, best.2.exp() / t, opts)?;
    w.evaluations += count;
    Ok(w)
}

impl Weeks {
    /// f(t) and an error estimate, infinite if the value is not finite; t before the delay gives 0.
    pub fn eval(&self, t: f64) -> (C64, f64) {
        self.at(t, self.stretch)
    }

    fn at(&self, t: f64, stretch: f64) -> (C64, f64) {
        let t = t - self.delay;
        if t.is_nan() || t < 0.0 {
            return if t < 0.0 { (C64::ZERO, 0.0) } else { (c64(f64::NAN, 0.0), f64::INFINITY) };
        }
        let x = 2.0 * self.b * t;
        // e^(-x/2) L_n(x) = p e^(log): the exponential alone may underflow
        let (mut p0, mut p1, mut log) = (0.0, 1.0, -0.5 * x);
        let mut weight = log.exp();
        let mut s = C64::ZERO;
        for (n, a) in self.coefficients.iter().enumerate() {
            s += a.scale(p1 * weight);
            let k = n as f64;
            let p2 = ((2.0 * k + 1.0 - x) * p1 - k * p0) / (k + 1.0);
            (p0, p1) = (p1, p2);
            if p1.abs() > 1e100 {
                (p0, p1) = (p0 * 1e-100, p1 * 1e-100);
                log += 100.0 * std::f64::consts::LN_10;
                weight = log.exp();
            }
        }
        let g = (self.sigma * t).exp();
        let (v, e) = (s.scale(g), g * (2.0 * self.tail * stretch + self.rounding));
        // e^(-bt) L_n(2bt) overflows on the way at very late times: no estimate beside NaN
        (v, if v.is_finite() && !e.is_nan() { e } else { f64::INFINITY })
    }

    /// `eval` at many times, with statuses, at best `Unverified`. Singularities listed here count as well as those listed for the expansion.
    pub fn inversion(&self, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
        let s0 = opts.validate(times)?;
        let opts = Options { delay: self.delay, ..*opts };
        let mut out = Inversion::blank(times.len());
        let (_, at) = split_delay(times, &opts, &mut out);
        let stretch = self.stretch.max(stretch(opts.singularities, self.sigma, self.b, self.coefficients.len()));
        for i in at {
            opts.check_cancel()?;
            let (v, e) = self.at(times[i], stretch);
            let slow = |p: &C64| decay(*p, self.sigma, self.b, self.coefficients.len()) < RESOLVED && !damped(*p, s0, times[i] - self.delay);
            let bad = opts.singularities.iter().position(slow).map(|index| Status::SingularityOutside { index });
            out.set(i, v, e, &opts, bad);
            out.unconfirmed(i);
        }
        Ok(out)
    }
}
