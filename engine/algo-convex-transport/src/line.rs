//! The line and the circle (SPEC.md, section 3).

use crate::exact::Entry;
use crate::grid::{masses, Masses, Unit};
use crate::{all_finite, exponent, fin, mix, points, power, root, sorted, sum, times_power, Cancel, Error, Sum, MAX_LEN};

/// [`wasserstein_1d`]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LineDistance {
    /// min <P, |x - y|^p>; may round to infinity or 0.
    pub cost: f64,
    /// (cost / mass)^(1/p)
    pub distance: f64,
}

/// [`quantile_coupling`]: entries in increasing order along the line, with the caller's indices.
#[derive(Debug, Clone, PartialEq)]
pub struct Coupling {
    pub entries: Vec<Entry>,
}

/// [`energy_distance`]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EnergyDistance {
    /// 2E|X-Y| - E|X-X'| - E|Y-Y'|
    pub squared: f64,
    /// Its square root.
    pub distance: f64,
}

/// [`circular_w1`]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CircularDistance {
    pub cost: f64,
    /// cost / mass
    pub distance: f64,
    /// The mass that crosses the origin: the lower weighted median of F - G.
    pub shift: f64,
}

/// [`sliced`]
#[derive(Debug, Clone, PartialEq)]
pub struct SlicedDistance {
    /// W_p^p of the projections, normalised to mass 1.
    pub per_direction: Vec<f64>,
    /// Their mean.
    pub cost: f64,
    /// cost^(1/p)
    pub distance: f64,
}

/// [`barycenter_1d`]: atoms in increasing order.
#[derive(Debug, Clone, PartialEq)]
pub struct LineBarycenter {
    pub points: Vec<f64>,
    pub weights: Vec<f64>,
    /// sum lambda_s W_2^2(result, measure s), masses normalised to 1
    pub objective: f64,
}

fn order(x: &[f64], cancel: Cancel) -> Result<Vec<u32>, Error> {
    // (the numbers go along: sorting places alone would jump about in memory)
    let o = sorted((0..).zip(x.iter().copied()).collect(), |a: &(u32, f64), b| a.1.total_cmp(&b.1), cancel)?;
    Ok(o.into_iter().map(|q| q.0).collect())
}

/// Walks along the line ask the hook once in this many steps.
const STEPS: usize = 1 << 16;

/// The monotone coupling: `f(i, j, mass)` along the line.
fn couple(oa: &[u32], a: &[i128], ob: &[u32], b: &[i128], cancel: Cancel, mut f: impl FnMut(usize, usize, i128)) -> Result<(), Error> {
    let (mut p, mut q) = (oa.iter(), ob.iter());
    let (mut i, mut j, mut ra, mut rb) = (0, 0, 0i128, 0i128);
    let mut steps = 0;
    loop {
        steps += 1;
        if steps % STEPS == 0 {
            cancel.check()?;
        }
        while ra == 0 {
            let Some(&k) = p.next() else { return Ok(()) };
            (i, ra) = (k as usize, a[k as usize]);
        }
        while rb == 0 {
            let Some(&k) = q.next() else { return Ok(()) };
            (j, rb) = (k as usize, b[k as usize]);
        }
        let w = ra.min(rb);
        f(i, j, w);
        ra -= w;
        rb -= w;
    }
}

/// The points of positive weight, in increasing order.
struct Pair {
    w: Masses,
    ox: Vec<u32>,
    oy: Vec<u32>,
}

fn pair(x: &[f64], a: Option<&[f64]>, y: &[f64], b: Option<&[f64]>, cancel: Cancel) -> Result<Pair, Error> {
    if x.len().max(y.len()) > MAX_LEN {
        return Err(Error::TooLarge);
    }
    let w = masses(&[(x.len(), a), (y.len(), b)])?;
    all_finite(x)?;
    all_finite(y)?;
    let some = |x: &[f64], q: &[i128]| -> Result<Vec<u32>, Error> {
        let mut o = order(x, cancel)?;
        o.retain(|&i| q[i as usize] > 0);
        Ok(o)
    };
    let (ox, oy) = (some(x, &w.q[0])?, some(y, &w.q[1])?);
    Ok(Pair { w, ox, oy })
}

/// Cost and distance of the monotone coupling, and the cost for mass 1.
fn distance_of(x: &[f64], y: &[f64], ox: &[u32], oy: &[u32], w: &Masses, p: f64, cancel: Cancel) -> Result<(LineDistance, f64), Error> {
    let mut top = 0.0f64;
    let (mut s, mut one) = (Sum::default(), Sum::default());
    couple(ox, &w.q[0], oy, &w.q[1], cancel, |i, j, q| {
        let gap = (x[i] - y[j]).abs();
        top = top.max(gap);
        let z = power(gap, p);
        s.add(w.unit.mass(q) * z);
        one.add(q as f64 / w.total as f64 * z);
    })?;
    fin(top)?;
    let mass = w.unit.mass(w.total);
    let one = one.get();
    if top == 0.0 || (1e-280..1e300).contains(&one) {
        // (parts of a mass near the smallest numbers are not numbers of f64: then the whole times the mean)
        let cost = if mass >= 1e-250 { s.get() } else { mass * one };
        return Ok((LineDistance { cost, distance: root(one, p) }, one));
    }
    // out of range: take the largest gap out
    let mut s = Sum::default();
    couple(ox, &w.q[0], oy, &w.q[1], cancel, |i, j, q| {
        s.add(q as f64 / w.total as f64 * power((x[i] - y[j]).abs() / top, p));
    })?;
    // (a mean of numbers <= 1)
    let s = s.get().min(1.0);
    let distance = fin(top * root(s, p))?;
    Ok((LineDistance { cost: times_power(mass, s, top, p), distance }, times_power(1.0, s, top, p)))
}

/// W_p on the line; `None` for weights means equal ones.
pub fn wasserstein_1d(
    x: &[f64],
    a: Option<&[f64]>,
    y: &[f64],
    b: Option<&[f64]>,
    p: f64,
    cancel: Cancel,
) -> Result<LineDistance, Error> {
    exponent(p)?;
    let t = pair(x, a, y, b, cancel)?;
    Ok(distance_of(x, y, &t.ox, &t.oy, &t.w, p, cancel)?.0)
}

/// The coupling of the quantile functions, optimal for every cost |x - y|^p, p >= 1.
pub fn quantile_coupling(x: &[f64], a: Option<&[f64]>, y: &[f64], b: Option<&[f64]>, cancel: Cancel) -> Result<Coupling, Error> {
    let t = pair(x, a, y, b, cancel)?;
    let mut entries = Vec::new();
    couple(&t.ox, &t.w.q[0], &t.oy, &t.w.q[1], cancel, |i, j, q| {
        // (0 only for a total mass near the smallest numbers)
        let mass = t.w.unit.mass(q);
        if mass > 0.0 {
            entries.push(Entry { i, j, mass });
        }
    })?;
    Ok(Coupling { entries })
}

/// `f(length, F - G)` for the intervals between neighbouring points of positive weight.
fn gaps(x: &[f64], y: &[f64], t: &Pair, cancel: Cancel, mut f: impl FnMut(f64, i128)) -> Result<(), Error> {
    let (mut p, mut q) = (t.ox.iter().peekable(), t.oy.iter().peekable());
    let mut d = 0i128;
    let mut last = None;
    let mut steps = 0;
    loop {
        steps += 1;
        if steps % STEPS == 0 {
            cancel.check()?;
        }
        let (u, v) = (p.peek().map(|&&i| x[i as usize]), q.peek().map(|&&j| y[j as usize]));
        let (z, first) = match (u, v) {
            (Some(u), Some(v)) => (u.min(v), u <= v),
            (Some(u), None) => (u, true),
            (None, Some(v)) => (v, false),
            (None, None) => return Ok(()),
        };
        if let Some(l) = last {
            if z > l {
                f(z - l, d);
            }
        }
        last = Some(z);
        if first {
            d += p.next().map_or(0, |&i| t.w.q[0][i as usize]);
        } else {
            d -= q.next().map_or(0, |&j| t.w.q[1][j as usize]);
        }
    }
}

/// W_1 as the integral of |F - G|, for the measures normalised to mass 1.
pub fn wasserstein1_cdf(x: &[f64], a: Option<&[f64]>, y: &[f64], b: Option<&[f64]>, cancel: Cancel) -> Result<f64, Error> {
    let t = pair(x, a, y, b, cancel)?;
    let mut s = Sum::default();
    gaps(x, y, &t, cancel, |l, d| {
        // (where F = G the length does not count, not even an infinite one)
        if d != 0 {
            s.add(l * (d as f64 / t.w.total as f64).abs());
        }
    })?;
    fin(s.get())
}

/// Szekely's energy distance, by 2 * integral of (F - G)^2.
pub fn energy_distance(x: &[f64], a: Option<&[f64]>, y: &[f64], b: Option<&[f64]>, cancel: Cancel) -> Result<EnergyDistance, Error> {
    let t = pair(x, a, y, b, cancel)?;
    let mut s = Sum::default();
    gaps(x, y, &t, cancel, |l, d| {
        let r = d as f64 / t.w.total as f64;
        if d != 0 {
            s.add(l * (r * r));
        }
    })?;
    let squared = fin(2.0 * fin(s.get())?)?;
    if squared >= 1e-280 {
        return Ok(EnergyDistance { squared, distance: squared.sqrt() });
    }
    // squares too small for f64: take the largest term out
    let term = |l: f64, d: i128| if d == 0 { 0.0 } else { l.sqrt() * (d as f64 / t.w.total as f64).abs() };
    let mut top = 0.0f64;
    gaps(x, y, &t, cancel, |l, d| top = top.max(term(l, d)))?;
    let mut s = Sum::default();
    if top > 0.0 {
        gaps(x, y, &t, cancel, |l, d| s.add((term(l, d) / top).powi(2)))?;
    }
    Ok(EnergyDistance { squared, distance: top * (2.0 * s.get()).sqrt() })
}

/// A number as the sum of two doubles, the second below the rounding of the first: about 106 bits.
#[derive(Debug, Clone, Copy, Default)]
struct Two(f64, f64);

fn two_sum(a: f64, b: f64) -> Two {
    let s = a + b;
    let t = s - a;
    Two(s, (a - (s - t)) + (b - t))
}

impl Two {
    fn add(self, o: Two) -> Two {
        let (s, t) = (two_sum(self.0, o.0), two_sum(self.1, o.1));
        let s = two_sum(s.0, s.1 + t.0);
        two_sum(s.0, s.1 + t.1)
    }
    /// (Dekker's product: no multiply-add in WebAssembly)
    fn times(self, o: Two) -> Two {
        let split = |a: f64| {
            let c = 134217729.0 * a;
            let h = c - (c - a);
            (h, a - h)
        };
        let p = self.0 * o.0;
        let ((a, b), (c, d)) = (split(self.0), split(o.0));
        let e = ((a * c - p) + a * d + b * c) + b * d;
        two_sum(p, e + (self.0 * o.1 + self.1 * o.0))
    }
}

/// W_1 or the energy distance of measures whose weights, `None` for equal ones, may have different sums: each counts by its
/// shares.  The shares are compared by cross multiplication in double-double, so equal ones are equal if sums and products of the weights
/// fit in 106 bits, as those of whole numbers do, and a share far below the rounding of the others still counts.
pub fn distance_by_shares(x: &[f64], a: Option<&[f64]>, y: &[f64], b: Option<&[f64]>, energy: bool, cancel: Cancel) -> Result<f64, Error> {
    if x.len().max(y.len()) > MAX_LEN {
        return Err(Error::TooLarge);
    }
    all_finite(x)?;
    all_finite(y)?;
    // the places of positive weight along the line, the weights scaled by a power of 2, and their sum
    let side = |x: &[f64], w: Option<&[f64]>| -> Result<(Vec<u32>, Vec<f64>, Two), Error> {
        if x.is_empty() {
            return Err(Error::Empty);
        }
        let w = match w {
            None => vec![1.0; x.len()],
            Some(w) if w.len() != x.len() => return Err(Error::Shape),
            Some(w) => {
                crate::grid::check_weights(w)?;
                let e = crate::grid::log2_floor(w.iter().fold(0.0, |t: f64, &w| t.max(w)));
                w.iter().map(|&w| crate::grid::ldexp(w, -e)).collect()
            }
        };
        let mut o = order(x, cancel)?;
        o.retain(|&i| w[i as usize] > 0.0);
        let sum = o.iter().fold(Two::default(), |s, &i| s.add(Two(w[i as usize], 0.0)));
        Ok((o, w, sum))
    };
    let ((ox, a, all_a), (oy, b, all_b)) = (side(x, a)?, side(y, b)?);
    let whole = all_a.0 * all_b.0;
    let (mut p, mut q) = (0, 0);
    let (mut f, mut g, mut last) = (Two::default(), Two::default(), f64::NAN);
    // the lengths between neighbours where the shares up to there differ, and by how much
    let mut parts: Vec<(f64, f64)> = Vec::with_capacity(ox.len() + oy.len());
    while p < ox.len() || q < oy.len() {
        if (p + q) % STEPS == 0 {
            cancel.check()?;
        }
        let u = ox.get(p).map_or(f64::INFINITY, |&i| x[i as usize]);
        let v = oy.get(q).map_or(f64::INFINITY, |&j| y[j as usize]);
        let z = u.min(v);
        if z > last {
            let (s, t) = (f.times(all_b), g.times(all_a));
            let d = s.add(Two(-t.0, -t.1)).0 / whole;
            if d != 0.0 {
                parts.push((z - last, d.abs()));
            }
        }
        last = z;
        if u <= v {
            f = f.add(Two(a[ox[p] as usize], 0.0));
            p += 1;
        } else {
            g = g.add(Two(b[oy[q] as usize], 0.0));
            q += 1;
        }
    }
    if !energy {
        return fin(sum(parts.iter().map(|&(l, d)| l * d)));
    }
    // (the largest term taken out: squares can be too small for f64)
    let top = parts.iter().fold(0.0, |t: f64, &(l, d)| t.max(l.sqrt() * d));
    if top == 0.0 {
        return Ok(0.0);
    }
    let squared = fin(2.0 * sum(parts.iter().map(|&(l, d)| l * (d * d))))?;
    Ok(if squared >= 1e-280 { squared.sqrt() } else { top * (2.0 * sum(parts.iter().map(|&(l, d)| (l.sqrt() * d / top).powi(2)))).sqrt() })
}

/// W_1 on a circle of length `period`.
pub fn circular_w1(
    x: &[f64],
    a: Option<&[f64]>,
    y: &[f64],
    b: Option<&[f64]>,
    period: f64,
    cancel: Cancel,
) -> Result<CircularDistance, Error> {
    if !(period.is_finite() && period > 0.0) {
        return Err(Error::BadParameter("period"));
    }
    all_finite(x)?;
    all_finite(y)?;
    let turn = |x: &[f64]| -> Vec<f64> {
        x.iter()
            .map(|&t| {
                let r = t.rem_euclid(period);
                if r < period {
                    r
                } else {
                    0.0
                }
            })
            .collect()
    };
    let (x, y) = (turn(x), turn(y));
    let t = pair(&x, a, &y, b, cancel)?;
    let mut arcs: Vec<(i128, f64)> = Vec::new();
    gaps(&x, &y, &t, cancel, |l, d| arcs.push((d, l)))?;
    // the arc over the origin, where F = G
    let low = x[t.ox[0] as usize].min(y[t.oy[0] as usize]);
    let high = x[t.ox[t.ox.len() - 1] as usize].max(y[t.oy[t.oy.len() - 1] as usize]);
    arcs.push((0, period - high + low));
    let arcs = sorted(arcs, |p, q| p.0.cmp(&q.0), cancel)?;
    let half = sum(arcs.iter().map(|q| q.1)) / 2.0;
    let mut s = Sum::default();
    let mut median = arcs[arcs.len() - 1].0;
    for q in &arcs {
        s.add(q.1);
        if s.get() >= half {
            median = q.0;
            break;
        }
    }
    let unit: Unit = t.w.unit;
    let distance = fin(sum(arcs.iter().map(|q| q.1 * ((q.0 - median).abs() as f64 / t.w.total as f64))))?;
    let mass = unit.mass(t.w.total);
    // (as in `distance_of`)
    let cost = if mass >= 1e-250 { sum(arcs.iter().map(|q| q.1 * unit.mass((q.0 - median).abs()))) } else { mass * distance };
    Ok(CircularDistance { cost: fin(cost)?, distance, shift: unit.mass(median) })
}

#[allow(clippy::too_many_arguments)]
/// The sliced distance over the given directions (rows of `directions`, scaled to length 1 here).
pub fn sliced(
    x: &[f64],
    a: Option<&[f64]>,
    y: &[f64],
    b: Option<&[f64]>,
    d: usize,
    directions: &[f64],
    p: f64,
    cancel: Cancel,
) -> Result<SlicedDistance, Error> {
    exponent(p)?;
    let (n, m) = (points(x, d)?, points(y, d)?);
    let k = points(directions, d)?;
    if n.max(m) > MAX_LEN {
        return Err(Error::TooLarge);
    }
    let w = masses(&[(n, a), (m, b)])?;
    let mut per_direction = Vec::with_capacity(k);
    let mut far = Vec::with_capacity(k);
    for t in directions.chunks_exact(d) {
        cancel.check()?;
        let top = t.iter().fold(0.0, |s: f64, v| s.max(v.abs()));
        if top == 0.0 {
            return Err(Error::BadParameter("directions"));
        }
        let len = t.iter().map(|v| (v / top) * (v / top)).sum::<f64>().sqrt();
        let t: Vec<f64> = t.iter().map(|v| v / top / len).collect();
        // (a point without weight goes to 0, whatever its projection is: the coupling passes it over)
        let onto = |x: &[f64], q: &[i128]| -> Result<Vec<f64>, Error> {
            let dot = |x: &[f64]| fin(x.iter().zip(&t).map(|(a, b)| a * b).sum());
            x.chunks_exact(d).zip(q).map(|(x, &q)| if q > 0 { dot(x) } else { Ok(0.0) }).collect()
        };
        let (px, py) = (onto(x, &w.q[0])?, onto(y, &w.q[1])?);
        let (l, one) = distance_of(&px, &py, &order(&px, cancel)?, &order(&py, cancel)?, &w, p, cancel)?;
        per_direction.push(fin(one)?);
        far.push(l.distance);
    }
    let cost = fin(sum(per_direction.iter().copied()) / k as f64)?;
    let top = far.iter().fold(0.0, |t: f64, &x| t.max(x));
    let distance = if cost >= 1e-280 || top == 0.0 {
        root(cost, p)
    } else {
        top * root(sum(far.iter().map(|x| power(x / top, p))) / k as f64, p)
    };
    Ok(SlicedDistance { per_direction, cost, distance })
}

/// The W_2 barycentre of measures (points, weights) on the line with weights `lambda`.
pub fn barycenter_1d(
    measures: &[(&[f64], Option<&[f64]>)],
    lambda: &[f64],
    cancel: Cancel,
) -> Result<LineBarycenter, Error> {
    let l = mix(lambda, measures.len())?;
    if measures.len().max(measures.iter().map(|q| q.0.len()).fold(0, usize::max)) > MAX_LEN {
        return Err(Error::TooLarge);
    }
    let shapes: Vec<_> = measures.iter().map(|q| (q.0.len(), q.1)).collect();
    let w = masses(&shapes)?;
    for q in measures {
        all_finite(q.0)?;
    }
    // breakpoints of all quantile functions: (level, measure), and the points of positive weight in order
    let mut breaks: Vec<(i128, u32)> = Vec::new();
    let mut paths: Vec<Vec<f64>> = Vec::new();
    // (only of the measures that count)
    let used: Vec<usize> = (0..l.len()).filter(|&s| l[s] > 0.0).collect();
    for (z, &s) in used.iter().enumerate() {
        let x = measures[s].0;
        let mut level = 0;
        let mut path = Vec::new();
        for k in order(x, cancel)? {
            let q = w.q[s][k as usize];
            if q > 0 {
                level += q;
                breaks.push((level, z as u32));
                path.push(x[k as usize]);
            }
        }
        paths.push(path);
    }
    let breaks = sorted(breaks, Ord::cmp, cancel)?;
    let l: Vec<f64> = used.iter().map(|&s| l[s]).collect();
    let mut at = vec![0usize; l.len()];
    let (mut points, mut weights): (Vec<f64>, Vec<i128>) = (Vec::new(), Vec::new());
    let mut objective = Sum::default();
    let mut done = 0i128;
    for (level, s) in breaks {
        let q = level - done;
        if q > 0 {
            cancel.check()?;
            let here = |s: usize| paths[s][at[s]];
            let z = fin(sum(l.iter().enumerate().map(|(s, l)| l * here(s))))?;
            // between the neighbours: rounding must not break the order
            let z = points.last().map_or(z, |&y| if z < y { y } else { z });
            let spread = sum(l.iter().enumerate().map(|(s, l)| l * (here(s) - z) * (here(s) - z)));
            objective.add(q as f64 / w.total as f64 * spread);
            match (points.last(), weights.last_mut()) {
                (Some(&y), Some(o)) if y == z => *o += q,
                _ => {
                    points.push(z);
                    weights.push(q);
                }
            }
            done = level;
        }
        at[s as usize] += 1;
    }
    // (an atom whose weight is 0 in f64 is left out: only for a total mass near the smallest numbers)
    let (points, weights) =
        points.into_iter().zip(weights.iter().map(|&q| w.unit.mass(q))).filter(|q| q.1 > 0.0).unzip();
    Ok(LineBarycenter {
        points,
        weights,
        objective: fin(objective.get())?,
    })
}
