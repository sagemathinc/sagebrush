//! Questions about other points: which region they are in, and which of some points is nearest (SPEC 8). Exact decisions.
use crate::cloud::{big, common_exponent, Cloud, Scalar};
use crate::delaunay::{filled, insertion_order, orient, reserve, sort_asking, Ticker, NONE, PIECE};
use crate::shape::Shape;
use crate::{Error, Filtration, MAX_POINTS};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

fn padded<S: Scalar, const D: usize>(p: &[S; D]) -> [S; 3] {
    let mut q = [S::zero(); 3];
    for (q, x) in q.iter_mut().zip(p) {
        *q = x.clean();
    }
    q
}

impl<S: Scalar, const D: usize> Filtration<S, D> {
    /// For each query the smallest number of a region of `shape` (a shape of this filtration) that it is in or on the boundary
    /// of; `u32::MAX` if there is none, or if a coordinate is not finite. `only`: look at this region alone.
    pub fn regions_at(&self, shape: &Shape, only: Option<u32>, queries: &[[S; D]], cancel: &dyn Fn() -> bool) -> Result<Vec<u32>, Error> {
        let n = self.cloud.pts.len();
        if queries.len() > MAX_POINTS - n {
            return Err(Error::TooManyPoints);
        }
        let mut out = filled(NONE, queries.len())?;
        let (v, nb) = (&self.mesh.v, &self.mesh.nb);
        if v.is_empty() || shape.simplex_ids.is_empty() {
            return Ok(out);
        }
        let tick = &mut Ticker::new(cancel);
        let mut region = filled(NONE, v.len())?;
        for (&t, &r) in shape.simplex_ids.iter().zip(&shape.simplex_region) {
            if only.is_none_or(|o| o == r) {
                region[t as usize] = r;
            }
        }
        // the points and, behind them, the queries in their bounding box: so one that is far away doesn't change the scale
        let mut pts: Vec<[S; 3]> = Vec::new();
        reserve(&mut pts, n + queries.len())?;
        pts.extend(self.cloud.pts.iter().map(|p| p.map(|x| x.restore(self.cloud.k))));
        let (mut lo, mut hi) = (pts[0], pts[0]);
        for p in &pts {
            tick.tick()?;
            for j in 0..D {
                if p[j] < lo[j] {
                    lo[j] = p[j];
                }
                if p[j] > hi[j] {
                    hi[j] = p[j];
                }
            }
        }
        let mut asked: Vec<u32> = Vec::new();
        reserve(&mut asked, queries.len())?;
        for (i, q) in queries.iter().enumerate() {
            tick.tick()?;
            // (NaN is in no box)
            if (0..D).all(|j| q[j] >= lo[j] && q[j] <= hi[j]) {
                pts.push(padded(q));
                asked.push(i as u32);
            }
        }
        let order = insertion_order::<S, D>(&pts[n..], tick)?;
        let c = Cloud::new(pts);
        tick.suit(&c);
        let mut mark = filled(NONE, v.len())?;
        let mut stack: Vec<u32> = Vec::new();
        let mut t = 0u32;
        'query: for &i in &order {
            let q = n as u32 + i;
            let side = |t: u32, j: usize| {
                let mut w = v[t as usize];
                w[j] = q;
                orient::<S, D>(&c, &w)
            };
            // the walk of SPEC 4.4
            let mut from = NONE;
            'walk: loop {
                tick.tick()?;
                for j in 0..=D {
                    let x = nb[t as usize][j];
                    if (x == NONE || x != from) && side(t, j) == Ordering::Less {
                        if x == NONE {
                            continue 'query;
                        }
                        from = t;
                        t = x;
                        continue 'walk;
                    }
                }
                break;
            }
            // all simplices that contain q: from one to the next through the facets that q lies in
            let mut best = NONE;
            stack.clear();
            reserve(&mut stack, 1)?;
            stack.push(t);
            mark[t as usize] = i;
            while let Some(s) = stack.pop() {
                tick.tick()?;
                best = best.min(region[s as usize]);
                for j in 0..=D {
                    let x = nb[s as usize][j];
                    if x != NONE && mark[x as usize] != i && side(s, j) == Ordering::Equal {
                        mark[x as usize] = i;
                        reserve(&mut stack, 1)?;
                        stack.push(x);
                    }
                }
            }
            out[asked[i as usize] as usize] = best;
        }
        Ok(out)
    }
}

/// The distance of points a and b with a relative error below 2^-49, if nothing under- or overflows on the way.
fn distance(c: &Cloud<f64>, a: u32, b: u32) -> Option<f64> {
    let (p, q) = (&c.pts[a as usize], &c.pts[b as usize]);
    let d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]].map(f64::abs);
    let m = d[0].max(d[1]).max(d[2]);
    if m == 0.0 {
        return Some(0.0);
    }
    if !(1e-280..=1e300).contains(&m) {
        return None;
    }
    let [x, y, z] = d.map(|x| x / m);
    Some(m * (x * x + y * y + z * z).sqrt())
}

/// Which of the points a and b is nearer to q?
fn nearer(c: &Cloud<f64>, q: u32, a: u32, b: u32) -> Ordering {
    let p = [q, a, b].map(|i| c.pts[i as usize]);
    let (e, _) = common_exponent(&p);
    let z = p.map(|p| p.map(|x| big(x, e)));
    let square = |i: usize| {
        (0..3).fold(BigInt::from(0), |s, j| {
            let d = &z[i][j] - &z[0][j];
            s + &d * &d
        })
    };
    square(1).cmp(&square(2))
}

/// For each query the number of the nearest point, the smallest one if several are at exactly the same distance; `u32::MAX` if
/// there are no points or a coordinate of the query is not finite.
pub fn nearest<const D: usize>(points: &[[f64; D]], queries: &[[f64; D]], cancel: &dyn Fn() -> bool) -> Result<Vec<u32>, Error> {
    if D != 2 && D != 3 {
        return Err(Error::BadDimension);
    }
    let n = points.len();
    if n > MAX_POINTS || queries.len() > MAX_POINTS - n {
        return Err(Error::TooManyPoints);
    }
    if let Some(index) = points.iter().position(|p| p.iter().any(|x| !x.is_finite())) {
        return Err(Error::NotFinite { index });
    }
    let mut out = filled(NONE, queries.len())?;
    if n == 0 {
        return Ok(out);
    }
    let tick = &mut Ticker::new(cancel);
    let mut pts: Vec<[f64; 3]> = Vec::new();
    reserve(&mut pts, n + queries.len())?;
    for p in points.iter().chain(queries) {
        tick.tick()?;
        pts.push(if p.iter().all(|x| x.is_finite()) { padded(p) } else { [0.0; 3] });
    }
    let c = Cloud::new(pts);
    tick.suit(&c);
    // the points along the axis in which they reach furthest: from the query outwards, until the rest is too far away
    let axis = (0..D).map(|j| {
        let (lo, hi) = c.pts[..n].iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), p| (l.min(p[j]), h.max(p[j])));
        (j, hi / 2.0 - lo / 2.0)
    });
    let axis = axis.fold((0, -1.0), |a, b| if b.1 > a.1 { b } else { a }).0;
    let at = |i: u32| c.pts[i as usize][axis];
    let mut row: Vec<u32> = Vec::new();
    reserve(&mut row, n)?;
    row.extend(0..n as u32);
    sort_asking(&mut row, PIECE, tick, &|&a, &b| at(a).total_cmp(&at(b)).then(a.cmp(&b)))?;
    const NEAR: f64 = 1.0 + 1e-14;
    for (i, q) in queries.iter().enumerate() {
        tick.tick()?;
        if q.iter().any(|x| !x.is_finite()) {
            continue;
        }
        let q = (n + i) as u32;
        let mut right = row.partition_point(|&p| at(p) < at(q));
        let mut left = right;
        let (mut best, mut far) = (NONE, None::<f64>);
        loop {
            tick.tick()?;
            let step = |k: Option<&u32>| k.map(|&p| (at(p) - at(q)).abs()).filter(|&d| !far.is_some_and(|f| d > f * NEAR));
            let (l, r) = (left.checked_sub(1).and_then(|k| step(row.get(k))), step(row.get(right)));
            let p = match (l, r) {
                (None, None) => break,
                (Some(l), r) if r.is_none_or(|r| l <= r) => {
                    left -= 1;
                    row[left]
                }
                _ => {
                    right += 1;
                    row[right - 1]
                }
            };
            let d = distance(&c, p, q);
            let first = best == NONE
                || match (d, far) {
                    (Some(d), Some(f)) if d * NEAR < f => true,
                    (Some(d), Some(f)) if d > f * NEAR => false,
                    _ => nearer(&c, q, p, best).then(p.cmp(&best)) == Ordering::Less,
                };
            if first {
                (best, far) = (p, d);
            }
        }
        out[i] = best;
    }
    Ok(out)
}
