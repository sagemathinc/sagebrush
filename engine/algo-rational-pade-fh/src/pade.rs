//! Robust Pade approximation (SPEC.md 1.1, 1.3): Gonnet, Guettel and Trefethen 2013, Algorithm 2.
use crate::scalar::{exponent_of, ldexp, Scalar, C64};
use crate::svd::{norm2, orthogonal_to, svd};
use crate::{room, Cancel, Error};

const U: f64 = f64::EPSILON / 2.0;
/// Of two candidates that both miss the order condition the later one is taken only when its residual is so much smaller.
const CLEARLY: f64 = 0.125;
/// Scalings up to so far from the one asked for, and from Auto's, are tried when p vanished although c_0..c_m don't.
const RANGE: i64 = 12;
/// `noise_poles` (SPEC.md 1.1, "Poles that only fit noise"): so far out, in Auto's variable, a pole is looked at.
const NEAR: f64 = 8.0;
/// A pole's share of the coefficients is noise up to so many times the tolerance, where they decrease ...
const NOISE_ASKED: f64 = 1000.0;
/// ... and where they grow up to the least of: so many times the misfit of what is to be replaced, so many times the tolerance,
/// and an absolute limit.
const NOISE_MISFIT: f64 = 1e4;
const NOISE_AUTO: f64 = 1e7;
const NOISE_MOST: f64 = 1e-4;
/// A misfit beyond so many times the tolerance is not due to rounding: then nothing is taken for noise there.
const NOISE_GROSS: f64 = 1e6;
/// A candidate may miss the promise that the first result keeps by so many times the tolerance (it is better elsewhere).
const BROKEN: f64 = 1000.0;

/// The change of variable made before the tolerance is applied.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Scale {
    /// None, as in the paper's program (but see [`Steps`]).
    #[default]
    None,
    /// f(2^s z), s from the slope of the coefficients' sizes: r is then meant for the disc in which f's series is good, not only
    /// for |z| <= 1. (Meant: for an entire function `tol` still ends the type early, and `status` can be any of the three.) For
    /// coefficients that are each relatively accurate. Zeros that are really rounding noise do no harm; other noise of one absolute
    /// size, as in a polynomial + 1e-16, becomes poles.
    Auto,
    /// f(2^s z).
    Pow2(i32),
}

/// What is done around the published algorithm (SPEC.md 1.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Steps {
    /// The result is judged by the order condition in the variable asked for and, where the coefficients grow (or with
    /// [`Scale::Auto`]), also in the one in which they are most alike. When a result isn't good in both, other variables are tried,
    /// Auto's first, and one that is better by both measures and has no pole that only fits noise is returned. And a lower type
    /// is taken when it fits.
    #[default]
    Guarded,
    /// Algorithm 2 as published: coefficients that grow by more than 1/tol give r = 0 ([`Status::Negligible`]).
    Paper,
}

/// Whether r is what the definition asks for, to the tolerance.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The order condition holds, to max(tol, 8(n+1)u), in every variable it is judged in (see [`Steps`]).
    Fits,
    /// It doesn't, by `residual`. Often a false alarm: the values can have all their digits.
    Misses,
    /// r = 0, NOT an approximant of f: c_0..c_m aren't 0, but below the tolerance next to the later coefficients.
    Negligible,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PadeOptions {
    /// Relative tolerance, 0 <= tol < 1; 0 switches the robustness off.
    pub tol: f64,
    pub scale: Scale,
    pub steps: Steps,
}
impl Default for PadeOptions {
    fn default() -> Self {
        PadeOptions { tol: 1e-14, scale: Scale::None, steps: Steps::Guarded }
    }
}

/// p/q with p = sum a_j z^j, q = sum b_j z^j, b_0 = 1.
#[derive(Clone, Debug, PartialEq)]
pub struct Pade<T> {
    pub a: Vec<T>,
    pub b: Vec<T>,
    /// The degree of p; None for r = 0.
    pub mu: Option<usize>,
    /// The degree of q.
    pub nu: usize,
    /// min(m - mu, n - nu); n - nu when r = 0.
    pub defect: usize,
    /// So many leading coefficients of f q - p are 0, to max(tol, 8(n+1)u) in every variable r is judged in (see [`Steps`]).
    pub matched: usize,
    /// The largest |(f q - p)_j|, j < m+n+1-defect, over ||c|| ||b||, in the variable of these where that is worst: how well the
    /// definition's condition is met.
    pub residual: f64,
    /// The smallest singular value counted into the rank, over ||c|| (infinite when there was none).
    pub sigma_kept: f64,
    /// The largest one not counted, over ||c|| (0 when there was none).
    pub sigma_dropped: f64,
    /// |b_0| of the unit null vector, before the division by it.
    pub b0: f64,
    /// The number of reductions of (m, n).
    pub hops: usize,
    /// The s of the scaling f(2^s z).
    pub scale: i32,
    /// Look at this first. (It is not an error estimate: f may have no good approximant of the type asked for.)
    pub status: Status,
}

impl<T: Scalar> Pade<T> {
    /// With `given` = m + n + 1: the definition's condition holds to the tolerance (`matched` >= given - defect), and r isn't a 0 that
    /// stands for coefficients called negligible.
    pub fn fits(&self, given: usize) -> bool {
        self.status != Status::Negligible && self.matched >= given.saturating_sub(self.defect)
    }
    /// r(z). Infinite or NaN at a pole; the limit at +-infinity (real).
    pub fn eval(&self, z: T) -> T {
        eval(&self.a, &self.b, z)
    }
}
impl Pade<f64> {
    /// r at a complex point.
    pub fn eval_complex(&self, z: C64) -> C64 {
        let up = |v: &[f64]| -> Vec<C64> { v.iter().map(|x| C64::new(*x, 0.0)).collect() };
        eval(&up(&self.a), &up(&self.b), z)
    }
}

fn horner<'a, T: Scalar>(c: impl Iterator<Item = &'a T>, z: T) -> T {
    c.fold(T::default(), |s, x| s * z + *x)
}
pub(crate) fn eval<T: Scalar>(a: &[T], b: &[T], z: T) -> T {
    if a.is_empty() || b.is_empty() {
        return T::from_re(f64::NAN);
    }
    if a.len() == 1 && a[0] == T::default() && z.re() == z.re() && z.im() == z.im() {
        return T::default();
    }
    if z.abs1() <= 1.0 {
        return T::div(horner(a.iter().rev(), z), horner(b.iter().rev(), z));
    }
    // p = z^mu P(1/z), q = z^nu Q(1/z)
    let w = if z.finite() || T::REAL {
        T::div(T::from_re(1.0), z)
    } else {
        return T::from_re(f64::NAN);
    };
    let r = T::div(horner(a.iter(), w), horner(b.iter(), w));
    let (mu, nu) = (a.len() - 1, b.len() - 1);
    let (base, mut e) = if mu >= nu { (z, mu - nu) } else { (w, nu - mu) };
    let (mut r, mut base) = (r, base);
    while e > 0 {
        if e & 1 == 1 {
            r = r * base;
        }
        e >>= 1;
        if e > 0 {
            base = base * base;
        }
    }
    r
}

/// The slope de/dk (as (de, dk), dk > 0) of the upper convex hull of the points (k, floor(log2 max(|re c_k|, |im c_k|))), c_k != 0,
/// at their mean k. What lies below the hull (zeros that are rounding noise) has no influence on it. For 2^i f(2^j z) it is
/// more by exactly j: the points move by a linear function of k.
fn hull_slope<T: Scalar>(c: &[T]) -> (i128, i128) {
    let hull = hull(c);
    let (count, sum) = c.iter().enumerate().filter(|(_, x)| exponent_of(**x).is_some()).fold((0i128, 0i128), |s, (k, _)| (s.0 + 1, s.1 + k as i128));
    // the edge over the mean; at a corner, from the corner before to the one after
    let left = hull.iter().rev().find(|p| p.0 * count < sum);
    let right = hull.iter().find(|p| p.0 * count > sum);
    match (left, right) {
        (Some(p), Some(q)) => (q.1 - p.1, q.0 - p.0),
        _ => (0, 1),
    }
}
/// The corners of the hull, from left to right.
fn hull<T: Scalar>(c: &[T]) -> Vec<(i128, i128)> {
    let mut hull: Vec<(i128, i128)> = Vec::new();
    for (k, x) in c.iter().enumerate() {
        let Some(e) = exponent_of(*x) else { continue };
        let q = (k as i128, e as i128);
        while let [.., o, p] = hull[..] {
            if (p.1 - o.1) * (q.0 - o.0) > (q.1 - o.1) * (p.0 - o.0) {
                break;
            }
            hull.pop();
        }
        hull.push(q);
    }
    hull
}

/// Auto's s, minus the slope rounded (the floor of x + 1/2, so that it moves with the slope by exactly j).
fn auto_scale((de, dk): (i128, i128)) -> i64 {
    (dk - 2 * de).div_euclid(2 * dk) as i64
}

fn check_input<T: Scalar>(c: &[T], m: usize, n: usize, opts: &PadeOptions) -> Result<usize, Error> {
    if !(opts.tol >= 0.0 && opts.tol < 1.0) {
        return Err(Error::BadTolerance);
    }
    let needed = m.checked_add(n).and_then(|x| x.checked_add(1)).ok_or(Error::TooLarge)?;
    if c.len() < needed {
        return Err(Error::TooFewCoefficients { needed, given: c.len() });
    }
    room::<T>(&[n, n + 1])?;
    if let Some(i) = c[..needed].iter().position(|x| !x.finite()) {
        return Err(Error::NonFinite(i));
    }
    Ok(needed)
}

pub(crate) fn robust<T: Scalar>(c: &[T], m: usize, n: usize, opts: &PadeOptions, cancel: Cancel) -> Result<Pade<T>, Error> {
    let needed = check_input(c, m, n, opts)?;
    let c = &c[..needed];
    let slope = hull_slope(c);
    let auto = auto_scale(slope);
    let s = match opts.scale {
        Scale::None => 0,
        Scale::Pow2(s) => s as i64,
        Scale::Auto => auto,
    };
    let own_view = [View::new(c, s, None)];
    if opts.steps == Steps::Paper {
        return unscale(rescaled(c, m, n, None, s, opts, &own_view, cancel)?.0, s, c, cancel);
    }
    let [v] = own_view;
    let views = [v, View::new(c, auto, Some(slope))];
    // What is promised: where the coefficients grow in the variable asked for, the first ones are small next to ||c||, and to lose
    // them is an error in all of the disc of convergence: then both views count. Where they decrease, the last ones are
    // small and may be noise: then only the variable asked for (SPEC.md 1.1).
    let decreasing = opts.scale != Scale::Auto && -slope.0 > s as i128 * slope.1;
    let promised = if decreasing { &views[..1] } else { &views[..] };
    let (first, own) = rescaled(c, m, n, None, s, opts, promised, cancel)?;
    // (what keeps the promise is not given up for a candidate that is far from doing so)
    let kept = decreasing && first.status == Status::Fits;
    let mut best = (first, s);
    // The candidates are compared by both views, whatever is promised.
    if decreasing && best.0.mu.is_some() {
        judge(&mut best, c, m, n, opts, &views, cancel)?;
    }
    let mut tried = vec![s];
    // Auto's variable, those that suit the denominators found so far, and, only while all were 0, some around them
    let mut next = vec![auto, s + own];
    let mut near = (1..=RANGE).flat_map(|k| [s - k, s + k, auto - k, auto + k]);
    while best.0.status != Status::Fits {
        let at = if !next.is_empty() {
            next.remove(0)
        } else {
            match near.next() {
                Some(at) if best.0.mu.is_none() => at,
                _ => break,
            }
        };
        if tried.contains(&at) {
            continue;
        }
        tried.push(at);
        let (mut r, own) = rescaled(c, m, n, None, at, opts, &views, cancel)?;
        if at == auto {
            next.push(auto + own);
        }
        for again in [true, false] {
            let better = best.0.mu.is_none() || r.status == Status::Fits || r.residual < CLEARLY * best.0.residual;
            if r.mu.is_none() || !better {
                break;
            }
            let noise = if best.0.mu.is_none() { 0 } else { noise_poles((&r, at), &best.0, c, [s, auto], decreasing, loose(opts.tol, n), cancel)? };
            if noise == 0 {
                let tol = loose(opts.tol, n);
                if kept && worst(promised, (at, lift(c, at)), &r.a, &r.b, tol, r.defect, cancel)?.1 > BROKEN * tol {
                    break;
                }
                best = (r, at);
                break;
            }
            // (such a pole can also be one with a zero upon it, beside all that is needed: then r's type less those will do)
            let from = (r.mu.unwrap_or(0).checked_sub(noise), r.nu.checked_sub(noise));
            let (true, (Some(mu), Some(nu))) = (again, from) else { break };
            r = rescaled(c, m, n, Some((mu, nu)), at, opts, &views, cancel)?.0;
        }
    }
    if decreasing && best.0.mu.is_some() {
        judge(&mut best, c, m, n, opts, promised, cancel)?;
    }
    unscale(best.0, best.1, c, cancel)
}

/// Measures r (in the variable 2^at z) again, in other views.
fn judge<T: Scalar>((r, at): &mut (Pade<T>, i64), c: &[T], m: usize, n: usize, opts: &PadeOptions, views: &[View<T>], cancel: Cancel) -> Result<(), Error> {
    (r.matched, r.residual) = worst(views, (*at, lift(c, *at)), &r.a, &r.b, loose(opts.tol, n), r.defect, cancel)?;
    r.status = if r.matched >= m + n + 1 - r.defect { Status::Fits } else { Status::Misses };
    Ok(())
}
/// The worst (matched, residual).
fn worst<T: Scalar>(views: &[View<T>], st: (i64, i64), a: &[T], b: &[T], loose: f64, defect: usize, cancel: Cancel) -> Result<(usize, f64), Error> {
    let mut worst = (usize::MAX, 0.0f64);
    for v in views {
        let q = v.measure(st, a, b, loose, defect, cancel)?;
        worst = (worst.0.min(q.0), worst.1.max(q.1));
    }
    Ok(worst)
}

/// How many poles of r, a candidate in the variable 2^at z to replace `best`, only fit noise (SPEC.md 1.1)?
fn noise_poles<T: Scalar>((r, at): (&Pade<T>, i64), best: &Pade<T>, c: &[T], [s, auto]: [i64; 2], decreasing: bool, loose: f64, cancel: Cancel) -> Result<usize, Error> {
    if r.nu == 0 || (!decreasing && (r.nu <= best.nu || best.residual > NOISE_GROSS * loose)) {
        return Ok(0);
    }
    let up = |v: &[T]| -> Vec<C64> { v.iter().map(|x| C64::new(x.re(), x.im())).collect() };
    let (a, b) = (up(&r.a), up(&r.b));
    let slope: Vec<C64> = b.iter().enumerate().skip(1).map(|(j, x)| x.scale(j as f64)).collect();
    let (view, limit) = if decreasing {
        (s, NOISE_ASKED * loose)
    } else {
        (auto, (NOISE_MISFIT * best.residual).min(NOISE_AUTO * loose).min(NOISE_MOST))
    };
    // ||c|| in that variable, in the units of a and b
    let (f, e) = weighted(c, view, &vec![(1.0, 0); c.len()]);
    let norm = ldexp(f, e + lift(c, at));
    let mut count = 0;
    for p in roots(&b, cancel)? {
        let size = p.abs();
        if !(ldexp(size, at - auto) <= NEAR) {
            continue;
        }
        // its part of r, residue/(z - p), has coefficients of the sizes |residue| / |p|^(k+1): the largest is the first or the last
        let first = C64::div(eval(&a, &slope, p), p).abs();
        let share = first * f64::max(1.0, power(ldexp(1.0 / size, view - at), c.len() - 1)) / norm;
        // (where the coefficients decrease, a pole in |z| < 1 needs a zero beside it to go unseen)
        if share <= limit || (decreasing && ldexp(size, at - s) < 1.0) {
            count += 1;
        }
    }
    Ok(count)
}
fn power(mut x: f64, mut k: usize) -> f64 {
    let mut r = 1.0;
    while k > 0 {
        if k & 1 == 1 {
            r *= x;
        }
        x *= x;
        k >>= 1;
    }
    r
}

/// The zeros of q, |q_0| = 1, by simultaneous Newton steps on q(z)/prod_(j != i) (z - z_j) (SPEC.md 1.1).
fn roots(q: &[C64], cancel: Cancel) -> Result<Vec<C64>, Error> {
    let n = q.len() - 1;
    // start: as many on the circle |z| = 2^-slope as the edge of the hull of the sizes is long
    let mut z: Vec<C64> = Vec::with_capacity(n);
    let turn = C64::new(0.6, 0.8); // (no root of unity: the angles never repeat)
    let mut at = C64::new(0.8, 0.6);
    for w in hull(q).windows(2) {
        let (de, dk) = (w[1].1 - w[0].1, w[1].0 - w[0].0);
        let e = (-de).div_euclid(dk);
        let radius = ldexp(1.0 + (-de).rem_euclid(dk) as f64 / dk as f64, e as i64);
        for _ in 0..dk {
            z.push(at.scale(radius));
            at = at * turn;
            at = at.scale(1.0 / at.abs());
        }
    }
    // (fewer than the degree when a small last coefficient has underflowed to 0: the others are at infinity)
    let n = z.len();
    let slope: Vec<C64> = q.iter().enumerate().skip(1).map(|(j, x)| x.scale(j as f64)).collect();
    let one = C64::new(1.0, 0.0);
    let mut done = vec![false; n];
    for _ in 0..200 {
        let mut all = true;
        for i in 0..n {
            if i % 64 == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            if done[i] {
                continue;
            }
            // one over the step
            let others = z.iter().filter(|x| **x != z[i]).fold(C64::default(), |s, x| s + C64::div(one, z[i] - *x));
            let newton = eval(&slope, q, z[i]);
            let step = C64::div(one, newton - others);
            if newton.finite() && step.finite() {
                z[i] = z[i] - step;
                done[i] = step.abs() <= 1e-13 * z[i].abs();
            } else {
                done[i] = true; // (on a zero)
            }
            all &= done[i];
        }
        if all {
            break;
        }
    }
    Ok(z)
}

/// f's coefficients in the variable 2^at z, and what is needed to measure the order condition there, or in the variable
/// 2^x z, x = -slope not rounded: then the k-th residual gets the weight m_k 2^(e_k), within 7 % of 2^((x - at) k).
struct View<T> {
    at: i64,
    /// c_k 2^(at k + lift)
    h: Vec<T>,
    lift: i64,
    w: Vec<(f64, i64)>,
    /// ||h|| with the weights
    norm: (f64, i64),
}
impl<T: Scalar> View<T> {
    fn new(c: &[T], at: i64, slope: Option<(i128, i128)>) -> Self {
        let lift = lift(c, at);
        let h: Vec<T> = c.iter().enumerate().map(|(k, x)| x.ldexp(at * k as i64 + lift)).collect();
        let (num, den) = slope.map_or((0, 1), |(de, dk)| (-de - at as i128 * dk, dk));
        // (1 + t for 2^t, 0 <= t < 1)
        let w: Vec<(f64, i64)> = (0..c.len() as i128).map(|k| (1.0 + (num * k).rem_euclid(den) as f64 / den as f64, (num * k).div_euclid(den) as i64)).collect();
        let norm = weighted(&h, 0, &w);
        View { at, h, lift, w, norm }
    }
    /// (matched, residual) of a/b, which belongs to the coefficients c_k 2^(s k + t).
    fn measure(&self, (s, t): (i64, i64), a: &[T], b: &[T], loose: f64, defect: usize, cancel: Cancel) -> Result<(usize, f64), Error> {
        let by = self.at - s;
        let (f, g) = weighted(b, by, &self.w);
        let (p, q) = self.norm;
        // (q's largest coefficient near 1)
        let e = lift(b, by);
        let b: Vec<T> = b.iter().enumerate().map(|(j, x)| x.ldexp(by * j as i64 + e)).collect();
        let a: Vec<T> = a.iter().enumerate().map(|(j, x)| x.ldexp(by * j as i64 + e + self.lift - t)).collect();
        let (mut matched, mut top) = (None, 0.0f64);
        for j in 0..self.h.len() {
            if j % 1024 == 1023 && cancel() {
                return Err(Error::Cancelled);
            }
            let r = b.iter().take(j + 1).enumerate().fold(-a.get(j).copied().unwrap_or_default(), |s, (i, x)| s + self.h[j - i] * *x);
            let r = ldexp(r.abs() * self.w[j].0 / (f * p), self.w[j].1 - e - g - q);
            // (NaN: an overflow)
            let r = if r.is_nan() { f64::INFINITY } else { r };
            if matched.is_none() && r > loose {
                matched = Some(j);
            }
            if j + defect < self.h.len() {
                top = top.max(r);
            } else if matched.is_some() {
                break;
            }
        }
        Ok((matched.unwrap_or(self.h.len()), top))
    }
}
/// (f, e) with f 2^e the 2-norm of the v_j 2^(by j) times weight.
fn weighted<T: Scalar>(v: &[T], by: i64, w: &[(f64, i64)]) -> (f64, i64) {
    let e = |j: usize| by * j as i64 + w[j].1;
    let top = v.iter().enumerate().filter_map(|(j, x)| Some(exponent_of(*x)? + e(j))).max().unwrap_or(0);
    let s: f64 = v.iter().enumerate().map(|(j, x)| x.ldexp(e(j) - top).scale(w[j].0)).map(|x| x.abs() * x.abs()).sum();
    (if s > 0.0 { s.sqrt() } else { 1.0 }, top)
}
fn loose(tol: f64, n: usize) -> f64 {
    f64::max(tol, 8.0 * (n + 1) as f64 * U)
}

/// The exponent that brings the largest c_k 2^(s k) into [1, 2).
fn lift<T: Scalar>(c: &[T], s: i64) -> i64 {
    c.iter().enumerate().filter_map(|(k, x)| Some(exponent_of(*x)? + s * k as i64)).max().map_or(0, |e| -e)
}

/// The result for f(2^s z), found from the type `from` down (default (m, n)), not yet scaled back, and the slope of its q before
/// anything was dropped.
#[allow(clippy::too_many_arguments)]
fn rescaled<T: Scalar>(c: &[T], m: usize, n: usize, from: Option<(usize, usize)>, s: i64, opts: &PadeOptions, views: &[View<T>], cancel: Cancel) -> Result<(Pade<T>, i64), Error> {
    let t = lift(c, s);
    let h: Vec<T> = c.iter().enumerate().map(|(k, x)| x.ldexp(s * k as i64 + t)).collect();
    let measure = |a: &[T], b: &[T], defect: usize| worst(views, (s, t), a, b, loose(opts.tol, n), defect, cancel);
    let mut r = scaled(&h, m, n, from, opts, &measure, cancel)?;
    if r.0.mu.is_none() && c[..=m].iter().any(|x| *x != T::default()) {
        // (also when they have all underflowed in h)
        r.0.status = Status::Negligible;
    }
    Ok(r)
}

fn unscale<T: Scalar>(mut r: Pade<T>, s: i64, c: &[T], cancel: Cancel) -> Result<Pade<T>, Error> {
    if cancel() {
        return Err(Error::Cancelled);
    }
    let t = lift(c, s);
    r.scale = s as i32;
    if r.mu.is_some() {
        for (j, x) in r.a.iter_mut().enumerate() {
            *x = x.ldexp(-s * j as i64 - t);
        }
        for (j, x) in r.b.iter_mut().enumerate() {
            *x = x.ldexp(-s * j as i64);
        }
        let ok = |v: &[T]| v.iter().all(|x| x.finite()) && v.last().is_some_and(|x| *x != T::default());
        if !ok(&r.a) || !ok(&r.b) {
            return Err(Error::Range);
        }
    }
    Ok(r)
}

/// The columns of (C diag(w))*, for the n x (n+1) matrix C[i][j] = h_(m+1+i-j).
fn adjoint<T: Scalar>(h: &[T], m: usize, n: usize, w: Option<&[f64]>) -> Vec<T> {
    let mut a = Vec::with_capacity(n * (n + 1));
    for i in 0..n {
        for j in 0..=n {
            let x = if m + 1 + i >= j { h[m + 1 + i - j].conj() } else { T::default() };
            a.push(match w {
                Some(w) => x.scale(w[j]),
                None => x,
            });
        }
    }
    a
}

/// p/q before the division by b_0, on the scaled coefficients. a empty: r = 0.
struct Raw<T> {
    a: Vec<T>,
    b: Vec<T>,
    kept: f64,
    dropped: f64,
    hops: usize,
    slope: i64,
}

/// b without the entries at both ends that are at most `tol` in size (never the largest); returns (first, end).
fn ends<T: Scalar>(b: &[T], tol: f64) -> (usize, usize) {
    let top = b.iter().fold(0.0, |s, x| f64::max(s, x.abs()));
    let keep = |x: &T| x.abs() > tol || x.abs() == top;
    (b.iter().position(keep).unwrap_or(0), b.iter().rposition(keep).map_or(1, |i| i + 1))
}

/// Steps 3 to 8 of the paper's Algorithm 2.
fn algorithm2<T: Scalar>(h: &[T], m0: usize, n0: usize, tol: f64, norm: f64, cancel: Cancel) -> Result<Raw<T>, Error> {
    let tau = tol * norm;
    let (mut kept, mut dropped, mut hops) = (f64::INFINITY, 0.0f64, 0);
    let (mut m, mut n) = (m0, n0);
    while n > 0 {
        let sv = svd(&adjoint(h, m, n, None), n, n + 1, false, cancel)?.s;
        let rho = sv.iter().filter(|x| **x > tau).count();
        kept = sv[..rho].last().map_or(f64::INFINITY, |x| x / norm);
        if rho == n {
            break;
        }
        dropped = dropped.max(sv[rho] / norm);
        hops += 1;
        m = m.saturating_sub(n - rho);
        n = rho;
    }
    let (mut a, mut b);
    let mut slope = 0;
    if n == 0 {
        a = h[..=m].to_vec();
        b = vec![T::from_re(1.0)];
    } else {
        // the null vector, then again with small entries weighted down, which keeps its zeros (GGT section 4)
        let q = orthogonal_to(&mut adjoint(h, m, n, None), n, cancel)?;
        let w: Vec<f64> = q.iter().map(|x| x.abs() + f64::EPSILON.sqrt()).collect();
        let q = orthogonal_to(&mut adjoint(h, m, n, Some(&w)), n, cancel)?;
        b = q.iter().zip(&w).map(|(x, w)| x.scale(*w)).collect::<Vec<T>>();
        let nb = norm2(&b).sqrt();
        for x in b.iter_mut() {
            *x = T::div(*x, T::from_re(nb));
        }
        a = Vec::with_capacity(m + 1);
        for i in 0..=m {
            if i % 1024 == 1023 && cancel() {
                return Err(Error::Cancelled);
            }
            a.push(b.iter().take(i + 1).enumerate().fold(T::default(), |s, (j, x)| s + h[i - j] * *x));
        }
        slope = auto_scale(hull_slope(&b));
        let (lam, end) = ends(&b, tol);
        b.truncate(end);
        b.drain(..lam);
        a.drain(..lam.min(a.len()));
    }
    let end = a.iter().rposition(|x| x.abs() > tau).map_or(0, |i| i + 1);
    a.truncate(end);
    Ok(Raw { a, b, kept, dropped, hops, slope })
}

type Measure<'a, T> = &'a dyn Fn(&[T], &[T], usize) -> Result<(usize, f64), Error>;

fn scaled<T: Scalar>(h: &[T], m0: usize, n0: usize, from: Option<(usize, usize)>, opts: &PadeOptions, measure: Measure<T>, cancel: Cancel) -> Result<(Pade<T>, i64), Error> {
    let norm = norm2(h).sqrt();
    let tol = opts.tol;
    let loose = loose(tol, n0);
    let zero = |kept, dropped, hops| Pade {
        a: vec![T::default()],
        b: vec![T::from_re(1.0)],
        mu: None,
        nu: 0,
        defect: n0,
        matched: h.iter().position(|x| x.abs() > loose * norm).unwrap_or(h.len()),
        residual: if norm > 0.0 { h[..=m0].iter().fold(0.0, |s, x| f64::max(s, x.abs())) / norm } else { 0.0 },
        sigma_kept: kept,
        sigma_dropped: dropped,
        b0: 1.0,
        hops,
        scale: 0,
        status: if h[..=m0].iter().all(|x| *x == T::default()) { Status::Fits } else { Status::Negligible },
    };
    if h[..=m0].iter().all(|x| x.abs() <= tol * norm) {
        return Ok((zero(f64::INFINITY, 0.0, 0), 0));
    }
    let (m1, n1) = from.unwrap_or((m0, n0));
    let mut r = algorithm2(h, m1, n1, tol, norm, cancel)?;
    if r.a.is_empty() {
        return Ok((zero(r.kept, r.dropped, r.hops), r.slope));
    }
    // The null vector is only known to about tol/sigma_kept: try the type without the entries below that, and take it when it
    // fits the data as the definition asks (SPEC.md 1.1).
    while opts.steps == Steps::Guarded && tol > 0.0 && r.b.len() > 1 && r.kept < 1.0 {
        let fuzz = tol / r.kept;
        let (lam, end) = ends(&r.b, fuzz);
        let last = r.a.iter().rposition(|x| x.abs() > fuzz * norm).unwrap_or(0);
        let (m, n) = (last.saturating_sub(lam), end - 1 - lam);
        if m + n + 2 >= r.a.len() + r.b.len() {
            break;
        }
        let s = algorithm2(h, m, n, tol, norm, cancel)?;
        if s.a.is_empty() || s.a.len() + s.b.len() >= r.a.len() + r.b.len() {
            break;
        }
        let defect = (m0 + 1 - s.a.len()).min(n0 + 1 - s.b.len());
        if measure(&s.a, &s.b, defect)?.1 > loose {
            break;
        }
        r = Raw { hops: r.hops + s.hops + 1, dropped: r.dropped.max(s.dropped), ..s };
    }
    let Raw { mut a, mut b, kept, dropped, hops, slope } = r;
    let (mu, nu) = (a.len() - 1, b.len() - 1);
    let defect = (m0 - mu).min(n0 - nu);
    let (matched, residual) = measure(&a, &b, defect)?;
    let b0 = b[0];
    let size = b0.abs() / norm2(&b).sqrt();
    for x in a.iter_mut().chain(b.iter_mut()) {
        *x = T::div(*x, b0);
    }
    b[0] = T::from_re(1.0);
    let status = if matched >= h.len() - defect { Status::Fits } else { Status::Misses };
    let p = Pade { a, b, mu: Some(mu), nu, defect, matched, residual, sigma_kept: kept, sigma_dropped: dropped, b0: size, hops, scale: 0, status };
    Ok((p, slope))
}

/// The approximants of all types up to (m, n).
#[derive(Clone, Debug, PartialEq)]
pub struct PadeTable<T> {
    m: usize,
    n: usize,
    cells: Vec<Pade<T>>,
}
impl<T: Scalar> PadeTable<T> {
    /// The approximant of type (i, j): numerator degree at most i, denominator degree at most j.
    pub fn get(&self, i: usize, j: usize) -> Option<&Pade<T>> {
        if i > self.m || j > self.n {
            return None;
        }
        self.cells.get(i * (self.n + 1) + j)
    }
    /// (m, n)
    pub fn dims(&self) -> (usize, usize) {
        (self.m, self.n)
    }
    /// The exact types (mu, nu), row i = numerator degree, row-major.
    pub fn types(&self) -> Vec<(Option<usize>, usize)> {
        self.cells.iter().map(|p| (p.mu, p.nu)).collect()
    }
}

pub(crate) fn table<T: Scalar>(c: &[T], m: usize, n: usize, opts: &PadeOptions, cancel: Cancel) -> Result<PadeTable<T>, Error> {
    check_input(c, m, n, opts)?;
    let mut cells = Vec::with_capacity(room::<Pade<T>>(&[m + 1, n + 1])?);
    for i in 0..=m {
        for j in 0..=n {
            if cancel() {
                return Err(Error::Cancelled);
            }
            cells.push(robust(c, i, j, opts, cancel)?);
        }
    }
    Ok(PadeTable { m, n, cells })
}
