//! Fourier series methods: Euler summation (Abate, Whitt) and the continued fraction of de Hoog, Knight, Stokes.

use crate::{c64, eval, split_delay, unreached, windows, Error, Inversion, Options, C64};
use std::f64::consts::{LN_10, PI};

/// The weights eta_0..eta_2M of Abate, Whitt (37)-(38), without the factor 10^(M/3).
pub fn euler_weights(m: usize) -> Result<Vec<f64>, Error> {
    if !(2..=30).contains(&m) {
        return Err(Error::BadParameter("Euler order M: 2..=30"));
    }
    let mut xi = vec![1.0; 2 * m + 1];
    xi[0] = 0.5;
    let mut term = 0.5f64.powi(m as i32); // 2^-M binomial(M, k)
    xi[2 * m] = term;
    for k in 1..m {
        term *= (m - k + 1) as f64 / k as f64;
        xi[2 * m - k] = xi[2 * m - k + 1] + term;
    }
    for x in xi.iter_mut().skip(1).step_by(2) {
        *x = -*x;
    }
    Ok(xi)
}

/// `low`, `high`: the largest |F| on the lower and on the upper part of the nodes. |F| falls on a vertical line once it has
/// passed all that makes f oscillate; if it still rises, the series is cut off too early, and the n missing terms are taken
/// to rise by the same factor again; over a factor 100 nothing can be said. Else 0. If F is 0 at all nodes, nothing tells f = 0 from an F that underflows there.
fn rising(low: f64, high: f64, n: usize) -> f64 {
    if (low == 0.0 && high == 0.0) || high > 100.0 * low {
        f64::INFINITY
    } else if high > low {
        n as f64 * high * (high / low)
    } else {
        0.0
    }
}

fn euler_once(f: &mut dyn FnMut(C64) -> C64, t: f64, i: usize, s0: f64, m: usize, real: bool, count: &mut usize) -> Result<(C64, f64), Error> {
    let eta = euler_weights(m)?;
    let a = m as f64 * LN_10 / 3.0;
    let (mut s, mut mag, mut low, mut high) = (C64::ZERO, 0.0, 0f64, 0f64);
    for (k, &w) in eta.iter().enumerate() {
        let z = c64(s0 + a / t, PI * k as f64 / t);
        let up = eval(f, z, i, count)?;
        let (v, size) = if real {
            (c64(up.re, 0.0), up.abs())
        } else if k == 0 {
            (up, up.abs())
        } else {
            let down = eval(f, z.conj(), i, count)?;
            ((up + down).scale(0.5), up.abs().max(down.abs()))
        };
        s += v.scale(w);
        mag += w.abs() * (4.0 * f64::EPSILON * size + 2.3e-308);
        if k <= m {
            low = low.max(size);
        } else {
            high = high.max(size);
        }
    }
    let g = (s0 * t).exp() * (10f64.powf(m as f64 / 3.0) / t);
    Ok((s.scale(g), (mag + rising(low, high, m)) * g))
}

/// The same series summed much further, for f that oscillates: nodes up to 268 pi/t. e^(-2a) damps the aliases f(3t), ...
/// (a = 11.5 or 14). Value, estimate and the usual size of f, |s F(s)| e^(s0 t) at the first node.
pub(crate) fn long_series(f: &mut dyn FnMut(C64) -> C64, t: f64, i: usize, s0: f64, a: f64, real: bool, count: &mut usize) -> Result<(C64, f64, f64), Error> {
    const M: usize = 12;
    // not evenly spaced: what a jump leaves in the sums has a period in the end, and could be the same at all of them
    let ends = [192usize, 209, 223, 240, 256];
    let mut sums = [C64::ZERO; 5];
    let (mut s, mut mag, mut first, mut low, mut high) = (C64::ZERO, 0.0, 0.0, 0f64, 0f64);
    let mut binomial = 0.5f64.powi(M as i32);
    for k in 0..=ends[4] + M {
        let z = c64(s0 + a / t, PI * k as f64 / t);
        let up = eval(f, z, i, count)?;
        let (v, size) = if real {
            (c64(up.re, 0.0), up.abs())
        } else if k == 0 {
            (up, up.abs())
        } else {
            let down = eval(f, z.conj(), i, count)?;
            ((up + down).scale(0.5), up.abs().max(down.abs()))
        };
        if k == 0 {
            first = size;
        }
        // LONG_REACH is k = 191
        if k <= ends[0] {
            low = low.max(size);
        } else {
            high = high.max(size);
        }
        s += v.scale(if k == 0 { 0.5 } else if k % 2 == 1 { -1.0 } else { 1.0 });
        mag += size;
        // Euler: binomial averages of the partial sums e, e+1, ..., e+M
        for (sum, &e) in sums.iter_mut().zip(&ends) {
            if k >= e && k <= e + M {
                if k == e {
                    binomial = 0.5f64.powi(M as i32);
                }
                *sum += s.scale(binomial);
                binomial *= (M - (k - e)) as f64 / (k - e + 1) as f64;
            }
        }
    }
    let g = (s0 * t).exp() * (a.exp() / t);
    let v = sums[4].scale(g);
    let size = (s0 * t).exp() * (first * a / t);
    let far = |k: usize| (v - sums[k].scale(g)).abs();
    let e = far(1).max(far(2)).max(far(3)).max(0.3 * far(0))
        + (4.0 * f64::EPSILON * mag + rising(low, high, 64)) * g
        + (-2.0 * a).exp() * (v.abs() + size);
    Ok((v, e, size))
}

/// Whether |F| rises again above the last node of `long_series`, at 40 heights in ratios 1.2 (up to 1200 times as high). For
/// one or a few oscillations it falls once they are passed; for a periodic f with corners or jumps it goes up and down for
/// ever, and all the sums miss the part of the poles up there. An F that is not finite there (cosh/cosh) tells nothing.
pub(crate) fn rises_above(f: &mut dyn FnMut(C64) -> C64, t: f64, s0: f64, real: bool, count: &mut usize) -> bool {
    let mut least = [f64::INFINITY; 2];
    let mut y = PI * 268.0 / t;
    for _ in 0..40 {
        let z = c64(s0 + 11.5 / t, y);
        for (k, least) in least.iter_mut().enumerate().take(if real { 1 } else { 2 }) {
            let z = if k == 0 { z } else { z.conj() };
            if !z.is_finite() {
                return false;
            }
            *count += 1;
            let v = f(z);
            if !v.is_finite() {
                return false;
            }
            if v.abs() > 1.001 * *least {
                return true;
            }
            *least = least.min(v.abs());
        }
        y *= 1.2;
    }
    false
}
/// |Im p| t up to which `long_series` is used.
pub(crate) const LONG_REACH: f64 = 600.0;

/// How much the last difference must be backed by the one before it (two orders can agree by accident):
/// 0.6 M digits are a factor 10^(-1.2) = 0.063 per step of M.
const BACKED: f64 = 0.1;

/// The Fourier series method with Euler summation; `opts.n` is M. At best `Unverified`.
pub fn euler(f: &mut dyn FnMut(C64) -> C64, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
    let s0 = opts.validate(times)?;
    let mut out = Inversion::blank(times.len());
    let (ts, at) = split_delay(times, opts, &mut out);
    for (&t, &i) in ts.iter().zip(&at) {
        opts.check_cancel()?;
        let mut once = |m: usize, out: &mut Inversion| euler_once(f, t, i, s0, m, opts.real, &mut out.evaluations);
        if let Some(m) = opts.n {
            let (v, r) = once(m, &mut out)?;
            let (w, _) = once(if m >= 4 { m - 2 } else { m + 2 }, &mut out)?;
            let (x, _) = once(if m >= 6 { m - 4 } else { m + 4 }, &mut out)?;
            let e = (v - w).abs().max(BACKED * (v - x).abs()) + r;
            out.set(i, v, e, opts, unreached(opts, s0, t, 2.5 * m as f64));
            out.unconfirmed(i);
            continue;
        }
        let mut before = once(9, &mut out)?.0;
        let mut prev = once(11, &mut out)?.0;
        let mut best = (C64::ZERO, f64::INFINITY, 19);
        for m in [13, 15, 17, 19] {
            opts.check_cancel()?;
            let (v, r) = once(m, &mut out)?;
            let e = (v - prev).abs().max(BACKED * (v - before).abs()) + r;
            (before, prev) = (prev, v);
            if m < 19 && unreached(opts, s0, t, 2.5 * m as f64).is_some() {
                continue;
            }
            if e < best.1 || !best.1.is_finite() {
                best = (v, e, m);
            }
            if e <= opts.target(v) {
                break;
            }
        }
        out.set(i, best.0, best.1, opts, unreached(opts, s0, t, 2.5 * best.2 as f64));
        out.unconfirmed(i);
    }
    Ok(out)
}

/// Coefficients d_0, d_1, ... of d0/(1 + d1 z/(1 + d2 z/(1 + ...))) for the series sum a_k z^k:
/// quotient-difference scheme, DLMF 3.10.8-3.10.9 (d_k = -a_k there). Shorter if the scheme breaks down.
fn qd(a: &[C64]) -> Vec<C64> {
    let n = a.len();
    let mut d = Vec::with_capacity(n);
    if n == 0 || a[0] == C64::ZERO {
        return d;
    }
    d.push(a[0]);
    let mut e = vec![C64::ZERO; n];
    let mut q: Vec<C64> = a.windows(2).map(|w| w[1] / w[0]).collect();
    // q holds the column j, e the column j-1, both from the top
    while let Some(&q0) = q.first() {
        if !q0.is_finite() {
            break;
        }
        d.push(-q0);
        if q.len() < 2 {
            break;
        }
        let ne: Vec<C64> = (0..q.len() - 1).map(|k| e[k + 1] + q[k + 1] - q[k]).collect();
        if !ne[0].is_finite() {
            break;
        }
        d.push(-ne[0]);
        if ne.len() < 2 {
            break;
        }
        q = (0..ne.len() - 1).map(|k| q[k + 1] * ne[k + 1] / ne[k]).collect();
        e = ne;
    }
    d
}

/// Value of the fraction from d_0..d_last at z with the estimated tail, by the forward recurrence.
fn fraction(d: &[C64], z: C64) -> C64 {
    if d.is_empty() {
        return C64::ZERO;
    }
    let (mut a0, mut a1, mut b0, mut b1) = (C64::ZERO, d[0], C64::ONE, C64::ONE);
    let last = d.len() - 1;
    for (k, &dk) in d.iter().enumerate().skip(1) {
        let mut c = dk * z;
        if k == last && k >= 2 {
            // the last two coefficients repeat: R = bz/(1 + az/(1 + R)), SPEC.md
            let h = (C64::ONE + (d[k - 1] - dk) * z).scale(0.5);
            let mut root = (h * h + c).sqrt();
            // the root near h: then R -> 0 with b
            if (root + h).abs() < (root - h).abs() {
                root = -root;
            }
            let r = c / (h + root);
            if r.is_finite() {
                c = r;
            }
        }
        let (a2, b2) = (a1 + c * a0, b1 + c * b0);
        (a0, a1, b0, b1) = (a1, a2, b1, b2);
        let m = a1.abs().max(b1.abs());
        if m > 1e100 || (m < 1e-100 && m > 0.0) {
            let g = 1.0 / m;
            (a0, a1, b0, b1) = (a0.scale(g), a1.scale(g), b0.scale(g), b1.scale(g));
        }
    }
    a1 / b1
}

/// One set of nodes of the method of de Hoog, Knight and Stokes: period 2T, e^(-2 T gamma) = disc.
struct Series {
    s0: f64,
    period: f64,
    gamma: f64,
    disc: f64,
    up: Vec<C64>,
    down: Vec<C64>,
    /// error of the sum in units of e^(gamma t)/T: rounding of the terms, and terms that still rise
    noise: f64,
    /// 2 gamma |F(s0 + gamma)|/2: the usual size of e^(-s0 t) f(t)
    around: f64,
}

impl Series {
    fn new(f: &mut dyn FnMut(C64) -> C64, i: usize, s0: f64, m: usize, period: f64, disc: f64, real: bool, count: &mut usize) -> Result<Series, Error> {
        let gamma = -disc.ln() / (2.0 * period);
        let (mut up, mut down) = (Vec::with_capacity(2 * m + 1), Vec::with_capacity(2 * m + 1));
        for k in 0..=2 * m {
            let z = c64(s0 + gamma, k as f64 * PI / period);
            let v = eval(f, z, i, count)?;
            let h = if k == 0 { 0.5 } else { 1.0 };
            up.push(v.scale(h));
            if !real {
                let v = if k == 0 { v } else { eval(f, z.conj(), i, count)? };
                down.push(v.scale(h));
            }
        }
        let around = gamma * 2.0 * up[0].abs().max(down.first().map_or(0.0, |v| v.abs()));
        let most = |r: std::ops::RangeInclusive<usize>| up[r.clone()].iter().chain(down.get(r).unwrap_or(&[])).map(|v| v.abs()).fold(0.0, f64::max);
        // half: this method needs terms that have begun to fall
        let (low, high) = (most(0..=m), most(m + 1..=2 * m));
        let (du, dd) = (qd(&up), qd(&down));
        let noise = 8.0 * f64::EPSILON * m as f64 * low.max(high) + 2.3e-308 * m as f64 + rising(0.5 * low, high, m);
        Ok(Series { s0, period, gamma, disc, up: du, down: dd, noise, around })
    }

    /// The value at t and its estimate from this set of nodes alone.
    fn at(&self, t: f64) -> (C64, f64) {
        let growth = (self.s0 * t).exp();
        let g = growth * ((self.gamma * t).exp() / self.period);
        let z = c64(0.0, PI * t / self.period).exp();
        let total = |cut: usize| {
            let part = |d: &[C64], z: C64| fraction(&d[..d.len().saturating_sub(cut).max(d.len().min(1))], z);
            if self.down.is_empty() {
                c64(part(&self.up, z).re, 0.0).scale(g)
            } else {
                (part(&self.up, z) + part(&self.down, z.conj())).scale(0.5 * g)
            }
        };
        let v = total(0);
        // two shorter fractions; the discretisation error if e^(-s0 t) f does not grow; rounding
        let e = (v - total(2)).abs().max((v - total(3)).abs()) + self.disc * (v.abs() + self.around * growth) + g * self.noise;
        (v, e)
    }
}

/// The method of de Hoog, Knight and Stokes; `opts.n` is M (2M+1 nodes, twice per window), 2..=60, default 20, or up to
/// 28 if a listed singularity needs it. At best `Unverified`.
pub fn dehoog(f: &mut dyn FnMut(C64) -> C64, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
    let s0 = opts.validate(times)?;
    if opts.n.is_some_and(|m| !(2..=60).contains(&m)) {
        return Err(Error::BadParameter("de Hoog order M: 2..=60"));
    }
    let mut out = Inversion::blank(times.len());
    let (ts, at) = split_delay(times, opts, &mut out);
    let disc = (0.1 * opts.abs_tol.max(opts.rel_tol)).clamp(1e-12, 1e-4);
    for w in windows(&ts, opts.window.unwrap_or(10.0)) {
        opts.check_cancel()?;
        let (last, i) = (ts[w[0]], at[w[0]]);
        let m = opts.n.unwrap_or(if unreached(opts, s0, last, 20.0).is_some() { 28 } else { 20 });
        let a = Series::new(f, i, s0, m, 2.0 * last, disc, opts.real, &mut out.evaluations)?;
        opts.check_cancel()?;
        // other nodes and another damping of the aliases f(t + 2T), f(t + 4T), ...: their difference shows both
        // rounding noise and an f that grows
        let b = Series::new(f, i, s0, m, 1.6 * last, 0.01 * disc, opts.real, &mut out.evaluations)?;
        for (k, &j) in w.iter().enumerate() {
            if k % 1024 == 1023 {
                opts.check_cancel()?;
            }
            let t = ts[j];
            let ((v, e), (u, _)) = (a.at(t), b.at(t));
            // the nodes belong to the largest time of the window; damping counts at t itself
            let bad = unreached(opts, s0, t, m.min(28) as f64 * t / last);
            out.set(at[j], v, e.max((v - u).abs()), opts, bad);
            out.unconfirmed(at[j]);
        }
    }
    Ok(out)
}
