//! The transform itself: of a callback by quadrature, of samples exactly for the piecewise linear function.

use crate::{c64, Error, Options, Status, C64};

/// Values of F at the given s.
#[derive(Debug, Clone, PartialEq)]
pub struct Transform {
    pub values: Vec<C64>,
    /// Estimates of the absolute errors; not bounds.
    pub errors: Vec<f64>,
    pub status: Vec<Status>,
    /// Calls of f.
    pub evaluations: usize,
}

/// What f does after the last sample.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Tail {
    /// f = 0.
    None,
    /// f keeps the last value.
    Constant,
    /// f = last value * e^(-rate (t - t_last)).
    Exponential(f64),
}

fn blank(n: usize) -> Transform {
    Transform { values: vec![C64::ZERO; n], errors: vec![0.0; n], status: vec![Status::Converged; n], evaluations: 0 }
}

impl Transform {
    fn set(&mut self, i: usize, v: C64, e: f64, target: f64) {
        self.values[i] = v;
        self.errors[i] = e;
        self.status[i] = if !v.is_finite() || e.is_nan() {
            self.errors[i] = f64::INFINITY;
            Status::OutOfRange
        } else if e.is_finite() && e <= target {
            Status::Converged
        } else {
            Status::ToleranceNotMet
        };
    }
}

/// int_0^a |f(t)| dt beyond the first node a, for f like a power near 0. `ends`: (t, |t f(t)|) at the two smallest nodes.
/// If |t f(t)| ~ t^p there, the integral is |a f(a)|/p. The integral of 1/t does not exist: p is then 0 up to rounding.
fn cut_end(ends: [(f64, f64); 2]) -> f64 {
    let [(a, y), (b, z)] = ends;
    if y == 0.0 {
        return 0.0;
    }
    let p = (z / y).ln() / (b / a).ln();
    y / p.clamp(1e-18, 1.0)
}

fn check_s(s: &[C64]) -> Result<(), Error> {
    if s.iter().any(|z| !z.is_finite()) {
        return Err(Error::BadParameter("s must be finite"));
    }
    Ok(())
}

/// e^(-st) v, also where the exponential alone overflows or underflows.
fn damp(s: C64, t: f64, v: C64) -> C64 {
    if v == C64::ZERO {
        return v;
    }
    let x = -s.re * t;
    if x.abs() < 600.0 {
        return c64(x, -s.im * t).exp() * v;
    }
    let l = v.ln();
    c64(x + l.re, l.im - s.im * t).exp()
}

/// int_0^inf e^(-st) f(t) dt by the trapezoidal rule after t = c exp(x - e^(-x)), c = 1/(Re s - abscissa).
/// The status is at best `Unverified`: a pulse between the nodes cannot be seen.
/// Uses `abscissa` (default 0), the tolerances, `n` (largest number of halvings, 2..=50, default 9) and `cancel`.
pub fn forward(f: &mut dyn FnMut(f64) -> C64, s: &[C64], opts: &Options) -> Result<Transform, Error> {
    let s0 = opts.validate(&[])?;
    check_s(s)?;
    if opts.delay != 0.0 {
        return Err(Error::BadParameter("forward takes no delay"));
    }
    let levels = opts.n.unwrap_or(9);
    // (a node's number k is an exact double up to 6.45 * 2^50)
    if !(2..=50).contains(&levels) {
        return Err(Error::BadParameter("number of halvings: 2..=50"));
    }
    if s.iter().any(|z| z.re <= s0) {
        return Err(Error::BadParameter("Re s must be larger than the abscissa"));
    }
    let mut out = blank(s.len());
    for (i, &z) in s.iter().enumerate() {
        let c = 1.0 / (z.re - s0);
        if !(1e-280..=1e280).contains(&c) {
            return Err(Error::BadParameter("Re s - abscissa is out of range"));
        }
        // t/c from e^(-633) to about 100
        let (lo, hi) = (-6.45, 4.62);
        let (mut sum, mut mag, mut prev, mut before) = (C64::ZERO, 0.0, C64::ZERO, C64::ZERO);
        let mut best = (C64::ZERO, f64::INFINITY);
        // the two smallest t used, and |t f(t) e^(-st)| there
        let mut ends = [(f64::INFINITY, 0.0); 2];
        for level in 0..=levels {
            let h = 0.5f64.powi(level as i32);
            // multiples of h; after the first level only the odd ones are new
            let (first, last) = ((lo / h).ceil() as i64, (hi / h).floor() as i64);
            for k in first..=last {
                if level > 0 && k % 2 == 0 {
                    continue;
                }
                if k % 256 == 0 || k % 256 == 1 {
                    opts.check_cancel()?;
                }
                let x = k as f64 * h;
                let e = (-x).exp();
                let t = c * (x - e).exp();
                if t < f64::MIN_POSITIVE {
                    continue; // 0 or without all its digits: part of the cut end
                }
                out.evaluations = out.evaluations.saturating_add(1); // 32 bits do not hold 2^20 s times 5668 calls
                let v = f(t);
                if !v.is_finite() {
                    if t > 40.0 * c {
                        continue; // f e^(-s0 t) is bounded by assumption: the term is below e^-40
                    }
                    return Err(Error::NonFiniteFunction { t });
                }
                let w = damp(z, t, v).scale(t * (1.0 + e));
                if t < ends[1].0 {
                    ends[1] = (t, w.abs() / (1.0 + e));
                    if t < ends[0].0 {
                        ends.swap(0, 1);
                    }
                }
                sum += w;
                mag += w.abs() * (4.0 + z.abs() * t);
            }
            let v = sum.scale(h);
            let r = 2.0 * f64::EPSILON * mag * h;
            if level > 0 {
                // two differences: two rules can agree by accident, and all coarse ones can miss a short pulse
                let e = (v - prev).abs().max(0.1 * (v - before).abs()) + r + cut_end(ends);
                // the newest rule, not the one with the smallest estimate: a finer rule can find what the others missed
                best = (v, e);
                if level >= 4 && e <= opts.target(v) {
                    break;
                }
            }
            (before, prev) = (prev, v);
        }
        out.set(i, best.0, best.1, opts.target(best.0));
        if out.status[i] == Status::Converged {
            out.status[i] = Status::Unverified; // a callback is known at the nodes only
        }
    }
    Ok(out)
}

/// l int_0^1 e^(-zlu) (1-u) du and l int_0^1 e^(-zlu) u du, Re z >= 0, l > 0. The factor l is inside: without it both can
/// underflow for a long l. Last, the size of what cancels in the second one: it is
/// small near a root of e^w = 1 + w, w = zl. (The first one is so only for Re w < 0.)
fn moments(z: C64, l: f64) -> (C64, C64, f64) {
    let w = z.scale(l);
    if w.abs() < 1.0 {
        // sum (-z)^k / (k+1)!  and  sum (-z)^k / (k! (k+2))
        let (mut p, mut all, mut b) = (C64::ONE, C64::ZERO, C64::ZERO);
        for k in 0..20 {
            let k = k as f64;
            all += p.scale(1.0 / (k + 1.0));
            b += p.scale(1.0 / (k + 2.0));
            p = (p * -w).scale(1.0 / (k + 1.0));
        }
        return ((all - b).scale(l), b.scale(l), 0.0);
    }
    let e = (-w).exp();
    let b = ((C64::ONE - e) / w - e) / z;
    ((C64::ONE - e) / z - b, b, ((C64::ONE - e).abs() / w.abs() + e.abs()) / z.abs())
}

/// What underflow can add to `mag` in `forward_samples`: a product below 1e-308 has lost its digits, or is 0.
const UNDERFLOW: f64 = 1e-300;

/// The transform of the piecewise linear function through the samples, 0 before the first one, with a tail.
/// Times: >= 0, not decreasing; two equal times are a jump. `opts` gives the tolerances and the cancel check.
/// The error is rounding only: how well the samples describe f is not known here.
pub fn forward_samples(times: &[f64], values: &[C64], tail: Tail, s: &[C64], opts: &Options) -> Result<Transform, Error> {
    opts.validate(&[])?;
    check_s(s)?;
    if opts.delay != 0.0 {
        return Err(Error::BadParameter("forward_samples takes no delay"));
    }
    if times.len() != values.len() || times.is_empty() {
        return Err(Error::BadParameter("need as many values as times, at least one"));
    }
    if let Some(index) = times.iter().position(|t| !(*t >= 0.0 && t.is_finite())) {
        return Err(Error::BadTime { index });
    }
    if let Some(k) = times.windows(2).position(|w| w[1] < w[0]) {
        return Err(Error::BadTime { index: k + 1 });
    }
    if let Some(k) = values.iter().position(|v| !v.is_finite()) {
        return Err(Error::NonFiniteFunction { t: times[k] });
    }
    let rate = match tail {
        Tail::None => None,
        Tail::Constant => Some(0.0),
        Tail::Exponential(r) if r.is_finite() => Some(r),
        Tail::Exponential(_) => return Err(Error::BadParameter("the rate of the tail must be finite")),
    };
    if rate.is_some_and(|r| s.iter().any(|z| z.re + r <= 0.0)) {
        return Err(Error::BadParameter("the tail needs Re s > -rate"));
    }
    let mut out = blank(s.len());
    let last = times.len() - 1;
    for (i, &z) in s.iter().enumerate() {
        let (mut sum, mut mag) = (C64::ZERO, 0.0);
        opts.check_cancel()?;
        for k in 0..last {
            if k % 4096 == 4095 {
                opts.check_cancel()?;
            }
            let (a, b, fa, fb) = (times[k], times[k + 1], values[k], values[k + 1]);
            let l = b - a;
            if l == 0.0 || (fa == C64::ZERO && fb == C64::ZERO) {
                continue;
            }
            // from the end where the exponential is larger
            let (start, w, f0, f1) = if z.re >= 0.0 { (a, z, fa, fb) } else { (b, -z, fb, fa) };
            let (p, q, lost) = moments(w, l);
            let v = damp(z, start, f0 * p + f1 * q);
            sum += v;
            let size = f0.abs() * p.abs() + f1.abs() * (q.abs() + lost) + UNDERFLOW * (1.0 + f0.abs() + f1.abs());
            mag += damp(c64(z.re, 0.0), start, c64(size, 0.0)).re * (4.0 + z.abs() * b) + UNDERFLOW;
        }
        if let Some(r) = rate.filter(|_| values[last] != C64::ZERO) {
            // divided first: after an underflow a small z + r would make the loss larger
            let v = damp(z, times[last], values[last] / (z + c64(r, 0.0)));
            sum += v;
            mag += UNDERFLOW + damp(c64(z.re, 0.0), times[last], c64(UNDERFLOW, 0.0)).re;
            mag += v.abs() * (4.0 + z.abs() * times[last] + (z.re.abs() + r.abs()) / (z.re + r));
        }
        out.set(i, sum, 4.0 * f64::EPSILON * mag, opts.target(sum));
    }
    Ok(out)
}
