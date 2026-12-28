//! Talbot-type contours: the optimised cotangent, the fixed Talbot, the parabola and the hyperbola.

use crate::{c64, damped, eval, split_delay, windows, Error, Inversion, Options, Status, C64};
use std::f64::consts::{FRAC_PI_2, FRAC_PI_4, PI};

/// The family of a contour.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContourKind {
    Cotangent,
    FixedTalbot,
    Parabola,
    Hyperbola,
}

// z = (N/t)(A q cot(B q) - C + i D q): Trefethen, Weideman, Schmelzer (3.3), z/N there; Dingfelder, Weideman (15)
const A: f64 = 0.5017;
const B: f64 = 0.6407;
const C: f64 = 0.6122;
const D: f64 = 0.2645;

/// A contour with its nodes: f(t) = sum_k w_k e^(z_k t) F(z_k) over the nodes and, for those off the real
/// axis, their conjugates.
#[derive(Debug, Clone)]
pub struct Contour {
    kind: ContourKind,
    shift: f64,
    /// N/t, 2M/(5t), mu, mu
    scale: f64,
    /// angle alpha of the hyperbola
    alpha: f64,
    step: f64,
    nodes: Vec<C64>,
    rel: Vec<C64>,
    weights: Vec<C64>,
}

fn cotangent(q: f64) -> C64 {
    let c = if q == 0.0 { A / B } else { A * q / (B * q).tan() };
    c64(c - C, D * q)
}

/// q cot q, 1 at 0.
fn qcot(q: f64) -> f64 {
    if q == 0.0 {
        1.0
    } else {
        q / q.tan()
    }
}

/// A(alpha) and B(alpha) of the hyperbola for [t0, lambda t0] and a sector of half angle delta:
/// Weideman, Trefethen (4.11)-(4.12).
fn hyperbola_rate(alpha: f64, lambda: f64, delta: f64) -> (f64, f64) {
    let p = 4.0 * alpha - PI + 2.0 * delta;
    let a = (((PI - 2.0 * alpha - 2.0 * delta) * lambda + p) / (p * alpha.sin())).acosh();
    (a, (PI * PI - 2.0 * PI * alpha - 2.0 * PI * delta) / a)
}

/// The B of the error e^(-B n) of an interval contour: Weideman, Trefethen (3.13) and (4.12).
fn interval_rate(kind: ContourKind, lambda: f64, delta: f64) -> f64 {
    match kind {
        ContourKind::Parabola => 2.0 * PI / (8.0 * lambda + 1.0).sqrt(),
        _ => hyperbola_rate(best_alpha(lambda, delta), lambda, delta).1,
    }
}

fn best_alpha(lambda: f64, delta: f64) -> f64 {
    let (mut lo, mut hi) = (FRAC_PI_4 - delta / 2.0, FRAC_PI_2 - delta);
    let g = 0.6180339887498949;
    let rate = |a: f64| {
        let r = hyperbola_rate(a, lambda, delta).1;
        if r.is_nan() {
            0.0
        } else {
            r
        }
    };
    let (mut x, mut y) = (hi - g * (hi - lo), lo + g * (hi - lo));
    let (mut fx, mut fy) = (rate(x), rate(y));
    for _ in 0..60 {
        if fx > fy {
            hi = y;
            y = x;
            fy = fx;
            x = hi - g * (hi - lo);
            fx = rate(x);
        } else {
            lo = x;
            x = y;
            fx = fy;
            y = lo + g * (hi - lo);
            fy = rate(y);
        }
    }
    0.5 * (lo + hi)
}

impl Contour {
    /// The contour for t in [t0, t1] (the two Talbot kinds are built for t1), shifted by `shift`.
    /// `delta` is the half angle of the sector around the negative axis that holds the singularities
    /// (hyperbola only). `n`: number of nodes N (cotangent, even), M (fixed Talbot), or n of 2n+1.
    pub fn new(kind: ContourKind, n: usize, t0: f64, t1: f64, shift: f64, delta: f64) -> Result<Contour, Error> {
        let interval = matches!(kind, ContourKind::Parabola | ContourKind::Hyperbola);
        if n < 4 || n > if interval { 200 } else { 128 } || (kind == ContourKind::Cotangent && n % 2 == 1) {
            return Err(Error::BadParameter("number of nodes: 4..=128 (cotangent: even), or 4..=200 for the interval contours"));
        }
        if !(t0 > 0.0 && t1 >= t0 && t1.is_finite()) || t1 / t0 > 1.000001e4 {
            return Err(Error::BadParameter("need 0 < t0 <= t1 <= 1e4 t0"));
        }
        if !shift.is_finite() || !(0.0..=1.2).contains(&delta) {
            return Err(Error::BadParameter("need a finite shift and 0 <= delta <= 1.2"));
        }
        let lambda = t1 / t0;
        let nf = n as f64;
        let (mut rel, mut weights) = (Vec::with_capacity(n + 1), Vec::with_capacity(n + 1));
        let (scale, mut alpha, mut step) = match kind {
            ContourKind::Cotangent => (nf / t1, 0.0, 2.0 * PI / nf),
            ContourKind::FixedTalbot => (0.4 * nf / t1, 0.0, PI / nf),
            ContourKind::Parabola => {
                let r = (8.0 * lambda + 1.0).sqrt();
                (FRAC_PI_4 / r * nf / t1, 0.0, r / nf)
            }
            ContourKind::Hyperbola => (0.0, 0.0, 0.0),
        };
        let mut scale = scale;
        if kind == ContourKind::Hyperbola {
            alpha = best_alpha(lambda, delta);
            let a = hyperbola_rate(alpha, lambda, delta).0;
            step = a / nf;
            scale = (4.0 * PI * alpha - PI * PI + 2.0 * PI * delta) / a * nf / t1;
        }
        let top = match kind {
            ContourKind::Cotangent => n / 2,
            ContourKind::FixedTalbot => n,
            _ => n + 1,
        };
        for k in 0..top {
            let (z, w) = match kind {
                ContourKind::Cotangent => {
                    // z'(q)/(i N) at the midpoints
                    let q = (k as f64 + 0.5) * step;
                    let s = (B * q).sin();
                    let dz = c64(A / (B * q).tan() - A * B * q / (s * s), D);
                    (cotangent(q), c64(dz.im, -dz.re).scale(scale / nf))
                }
                ContourKind::FixedTalbot => {
                    // the node on the axis is counted once, the others with their conjugates: Abate, Whitt (43)
                    let q = k as f64 * step;
                    let cot = if k == 0 { 0.0 } else { 1.0 / q.tan() };
                    (c64(qcot(q), q), c64(1.0, if k == 0 { 0.0 } else { q * (1.0 + cot * cot) - cot }).scale(0.5 * scale / nf))
                }
                ContourKind::Parabola => {
                    let u = k as f64 * step;
                    // z = mu (1 + iu)^2, z' = 2 i mu (1 + iu)
                    (c64(1.0 - u * u, 2.0 * u), c64(1.0, u).scale(scale * step / PI))
                }
                ContourKind::Hyperbola => {
                    let u = k as f64 * step;
                    let ((s, c), (sh, ch)) = (alpha.sin_cos(), (u.sinh(), u.cosh()));
                    // z = mu (1 + sin(iu - alpha)), z' = i mu cos(iu - alpha)
                    (c64(1.0 - s * ch, c * sh), c64(c * ch, s * sh).scale(scale * step / (2.0 * PI)))
                }
            };
            rel.push(z.scale(scale));
            weights.push(w);
        }
        let nodes = rel.iter().map(|z| c64(z.re + shift, z.im)).collect();
        Ok(Contour { kind, shift, scale, alpha, step, nodes, rel, weights })
    }

    /// The nodes with Im z >= 0.
    pub fn nodes(&self) -> &[C64] {
        &self.nodes
    }
    /// The factors w_k, without e^(z_k t).
    pub fn weights(&self) -> &[C64] {
        &self.weights
    }
    pub fn alpha(&self) -> f64 {
        self.alpha
    }
    pub fn step(&self) -> f64 {
        self.step
    }
    pub fn scale(&self) -> f64 {
        self.scale
    }

    /// Whether p lies strictly left of the contour.
    pub fn encloses(&self, p: C64) -> bool {
        let x = (p.re - self.shift) / self.scale;
        let y = p.im.abs() / self.scale;
        match self.kind {
            ContourKind::Cotangent => {
                let q = y / D;
                q < PI && x < cotangent(q).re
            }
            ContourKind::FixedTalbot => y < PI && x < qcot(y),
            ContourKind::Parabola => x < 1.0 - 0.25 * y * y,
            ContourKind::Hyperbola => x < 1.0 - self.alpha.sin() * (y / self.alpha.cos()).asinh().cosh(),
        }
    }

    /// The smallest n that can enclose a singularity with this imaginary part at time t (the two Talbot kinds).
    pub fn min_nodes(kind: ContourKind, im: f64, t: f64) -> f64 {
        match kind {
            ContourKind::Cotangent => im.abs() * t / (D * PI),
            ContourKind::FixedTalbot => im.abs() * t / (0.4 * PI),
            _ => 0.0,
        }
    }

    /// F at all nodes, and at their conjugates if f is not real.
    fn sample(&self, f: &mut dyn FnMut(C64) -> C64, real: bool, ti: usize, count: &mut usize) -> Result<Vec<(C64, C64)>, Error> {
        let mut v = Vec::with_capacity(self.nodes.len());
        for &z in &self.nodes {
            let up = eval(f, z, ti, count)?;
            let down = if real || z.im == 0.0 { up.conj() } else { eval(f, z.conj(), ti, count)? };
            v.push((up, down));
        }
        Ok(v)
    }

    /// The sum at time t, and an error term: rounding, and the size of the outermost terms, where the contour is cut off.
    /// Those are not small if F grows to the left, as with a factor e^(-cs) and t < c.
    fn sum(&self, fs: &[(C64, C64)], t: f64) -> (C64, f64) {
        let (mut s, mut mag, mut end) = (C64::ZERO, 0.0, 0.0);
        for ((z, w), (up, down)) in self.rel.iter().zip(&self.weights).zip(fs) {
            let e = z.scale(t).exp() * *w;
            // a node on the axis is its own conjugate and is counted once
            let v = if z.im == 0.0 { e * *up } else { e * *up + e.conj() * *down };
            s += v;
            mag += e.abs() * (4.0 * f64::EPSILON * (up.abs() + down.abs()) + 4.6e-308);
            end = e.abs() * (up.abs() + down.abs());
        }
        let g = (self.shift * t).exp();
        (s.scale(g), (mag + end) * g)
    }
}

/// Inversion with one contour per time (`opts.contour`; the interval kinds are used with t0 = t1). The branch cuts of F must lie
/// inside the contour, see `Options`. Not `Converged` if a listed singularity is outside.
/// A few in a million `Converged` values are wrong although all poles are listed, also at order 1: SPEC.md, section 1.
pub fn talbot(f: &mut dyn FnMut(C64) -> C64, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
    let s0 = opts.validate(times)?;
    let mut out = Inversion::blank(times.len());
    let (ts, at) = split_delay(times, opts, &mut out);
    for (&t, &i) in ts.iter().zip(&at) {
        one_time(f, t, i, s0, opts, &mut out)?;
    }
    Ok(out)
}

/// A shift that puts all singularities into a sector of half angle <= pi/4, and that angle.
fn sector(s0: f64, opts: &Options) -> (f64, f64) {
    let off = opts.singularities.iter().filter(|p| p.im != 0.0);
    let s = off.clone().map(|p| p.re + p.im.abs()).fold(s0, f64::max);
    let d = off.map(|p| p.im.abs().atan2(s - p.re)).fold(0.0, f64::max);
    (s, d.min(FRAC_PI_4))
}

/// How much the last difference must be backed by the one before it: two rules can agree by accident.
/// At the rate 3.89^-N the differences fall by 3.89^-4 = 1/229 from one N to the next, but not while the contour passes
/// close to a pole of high order.
const BACKED: f64 = 0.01;
/// Relative tolerances from here on are coarse: two differences in a row must be within the target, that is three rules must agree.
const COARSE: f64 = 1e-4;

/// The error estimate from the last value and the two before it. The older difference counts in full at coarse tolerances
/// and may be up to COARSE |v| at finer ones, but never counts less than BACKED.
fn backed(v: C64, prev: C64, before: C64, opts: &Options) -> f64 {
    let (target, coarse) = (opts.target(v), COARSE * v.abs());
    let weight = if target >= coarse { 1.0 } else { (target / coarse).max(BACKED) };
    (v - prev).abs().max(weight * (v - before).abs())
}

/// The first n of the automatic choice, its step and the last one.
fn choice(kind: ContourKind) -> (usize, usize, usize) {
    if matches!(kind, ContourKind::Parabola | ContourKind::Hyperbola) {
        (6, 3, 36)
    } else {
        (12, 4, 64)
    }
}

/// The contour of `talbot` with n nodes at time t.
fn at_time(n: usize, t: f64, s0: f64, opts: &Options) -> Result<Contour, Error> {
    let interval = matches!(opts.contour, ContourKind::Parabola | ContourKind::Hyperbola);
    let (shift, delta) = if interval { sector(s0, opts) } else { (s0, 0.0) };
    Contour::new(opts.contour, n, t, t, shift, delta)
}

/// The first n of the automatic choice whose contour encloses the listed singularities (a larger n encloses what a smaller
/// one does), or the index of one that is outside for all n. `skip`: those that are `damped` do not count.
fn first_n(t: f64, s0: f64, opts: &Options, skip: bool) -> Result<Result<usize, usize>, Error> {
    let (mut n, step, last) = choice(opts.contour);
    loop {
        let c = at_time(n, t, s0, opts)?;
        match opts.singularities.iter().position(|&p| !(skip && damped(p, s0, t)) && !c.encloses(p)) {
            None => return Ok(Ok(n)),
            Some(index) if n >= last => return Ok(Err(index)),
            _ => n += step,
        }
    }
}

/// Whether singularities are listed and the contours that `talbot` chooses at time t enclose all of them.
pub(crate) fn sees_all(t: f64, s0: f64, opts: &Options) -> Result<bool, Error> {
    Ok(!opts.singularities.is_empty() && first_n(t, s0, opts, false)?.is_ok())
}

fn one_time(f: &mut dyn FnMut(C64) -> C64, t: f64, i: usize, s0: f64, opts: &Options, out: &mut Inversion) -> Result<(), Error> {
    opts.check_cancel()?;
    let mut run = |n: usize, out: &mut Inversion| -> Result<(C64, f64), Error> {
        opts.check_cancel()?;
        let c = at_time(n, t, s0, opts)?;
        let fs = c.sample(f, opts.real, i, &mut out.evaluations)?;
        Ok(c.sum(&fs, t))
    };
    if let Some(n) = opts.n {
        let (p, q) = (if n >= 8 { n - 4 } else { n + 4 }, if n >= 12 { n - 8 } else { n + 8 });
        // all three contours must enclose the singularities: two that do not can agree on the value without them
        let (mut bad, mut all) = (None, true);
        for n in [n, p, q] {
            let c = at_time(n, t, s0, opts)?;
            let outside = |skip: bool| opts.singularities.iter().position(|&p| !(skip && damped(p, s0, t)) && !c.encloses(p));
            bad = bad.or(outside(true));
            all &= outside(false).is_none();
        }
        let (v, r) = run(n, out)?;
        let (w, _) = run(p, out)?;
        let (x, _) = run(q, out)?;
        let e = backed(v, w, x, opts) + r;
        out.set(i, v, e, opts, bad.map(|index| Status::SingularityOutside { index }));
        if !all {
            out.unconfirmed(i);
        }
        return Ok(());
    }
    let (_, step, last) = choice(opts.contour);
    // contours that enclose all listed singularities; if there is none, those that leave damped ones outside, whose part of
    // f (order and residue are not known) is then missing without a trace
    let all = first_n(t, s0, opts, false)?;
    let mut n = match all.or(first_n(t, s0, opts, true)?) {
        Ok(n) => n,
        Err(index) => {
            out.set(i, c64(f64::NAN, 0.0), f64::INFINITY, opts, None);
            out.status[i] = Status::SingularityOutside { index };
            return Ok(());
        }
    };
    // three rules at least; two denser ones if only the last encloses them
    let last = last.max(n + 2 * step);
    let mut best = (C64::ZERO, f64::INFINITY);
    let mut before = run(n, out)?.0;
    n += step;
    let mut prev = run(n, out)?.0;
    while n + step <= last {
        n += step;
        let (v, r) = run(n, out)?;
        let e = backed(v, prev, before, opts) + r;
        if e < best.1 || !best.1.is_finite() {
            best = (v, e);
        }
        if e <= opts.target(v) || r > 10.0 * best.1 {
            break;
        }
        (before, prev) = (prev, v);
    }
    out.set(i, best.0, best.1, opts, None);
    if all.is_err() {
        out.unconfirmed(i);
    }
    Ok(())
}

/// `talbot_interval` takes at least the nodes for this tolerance, and at coarser ones is `Converged` only if the estimate is
/// below the target by the ratio of the two tolerances, but not by more than 100.
const LEAST_TOL: f64 = 1e-6;

/// Inversion with one set of nodes per window of times (parabola or hyperbola; other kinds mean hyperbola).
/// With an `n` below the automatic choice for the tolerance 1e-6 it is not `Converged`.
pub fn talbot_interval(f: &mut dyn FnMut(C64) -> C64, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
    let s0 = opts.validate(times)?;
    let kind = if opts.contour == ContourKind::Parabola { ContourKind::Parabola } else { ContourKind::Hyperbola };
    let mut out = Inversion::blank(times.len());
    let (ts, at) = split_delay(times, opts, &mut out);
    let (shift, delta) = sector(s0, opts);
    for w in windows(&ts, opts.window.unwrap_or(50.0)) {
        opts.check_cancel()?;
        let (t1, t0) = (ts[w[0]], ts[w[w.len() - 1]]);
        // the estimate comes from 3n/4 nodes, so that rule must reach the target too; a contour that was moved right
        // of the abscissa by d has terms e^(d t) times larger
        let enough = |tol: f64| {
            let digits = -tol.max(1e-13).ln() + (shift - s0) * t1;
            let n = (1.4 * digits / interval_rate(kind, t1 / t0, delta)).ceil();
            (n.min(200.0) as usize + 4).clamp(8, 200)
        };
        // with fewer nodes than this the three rules are so coarse, and so near to each other, that they agree by accident
        let least = enough(LEAST_TOL);
        let tol = opts.abs_tol.max(opts.rel_tol);
        let n = opts.n.unwrap_or(enough(tol).max(least));
        // sums made for LEAST_TOL that only just agree within a coarser tolerance have not converged
        let part = (LEAST_TOL / tol).clamp(0.01, 1.0);
        let make = |n| Contour::new(kind, n, t0, t1, shift, delta);
        let fine = make(n)?;
        // two other rules, never the same one: two can agree by accident
        let (p, q) = if n >= 8 { (3 * n / 4, 7 * n / 8) } else { (n + 1, n + 2) };
        let others = [make(p)?, make(q)?];
        // the smaller contours too: if they leave p outside, they can agree on the value without it
        let bad = opts.singularities.iter().position(|&p| !(fine.encloses(p) && others.iter().all(|c| c.encloses(p))));
        let a = fine.sample(f, opts.real, at[w[0]], &mut out.evaluations)?;
        opts.check_cancel()?;
        let mut b = Vec::with_capacity(2);
        for c in &others {
            b.push(c.sample(f, opts.real, at[w[0]], &mut out.evaluations)?);
        }
        for (k, &j) in w.iter().enumerate() {
            if k % 1024 == 1023 {
                opts.check_cancel()?;
            }
            let (v, r) = fine.sum(&a, ts[j]);
            let e = others.iter().zip(&b).map(|(c, b)| (v - c.sum(b, ts[j]).0).abs()).fold(0.0, f64::max);
            out.set(at[j], v, e + r, opts, bad.map(|index| Status::SingularityOutside { index }));
            if n < least || e + r > part * opts.target(v) {
                out.unconfirmed(at[j]);
            }
        }
    }
    Ok(out)
}
