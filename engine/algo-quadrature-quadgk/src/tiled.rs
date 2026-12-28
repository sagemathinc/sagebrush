//! The tiled method: L. F. Shampine, Matlab program for quadrature in 2D, sections 2 and 3
use crate::adapt::Sum;
use crate::multi::{Limit, Nested, Nodes};
use crate::path::middle;
use crate::rule::{G3, K7, X7};
use crate::value::Value;
use crate::{raise, tolerance_ok, Error, Status, Stop};
use std::collections::BinaryHeap;
use std::f64::consts::PI;

#[derive(Clone, PartialEq, Debug)]
pub struct Options2 {
    pub abs_tol: f64,
    pub rel_tol: f64,
    /// most calls of the integrand by the tiled method (for integral3: for each x)
    pub max_evals: usize,
    /// change the variables so that singularities at the boundary become weaker
    pub singular: bool,
    /// x and y of the limits are angle and radius; the integrand still has Cartesian arguments (quad2d only)
    pub sector: bool,
    /// see `Options::single`
    pub single: bool,
}
impl Options2 {
    /// The documented defaults of MATLAB's quad2d
    pub fn quad2d() -> Options2 {
        Options2 { abs_tol: 1e-5, rel_tol: 100.0 * f64::EPSILON, max_evals: 2000, singular: true, sector: false, single: false }
    }
    /// .. of integral2 and integral3. 10,000 is our own choice
    pub fn integral2() -> Options2 {
        Options2 { abs_tol: 1e-10, rel_tol: 1e-6, max_evals: 10_000, ..Options2::quad2d() }
    }
    pub(crate) fn check(&self) -> Result<(), Error> {
        if !tolerance_ok(self.abs_tol) || !tolerance_ok(self.rel_tol) || self.max_evals == 0 {
            return Err(Error::Domain);
        }
        Ok(())
    }
}

/// A square of side 2^-level in the unit square, waiting for refinement
struct Tile<V> {
    x: f64,
    y: f64,
    side: f64,
    q: V,
    /// |Q11 - Q5|
    low: f64,
    /// the error it is taken to have
    err: f64,
}
impl<V> PartialEq for Tile<V> {
    fn eq(&self, o: &Self) -> bool {
        self.err.total_cmp(&o.err).is_eq()
    }
}
impl<V> Eq for Tile<V> {}
impl<V> PartialOrd for Tile<V> {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}
impl<V> Ord for Tile<V> {
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        self.err.total_cmp(&o.err)
    }
}

/// The point at s = corner + off in (0, 1) of the way from p to q, and its derivative; reckoned from the nearest of p, the
/// middle and q. `corner` is a multiple of a power of 2, so that its distances from 1/2 and 1 are exact
fn place(p: f64, q: f64, corner: f64, off: f64, singular: bool) -> (f64, f64) {
    let s = corner + off;
    let (mut x, slope) = if (0.25..=0.75).contains(&s) {
        let c = (corner - 0.5) + off;
        let (g, slope) = if singular { ((c * PI).sin() / 2.0, PI / 2.0 * (c * PI).cos()) } else { (c, 1.0) };
        (middle(p, q) + (q - p) * g, slope)
    } else {
        let near = if s < 0.5 { s } else { (1.0 - corner) - off };
        let (g, slope) = if singular { ((near * PI / 2.0).sin().powi(2), PI / 2.0 * (near * PI).sin()) } else { (near, 1.0) };
        (if s < 0.5 { p + (q - p) * g } else { q - (q - p) * g }, slope)
    };
    // never an end, if there is a double between them
    let (up, down) = (p.min(q).next_up(), p.max(q).next_down());
    if up <= down {
        x = x.clamp(up, down);
    }
    (x, slope * (q - p))
}

/// v times the three factors. No product on the way is lost that the result doesn't lose: a value below 1 is multiplied by
/// the largest factor left, any other by the smallest
fn product<V: Value<f64>>(v: V, mut by: [f64; 3]) -> V {
    let (two, all) = (by[0] * by[1], by[0] * by[1] * by[2]);
    if two.is_normal() && all.is_normal() {
        return v.scale(all);
    }
    by.sort_by(|a, b| a.abs().total_cmp(&b.abs()));
    let (mut v, mut left) = (v, &by[..]);
    while let (Some(small), Some(large)) = (left.first(), left.last()) {
        if v.abs() < 1.0 {
            v = v.scale(*large);
            left = &left[..left.len() - 1];
        } else {
            v = v.scale(*small);
            left = &left[1..];
        }
    }
    v
}

pub(crate) struct Region<'a, 'b> {
    pub a: f64,
    pub b: f64,
    pub low: &'a mut Limit<'b>,
    pub high: &'a mut Limit<'b>,
    /// coordinates before x that are constant (integral3)
    pub before: &'a [f64],
}
struct Four<V> {
    q: [V; 4],
    low: [f64; 4],
}

/// The four quarters of the square with corner (x, y) and the given side. None: a value was not finite
fn four<V: Value<f64>>(
    f: Nodes<'_, V>,
    r: &mut Region<'_, '_>,
    corner: (f64, f64),
    side: f64,
    opts: &Options2,
    first: bool,
) -> Result<Option<Four<V>>, Error> {
    let half = side / 2.0;
    // the 14 values of s in x, and of t in y
    let s: Vec<f64> = (0..14).map(|i| half * ((i / 7) as f64 + (1.0 + X7[i % 7]) / 2.0)).collect();
    let xs: Vec<(f64, f64)> = s.iter().map(|s| place(r.a, r.b, corner.0, *s, opts.singular)).collect();
    let x14: Vec<f64> = xs.iter().map(|x| x.0).collect();
    let k = r.before.len();
    let mut args: Vec<Vec<f64>> = r.before.iter().map(|p| vec![*p; 14]).collect();
    args.push(x14);
    let (mut c, mut d) = (vec![0.0; 14], vec![0.0; 14]);
    {
        let slices: Vec<&[f64]> = args.iter().map(|v| v.as_slice()).collect();
        r.low.fill(&slices, &mut c)?;
        r.high.fill(&slices, &mut d)?;
    }
    let mut points: Vec<Vec<f64>> = r.before.iter().map(|p| vec![*p; 196]).collect();
    points.extend([Vec::with_capacity(196), Vec::with_capacity(196)]);
    let mut jac = Vec::with_capacity(196);
    for i in 0..14 {
        if !(c[i].is_finite() && d[i].is_finite() && (d[i] - c[i]).is_finite()) {
            return Err(Error::Domain);
        }
        for t in &s {
            let (y, dy) = place(c[i], d[i], corner.1, *t, opts.singular);
            let (x, dx) = xs[i];
            if opts.sector {
                points[k].push(y * x.cos());
                points[k + 1].push(y * x.sin());
                jac.push([dx, dy, y]);
            } else {
                points[k].push(x);
                points[k + 1].push(y);
                jac.push([dx, dy, 1.0]);
            }
        }
    }
    let mut z = vec![V::default(); 196];
    {
        let slices: Vec<&[f64]> = points.iter().map(|v| v.as_slice()).collect();
        f(&slices, &mut z)?;
    }
    let mut out = Four { q: [V::default(); 4], low: [0.0; 4] };
    // the weights of [0, half] in s are half/2 times those of [-1, 1]
    let area = half * half / 4.0;
    for tile in 0..4 {
        let (mut hi, mut lo) = (V::default(), V::default());
        for i in 0..7 {
            for j in 0..7 {
                let at = (i + 7 * (tile / 2)) * 14 + j + 7 * (tile % 2);
                let v = z[at];
                let v = if v.is_zero() { V::default() } else { product(v, jac[at]) };
                if !v.finite() {
                    return if first { Err(Error::NonFinite { at: [points[k][at], points[k + 1][at]] }) } else { Ok(None) };
                }
                hi = hi.plus(v.scale(K7[i] * K7[j]));
                if i % 2 == 1 && j % 2 == 1 {
                    lo = lo.plus(v.scale(G3[i / 2] * G3[j / 2]));
                }
            }
        }
        out.q[tile] = hi.scale(area);
        out.low[tile] = hi.minus(lo).abs() * area;
        if !out.q[tile].finite() || !out.low[tile].is_finite() {
            return if first { Err(Error::NonFinite { at: [points[k][0], points[k + 1][0]] }) } else { Ok(None) };
        }
    }
    Ok(Some(out))
}

/// The smallest side that is still cut
const SMALL: f64 = 1.0 / (1u64 << 44) as f64;
/// The estimated error is held to this part of the tolerance
const PART: f64 = 0.125;

pub(crate) fn tiled<V: Value<f64>>(f: Nodes<'_, V>, r: &mut Region<'_, '_>, opts: &Options2, cancel: &dyn Fn() -> bool) -> Result<Nested<V>, Error> {
    let mut out = Nested { q: V::default(), err: 0.0, status: Status::Converged, calls: 0, evals: 0, inner_failures: 0 };
    if !(r.b - r.a).is_finite() {
        return Err(Error::Domain);
    }
    if r.a == r.b {
        return Ok(out);
    }
    let floor = 100.0 * f64::EPSILON;
    let rel_tol = raise(opts.rel_tol, opts.single).max(floor);
    let mut abs_tol = opts.abs_tol;
    let tolerance = |q: V| opts.abs_tol.max(rel_tol * q.abs());
    // once, or again with a fixed tolerance if Q has moved
    'again: loop {
        let (mut q_ok, mut e_ok) = (Sum::<V>::default(), Sum::<f64>::default());
        let (mut q_open, mut e_open) = (Sum::<V>::default(), Sum::<f64>::default());
        let mut open: BinaryHeap<Tile<V>> = BinaryHeap::new();
        let mut short = false;
        let mut parent: Option<Tile<V>> = None;
        let start = out.calls;
        loop {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let (corner, side) = parent.as_ref().map_or(((0.0, 0.0), 1.0), |t| ((t.x, t.y), t.side));
            out.calls += 1;
            out.evals += 196;
            let first = out.calls == 1;
            let Some(new) = four(f, r, corner, side, opts, first)? else {
                out.status = Status::NonFinite;
                return Ok(out);
            };
            let total = new.q.iter().fold(V::default(), |a, b| a.plus(*b));
            // |error of Q11| over |error of Q5|, seen on the parent
            let mut ratio = 1.0;
            if let Some(p) = &parent {
                q_open.add(V::default().minus(p.q));
                e_open.add::<f64>(-p.err);
                let high = total.minus(p.q).abs();
                if high < p.low {
                    ratio = high / p.low;
                }
            }
            for i in 0..4 {
                q_open.add(new.q[i]);
                e_open.add::<f64>(new.low[i] * ratio);
            }
            let q = q_ok.get().plus(q_open.get());
            if !q.abs().is_finite() || !(e_ok.get::<f64>() + e_open.get::<f64>()).is_finite() {
                if first {
                    return Err(Error::NonFinite { at: [r.a, 0.0] });
                }
                out.status = Status::NonFinite;
                return Ok(out);
            }
            let tol = if parent.is_none() { floor * q.abs() } else { abs_tol.max(floor.max(if abs_tol > opts.abs_tol { 0.0 } else { rel_tol }) * q.abs()) };
            for i in 0..4 {
                let half = side / 2.0;
                let err = new.low[i] * ratio;
                let small = half < SMALL;
                let pass = err <= PART * tol * (half * half);
                if pass || small {
                    short |= !pass;
                    q_ok.add(new.q[i]);
                    e_ok.add::<f64>(err);
                    q_open.add(V::default().minus(new.q[i]));
                    e_open.add::<f64>(-err);
                } else {
                    let (x, y) = (corner.0 + half * (i / 2) as f64, corner.1 + half * (i % 2) as f64);
                    open.push(Tile { x, y, side: half, q: new.q[i], low: new.low[i], err });
                }
            }
            let mut rest = e_open.get::<f64>().max(0.0);
            if open.is_empty() {
                // (nothing but rounding is left in these)
                q_open = Sum::default();
                e_open = Sum::default();
                rest = 0.0;
            }
            out.q = q_ok.get().plus(q_open.get());
            out.err = e_ok.get::<f64>() + rest;
            let full = tolerance(out.q);
            let enough = parent.is_some() && out.err <= PART * tol;
            if open.is_empty() || enough {
                if out.err <= full {
                    out.status = Status::Converged;
                    return Ok(out);
                }
                if short {
                    out.status = Status::Short;
                    return Ok(out);
                }
                if out.calls as usize >= opts.max_evals || out.calls == start {
                    out.status = Status::EvalLimit { passes: false };
                    return Ok(out);
                }
                abs_tol = full;
                continue 'again;
            }
            if out.calls as usize >= opts.max_evals {
                out.status = Status::EvalLimit { passes: out.err <= full };
                return Ok(out);
            }
            parent = open.pop();
        }
    }
}

/// The integral of f(x, y) over a <= x <= b, c(x) <= y <= d(x) by the tiled method: MATLAB's quad2d. `f(&[x, y], z)`
pub fn quad2d<'b, V: Value<f64>>(
    f: &mut dyn FnMut(&[&[f64]], &mut [V]) -> Result<(), Stop>,
    a: f64,
    b: f64,
    mut c: Limit<'b>,
    mut d: Limit<'b>,
    opts: &Options2,
    cancel: &dyn Fn() -> bool,
) -> Result<Nested<V>, Error> {
    opts.check()?;
    let mut r = Region { a, b, low: &mut c, high: &mut d, before: &[] };
    tiled(f, &mut r, opts, cancel)
}

#[cfg(test)]
mod tests {
    use super::product;
    #[test]
    fn products() {
        // exact products of powers of 2; in the order written, or by any fixed order, some of these overflow or vanish
        let p = |k: i32| if k < 0 { 0.5f64.powi(-k) } else { 2f64.powi(k) };
        for (v, by, k) in [
            (-600, [700, 700, -900], -100),
            (900, [-600, -600, 400], 100),
            (900, [500, -1000, -500], -100),
            (-600, [-500, 1000, 200], 100),
            (900, [300, -1070, 0], 130),
        ] {
            for by in [by, [by[2], by[0], by[1]], [by[1], by[2], by[0]]] {
                assert_eq!(product(p(v), by.map(p)), p(k));
                assert_eq!(product(-p(v), by.map(|k| -p(k))), p(k));
            }
        }
        assert_eq!(product(p(-600), [p(-600), 1.0, 1.0]), 0.0);
        assert_eq!(product(p(600), [p(600), 1.0, 1.0]), f64::INFINITY);
    }
}
