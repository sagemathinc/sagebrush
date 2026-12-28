//! Powell's conjugate direction method with the replacement rule of his 1964 paper.
//! Adapted from SciPy 1.18.1, scipy/optimize/_optimize.py: `_minimize_powell`, `_linesearch_powell`,
//! `_line_for_search`, `bracket`, `Brent.optimize`, `_minimize_scalar_bounded`
//! (BSD-3-Clause, LICENSE-SCIPY.txt).
//!
//! That file starts with this notice:
//! ******NOTICE***************
//! optimize.py module by Travis E. Oliphant
//!
//! You may copy and use this module as you see fit with no
//! guarantee implied provided you keep this notice in all copies.
//! *****END NOTICE************

use crate::eval::{positive, sticky, Common, Error, Ev, Kind, Outcome, Problem, Progress, Status, Stop, Watch};
use crate::la::{exponent, shifted};
use std::cell::Cell;

/// Options of [`powell`].
#[derive(Debug, Clone, PartialEq)]
pub struct PowellOptions {
    pub common: Common,
    /// Relative tolerance of the line searches (they run at 100 xtol).
    pub xtol: f64,
    /// Stop when one round lowers f by at most ftol (|f_old| + |f_new|) / 2.
    pub ftol: f64,
    /// Initial directions (n rows over the free variables, scaled); None: the coordinate directions.
    pub directions: Option<Vec<Vec<f64>>>,
}

impl Default for PowellOptions {
    fn default() -> Self {
        PowellOptions { common: Common::default(), xtol: 1e-4, ftol: 1e-4, directions: None }
    }
}

/// Minimise by Powell's method.
///
/// With bounds it often says `Converged` at a point that is not a minimum, as SciPy's method does (rates in SPEC.md); use
/// [`minimize_quadratic`](crate::minimize_quadratic) there.
///
/// `Converged` also needs that along each direction of the last round f was finite at another point and the line search met its
/// tolerance; otherwise the run ends as `Stalled`.  In a box more than about 1e100 wide the line search can need more than its 500 values.
pub fn powell(
    f: &mut dyn FnMut(&[f64]) -> f64,
    problem: &Problem<'_>,
    options: &PowellOptions,
    cancel: &dyn Fn() -> bool,
) -> Result<Outcome, Error> {
    powell_watched(f, problem, options, cancel, None)
}

/// [`powell`], and `watch` is called at the end of each round of line searches.
pub fn powell_watched(
    f: &mut dyn FnMut(&[f64]) -> f64,
    problem: &Problem<'_>,
    options: &PowellOptions,
    cancel: &dyn Fn() -> bool,
    watch: Option<Watch<'_>>,
) -> Result<Outcome, Error> {
    if !positive(options.xtol) {
        return Err(Error::BadOption("xtol"));
    }
    if !(options.ftol >= 0.0 && options.ftol.is_finite()) {
        return Err(Error::BadOption("ftol"));
    }
    // (as a function of this one's: the borrows of `ev` are shorter than the caller's)
    let mut tell = watch.map(|w| move |now: &Progress<'_>| w(now));
    let hit = Cell::new(false);
    let cancel = &sticky(cancel, &hit);
    let mut raw = |x: &[f64], out: &mut [f64]| out[0] = f(x);
    let mut ev = Ev::new(&mut raw, cancel, Kind::Scalar, 1, problem, &options.common)?;
    ev.watch = tell.as_mut().map(|t| t as Watch<'_>);
    let n = ev.n();
    let mut dirs = match &options.directions {
        None => (0..n).map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.0 }).collect()).collect(),
        Some(d) => {
            if d.len() != n || d.iter().any(|r| r.len() != n) {
                return Err(Error::Dimension);
            }
            if d.iter().flatten().any(|v| !v.is_finite()) || crate::la::Lu::new(d.clone(), cancel).is_none() {
                return Err(if cancel() { Error::Cancelled } else { Error::BadOption("directions") });
            }
            d.clone()
        }
    };
    let mut x = ev.start.clone();
    let status = match ev.begin(&mut x)? {
        Err(s) => s,
        Ok(_) if n == 0 => Status::Converged,
        Ok(f0) => run(&mut ev, options, x, f0, &mut dirs).unwrap_or_else(|s| s),
    };
    ev.directions = dirs;
    Ok(ev.finish(status))
}

fn run(ev: &mut Ev<'_>, o: &PowellOptions, mut x: Vec<f64>, mut fval: f64, dirs: &mut [Vec<f64>]) -> Result<Status, Stop> {
    let n = ev.n();
    let tol = o.xtol * 100.0;
    let mut x1 = x.clone();
    loop {
        ev.next_iter()?;
        let fx = fval;
        let mut blind = false;
        let mut big = 0;
        let mut delta = 0.0;
        let mut values = vec![fx];
        for (i, d) in dirs.iter().enumerate() {
            let before = fval;
            let (found, seen) = line(ev, &x, d, fval, tol)?;
            blind |= !seen;
            if let Some((y, fy, _)) = found {
                x = y;
                fval = fy;
            }
            values.push(fval);
            if before - fval > delta {
                delta = before - fval;
                big = i;
            }
        }
        ev.radius = x.iter().zip(&x1).fold(0.0f64, |m, (a, b)| m.max((a - b).abs()));
        ev.watched_at(&x, fval)?;
        // SciPy's test in quarters: the sum of two values near the end of the range would be infinite, and the test true.
        let (old, new) = (0.25 * fx, 0.25 * fval);
        if 2.0 * (old - new) <= o.ftol * (old.abs() + new.abs()) + 0.25e-20 {
            // Every direction must have been tested (see `line`): not if the domain of f or the box ends at x, or if the steps are below
            // the rounding unit of x.
            return Ok(if blind { Status::Stalled } else { Status::Converged });
        }
        if ev.is_noise(&values) {
            return Ok(Status::NoiseLevel);
        }
        // Here, as SciPy does, and not at the next round: the values between the two would be spent for nothing.
        if ev.iters >= ev.max_iters {
            return Ok(Status::IterLimit);
        }
        let d: Vec<f64> = x.iter().zip(&x1).map(|(a, b)| a - b).collect();
        x1.copy_from_slice(&x);
        let t = range(ev, &x, &d).1.min(1.0);
        let mut x2: Vec<f64> = x.iter().zip(&d).map(|(a, b)| a + t * b).collect();
        let f2 = ev.at(&mut x2)?;
        if fx > f2 {
            // The test is of third degree in f: a power of two keeps it in range.
            let (a, b, c) = (fx - fval - delta, fx - f2, fx + f2 - 2.0 * fval);
            let k = -exponent(&[a, b, c, delta]);
            let (a, b, c, delta) = (shifted(a, k), shifted(b, k), shifted(c, k), shifted(delta, k));
            if 2.0 * c * (a * a) - delta * (b * b) < 0.0 {
                if let (Some((y, fy, moved)), _) = line(ev, &x, &d, fval, tol)? {
                    x = y;
                    fval = fy;
                    if moved.iter().any(|v| *v != 0.0) {
                        dirs.swap(big, n - 1);
                        dirs[n - 1] = moved;
                    }
                }
            }
        }
    }
}

/// The interval of t with x + t d inside the box.
fn range(ev: &Ev<'_>, x: &[f64], d: &[f64]) -> (f64, f64) {
    let (mut lo, mut hi) = (f64::NEG_INFINITY, f64::INFINITY);
    for i in 0..x.len() {
        if d[i] != 0.0 {
            let (a, b) = ((ev.lo[i] - x[i]) / d[i], (ev.hi[i] - x[i]) / d[i]);
            lo = lo.max(a.min(b));
            hi = hi.min(a.max(b));
        }
    }
    if hi >= lo {
        (lo, hi)
    } else {
        (0.0, 0.0)
    }
}

type Found = Option<(Vec<f64>, f64, Vec<f64>)>;

/// Minimise along x + t d.  None if no better point was found; and whether the line was tested:
/// a finite value was seen at a point other than x, and the search ended by its tolerance.
fn line(ev: &mut Ev<'_>, x: &[f64], d: &[f64], fx: f64, tol: f64) -> Result<(Found, bool), Stop> {
    let (lo, hi) = range(ev, x, d);
    if !(lo < hi) || d.iter().all(|v| *v == 0.0) {
        return Ok((None, false));
    }
    let seen = Cell::new(false);
    let mut g = |t: f64| -> Result<f64, Stop> {
        let mut y: Vec<f64> = x.iter().zip(d).map(|(a, b)| a + t * b).collect();
        let v = ev.at(&mut y)?;
        seen.set(seen.get() || (v.is_finite() && y != x));
        Ok(v)
    };
    let free = lo == f64::NEG_INFINITY && hi == f64::INFINITY;
    let (mut t, mut ft, mut done) = if free {
        let (t, ft) = brent(&mut g, tol)?;
        (t, ft, true)
    } else if lo.is_finite() && hi.is_finite() {
        bounded(&mut g, lo, hi, tol / 100.0)?
    } else {
        // One infinite end: search in atan(t).
        let (s, fs, done) = bounded(&mut |s| g(s.tan()), lo.atan(), hi.atan(), tol / 100.0)?;
        (s.tan(), fs, done)
    };
    if !free && !seen.get() {
        // Not in SciPy: only infinite values between the bounds.  Search again between the farthest ends that have a finite value.
        let a = shorten(&mut g, lo.max(-f64::MAX))?;
        let b = shorten(&mut g, hi.min(f64::MAX))?;
        if a.0 < b.0 {
            (t, ft, done) = bounded(&mut g, a.0, b.0, tol / 100.0)?;
        }
        for end in [a, b] {
            if end.1 < ft {
                (t, ft) = end;
            }
        }
    }
    // SciPy moves even when the line search ends at a higher value; keeping x makes f monotone.
    if !(ft < fx) {
        return Ok((None, done && seen.get()));
    }
    let moved: Vec<f64> = d.iter().map(|v| t * v).collect();
    let mut y: Vec<f64> = x.iter().zip(d).map(|(a, b)| a + t * b).collect();
    ev.clip(&mut y);
    Ok((Some((y, ft, moved)), done && seen.get()))
}

/// The first of t, t/2, t/4, ... with a finite value, and this value, if the finite values lie around 0 without a gap;
/// (0, infinity) if there is none.  The exponent is doubled, then bisected.
fn shorten(g: Line<'_>, t: f64) -> Result<(f64, f64), Stop> {
    let (mut bad, mut good, mut found) = (0, 0, (t, g(t)?));
    while found.1 == f64::INFINITY {
        bad = good;
        good = (2 * good).max(1);
        let s = shifted(t, -good);
        if s == 0.0 {
            return Ok((0.0, f64::INFINITY));
        }
        found = (s, g(s)?);
    }
    while good - bad > 1 {
        let mid = (good + bad) / 2;
        let s = shifted(t, -mid);
        let v = g(s)?;
        if v.is_finite() {
            (good, found) = (mid, (s, v));
        } else {
            bad = mid;
        }
    }
    Ok(found)
}

type Line<'a> = &'a mut dyn FnMut(f64) -> Result<f64, Stop>;

/// Bracket a minimum from 0 and 1, then Brent's method (relative tolerance).
fn brent(g: Line<'_>, tol: f64) -> Result<(f64, f64), Stop> {
    const GOLD: f64 = 1.618034;
    const TINY: f64 = 1e-21;
    let (mut xa, mut xb) = (0.0, 1.0);
    let mut fa = g(xa)?;
    let mut fb = g(xb)?;
    if fa < fb {
        std::mem::swap(&mut xa, &mut xb);
        std::mem::swap(&mut fa, &mut fb);
    }
    let mut xc = xb + GOLD * (xb - xa);
    let mut fc = g(xc)?;
    let mut rounds = 0;
    while fc < fb && rounds <= 1000 {
        rounds += 1;
        let t1 = (xb - xa) * (fb - fc);
        let t2 = (xb - xc) * (fb - fa);
        let val = t2 - t1;
        let denom = if val.abs() < TINY { 2.0 * TINY } else { 2.0 * val };
        let mut w = xb - ((xb - xc) * t2 - (xb - xa) * t1) / denom;
        let wlim = xb + 110.0 * (xc - xb);
        let fw;
        if (w - xc) * (xb - w) > 0.0 {
            let trial = g(w)?;
            if trial < fc {
                (xa, fa) = (xb, fb);
                (xb, fb) = (w, trial);
                break;
            } else if trial > fb {
                (xc, fc) = (w, trial);
                break;
            }
            w = xc + GOLD * (xc - xb);
            fw = g(w)?;
        } else if (w - wlim) * (wlim - xc) >= 0.0 {
            w = wlim;
            fw = g(w)?;
        } else if (w - wlim) * (xc - w) > 0.0 {
            let trial = g(w)?;
            if trial < fc {
                (xb, fb) = (xc, fc);
                (xc, fc) = (w, trial);
                w = xc + GOLD * (xc - xb);
                fw = g(w)?;
            } else {
                fw = trial;
            }
        } else {
            w = xc + GOLD * (xc - xb);
            fw = g(w)?;
        }
        (xa, fa) = (xb, fb);
        (xb, fb) = (xc, fc);
        (xc, fc) = (w, fw);
    }
    let valley = (fb < fc && fb <= fa) || (fb < fa && fb <= fc);
    let inside = (xa < xb && xb < xc) || (xc < xb && xb < xa);
    if !(valley && inside && xa.is_finite() && xc.is_finite()) {
        let mut best = (xa, fa);
        for p in [(xb, fb), (xc, fc)] {
            if p.1 < best.1 {
                best = p;
            }
        }
        return Ok(best);
    }
    let (mut a, mut b) = (xa.min(xc), xa.max(xc));
    let (mut x, mut w, mut v) = (xb, xb, xb);
    let (mut fx, mut fw, mut fv) = (fb, fb, fb);
    let mut deltax: f64 = 0.0;
    let mut rat: f64 = 0.0;
    const CG: f64 = 0.3819660;
    for _ in 0..500 {
        let tol1 = tol * x.abs() + 1e-11;
        let tol2 = 2.0 * tol1;
        let xmid = 0.5 * (a + b);
        if (x - xmid).abs() < tol2 - 0.5 * (b - a) {
            break;
        }
        let mut golden = true;
        if deltax.abs() > tol1 {
            let t1 = (x - w) * (fx - fv);
            let mut t2 = (x - v) * (fx - fw);
            let mut p = (x - v) * t2 - (x - w) * t1;
            t2 = 2.0 * (t2 - t1);
            if t2 > 0.0 {
                p = -p;
            }
            t2 = t2.abs();
            let old = deltax;
            deltax = rat;
            if p > t2 * (a - x) && p < t2 * (b - x) && p.abs() < (0.5 * t2 * old).abs() {
                golden = false;
                rat = p / t2;
                let u = x + rat;
                if u - a < tol2 || b - u < tol2 {
                    rat = if xmid - x >= 0.0 { tol1 } else { -tol1 };
                }
            }
        }
        if golden {
            deltax = if x >= xmid { a - x } else { b - x };
            rat = CG * deltax;
        }
        let u = if rat.abs() < tol1 {
            if rat >= 0.0 {
                x + tol1
            } else {
                x - tol1
            }
        } else {
            x + rat
        };
        let fu = g(u)?;
        if fu > fx {
            if u < x {
                a = u;
            } else {
                b = u;
            }
            if fu <= fw || w == x {
                (v, fv) = (w, fw);
                (w, fw) = (u, fu);
            } else if fu <= fv || v == x || v == w {
                (v, fv) = (u, fu);
            }
        } else {
            if u >= x {
                a = x;
            } else {
                b = x;
            }
            (v, fv) = (w, fw);
            (w, fw) = (x, fx);
            (x, fx) = (u, fu);
        }
    }
    Ok((x, fx))
}

/// Brent's bounded method on [a, b] (absolute tolerance), at most 500 values; and whether it ended by the tolerance.
fn bounded(g: Line<'_>, mut a: f64, mut b: f64, xatol: f64) -> Result<(f64, f64, bool), Stop> {
    let sqrt_eps = 2.2e-16f64.sqrt();
    let mean = 0.5 * (3.0 - 5.0f64.sqrt());
    let mut fulc = a + mean * (b - a);
    let (mut nfc, mut xf) = (fulc, fulc);
    let (mut rat, mut e) = (0.0f64, 0.0f64);
    let mut fx = g(xf)?;
    let (mut ffulc, mut fnfc) = (fx, fx);
    // Halves first: a + b can be beyond the range of a double.
    let middle = |a: f64, b: f64| 0.5 * a + 0.5 * b;
    let mut xm = middle(a, b);
    let mut tol1 = sqrt_eps * xf.abs() + xatol / 3.0;
    let mut tol2 = 2.0 * tol1;
    let sign = |v: f64| if v < 0.0 { -1.0 } else { 1.0 };
    let mut num = 1;
    while (xf - xm).abs() > tol2 - 0.5 * (b - a) && num < 500 {
        let mut golden = true;
        if e.abs() > tol1 {
            let mut r = (xf - nfc) * (fx - ffulc);
            let mut q = (xf - fulc) * (fx - fnfc);
            let mut p = (xf - fulc) * q - (xf - nfc) * r;
            q = 2.0 * (q - r);
            if q > 0.0 {
                p = -p;
            }
            q = q.abs();
            r = e;
            e = rat;
            if p.abs() < (0.5 * q * r).abs() && p > q * (a - xf) && p < q * (b - xf) {
                golden = false;
                rat = p / q;
                let x = xf + rat;
                if x - a < tol2 || b - x < tol2 {
                    rat = tol1 * sign(xm - xf);
                }
            }
        }
        if golden {
            e = if xf >= xm { a - xf } else { b - xf };
            rat = mean * e;
        }
        let x = xf + sign(rat) * rat.abs().max(tol1);
        let fu = g(x)?;
        num += 1;
        if fu <= fx {
            if x >= xf {
                a = xf;
            } else {
                b = xf;
            }
            (fulc, ffulc) = (nfc, fnfc);
            (nfc, fnfc) = (xf, fx);
            (xf, fx) = (x, fu);
        } else {
            if x < xf {
                a = x;
            } else {
                b = x;
            }
            if fu <= fnfc || nfc == xf {
                (fulc, ffulc) = (nfc, fnfc);
                (nfc, fnfc) = (x, fu);
            } else if fu <= ffulc || fulc == xf || fulc == nfc {
                (fulc, ffulc) = (x, fu);
            }
        }
        xm = middle(a, b);
        tol1 = sqrt_eps * xf.abs() + xatol / 3.0;
        tol2 = 2.0 * tol1;
    }
    Ok((xf, fx, (xf - xm).abs() <= tol2 - 0.5 * (b - a)))
}
