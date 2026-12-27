//! Real roots of a Chebyshev series on [-1, 1] by subdivision and colleague matrices (SPEC.md 3.1).

use crate::construct::{hscale, map_t, map_x};
use crate::cheb::{derivative_t, largest, Cheb, Piece};
use crate::dct::{cheb_point, values_to_coeffs};
use crate::eig::series_eigenvalues;
use crate::eval::{clenshaw, clenshaw_bound, clenshaw_bound_many, clenshaw_d, U};
use crate::scalar::{pow2_scale, Scalar, C64};
use crate::{poll, Cancel, Error};

const LEAF_DEGREE: usize = 50;
const MAX_DEPTH: u32 = 50;

/// One root, a group of roots that rounding can't separate, or a stretch where p is numerically zero.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RootCluster {
    pub x: f64,
    /// If certified: a bracket of a sign change. Otherwise the extent of the computed cluster, which needn't enclose
    /// a root of p.
    pub lo: f64,
    pub hi: f64,
    /// Estimated number of roots with multiplicity; 0 for a flat stretch.
    pub count: usize,
    /// p has proved opposite signs at both ends of [lo, hi] (before the map to x).
    pub certified: bool,
    /// p was numerically zero at three or more successive sample points.
    pub flat: bool,
}

/// The same in the variable t.
#[derive(Clone, Copy, Debug)]
pub(crate) struct TCluster {
    pub t: f64,
    /// t before polishing, and not kept inside [-1, 1]
    pub centre: f64,
    pub lo: f64,
    pub hi: f64,
    pub count: usize,
    pub certified: bool,
    pub flat: bool,
}

#[derive(Clone, Copy)]
struct Sample {
    t: f64,
    p: f64,
    zero: bool,
}

#[derive(Clone, Copy)]
struct Element {
    t: f64,
    /// before polishing: the mean over a cluster is only good for these
    raw: f64,
    /// `raw` where that isn't kept inside [-1, 1]
    centre: f64,
    /// serial number of the leaf, 0 for sample points
    leaf: usize,
}

struct Series<'a> {
    c: Vec<f64>,
    /// 2 tol V, in the scaling of `c`
    floor: f64,
    /// by how much the map from x magnifies a rounding error, see `coarseness`
    coarse: f64,
    cancel: Cancel<'a>,
}

impl Series<'_> {
    /// The point where |p| is least near `t`, looked for inside (lo, hi) by Newton's method for p' with bisection as a
    /// fallback. `d`: coefficients of p'. A root of even order is such a point, and unlike the root itself it is well conditioned.
    fn least(&self, d: &[f64], t: f64, (mut lo, mut hi): (f64, f64)) -> f64 {
        let (mut t, up) = (t.clamp(lo, hi), clenshaw(&self.c, t) > 0.0);
        for _ in 0..60 {
            let (p, q) = clenshaw_d(d, t);
            if p == 0.0 {
                break;
            }
            if (p > 0.0) == up {
                hi = t;
            } else {
                lo = t;
            }
            let newton = t - p / q;
            // where |p| is curved the other way the step is uphill, so it leaves (lo, hi) at the end that is now t
            let s = if lo <= newton && newton <= hi { newton } else { lo + 0.5 * (hi - lo) };
            if (s - t).abs() <= U {
                break;
            }
            t = s;
        }
        t
    }

    fn sample(&self, t: f64) -> (Sample, f64) {
        let (p, b) = clenshaw_bound(&self.c, t);
        let d = 4.0 * b + self.floor;
        (Sample { t, p, zero: p.abs() <= d }, d)
    }

    fn samples(&self, t: &[f64], out: &mut Vec<Sample>) -> Result<(), Error> {
        for (&t, (p, b)) in t.iter().zip(clenshaw_bound_many(&self.c, t, self.cancel)?) {
            out.push(Sample { t, p, zero: p.abs() <= 4.0 * b + self.floor });
        }
        Ok(())
    }

    /// Newton with full p from a point that can be a little outside [-1, 1]; steps that don't reduce |p| are refused. The result is inside, and numerically a root.
    fn polish(&self, start: f64, reach: f64) -> Option<f64> {
        let (mut t, most) = (start, start.abs().max(1.0));
        let (mut p, mut d) = clenshaw_d(&self.c, t);
        for _ in 0..4 {
            let s = (t - p / d).clamp(-most, most);
            if !((s - start).abs() <= reach) || s == t {
                break;
            }
            let (q, e) = clenshaw_d(&self.c, s);
            if !(q.abs() < p.abs()) {
                break;
            }
            (t, p, d) = (s, q, e);
        }
        // a root outside [-1, 1] stands for one at the end only if p is as small on the way to it
        let end = t.clamp(-1.0, 1.0);
        (self.small(end) && (t == end || self.small(end + 0.5 * (t - end)))).then_some(end)
    }

    /// Numerically zero, or with a zero nearby within the rounding of t, at the ends of [-1, 1] within that of x.
    fn small(&self, t: f64) -> bool {
        let (s, delta) = self.sample(t);
        let coarse = if t.abs() >= 1.0 { self.coarse } else { 1.0 };
        s.p.abs() <= delta + 8.0 * U * coarse * clenshaw_d(&self.c, t).1.abs()
    }
}

struct Node {
    lo: f64,
    hi: f64,
    c: Vec<f64>,
    depth: u32,
    /// bound for what was dropped from `c` and its parents
    lost: f64,
}

/// Coefficients of the series on [lo, hi] without the trailing ones that are only noise, and the sum of those.
///
/// The noise comes from the values: if they have independent errors of at most B_j (the bound of 4.1), the
/// standard deviation of a coefficient is at most (2/n) sqrt(sum B_j^2). For T_n that is near 4 n u, far above u.
fn restrict(c: &[f64], lo: f64, hi: f64, thr: f64, cancel: Cancel) -> Result<(Vec<f64>, f64), Error> {
    let deg = c.len() - 1;
    let mut n = (deg / 2 + 8).max(16).next_power_of_two();
    loop {
        let t: Vec<f64> = (0..=n).map(|j| map_x(lo, hi, cheb_point(j, n))).collect();
        let (v, e): (Vec<f64>, Vec<f64>) = clenshaw_bound_many(c, &t, cancel)?.into_iter().unzip();
        let noise = 2.0 / n as f64 * e.iter().map(|e| e * e).sum::<f64>().sqrt();
        let thr = thr.max(noise);
        let mut r = values_to_coeffs(&v, cancel)?;
        if n < deg && r[n - n / 4..].iter().any(|x| x.abs() > thr) {
            n *= 2;
            continue;
        }
        r.truncate(deg + 1);
        let lost = shorten(&mut r, thr);
        return Ok((r, lost));
    }
}

/// Drop trailing coefficients up to `thr`; the sum of what was dropped.
fn shorten(c: &mut Vec<f64>, thr: f64) -> f64 {
    let mut sum = 0.0;
    while c.len() > 1 && c.last().is_some_and(|x| x.abs() <= thr) {
        sum += c.pop().map_or(0.0, f64::abs);
    }
    sum
}

/// Clusters in ascending order. `brackets`: tighten the brackets of certified roots. `coarse`: `coarseness` of the piece.
pub(crate) fn series_roots(c: &[f64], floor_rel: f64, coarse: f64, brackets: bool, cancel: Cancel) -> Result<Vec<TCluster>, Error> {
    let v = c.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if v == 0.0 {
        return Ok(vec![TCluster { t: 0.0, centre: 0.0, lo: -1.0, hi: 1.0, count: 0, certified: false, flat: true }]);
    }
    let scale = pow2_scale(v);
    let s = Series { c: c.iter().map(|x| x * scale).collect(), floor: floor_rel * (v * scale), coarse, cancel };
    let total: f64 = s.c.iter().map(|x| x.abs()).sum();
    let thr = 4.0 * U * total;

    let mut net: Vec<Sample> = Vec::new();
    let mut elements: Vec<Element> = Vec::new();
    // where a root of even order may be: eigenvalues that Newton's method for p didn't bring to a root, with the width of the leaf
    let mut starts: Vec<(Element, f64)> = Vec::new();
    let mut top = s.c.clone();
    let lost = shorten(&mut top, thr);
    let mut stack = vec![Node { lo: -1.0, hi: 1.0, c: top, depth: 0, lost }];
    let mut leaf = 0;
    while let Some(mut nd) = stack.pop() {
        poll(cancel)?;
        let rest: f64 = nd.c.iter().skip(1).map(|x| x.abs()).sum();
        if nd.c[0].abs() > rest * (1.0 + 1e-10) + 1e-11 * total + 4.0 * s.floor + 2.0 * nd.lost {
            s.samples(&[nd.lo, nd.hi], &mut net)?;
            continue;
        }
        let flat = nd.c[0].abs() + rest <= thr.max(s.floor);
        let mut split = !flat && nd.c.len() > LEAF_DEGREE + 1 && nd.depth < MAX_DEPTH;
        let mut ev = Vec::new();
        if !flat && !split {
            nd.c.truncate(LEAF_DEGREE + 1);
            shorten(&mut nd.c, thr);
            match series_eigenvalues(&nd.c, cancel) {
                Ok(e) => ev = e,
                Err(Error::NoConvergence) if nd.depth < MAX_DEPTH => split = true,
                Err(e) => return Err(e),
            }
        }
        if split {
            // off the middle, where symmetric functions like to have roots
            const M: f64 = -0.012718467;
            let m = map_x(nd.lo, nd.hi, M);
            for (lo, hi, l, h) in [(m, nd.hi, M, 1.0), (nd.lo, m, -1.0, M)] {
                let (c, lost) = restrict(&nd.c, l, h, thr, cancel)?;
                stack.push(Node { lo, hi, c, depth: nd.depth + 1, lost: nd.lost + lost });
            }
            continue;
        }
        leaf += 1;
        let n = (2 * (nd.c.len() - 1)).max(16);
        let t: Vec<f64> = (0..=n).rev().map(|j| map_x(nd.lo, nd.hi, cheb_point(j, n))).collect();
        s.samples(&t, &mut net)?;
        ev.retain(|z| z.0.abs() <= 1.0 + 1e-2 && z.1.abs() <= 1e-2);
        ev.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (i, &(re, im)) in ev.iter().enumerate() {
            poll(cancel)?;
            let half = 0.5 * (nd.hi - nd.lo);
            let t = map_x(nd.lo, nd.hi, re.clamp(-1.0, 1.0));
            // just outside the leaf: go there before polishing
            let raw = if re > 1.0 { t + (re - 1.0) * half } else if re < -1.0 { t + (re + 1.0) * half } else { t };
            let gap = |j: Option<usize>| j.and_then(|j| ev.get(j)).map_or(1.0, |z| (z.0 - re).abs());
            let reach = if im == 0.0 { (0.25 * gap(i.checked_sub(1)).min(gap(Some(i + 1)))).min(1e-3) * half } else { 0.0 };
            if let Some(t) = s.polish(raw, reach) {
                elements.push(Element { t, raw: raw.clamp(-1.0, 1.0), centre: raw, leaf });
            } else {
                starts.push((Element { t: raw.clamp(-1.0, 1.0), raw, centre: raw, leaf }, half));
            }
        }
    }
    net.sort_by(|a, b| a.t.total_cmp(&b.t));
    net.dedup_by(|a, b| a.t == b.t);
    // and samples where |p| is less than at both neighbours of the same sign
    for i in 0..net.len() {
        let above = |j: Option<usize>| j.and_then(|j| net.get(j)).is_none_or(|q| q.p * net[i].p > 0.0 && q.p.abs() >= net[i].p.abs());
        if !net[i].zero && above(i.checked_sub(1)) && above(Some(i + 1)) {
            starts.push((Element { t: net[i].t, raw: net[i].t, centre: net[i].t, leaf: 0 }, 0.0));
        }
    }
    let d = derivative_t(&s.c);
    let mut turns: Vec<Sample> = Vec::new();
    for (e, half) in starts {
        poll(cancel)?;
        let (l, r) = (net.partition_point(|x| x.t < e.t), net.partition_point(|x| x.t <= e.t));
        let (lo, hi) = (l.checked_sub(1).map_or(-1.0, |l| net[l].t), net.get(r).map_or(1.0, |r| r.t));
        let t = s.least(&d, e.t, (lo, hi));
        // at an end of [-1, 1]: no turning point but the way down to a root outside, which is found without this if it is
        // near enough; a double root may be just outside, and then p is small on the way to it
        if t.abs() >= 1.0 - 4.0 * U && !s.small(t + 0.5 * (e.raw - t)) {
            continue;
        }
        let x = s.sample(t).0;
        if !x.zero {
            turns.push(x); // of the other sign if p has two roots there
        } else if (t - e.raw).abs() <= 1e-3 * half {
            elements.push(Element { t, raw: e.raw.clamp(-1.0, 1.0), ..e });
        } else {
            leaf += 1; // not one of the roots that the leaf counted
            elements.push(Element { t, raw: t, centre: t, leaf });
        }
    }
    elements.extend(net.iter().filter(|x| x.zero).map(|x| Element { t: x.t, raw: x.t, centre: x.t, leaf: 0 }));
    elements.sort_by(|a, b| a.t.total_cmp(&b.t));
    let mut signs: Vec<Sample> = net.into_iter().filter(|x| !x.zero).chain(turns).collect();
    signs.sort_by(|a, b| a.t.total_cmp(&b.t));
    signs.dedup_by(|a, b| a.t == b.t);

    // clusters: element ranges with no nonzero sample inside
    let mut groups: Vec<(usize, usize)> = Vec::new();
    let mut witnesses = Vec::new();
    for i in 0..elements.len() {
        poll(cancel)?;
        let joined = i > 0 && {
            let (l, r) = (elements[i - 1].t, elements[i].t);
            let from = signs.partition_point(|x| x.t <= l);
            if r - l <= 16.0 * U {
                true
            } else if signs.get(from).is_some_and(|x| x.t < r) {
                false
            } else {
                let w = [0.25, 0.5, 0.75].map(|f| s.sample(l + f * (r - l)).0);
                let far = w.iter().filter(|x| !x.zero).max_by(|a, b| a.p.abs().total_cmp(&b.p.abs()));
                witnesses.extend(far.copied());
                far.is_none()
            }
        };
        match groups.last_mut() {
            Some(g) if joined => g.1 = i + 1,
            _ => groups.push((i, i + 1)),
        }
    }
    signs.extend(witnesses);
    signs.sort_by(|a, b| a.t.total_cmp(&b.t));

    let mut out: Vec<TCluster> = Vec::new();
    for &(from, to) in &groups {
        let g = &elements[from..to];
        let (lo, hi) = (g[0].t, g[g.len() - 1].t);
        let flat = g.iter().filter(|e| e.leaf == 0).count() >= 3;
        // At a cut both leaves see the same roots, so take the leaf that sees most of the cluster. Elements of one
        // leaf needn't be adjacent, but a cluster rarely touches more than two leaves.
        let mut leaves: Vec<usize> = g.iter().map(|e| e.leaf).filter(|&l| l > 0).collect();
        leaves.sort_unstable();
        let most = leaves.chunk_by(|a, b| a == b).max_by_key(|c| c.len()).map_or((0, 0), |c| (c[0], c.len()));
        let t = match (flat, most) {
            (true, _) | (_, (_, 0)) => lo + 0.5 * (hi - lo),
            (_, (_, 1)) => g.iter().find(|e| e.leaf > 0).map_or(lo, |e| e.t),
            (_, (l, n)) => lo + g.iter().filter(|e| e.leaf == l).map(|e| e.raw - lo).sum::<f64>() / n as f64,
        };
        let centre = match (flat, most) {
            (true, _) | (_, (_, 0)) => t,
            (_, (l, n)) => 1.0 + g.iter().filter(|e| e.leaf == l).map(|e| e.centre - 1.0).sum::<f64>() / n as f64,
        };
        let count = if flat { 0 } else { most.1.max(1) };
        out.push(TCluster { t: t.clamp(lo, hi), centre, lo, hi, count, certified: false, flat });
    }

    // sign changes between samples that no cluster explains
    let mut extra = Vec::new();
    for w in signs.windows(2) {
        if (w[0].p > 0.0) == (w[1].p > 0.0) {
            continue;
        }
        let i = out.partition_point(|c| c.t <= w[0].t);
        if out.get(i).is_some_and(|c| c.t < w[1].t) {
            continue;
        }
        let (mut l, mut r) = (w[0].t, w[1].t);
        let mut t = l + 0.5 * (r - l);
        while t > l && t < r {
            poll(cancel)?;
            let x = s.sample(t).0;
            if x.zero {
                break;
            }
            if (x.p > 0.0) == (w[0].p > 0.0) {
                l = t;
            } else {
                r = t;
            }
            t = l + 0.5 * (r - l);
        }
        extra.push(TCluster { t, centre: t, lo: l, hi: r, count: 1, certified: false, flat: false });
    }
    out.extend(extra);
    out.sort_by(|a, b| a.t.total_cmp(&b.t));

    for c in out.iter_mut() {
        poll(cancel)?;
        // a sample at c.t itself, nonzero but tiny, has an accidental sign
        let (k, after) = (signs.partition_point(|x| x.t < c.t), signs.partition_point(|x| x.t <= c.t));
        let (Some(l), Some(r)) = (k.checked_sub(1).map(|k| signs[k]), signs.get(after).or(signs.get(k)).copied()) else {
            continue;
        };
        c.certified = (l.p > 0.0) != (r.p > 0.0);
        if !c.certified && r.t == c.t {
            continue; // at the end t = 1: nothing is known about the sign beyond
        }
        if !c.flat && (c.count % 2 == 1) != c.certified {
            c.count += 1;
        }
        if !c.certified {
            continue;
        }
        let (mut lo, mut hi) = (l.t, r.t);
        if brackets {
            let (_, d) = clenshaw_d(&s.c, c.t);
            let first = (2.0 * s.sample(c.t).1 / d.abs()).max(2.0 * U);
            for (end, from, dir, want) in [(&mut lo, c.lo, -1.0, l), (&mut hi, c.hi, 1.0, r)] {
                let mut h = first;
                for _ in 0..40 {
                    let t = from + dir * h;
                    if !((t - want.t) * dir < 0.0) {
                        break;
                    }
                    let (p, b) = clenshaw_bound(&s.c, t);
                    if p.abs() > b && (p > 0.0) == (want.p > 0.0) {
                        *end = t;
                        break;
                    }
                    h *= 4.0;
                }
            }
        }
        (c.lo, c.hi) = (lo, hi);
    }
    Ok(out)
}

fn to_x(a: f64, b: f64, c: &TCluster) -> RootCluster {
    let w = 4.0 * f64::EPSILON * hscale(a, b);
    // the map isn't monotone in the last place
    let (x, p, q) = (map_x(a, b, c.t), map_x(a, b, c.lo), map_x(a, b, c.hi));
    let (lo, hi) = (x.min(p).min(q), x.max(p).max(q));
    let (lo, hi) = if c.certified { (lo - w, hi + w) } else { (lo, hi) };
    RootCluster { x, lo: lo.max(a), hi: hi.min(b), count: c.count, certified: c.certified, flat: c.flat }
}

/// Rounding x to a double moves t by about u times this.
pub(crate) fn coarseness(a: f64, b: f64) -> f64 {
    hscale(a, b) / (b / 2.0 - a / 2.0)
}

/// One part (real or imaginary) of a piece beside a breakpoint.
struct Side {
    c: Vec<f64>,
    end: f64,
    value: f64,
    /// numerically zero, up to the rounding of x
    tight: f64,
    /// how far the value may be from that of f
    wide: f64,
    slope: f64,
    /// what a rounding error of x does to the value
    moved: f64,
}

impl Side {
    fn new<S: Scalar>(p: &Piece<S>, part: fn(S) -> f64, end: f64) -> Self {
        let c: Vec<f64> = p.c.iter().map(|&z| part(z)).collect();
        let (value, b) = clenshaw_bound(&c, end);
        let slope = clenshaw_d(&c, end).1;
        let moved = U * coarseness(p.a, p.b) * slope.abs();
        let tight = 4.0 * b + floor(p.tol) * largest(&p.c) + 8.0 * moved;
        Side { value, tight, wide: p.err + 32.0 * moved, slope, moved, c, end }
    }

    /// Sign at the first point, going away from the breakpoint from t in growing steps, where p is above `most`; else 0.
    fn sign_away(&self, t: f64, most: f64) -> f64 {
        let mut h = (self.end - t).abs().max(U);
        while h < 2.0 {
            let v = clenshaw(&self.c, (t - self.end * h).clamp(-1.0, 1.0));
            if v.abs() > most {
                return v.signum();
            }
            h *= 2.0;
        }
        0.0
    }

    fn stays_below(&self, t: f64, most: f64) -> bool {
        [0.25, 0.5, 0.75].iter().all(|f| clenshaw(&self.c, t + f * (self.end - t)).abs() <= most)
    }
}

/// Append the clusters of the piece `r` to those of its left neighbour `l` (SPEC.md 3.1, breakpoints).
/// The pieces are scaled to coefficients of at most about 1. `at_end`: the last zero of `l` is at its end, or can't be told from it.
fn append<S: Scalar>(out: &mut Vec<RootCluster>, mut new: Vec<RootCluster>, l: &Piece<S>, r: &Piece<S>, at_end: bool) {
    let parts: &[fn(S) -> f64] = if S::COMPLEX { &[S::re, S::im] } else { &[S::re] };
    let sides: Vec<(Side, Side)> = parts.iter().map(|&g| (Side::new(l, g, 1.0), Side::new(r, g, -1.0))).collect();
    let edge = r.a;
    let within = |(p, q): &(Side, Side)| p.value.abs().max(q.value.abs()) <= p.wide + q.wide;
    if !sides.iter().all(within) {
        // a jump, or no zero here; the value at the edge is that of `r`
        if at_end && sides.iter().any(|(p, q)| q.value.abs() > p.wide + q.wide) {
            out.pop();
        }
        out.append(&mut new);
        return;
    }
    // a change of sign that the errors of both pieces explain
    let flip = sides.iter().any(|(p, q)| (p.value > 0.0) != (q.value > 0.0));
    // or a zero of every part within the rounding of x and of the breakpoint
    let moved = sides.iter().fold(0.0f64, |m, (p, q)| m.max(p.moved).max(q.moved));
    let touches = sides.iter().all(|(p, q)| [p, q].iter().all(|s| s.value.abs() <= s.tight + 32.0 * moved));
    let near = |t: f64, left: bool, tight: bool| {
        sides.iter().all(|s| {
            let side = if left { &s.0 } else { &s.1 };
            side.stays_below(t, if tight { side.tight } else { s.0.wide + s.1.wide })
        })
    };
    let before = out.last().copied().filter(|q| q.hi >= l.a && near(map_t(l.a, l.b, q.hi), true, false));
    let after = new.first().copied().filter(|q| near(map_t(r.a, r.b, q.lo), false, false));
    let same = |q: &RootCluster, s: &RootCluster| {
        // a zero reported at the very end can be outside its piece, and then it is the one the other piece has
        let outside = !q.certified && q.hi == edge || !s.certified && s.lo == edge;
        let close = |d: f64, p: &Piece<S>| d <= 16.0 * f64::EPSILON * hscale(p.a, p.b);
        flip || outside
            || close(edge - q.hi, l) && close(s.lo - edge, r)
                && near(map_t(l.a, l.b, q.hi), true, true) && near(map_t(r.a, r.b, s.lo), false, true)
    };
    match (before, after) {
        (Some(q), Some(s)) if same(&q, &s) => {
            let flat = q.flat || s.flat;
            let (lo, hi) = (q.lo, s.hi);
            let mut count = if flat { 0 } else { q.count.max(s.count) };
            // parity from the signs on both sides, but a kink that touches 0 is one zero
            if let ([(p, q)], false) = (&sides[..], flat) {
                let signs = p.sign_away(map_t(l.a, l.b, lo), p.wide + q.wide) * q.sign_away(map_t(r.a, r.b, hi), p.wide + q.wide);
                if p.slope * q.slope > 0.0 && signs != 0.0 && (count % 2 == 1) != (signs < 0.0) {
                    count += 1;
                }
            }
            let x = if flat { lo + (hi / 2.0 - lo / 2.0) } else { edge.clamp(lo, hi) };
            // one of the brackets inside has a root; the signs at the new ends are proved again
            let sign = |p: &Piece<S>, x: f64| {
                let c: Vec<f64> = p.c.iter().map(|z| z.re()).collect();
                let (v, b) = clenshaw_bound(&c, map_t(p.a, p.b, x));
                if v.abs() > b { v.signum() } else { 0.0 }
            };
            let certified = (q.certified || s.certified) && lo >= l.a && sign(l, lo) * sign(r, hi) < 0.0;
            out.pop();
            new[0] = RootCluster { x, lo, hi, count, certified, flat };
        }
        (None, None) if flip || touches => out.push(RootCluster { x: edge, lo: edge, hi: edge, count: 1, certified: false, flat: false }),
        _ => {}
    }
    out.append(&mut new);
}

fn floor(tol: f64) -> f64 {
    2.0 * tol.max(f64::EPSILON)
}

impl<S: Scalar> Cheb<S> {
    fn roots_by(&self, one: impl Fn(&Piece<S>) -> Result<Vec<TCluster>, Error>, cancel: Cancel) -> Result<Vec<RootCluster>, Error> {
        let mut out = Vec::new();
        let mut at_end = false;
        let scaled = self.normalised().0;
        for (i, p) in self.pieces.iter().enumerate() {
            poll(cancel)?;
            let found = one(p)?;
            let new: Vec<RootCluster> = found.iter().map(|c| to_x(p.a, p.b, c)).collect();
            if i == 0 {
                out = new;
            } else {
                poll(cancel)?;
                append(&mut out, new, &scaled.pieces[i - 1], &scaled.pieces[i], at_end);
            }
            // (as close as two breakpoints may not be)
            let near = 1.0 - 2f64.powi(-40) * coarseness(p.a, p.b);
            at_end = found.last().is_some_and(|c| !c.certified && !c.flat && c.t.max(c.centre) >= near);
        }
        Ok(out)
    }
}

impl Cheb<f64> {
    /// All real roots of p in the domain, ascending; of p, not of the function that p approximates. Where that function has a
    /// double zero, p can have two roots or none, and then none is reported. That is common on intervals far from 0 (about
    /// 4 of 10 double zeros on [100, 101]); `min` and `max` show the small value there. The reverse happens too: a cluster with
    /// an even count that isn't `certified` can be a minimum of |p| at the level of rounding, without a real root (SPEC.md 3.1).
    pub fn roots(&self, cancel: Cancel) -> Result<Vec<RootCluster>, Error> {
        self.roots_by(|p| series_roots(&p.c, floor(p.tol), coarseness(p.a, p.b), true, cancel), cancel)
    }
}

impl Cheb<C64> {
    /// Points where real and imaginary part are both numerically zero, ascending. Never certified; one zero at a breakpoint can
    /// be listed twice, close together, on intervals far from 0. Double zeros can be missing as for real p (SPEC.md 3.1).
    pub fn roots(&self, cancel: Cancel) -> Result<Vec<RootCluster>, Error> {
        self.roots_by(|p| complex_roots(&p.c, p.tol, p.err, coarseness(p.a, p.b), cancel), cancel)
    }
}

/// Most of the error estimate of a piece that counts below, relative to the largest coefficient times `coarse`. After
/// several derivatives the estimate is far too large.
const MOST_ERR: f64 = 1.0 / (1u64 << 36) as f64;

/// `err`: the error estimate of the piece. The zeros of the two parts are as far apart as the error of p puts them.
pub(crate) fn complex_roots(c: &[C64], tol: f64, err: f64, coarse: f64, cancel: Cancel) -> Result<Vec<TCluster>, Error> {
    let v = c.iter().fold(0.0f64, |m, z| m.max(z.re.abs()).max(z.im.abs()));
    let s = pow2_scale(v);
    let part = |g: fn(C64) -> f64| -> Vec<f64> { c.iter().map(|&z| g(z) * s).collect() };
    let (u, w) = (part(C64::re), part(C64::im));
    let abs_floor = floor(tol) * (v * s);
    let wide = 2.0 * (err * s).min(MOST_ERR * coarse * (v * s));
    let one = |c: &[f64]| {
        let m = c.iter().fold(0.0f64, |m, x| m.max(x.abs()));
        series_roots(c, if m > 0.0 { abs_floor / m } else { 0.0 }, coarse, false, cancel)
    };
    let (ru, rw) = (one(&u)?, one(&w)?);
    let small = |t: f64, more: f64| {
        [&u, &w].iter().all(|c| {
            let (p, b) = clenshaw_bound(c, t);
            p.abs() <= 4.0 * b + abs_floor + more + 8.0 * U * coarse * clenshaw_d(c, t).1.abs()
        })
    };
    // the steeper part knows the position better
    let steep = |t: f64, k: usize| clenshaw_d(if k == 0 { &u } else { &w }, t).1.abs();
    // with the number of roots of each part
    let mut found: Vec<(TCluster, [usize; 2])> = Vec::new();
    // stretches where both parts vanish
    let (mut i, mut j) = (0, 0);
    while i < ru.len() && j < rw.len() {
        let (lo, hi) = (ru[i].lo.max(rw[j].lo), ru[i].hi.min(rw[j].hi));
        if ru[i].flat && rw[j].flat && lo <= hi {
            found.push((TCluster { t: lo + 0.5 * (hi - lo), centre: lo + 0.5 * (hi - lo), lo, hi, count: 0, certified: false, flat: true }, [0, 0]));
        }
        if ru[i].hi <= rw[j].hi {
            i += 1;
        } else {
            j += 1;
        }
    }
    for (k, r) in ru.iter().map(|r| (0, r)).chain(rw.iter().map(|r| (1, r))) {
        poll(cancel)?;
        if r.flat || !small(r.t, wide) {
            continue;
        }
        // without brackets, lo and hi of a certified root are only samples around it
        let (lo, hi) = if r.certified { (r.t, r.t) } else { (r.lo, r.hi) };
        let mut n = [0, 0];
        n[k] = r.count;
        found.push((TCluster { lo, hi, certified: false, ..*r }, n));
    }
    found.sort_by(|a, b| a.0.t.total_cmp(&b.0.t));
    let mut out: Vec<(TCluster, [usize; 2])> = Vec::new();
    for (r, n) in found {
        poll(cancel)?;
        let between = |q: &TCluster, more: f64| [0.25, 0.5, 0.75].iter().all(|f| small(q.t + f * (r.t - q.t), more));
        match out.last_mut() {
            // one zero has a root in each part, and the error of p moves the two apart; two roots of one part are two zeros
            Some((q, m))
                if r.lo <= q.hi || r.t - q.t <= 16.0 * U || between(q, 0.0)
                    || (0..2).all(|k| m[k] == 0 || n[k] == 0) && between(q, wide) =>
            {
                q.hi = q.hi.max(r.hi);
                q.lo = q.lo.min(r.lo);
                q.flat |= r.flat;
                if let ([0, 1], [1, 0]) | ([1, 0], [0, 1]) = (*m, n) {
                    if steep(r.t, n[1]) > steep(q.t, m[1]) {
                        (q.t, q.centre) = (r.t, r.centre);
                    }
                }
                *m = [m[0] + n[0], m[1] + n[1]];
            }
            _ => out.push((r, n)),
        }
    }
    Ok(out
        .into_iter()
        .map(|(q, [m, n])| {
            let count = if q.flat { 0 } else if m == 0 || n == 0 { m.max(n) } else { m.min(n) };
            TCluster { count, ..q }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::work::longest;
    use crate::*;

    /// The limits of SPEC.md 7 for the longest stretch without a question to `cancel`. One step is one coefficient in one evaluation.
    #[test]
    fn cancel_is_asked_often_enough() {
        let go: Cancel = &|| false;
        let mut bad = Vec::new();
        let mut test = |what: &str, limit: usize| {
            let k = longest();
            if k > limit {
                bad.push(format!("{what}: {k} > {limit}"));
            }
        };
        let n = 700usize;
        let block = 1 << 16;
        // 130 is the limit for a search that takes all 60 steps; for these two series Newton's method needs few
        let most = 30;
        let t = [vec![0.0; n], vec![1.0]].concat();
        let even = [vec![1.0], vec![0.0; n - 1], vec![1.0]].concat();
        for c in [t, even] {
            let z: Vec<C64> = c.iter().map(|&c| C64::new(c, c)).collect();
            let p = Cheb::from_coeffs(-1.0, 1.0, c.clone()).unwrap();
            let z = Cheb::from_coeffs(-1.0, 1.0, z).unwrap();
            longest();
            p.roots(go).unwrap();
            test("roots", block + most * n);
            z.roots(go).unwrap();
            test("complex roots", block + most * n);
            p.max(go).unwrap();
            test("max", block + most * n);
            p.norm1(go).unwrap();
            test("norm1", block + most * n);
            z.norm1(go).unwrap();
            test("complex norm1", block + most * n);
            z.norm_inf(go).unwrap();
            test("complex norm_inf", block + 260 * n);
            p.eval_many(&vec![0.3; 3000], go).unwrap();
            test("eval_many", block + 8 * (n + 1));
            cheb_to_monomial(&c[..=400], go).unwrap();
            test("cheb_to_monomial", 2 * 401);
            monomial_to_cheb(&c, go).unwrap();
            test("monomial_to_cheb", 2 * (n + 1));
            cheb_to_legendre(&c, go).unwrap();
            test("cheb_to_legendre", n + 1);
            legendre_to_cheb(&c, go).unwrap();
            test("legendre_to_cheb", n + 1);
        }
        // zeros at the breakpoints, one part or two
        let o = Options { breakpoints: vec![1.0, 2.0, 3.0], ..Options::default() };
        let w = 400.0 * std::f64::consts::PI;
        let mut f = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(x, y)| *y = (w * x).sin());
        let p = build(&mut f, 0.0, 4.0, &o, go).unwrap().resolved().unwrap();
        let mut f = |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(x, y)| *y = C64::new((w * x).sin(), 2.0 * (w * x).sin()));
        let z = build(&mut f, 0.0, 4.0, &o, go).unwrap().resolved().unwrap();
        let n = p.pieces().iter().map(|p| p.coeffs().len()).max().unwrap();
        longest();
        assert_eq!(p.roots(go).unwrap().len(), 1601);
        test("roots with breakpoints", block + 130 * n);
        assert_eq!(z.roots(go).unwrap().len(), 1601);
        test("complex roots with breakpoints", block + 130 * n);
        assert!(bad.is_empty(), "{bad:#?}");
    }
}
