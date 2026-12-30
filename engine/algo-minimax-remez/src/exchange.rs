//! The extrema of the error and the next reference.

use crate::dd::Dd;
use crate::Error;

/// An abscissa with the weighted error there.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Pt {
    pub x: f64,
    pub e: Dd,
}

impl Pt {
    fn size(&self) -> f64 {
        self.e.hi.abs()
    }
}

/// Interior samples of a cell: Chebyshev points of the first kind, in (0,1).
const SAMPLES: [f64; 7] = [
    0.012536043909088191,
    0.10908425876598512,
    0.28305813044122097,
    0.5,
    0.716941869558779,
    0.8909157412340149,
    0.9874639560909118,
];

pub(crate) type ErrFn<'a> = dyn FnMut(f64) -> Result<Dd, Error> + 'a;

/// Move to the maximum of s*e in [l.x, r.x], starting from c between them with s*e(c) at
/// least as large as at both ends. Parabola through the three points when that works,
/// golden section otherwise; `fine` is the relative gain not worth another step.
/// Every value seen is a value of the error, so the result is
/// always a true value, at a point at least as good as c.
fn refine(e: &mut ErrFn, mut l: Pt, mut c: Pt, mut r: Pt, s: f64, fine: f64) -> Result<Pt, Error> {
    const GOLD: f64 = 0.381966011250105;
    let v = |p: &Pt| if s > 0.0 { p.e } else { -p.e };
    let mut golden = false;
    for _ in 0..200 {
        let (dl, dr) = (c.x - l.x, r.x - c.x);
        let width = r.x - l.x;
        if !(dl > 0.0 || dr > 0.0) {
            break;
        }
        let drop = (v(&c) - v(&l)).hi.max((v(&c) - v(&r)).hi);
        let mut x = f64::NAN;
        let mut gain = f64::INFINITY;
        if !golden && dl > 0.0 && dr > 0.0 {
            // e(c+d) = e(c) + B d + A d^2
            let (yl, yr) = ((v(&l) - v(&c)).hi, (v(&r) - v(&c)).hi);
            let aa = (yl / dl + yr / dr) / width;
            let bb = (yr / dr * dl - yl / dl * dr) / width;
            if aa < 0.0 {
                let d = -bb / (2.0 * aa);
                gain = -bb * bb / (4.0 * aa);
                x = c.x + d;
                if x == c.x || d.abs() < 1e-3 * width {
                    // step off to the longer side, so that the bracket shrinks on both sides
                    let off = (1e-3 * width).min(0.5 * dl.max(dr));
                    x = if dr > dl { c.x + off } else { c.x - off };
                }
            }
        }
        // flat: neither the ends nor the parabola promise anything visible
        if drop <= 1e-16 * c.size() || (gain <= fine * c.size() && drop <= 1e9 * fine * c.size()) {
            break;
        }
        if !(x > l.x && x < r.x) || x == c.x {
            x = if dr > dl { c.x + GOLD * dr } else { c.x - GOLD * dl };
        }
        if !(x > l.x && x < r.x) || x == c.x {
            break; // neighbouring doubles
        }
        let x = x + 0.0; // never -0
        let p = Pt { x, e: e(x)? };
        let better = (v(&p) - v(&c)).hi > 0.0;
        match (better, p.x < c.x) {
            (true, true) => (r, c) = (c, p),
            (true, false) => (l, c) = (c, p),
            (false, true) => l = p,
            (false, false) => r = p,
        }
        golden = !golden && r.x - l.x > 0.5 * width;
    }
    Ok(c)
}

/// All local extrema found: positive maxima and negative minima of the error, strictly in order.
/// `cuts` is increasing, from a to b, and holds the reference and the break points.
/// `level` is the size of the error on the reference: while the largest sample is far above it,
/// the extrema need not be located to the last digit. With `level` = infinity only the largest
/// error is wanted: the extrema within 1% of it are located to the last digit, the others roughly.
/// `rough` (increasing, part of `cuts`) are the points where f may be singular: on both sides
/// of them the samples get closer geometrically, down to neighbouring doubles.
pub(crate) fn extrema(
    e: &mut ErrFn,
    cuts: &[f64],
    rough: &[f64],
    level: f64,
    cancel: &dyn Fn() -> bool,
) -> Result<Vec<Pt>, Error> {
    let mut pts: Vec<Pt> = Vec::with_capacity(8 * cuts.len() + 36 * rough.len());
    let is_rough = |z: f64| rough.binary_search_by(|v| v.total_cmp(&z)).is_ok();
    for (i, z) in cuts.iter().enumerate() {
        if i % 16 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        if let Some(y) = i.checked_sub(1).map(|j| cuts[j]) {
            let mut xs: Vec<f64> = Vec::with_capacity(SAMPLES.len());
            if is_rough(y) {
                let mut d = SAMPLES[0] / 8.0 * (z - y);
                while y + d > y {
                    xs.push(y + d);
                    d /= 8.0;
                }
                xs.reverse();
            }
            xs.extend(SAMPLES.iter().map(|s| if *s <= 0.5 { y + s * (z - y) } else { z - (1.0 - s) * (z - y) }));
            if is_rough(*z) {
                let mut d = SAMPLES[0] / 8.0 * (z - y);
                while z - d < *z {
                    xs.push(z - d);
                    d /= 8.0;
                }
            }
            for x in xs {
                let x = x + 0.0; // never -0
                if x > y && x < *z && pts.last().map_or(true, |p| p.x < x) {
                    pts.push(Pt { x, e: e(x)? });
                }
            }
        }
        pts.push(Pt { x: *z, e: e(*z)? });
    }
    let top = pts.iter().map(Pt::size).fold(0.0, f64::max);
    let largest_only = level == f64::INFINITY;
    let fine = if largest_only {
        1e-5
    } else if top > 0.0 {
        (1e-4 * (top - level) / top).clamp(1e-17, 1e-5)
    } else {
        1e-17
    };
    // the sample i with its neighbours and its sign, if it is a local extremum
    let extremum = |i: usize| -> Option<(Pt, Pt, Pt, f64)> {
        let c = pts[i];
        if c.e.hi == 0.0 {
            return None;
        }
        let s = c.e.hi.signum();
        let l = if i > 0 { pts[i - 1] } else { c };
        let r = pts.get(i + 1).copied().unwrap_or(c);
        let val = |p: &Pt| p.e.mul_pow2(s);
        // plateaus: keep the first point only
        let not = (i > 0 && (val(&l) - val(&c)).hi >= 0.0) || (val(&r) - val(&c)).hi > 0.0;
        (!not).then_some((l, c, r, s))
    };
    // (counted first: with many break points these lists are the largest part of the memory)
    let count = (0..pts.len()).filter(|i| extremum(*i).is_some()).count();
    let mut out = Vec::with_capacity(count);
    let mut brackets = Vec::with_capacity(if largest_only { count } else { 0 });
    for i in 0..pts.len() {
        if i % 64 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        let Some((l, c, r, s)) = extremum(i) else { continue };
        let p = refine(e, l, c, r, s, fine)?;
        out.push(p);
        if largest_only {
            brackets.push((l, p, r, s));
        }
    }
    let top = brackets.iter().map(|b| b.1.size()).fold(0.0, f64::max);
    for (i, (l, c, r, s)) in brackets.into_iter().enumerate() {
        if i % 64 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        if c.size() >= 0.99 * top {
            out[i] = refine(e, l, c, r, s, 1e-17)?;
        }
    }
    // The brackets of neighbouring extrema overlap by one cell, and where the error is noise two
    // of them can change places or (if f has no fixed values) meet: put them in order again.
    out.sort_by(|p, q| p.x.total_cmp(&q.x).then(q.size().total_cmp(&p.size())));
    out.dedup_by(|p, q| p.x == q.x);
    Ok(out)
}

/// The points `xs` (any order) against the extrema `ext` found by [`extrema`]: if the error at
/// one of them is larger than all of `ext`, the largest one is added, at its place. The search
/// between samples can miss a peak; a point where f was already evaluated must not be ignored.
pub(crate) fn recall(
    e: &mut ErrFn,
    ext: &mut Vec<Pt>,
    xs: &[f64],
    above: f64,
    cancel: &dyn Fn() -> bool,
) -> Result<Option<Pt>, Error> {
    let mut top = Pt { x: f64::NAN, e: Dd::from(ext.iter().map(Pt::size).fold(above, f64::max)) };
    for (i, x) in xs.iter().enumerate() {
        if i % 64 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        let p = Pt { x: *x, e: e(*x)? };
        if p.size() > top.size() {
            top = p;
        }
    }
    if top.x.is_nan() {
        return Ok(None);
    }
    ext.retain(|p| p.x != top.x);
    ext.insert(ext.partition_point(|p| p.x < top.x), top);
    Ok(Some(top))
}

/// Choose n alternating points containing the largest error, from the extrema and the old
/// reference `x`, whose errors are (-1)^i h by construction (used in place of the computed
/// ones, which are rounding noise when h is). Always returns n increasing points.
pub(crate) fn choose(x: &[f64], h: Dd, ext: &[Pt], cancel: &dyn Fn() -> bool) -> Result<Vec<Pt>, Error> {
    let n = x.len();
    let level = h.hi.abs();
    // (point, sign, size)
    let more = |p: &&Pt| p.size() >= level && x.binary_search_by(|v| v.total_cmp(&p.x)).is_err();
    let mut all: Vec<(Pt, bool, f64)> = Vec::with_capacity(n + ext.iter().filter(more).count());
    all.extend(x.iter().enumerate().map(|(i, x)| {
        let e = if i % 2 == 0 { h } else { -h };
        (Pt { x: *x, e }, (h.hi < 0.0) != (i % 2 == 1), level)
    }));
    all.extend(ext.iter().filter(more).map(|p| (*p, p.e.hi < 0.0, p.size())));
    all.sort_by(|p, q| p.0.x.total_cmp(&q.0.x));
    // the largest of every run of one sign
    let mut runs: Vec<(Pt, bool, f64)> = Vec::with_capacity(all.len());
    for c in all {
        match runs.last_mut() {
            Some(l) if l.1 == c.1 => {
                if c.2 > l.2 {
                    *l = c;
                }
            }
            _ => runs.push(c),
        }
    }
    reduce(&mut runs, n, cancel)?;
    Ok(runs.into_iter().map(|r| r.0).collect())
}

/// Drop alternating points down to n, keeping the alternation and the largest one.
fn reduce(runs: &mut Vec<(Pt, bool, f64)>, n: usize, cancel: &dyn Fn() -> bool) -> Result<(), Error> {
    while runs.len() > n.max(1) {
        // one round takes time proportional to the length, which grows with the break points
        if runs.len() % 32 < 2 && cancel() {
            return Err(Error::Cancelled);
        }
        let last = runs.len() - 1;
        if last == n {
            if runs[0].2 < runs[last].2 {
                runs.remove(0);
            } else {
                runs.pop();
            }
        } else {
            // the neighbouring pair whose larger member is smallest
            let i = (0..last)
                .min_by(|i, j| runs[*i].2.max(runs[i + 1].2).total_cmp(&runs[*j].2.max(runs[j + 1].2)))
                .unwrap_or(0);
            runs.drain(i..i + 2);
        }
    }
    Ok(())
}

/// The longest alternation among the extrema of size at least `level`, cut down to n points if longer.
pub(crate) fn alternant(ext: &[Pt], level: f64, n: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<Pt>, Error> {
    let mut runs: Vec<(Pt, bool, f64)> = Vec::new();
    for p in ext.iter().filter(|p| p.size() >= level && p.size() > 0.0) {
        let neg = p.e.hi < 0.0;
        match runs.last_mut() {
            Some(l) if l.1 == neg => {
                if p.size() > l.2 {
                    *l = (*p, neg, p.size());
                }
            }
            _ => runs.push((*p, neg, p.size())),
        }
    }
    reduce(&mut runs, n, cancel)?;
    Ok(runs.into_iter().map(|r| r.0).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn a_remembered_point_with_a_larger_error_is_added() {
        let mut e = |x: f64| -> Result<Dd, Error> { Ok(Dd::from(if x == 0.25 { -7.0 } else { x })) };
        let pt = |x: f64, e: f64| Pt { x, e: Dd::from(e) };
        let ext = vec![pt(0.0, 3.0), pt(0.5, -5.0), pt(1.0, 1.0)];
        let mut run = |xs: &[f64], above: f64| {
            let mut v = ext.clone();
            let p = recall(&mut e, &mut v, xs, above, &|| false).unwrap().map(|p| p.x);
            (p, v.iter().map(|p| p.x).collect::<Vec<_>>())
        };
        assert_eq!(run(&[0.75, 0.25, 0.1], 2.0), (Some(0.25), vec![0.0, 0.25, 0.5, 1.0]));
        assert_eq!(run(&[0.75, 0.25, 0.1], 7.0), (None, vec![0.0, 0.5, 1.0]));
        assert_eq!(run(&[0.75, 0.1], 2.0), (None, vec![0.0, 0.5, 1.0]));
        assert!(matches!(recall(&mut e, &mut ext.clone(), &[0.1], 0.0, &|| true), Err(Error::Cancelled)));
    }

    #[test]
    fn a_smooth_maximum_is_found_in_few_steps() {
        for (sign, at) in [(1.0, 0.3), (-1.0, 0.7123)] {
            let calls = Cell::new(0);
            let mut e = |x: f64| -> Result<Dd, Error> {
                calls.set(calls.get() + 1);
                Ok(Dd::from(sign * (x - at).cos()))
            };
            let p = |x: f64| Pt { x, e: Dd::from(sign * (x - at).cos()) };
            let top = refine(&mut e, p(0.0), p(0.5), p(1.0), sign, 1e-17).unwrap();
            assert!((top.x - at).abs() < 1e-7 && top.size() == 1.0, "{top:?}");
            assert!(calls.get() <= 25, "{} calls", calls.get());
        }
    }

    /// The last search refines the largest extremum to full accuracy. By hand: 1 - |x - 1/3|^(3/2) on [0,1] is
    /// largest at 1/3, with the value 1; the parabola through three points is slow there.
    #[test]
    fn the_largest_extremum_is_refined_to_the_end() {
        let mut e = |x: f64| -> Result<Dd, Error> { Ok(Dd::from(1.0 - (x - 1.0 / 3.0).abs().powf(1.5))) };
        let ext = extrema(&mut e, &[0.0, 1.0], &[0.0, 1.0], f64::INFINITY, &|| false).unwrap();
        let top = ext.iter().max_by(|p, q| p.size().total_cmp(&q.size())).unwrap();
        assert!(top.size() >= 1.0 - 1e-14, "{:e} short at {}", 1.0 - top.size(), top.x);
    }

    /// With 10000 break points and a function that is noise there are 10^5 extrema, and dropping them
    /// two by two took 16 seconds without one question to `cancel`.
    #[test]
    fn choosing_the_reference_can_be_cancelled() {
        let ext: Vec<Pt> = (0..4001)
            .map(|i| Pt { x: i as f64, e: Dd::from(if i % 2 == 0 { 2.0 } else { -2.0 } + 1e-3 * (i % 7) as f64) })
            .collect();
        let x = [0.5, 1.5, 2.5, 3.5];
        let asked = Cell::new(0);
        let ask = |stop: usize| {
            asked.set(0);
            choose(&x, Dd::ONE, &ext, &|| {
                asked.set(asked.get() + 1);
                asked.get() > stop
            })
        };
        assert_eq!(ask(usize::MAX).map(|v| v.len()), Ok(4));
        assert!(asked.get() >= 100, "{}", asked.get());
        assert_eq!(ask(50).map(|v| v.len()), Err(Error::Cancelled));
        assert_eq!(alternant(&ext, 1.0, 4, &|| true).map(|v| v.len()), Err(Error::Cancelled));
        assert_eq!(alternant(&ext, 1.0, 4, &|| false).map(|v| v.len()), Ok(4));
    }
}
