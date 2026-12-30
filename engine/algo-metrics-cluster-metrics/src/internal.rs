//! Silhouette, Calinski-Harabasz and Davies-Bouldin.
use crate::exact::Exact;
use crate::labels::ids;
use crate::num::{diff, length, two_sum, Big, BigSum, Sum};
use crate::{alloc, Error, Poll, MAX_POINTS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Metric {
    Euclidean,
    SquaredEuclidean,
    Manhattan,
}

/// Row-major points with `d` columns, or a row-major matrix of distances.
#[derive(Clone, Copy, Debug)]
pub enum Data<'a> {
    Points { x: &'a [f64], d: usize, metric: Metric },
    Distances(&'a [f64]),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Silhouette {
    /// One value per point, in input order.
    pub samples: Vec<f64>,
    /// Their mean.
    pub score: f64,
}

/// The points in order of their cluster.
struct Clusters {
    /// Cluster k is `order[start[k]..start[k + 1]]`.
    order: Vec<u32>,
    start: Vec<usize>,
}

impl Clusters {
    fn new(labels: &[i64], poll: &mut Poll) -> Result<Self, Error> {
        let n = labels.len();
        let ids = ids(labels, poll)?;
        let k = ids.size.len();
        if k < 2 || k >= n {
            return Err(Error::Clusters { clusters: k, points: n });
        }
        let mut start = alloc(0usize, k + 1)?;
        for (i, &s) in ids.size.iter().enumerate() {
            start[i + 1] = start[i] + s as usize;
        }
        let mut next = alloc(0usize, k + 1)?;
        next.copy_from_slice(&start);
        let mut order = alloc(0u32, n)?;
        for (i, &c) in ids.id.iter().enumerate() {
            order[next[c as usize]] = i as u32;
            next[c as usize] += 1;
        }
        poll.now()?;
        Ok(Clusters { order, start })
    }
    fn len(&self) -> usize {
        self.start.len() - 1
    }
    fn of(&self, k: usize) -> &[u32] {
        &self.order[self.start[k]..self.start[k + 1]]
    }
}

fn shape(x: &[f64], d: usize, n: usize) -> Result<(), Error> {
    if d == 0 || n.checked_mul(d) != Some(x.len()) {
        return Err(Error::Length);
    }
    if n as u64 > MAX_POINTS {
        return Err(Error::TooMany);
    }
    Ok(())
}

/// Data below 2^-400 in size, multiplied by 2^600: exact, and no result changes.
fn lifted(x: &[f64], poll: &mut Poll) -> Result<Option<Vec<f64>>, Error> {
    let small = x.chunks(1 << 16).try_fold(true, |ok, part| {
        poll.now()?;
        Ok(ok && part.iter().all(|v| v.abs() < 2f64.powi(-400)))
    })?;
    if !small {
        return Ok(None);
    }
    let mut out = Vec::new();
    out.try_reserve_exact(x.len()).map_err(|_| Error::Memory)?;
    for part in x.chunks(1 << 16) {
        out.extend(part.iter().map(|v| v * 2f64.powi(600)));
        poll.now()?;
    }
    Ok(Some(out))
}

/// All finite. Returns whether every nonzero entry has a size in [2^-400, 2^400], so that squares of differences are safe.
fn finite(x: &[f64], poll: &mut Poll) -> Result<bool, Error> {
    let (small, large) = (2f64.powi(-400), 2f64.powi(400));
    let mut tame = true;
    for (c, part) in x.chunks(1 << 16).enumerate() {
        let mut ok = true;
        for v in part {
            let a = v.abs();
            ok &= (a >= small && a <= large) || a == 0.0;
        }
        if !ok {
            tame = false;
            if let Some(i) = part.iter().position(|v| !v.is_finite()) {
                return Err(Error::NotFinite(c * (1 << 16) + i));
            }
        }
        poll.now()?;
    }
    Ok(tame)
}

const LANES: usize = 8;

/// Points in the order of the clusters, full blocks of 8 stored by column.
struct Blocks {
    d: usize,
    x: Vec<f64>,
    /// Per cluster: first block and number of full blocks; the rest is stored by rows after them.
    place: Vec<(usize, usize, usize)>,
}

impl Blocks {
    fn new(x: &[f64], d: usize, cl: &Clusters, poll: &mut Poll) -> Result<Self, Error> {
        let mut out = Vec::new();
        out.try_reserve_exact(x.len()).map_err(|_| Error::Memory)?;
        let mut place = Vec::new();
        place.try_reserve_exact(cl.len()).map_err(|_| Error::Memory)?;
        for k in 0..cl.len() {
            let pts = cl.of(k);
            let blocks = pts.chunks_exact(LANES);
            place.push((out.len(), pts.len() / LANES, pts.len() % LANES));
            let rest = blocks.remainder();
            for b in blocks {
                poll.each(d, |j| out.extend(b.iter().map(|&i| x[i as usize * d + j])))?;
                poll.tick(LANES * d)?;
            }
            for &i in rest {
                for part in x[i as usize * d..(i as usize + 1) * d].chunks(1 << 16) {
                    out.extend_from_slice(part);
                    poll.tick(part.len())?;
                }
            }
        }
        Ok(Blocks { d, x: out, place })
    }
    /// Sum of the distances from `q` to all points of cluster `k`, for tame numbers.
    fn sum(&self, q: &[f64], k: usize, part: impl Fn(f64) -> f64, end: impl Fn(f64) -> f64, poll: &mut Poll) -> Result<f64, Error> {
        let (at, blocks, rest) = self.place[k];
        let width = LANES * self.d;
        let (body, tail) = self.x[at..at + (blocks * LANES + rest) * self.d].split_at(blocks * width);
        let mut s = [0.0; LANES];
        let mut e = [0.0; LANES];
        let columns = |v: &mut [f64; LANES], b: &[f64], q: &[f64]| {
            for (col, &y) in b.chunks_exact(LANES).zip(q) {
                for l in 0..LANES {
                    v[l] += part(col[l] - y);
                }
            }
        };
        // Some blocks between two questions, or a part of one.
        const PIECE: usize = 1 << 13;
        for group in body.chunks(width * (PIECE / self.d).max(1)) {
            for b in group.chunks_exact(width) {
                let mut v = [0.0; LANES];
                if self.d <= PIECE {
                    columns(&mut v, b, q);
                } else {
                    for (b, q) in b.chunks(LANES * PIECE).zip(q.chunks(PIECE)) {
                        columns(&mut v, b, q);
                        poll.tick(b.len())?;
                    }
                }
                for l in 0..LANES {
                    let (t, r) = two_sum(s[l], end(v[l]));
                    s[l] = t;
                    e[l] += r;
                }
            }
            if self.d <= PIECE {
                poll.tick(group.len())?;
            }
        }
        let mut all = Sum::default();
        for p in tail.chunks_exact(self.d) {
            let mut s = 0.0;
            for (p, q) in p.chunks(1 << 16).zip(q.chunks(1 << 16)) {
                s = p.iter().zip(q).map(|(&a, &y)| part(a - y)).fold(s, |s, v| s + v);
                poll.tick(p.len())?;
            }
            all.add(end(s));
        }
        for l in 0..LANES {
            all.add(s[l]);
            all.add(e[l]);
        }
        Ok(all.get())
    }
}

/// A distance of any size.
fn wide(p: &[f64], q: &[f64], metric: Metric, poll: &mut Poll) -> Result<Big, Error> {
    let at = |j: usize| diff(p[j], q[j]);
    Ok(match metric {
        Metric::Euclidean => length(p.len(), at, poll)?.0,
        Metric::SquaredEuclidean => length(p.len(), at, poll)?.1,
        Metric::Manhattan => {
            let mut s = Big::ZERO;
            poll.each(p.len(), |j| {
                let (v, half) = at(j);
                let v = Big::new(v.abs());
                s = s.add(if half { v.twice() } else { v });
            })?;
            s
        }
    })
}

/// Silhouette coefficient of every point, and the mean.
pub fn silhouette(data: Data, labels: &[i64], cancel: &mut dyn FnMut() -> bool) -> Result<Silhouette, Error> {
    let n = labels.len();
    let poll = &mut Poll::new(cancel);
    let (x, d) = match data {
        Data::Points { x, d, .. } => (x, d),
        Data::Distances(m) => (m, n),
    };
    // An empty matrix for no points is no mismatch: there are too few clusters.
    if n > 0 || !x.is_empty() || matches!(data, Data::Points { .. }) {
        shape(x, d, n)?;
    }
    let cl = Clusters::new(labels, poll)?;
    let mut tame = finite(x, poll)?;
    if let Data::Distances(m) = data {
        for (i, row) in m.chunks_exact(n).enumerate() {
            if let Some(j) = row.iter().position(|&v| v < 0.0) {
                return Err(Error::Negative(i * n + j));
            }
            poll.tick(n)?;
        }
        if let Some(i) = (0..n).find(|&i| m[i * (n + 1)] != 0.0) {
            return Err(Error::Diagonal(i));
        }
    }
    let up = if tame { None } else { lifted(x, poll)? };
    let data = match (data, &up) {
        (Data::Points { d, metric, .. }, Some(x)) => {
            tame = finite(x, poll)?;
            Data::Points { x, d, metric }
        }
        (Data::Distances(_), Some(x)) => Data::Distances(x),
        _ => data,
    };
    let blocks = match data {
        Data::Points { x, d, .. } if tame => Some(Blocks::new(x, d, &cl, poll)?),
        _ => None,
    };
    let mut samples = alloc(0.0, n)?;
    for own in 0..cl.len() {
        if cl.of(own).len() == 1 {
            continue;
        }
        for &i in cl.of(own) {
            let i = i as usize;
            let mut a = Big::ZERO;
            let mut b: Option<Big> = None;
            for k in 0..cl.len() {
                let sum = match (data, &blocks) {
                    (Data::Points { x, d, metric }, Some(bl)) => {
                        let q = &x[i * d..(i + 1) * d];
                        Big::new(match metric {
                            Metric::Euclidean => bl.sum(q, k, |v| v * v, f64::sqrt, poll)?,
                            Metric::SquaredEuclidean => bl.sum(q, k, |v| v * v, |v| v, poll)?,
                            Metric::Manhattan => bl.sum(q, k, f64::abs, |v| v, poll)?,
                        })
                    }
                    (Data::Points { x, d, metric }, None) => {
                        let q = &x[i * d..(i + 1) * d];
                        let mut s = BigSum::new();
                        for &j in cl.of(k) {
                            s.add(wide(&x[j as usize * d..(j as usize + 1) * d], q, metric, poll)?);
                            poll.tick(d)?;
                        }
                        s.get()
                    }
                    (Data::Distances(m), _) => {
                        let row = &m[i * n..(i + 1) * n];
                        let mut s = BigSum::new();
                        for part in cl.of(k).chunks(1 << 12) {
                            for &j in part {
                                s.add(Big::new(row[j as usize]));
                            }
                            poll.tick(part.len())?;
                        }
                        s.get()
                    }
                };
                let size = cl.of(k).len();
                if k == own {
                    a = sum.div(Big::new((size - 1) as f64));
                } else {
                    let mean = sum.div(Big::new(size as f64));
                    if b.is_none_or(|b| mean.less(b)) {
                        b = Some(mean);
                    }
                }
            }
            samples[i] = Big::silhouette(a, b.unwrap_or(a));
        }
    }
    let mut sum = Sum::default();
    samples.iter().for_each(|&s| sum.add(s));
    Ok(Silhouette { score: sum.get() / n as f64, samples })
}

/// A coordinate of a mean: a sum of three doubles, each the nearest to what is left, and whether it is exact.
#[derive(Clone, Copy, Default)]
struct Mean {
    p: [f64; 3],
    exact: bool,
    /// The same for two means of a column exactly when they are equal.
    class: u32,
}

/// Columns whose sums are formed together.
const WIDTH: usize = 128;

/// Exact sums of the given points in the columns from `at`, at most `WIDTH` of them.
fn sums(x: &[f64], d: usize, at: usize, pts: &[u32], poll: &mut Poll) -> Result<Vec<Exact>, Error> {
    let w = WIDTH.min(d - at);
    let mut acc = alloc(Exact::new(), w)?;
    for &i in pts {
        let from = i as usize * d + at;
        for (s, &v) in acc.iter_mut().zip(&x[from..from + w]) {
            s.add(v);
        }
        poll.tick(4 * w)?;
    }
    poll.tick(64 * w)?;
    Ok(acc)
}

/// Append the mean of the given points.
fn mean(x: &[f64], d: usize, pts: &[u32], out: &mut Vec<Mean>, poll: &mut Poll) -> Result<(), Error> {
    for at in (0..d).step_by(WIDTH) {
        out.extend(sums(x, d, at, pts, poll)?.into_iter().map(|s| {
            let (p, exact) = s.over(pts.len() as u64);
            Mean { p, exact, class: 0 }
        }));
    }
    Ok(())
}

/// Length and squared length of `p - c`.
fn from_mean(p: &[f64], c: &[Mean], poll: &mut Poll) -> Result<(Big, Big), Error> {
    let at = |j: usize| {
        let (v, half) = diff(p[j], c[j].p[0]);
        // The low part is at most half of the difference, or the difference is 0.
        (v - if half { 0.5 * c[j].p[1] } else { c[j].p[1] }, half)
    };
    length(p.len(), at, poll)
}

/// Difference of two means as in `diff`; `None` when they differ and agree in some 90 bits or more.
#[inline]
fn gap(a: &Mean, b: &Mean) -> Option<(f64, bool)> {
    let (v, half) = diff(a.p[0], b.p[0]);
    let w = a.p[1] - b.p[1];
    let near = v + if half { 0.5 * w } else { w };
    if near.abs() > 2f64.powi(-45) * a.p[0].abs().max(b.p[0].abs()) {
        return Some((near, half));
    }
    if a.class == b.class {
        return Some((0.0, false));
    }
    // v is exact now, and the rounding errors of the second parts count.
    let (s, e) = two_sum(a.p[1], -b.p[1]);
    let (t, f) = two_sum(v, s);
    let r = t + (f + (e + (a.p[2] - b.p[2])));
    (r.abs() > 2f64.powi(-40) * (a.p[1].abs() + b.p[1].abs())).then_some((r, false))
}

/// Length and squared length of the difference of two means; `None` when some coordinate is lost to cancellation.
fn between(a: &[Mean], b: &[Mean], poll: &mut Poll) -> Result<Option<(Big, Big)>, Error> {
    for (a, b) in a.chunks(1 << 14).zip(b.chunks(1 << 14)) {
        if a.iter().zip(b).any(|(a, b)| gap(a, b).is_none()) {
            return Ok(None);
        }
        poll.tick(if a.len() == 1 << 14 { a.len() } else { 0 })?;
    }
    length(a.len(), |j| gap(&a[j], &b[j]).unwrap_or_default(), poll).map(Some)
}

/// The same for the means of two sets of points, from exact sums.
fn between_exact(x: &[f64], d: usize, p: &[u32], q: &[u32], poll: &mut Poll) -> Result<(Big, Big), Error> {
    let (n, m) = (p.len() as u64, q.len() as u64);
    // Halves, because a difference of two means can exceed the largest double.
    let mut v: Vec<f64> = Vec::new();
    v.try_reserve_exact(d).map_err(|_| Error::Memory)?;
    // Differences that are tiny as doubles, or 0 though the means differ, are formed again times 2^512.
    for up in [false, true] {
        v.clear();
        for at in (0..d).step_by(WIDTH) {
            let (a, b) = (sums(x, d, at, p, poll)?, sums(x, d, at, q, poll)?);
            v.extend(a.into_iter().zip(b).map(|(a, b)| {
                let c = a.cross(m, b, n);
                if up { c.raised() } else { c }.over(2 * n * m).0[0]
            }));
        }
        let mut top = 0.0f64;
        poll.each(d, |j| top = top.max(v[j].abs()))?;
        if up || top > 2f64.powi(-400) {
            let (l, s) = length(d, |j| (v[j], true), poll)?;
            return Ok(if up { (l.raised(-1), s.raised(-2)) } else { (l, s) });
        }
    }
    Ok((Big::ZERO, Big::ZERO))
}

/// Numbers the means of every column by value. Only means whose three parts agree and are not exact need their exact sums again, and
/// each of them once.
fn classes(x: &[f64], d: usize, cl: &Clusters, centre: &mut [Mean], poll: &mut Poll) -> Result<(), Error> {
    let sets = centre.len() / d;
    let points = |s: usize| if s < cl.len() { cl.of(s) } else { &cl.order[..] };
    let mut order = alloc(0u32, sets)?;
    let mut known: Vec<(Exact, u64, u32)> = Vec::new();
    // Positions in `known`, by value.
    let mut rank: Vec<usize> = Vec::new();
    for j in 0..d {
        order.iter_mut().enumerate().for_each(|(i, o)| *o = i as u32);
        order.sort_unstable_by(|&a, &b| {
            let at = |s: u32| centre[s as usize * d + j].p;
            at(a).partial_cmp(&at(b)).unwrap_or(std::cmp::Ordering::Equal)
        });
        poll.tick(sets)?;
        let (mut from, mut class) = (0, 0u32);
        while from < sets {
            let p = centre[order[from] as usize * d + j].p;
            let len = order[from..].iter().take_while(|&&s| centre[s as usize * d + j].p == p).count();
            // The exact ones among them are equal, and no other one equals them.
            let same = class;
            class += 1;
            known.clear();
            rank.clear();
            for &s in &order[from..from + len] {
                let here = s as usize * d + j;
                if len == 1 || centre[here].exact {
                    centre[here].class = same;
                    continue;
                }
                let pts = points(s as usize);
                let mut sum = Exact::new();
                for part in pts.chunks(1 << 14) {
                    part.iter().for_each(|&i| sum.add(x[i as usize * d + j]));
                    poll.tick(4 * part.len())?;
                }
                let size = pts.len() as u64;
                poll.tick(64 * (rank.len() + 1).ilog2() as usize)?;
                match rank.binary_search_by(|&k| known[k].0.compare(known[k].1, &sum, size)) {
                    Ok(at) => centre[here].class = known[rank[at]].2,
                    Err(at) => {
                        known.try_reserve(1).map_err(|_| Error::Memory)?;
                        rank.try_reserve(1).map_err(|_| Error::Memory)?;
                        rank.insert(at, known.len());
                        known.push((sum, size, class));
                        centre[here].class = class;
                        class += 1;
                    }
                }
            }
            from += len;
        }
    }
    Ok(())
}

struct Centred<'a> {
    x: std::borrow::Cow<'a, [f64]>,
    cl: Clusters,
    /// `d` numbers per cluster, then those of all points if asked for.
    centre: Vec<Mean>,
}

fn centred<'a>(x: &'a [f64], d: usize, labels: &[i64], whole: bool, poll: &mut Poll) -> Result<Centred<'a>, Error> {
    shape(x, d, labels.len())?;
    let cl = Clusters::new(labels, poll)?;
    let up = if finite(x, poll)? { None } else { lifted(x, poll)? };
    let x: std::borrow::Cow<[f64]> = up.map_or(x.into(), |v| v.into());
    let mut centre = Vec::new();
    let sets = cl.len() + usize::from(whole);
    centre.try_reserve_exact(sets.checked_mul(d).ok_or(Error::Memory)?).map_err(|_| Error::Memory)?;
    for k in 0..cl.len() {
        mean(&x, d, cl.of(k), &mut centre, poll)?;
    }
    if whole {
        mean(&x, d, &cl.order, &mut centre, poll)?;
    }
    classes(&x, d, &cl, &mut centre, poll)?;
    Ok(Centred { x, cl, centre })
}

/// Calinski-Harabasz index: `B (n - K) / (W (K - 1))`, 1 when W = 0.
pub fn calinski_harabasz(x: &[f64], d: usize, labels: &[i64], cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let poll = &mut Poll::new(cancel);
    let Centred { x, cl, centre } = centred(x, d, labels, true, poll)?;
    let x = &x[..];
    let (n, k) = (labels.len(), cl.len());
    let mut within = BigSum::new();
    for c in 0..k {
        for &i in cl.of(c) {
            within.add(from_mean(&x[i as usize * d..(i as usize + 1) * d], &centre[c * d..(c + 1) * d], poll)?.1);
            poll.tick(d)?;
        }
    }
    let within = within.get();
    if within.is_zero() {
        return Ok(1.0);
    }
    let middle = &centre[k * d..];
    let mut b = BigSum::new();
    for c in 0..k {
        let size = cl.of(c).len();
        let sq = match between(&centre[c * d..(c + 1) * d], middle, poll)? {
            Some(v) => v.1,
            None => between_exact(x, d, cl.of(c), &cl.order, poll)?.1,
        };
        b.add(sq.mul(Big::new(size as f64)));
        poll.tick(d)?;
    }
    Ok(b.get().div(within).mul(Big::new((n - k) as f64)).div(Big::new((k - 1) as f64)).get())
}

/// Davies-Bouldin index: smaller is better, 0 when all clusters are points or all centroids coincide.
pub fn davies_bouldin(x: &[f64], d: usize, labels: &[i64], cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let poll = &mut Poll::new(cancel);
    let Centred { x, cl, centre } = centred(x, d, labels, false, poll)?;
    let x = &x[..];
    let k = cl.len();
    let mut spread = alloc(Big::ZERO, k)?;
    for c in 0..k {
        let mut s = BigSum::new();
        for &i in cl.of(c) {
            s.add(from_mean(&x[i as usize * d..(i as usize + 1) * d], &centre[c * d..(c + 1) * d], poll)?.0);
            poll.tick(d)?;
        }
        spread[c] = s.get().div(Big::new(cl.of(c).len() as f64));
    }
    let mut worst = alloc(Big::ZERO, k)?;
    for a in 0..k {
        for b in 0..a {
            poll.tick(d)?;
            let up = spread[a].add(spread[b]);
            if up.is_zero() {
                continue;
            }
            let gap = match between(&centre[a * d..(a + 1) * d], &centre[b * d..(b + 1) * d], poll)? {
                Some(v) => v.0,
                None => between_exact(x, d, cl.of(a), cl.of(b), poll)?.0,
            };
            if gap.is_zero() {
                continue;
            }
            let r = up.div(gap);
            for c in [a, b] {
                if worst[c].less(r) {
                    worst[c] = r;
                }
            }
        }
    }
    let mut sum = BigSum::new();
    worst.iter().for_each(|&w| sum.add(w));
    Ok(sum.get().div(Big::new(k as f64)).get())
}
