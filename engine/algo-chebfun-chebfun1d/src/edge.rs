//! Edge location after Pachon, Platte and Trefethen (2010), Section 2, `detectedge` and `findjump`.
//! Written from the description printed there; the grids here keep the whole difference stencil.

use crate::Error;

/// Unit in the last place at the larger end, about.
fn ulp(a: f64, c: f64) -> f64 {
    a.abs().max(c.abs()) * f64::EPSILON / 2.0
}

/// A number in [lo, hi] with few significant bits (at most `bits`), if there is one.
fn simple(lo: f64, hi: f64, bits: u32) -> Option<f64> {
    if lo <= 0.0 && hi >= 0.0 {
        return Some(0.0);
    }
    let e = hi.abs().max(lo.abs()).log2().floor() as i32 + 1;
    let mut q = 2f64.powi(e.clamp(-1000, 1000));
    for _ in 0..=bits {
        let r = (lo / q).ceil() * q;
        if r >= lo && r <= hi {
            return Some(r);
        }
        q /= 2.0;
    }
    None
}

/// `f` gives real and imaginary part at each point, scaled to at most about 1. An edge counts when an estimate
/// at least doubled three times in a row and then its differences sank into rounding noise, or the grid ended. Returns an edge in [a, c], if one is seen.
pub(crate) fn detect_edge(
    f: &mut dyn FnMut(&[f64]) -> Result<Vec<(f64, f64)>, Error>,
    a: f64,
    c: f64,
) -> Result<Option<f64>, Error> {
    // nothing is resolved below this distance from 0; a later call on a shorter piece goes on
    let size = a.abs().max(c.abs());
    let floor = 2f64.powi(-60) * size;
    let (mut a, mut c) = (a, c);
    let mut dmax = 4;
    let mut old: Option<[f64; 4]> = None;
    let mut grown = 0;
    let mut points = 50;
    let mut restarts = 4;
    for _ in 0..200 {
        let h = (c - a) / (points - 1) as f64;
        if h <= 8.0 * ulp(a, c) || c - a <= floor {
            break;
        }
        let x: Vec<f64> = (0..points).map(|i| if i + 1 == points { c } else { a + h * i as f64 }).collect();
        let mut y = f(&x)?;
        let mut est = [0.0f64; 4];
        let mut at = [0usize; 4];
        for k in 0..dmax {
            for i in 0..y.len() - 1 {
                y[i] = (y[i + 1].0 - y[i].0, y[i + 1].1 - y[i].1);
            }
            y.pop();
            for (i, z) in y.iter().enumerate() {
                let v = z.0.hypot(z.1);
                if v > est[k] {
                    est[k] = v;
                    at[k] = i;
                }
            }
            if est[k] < 16.0 * f64::EPSILON {
                est[k] = 0.0; // noise
            }
            for _ in 0..=k {
                est[k] /= h;
            }
        }
        if let Some(o) = old {
            match (0..dmax).find(|&k| est[k] >= 1.2 * o[k] && est[k] > 0.0 && est[k] < f64::INFINITY) {
                None if grown >= 3 && est[dmax - 1] == 0.0 => break,
                // an edge close to an end looks like one of lower order on a coarse grid: ask again from here
                None if dmax < 4 && restarts > 0 => {
                    restarts -= 1;
                    (dmax, grown, old, points) = (4, 0, None, 50);
                    continue;
                }
                None => return Ok(None),
                Some(k) => {
                    grown = if est[k] >= 2.0 * o[k] { grown + 1 } else { 0 };
                    dmax = k + 1;
                }
            }
        }
        old = Some(est);
        let i = at[dmax - 1];
        (a, c) = (x[i], x[i + dmax]);
        if dmax == 1 {
            match jump(f, a, c)? {
                Jump::At(e) => return Ok(Some(e)),
                Jump::None(l, r) if restarts > 0 => {
                    restarts -= 1;
                    (a, c, dmax, grown, old) = (l, r, 4, 0, None);
                }
                Jump::None(..) => return Ok(None),
            }
        }
        points = 15;
    }
    // Rounding in the differences can put the stencil a few units off. A number much simpler than chance would
    // give in an interval this short is taken for the edge.
    let w = 32.0 * ulp(a, c);
    let (l, r) = (a - w, c + w);
    let bits = (a.abs().max(c.abs()) / (r - l)).log2() - 10.0;
    let zero = l <= 0.0 && r >= 0.0 && r - l <= size * 2f64.powi(-10);
    let snapped = if zero || bits >= 1.0 { simple(l, r, bits.clamp(0.0, 53.0) as u32) } else { None };
    Ok(Some(snapped.unwrap_or(a + (c - a) / 2.0)))
}

enum Jump {
    At(f64),
    /// f is steep but doesn't jump; what makes it steep is in this interval
    None(f64, f64),
}

/// Bisection towards the larger difference. At a jump the difference stays; next to an end a kink looks like a
/// jump until the interval is shorter than its distance from the end, and then the difference shrinks.
fn jump(
    f: &mut dyn FnMut(&[f64]) -> Result<Vec<(f64, f64)>, Error>,
    mut a: f64,
    mut c: f64,
) -> Result<Jump, Error> {
    let floor = 2f64.powi(-200) * a.abs().max(c.abs());
    let d = |p: (f64, f64), q: (f64, f64)| (p.0 - q.0).hypot(p.1 - q.1);
    let ends = (a, c);
    let mut y = f(&[a, c])?;
    let first = d(y[0], y[1]);
    // the last interval that had nearly all of the difference
    let mut full = (a, c);
    for _ in 0..1100 {
        // 0 first: next to it doubles never get adjacent soon
        let m = if a < 0.0 && c > 0.0 { 0.0 } else { a + (c - a) / 2.0 };
        if c - a <= floor || m <= a || m >= c {
            break;
        }
        let z = f(&[m])?;
        if d(z[0], y[0]) > d(z[0], y[1]) {
            c = m;
            y[1] = z[0];
        } else {
            a = m;
            y[0] = z[0];
        }
        let now = d(y[0], y[1]);
        if now < 0.5 * first {
            // f may take a value between the one-sided ones at the edge itself, and m may be the edge
            let step = 4.0 * ulp(m, m);
            let w = f(&[(m - step).max(ends.0), (m + step).min(ends.1)])?;
            if d(w[0], w[1]) >= 0.5 * first {
                return Ok(Jump::At(m));
            }
            let w = full.1 - full.0;
            return Ok(Jump::None((full.0 - w).max(ends.0), (full.1 + w).min(ends.1)));
        }
        if now >= 0.9 * first {
            full = (a, c);
        }
    }
    Ok(Jump::At(simple(a, c, 53).unwrap_or(a)))
}
