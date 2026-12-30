//! The points: distinct ones in lexicographic order, and the exact answers to questions about them.

use crate::exact::{power, scale, Exact};
use crate::filter::{self, Inverse};
use crate::round::exponent;
use crate::sphere::{Sphere, NONE};
use crate::{filled, room, Error, Poll};
use predicates::{incircle, insphere, orient2d, orient3d};

pub(crate) struct Geo {
    pub d: usize,
    /// distinct points
    pub n: usize,
    /// their coordinates, sorted lexicographically: the order of the numbers is that of the points
    pub x: Vec<f64>,
    /// the same times a power of two, all below 1; exact, if `filter`
    pub s: Vec<f64>,
    /// that power's exponent: x = s 2^shift
    pub shift: i64,
    /// may floating point decide?
    filter: bool,
    /// the input number of each (the first of equal ones)
    pub name: Vec<u32>,
    /// input points that are there before, with the number of the first of them
    pub again: Vec<[u32; 2]>,
    /// is `s` without the smallest coordinates (`rounded`)?
    pub flushed: bool,
    pub exact: Exact,
    pub inverse: Inverse,
    /// d numbers and a bound for each cell: the centre of its sphere minus its first corner; for a cell at infinity, or a hull's
    /// facet, the outer normal
    planes: Vec<f64>,
    b: Vec<f64>,
    pub free: usize,
}

fn pair(p: &[f64]) -> [f64; 2] {
    [p[0], p[1]]
}
fn triple(p: &[f64]) -> [f64; 3] {
    [p[0], p[1], p[2]]
}

impl Geo {
    pub fn new(points: &[f64], d: usize, poll: &mut Poll) -> Result<Geo, Error> {
        if !(2..=1 << 16).contains(&d) || points.len() % d != 0 {
            return Err(Error::Dimension);
        }
        let all = points.len() / d;
        if let Some(i) = points.iter().position(|v| !v.is_finite()) {
            return Err(Error::NonFinite(i / d));
        }
        if all > 1 << 30 {
            return Err(Error::TooMany);
        }
        if all == 0 {
            return Err(Error::Flat { rank: 0 });
        }
        poll.spend(all as u64 / 16)?;
        // (-0 is 0)
        let at = |i: u32| points[i as usize * d..][..d].iter().map(|v| v + 0.0);
        let mut order: Vec<u32> = room(all)?;
        order.extend(0..all as u32);
        order.sort_unstable_by(|&a, &b| {
            at(a).zip(at(b)).map(|(x, y)| x.total_cmp(&y)).find(|o| o.is_ne()).unwrap_or(std::cmp::Ordering::Equal).then(a.cmp(&b))
        });
        let (mut name, mut again): (Vec<u32>, Vec<[u32; 2]>) = (room(all)?, Vec::new());
        for i in order {
            match name.last() {
                Some(&l) if at(l).eq(at(i)) => crate::push(&mut again, [i, l])?,
                _ => name.push(i),
            }
        }
        again.sort_unstable();
        let mut x = room(name.len() * d)?;
        name.iter().for_each(|&i| x.extend(at(i)));
        let (mut most, mut least) = (0.0f64, f64::INFINITY);
        for v in x.iter().map(|v| v.abs()).filter(|&v| v != 0.0) {
            (most, least) = (most.max(v), least.min(v));
        }
        // (a subnormal's exponent isn't known here: then `least` is far too small, or everything is, and exact signs do it all)
        let shift = if most == 0.0 { 0 } else { exponent(most) };
        let filter = most == 0.0 || most.is_normal() && least.is_normal() && exponent(least) > shift - 900;
        let mut s = room(x.len())?;
        s.extend(x.iter().map(|&v| if filter { scale(v, -shift) } else { v }));
        Ok(Geo {
            d,
            n: name.len(),
            x,
            s,
            shift,
            filter,
            flushed: false,
            name,
            again,
            exact: Exact::new(),
            inverse: Inverse::default(),
            planes: Vec::new(),
            b: filled(d, 0.0)?,
            free: 0,
        })
    }
    pub fn point(&self, i: u32) -> &[f64] {
        &self.x[i as usize * self.d..][..self.d]
    }
    /// The point at the place q.
    pub fn find(&self, q: &[f64]) -> Option<u32> {
        let (mut a, mut b) = (0, self.n as u32);
        while a < b {
            let m = a + (b - a) / 2;
            match self.point(m).iter().zip(q).map(|(x, y)| x.total_cmp(&(y + 0.0))).find(|o| o.is_ne()) {
                None => return Some(m),
                Some(std::cmp::Ordering::Less) => a = m + 1,
                Some(_) => b = m,
            }
        }
        None
    }
    fn scaled(&self, i: u32) -> &[f64] {
        &self.s[i as usize * self.d..][..self.d]
    }
    /// The filter's work and that of the exact signs since the last question.
    pub fn work(&mut self) -> u64 {
        std::mem::take(&mut self.exact.work)
    }

    /// d + 1 points (numbers in ascending order) that are affinely independent.
    pub fn simplex(&mut self, poll: &mut Poll) -> Result<Vec<u32>, Error> {
        let (d, n) = (self.d, self.n);
        if n > d && self.filter {
            // the farthest from the flat of those found, as computed
            let mut found = vec![0u32];
            let mut base: Vec<Vec<f64>> = Vec::new();
            let mut rest: Vec<f64> = room(self.s.len())?;
            rest.extend_from_slice(&self.s);
            let first: Vec<f64> = self.scaled(0).to_vec();
            rest.chunks_exact_mut(d).for_each(|p| p.iter_mut().zip(&first).for_each(|(a, b)| *a -= b));
            while found.len() <= d {
                poll.spend((n * d) as u64 / 64)?;
                let (mut far, mut at) = (0.0, 0);
                for (i, p) in rest.chunks_exact(d).enumerate() {
                    let v: f64 = p.iter().map(|v| v * v).sum();
                    if v > far {
                        (far, at) = (v, i);
                    }
                }
                if !(far > 0.0) {
                    break;
                }
                let u: Vec<f64> = rest[at * d..][..d].iter().map(|v| v / far.sqrt()).collect();
                for p in rest.chunks_exact_mut(d) {
                    let c: f64 = p.iter().zip(&u).map(|(a, b)| a * b).sum();
                    p.iter_mut().zip(&u).for_each(|(a, b)| *a -= c * b);
                }
                base.push(u);
                found.push(at as u32);
            }
            if found.len() == d + 1 && self.exact.orientation(d, found.iter().map(|&i| &self.x[i as usize * d..][..d]))? != 0 {
                found.sort_unstable();
                return Ok(found);
            }
        }
        let found = self.exact.basis(d, &self.x, &mut |u| poll.spend(u))?;
        if found.len() <= d {
            return Err(Error::Flat { rank: found.len() - 1 });
        }
        Ok(found)
    }

    /// The sign of det(p_1 - p_0, ..., p_d - p_0) for the corners given, corner `i` replaced by the point q.
    pub fn orientation(&mut self, corners: &[u32], i: usize, q: &[f64]) -> Result<i32, Error> {
        let (d, x) = (self.d, &self.x);
        let at = |j: usize| if j == i { q } else { &x[corners[j] as usize * d..][..d] };
        let exact = |s: Result<i8, predicates::NonFinite>| s.map(i32::from).map_err(|_| Error::Internal);
        self.exact.work += 1;
        match d {
            2 => exact(orient2d(&pair(at(0)), &pair(at(1)), &pair(at(2)))),
            // (their sign is that of the rows a - d, b - d, c - d: minus ours)
            3 => exact(orient3d(&triple(at(0)), &triple(at(1)), &triple(at(2)), &triple(at(3)))).map(|s| -s),
            _ => self.exact.orientation(d, (0..=d).map(at)),
        }
    }

    /// Is the point q in the sphere of a finite cell with positive orientation, exactly?  Ties: SPEC.md, section 2.
    fn inside(&mut self, corners: &[u32], q: u32) -> Result<bool, Error> {
        let (d, x) = (self.d, &self.x);
        let at = |j: usize| &x[if j > d { q } else { corners[j] } as usize * d..][..d];
        let exact = |s: Result<i8, predicates::NonFinite>| s.map(i32::from).map_err(|_| Error::Internal);
        self.exact.work += 1;
        let s = match d {
            2 => exact(incircle(&pair(at(0)), &pair(at(1)), &pair(at(2)), &pair(at(3))))?,
            3 => -exact(insphere(&triple(at(0)), &triple(at(1)), &triple(at(2)), &triple(at(3)), &triple(at(4))))?,
            _ => -self.exact.lifted(d, (0..d + 2).map(at))?,
        };
        if s != 0 {
            return Ok(s > 0);
        }
        // the corners and q, the lexicographically largest first
        let mut order: Vec<usize> = (0..=d).collect();
        crate::sort_few(&mut order, |j| std::cmp::Reverse(corners[j]));
        let q_at = self.x[q as usize * d..][..d].to_vec();
        for j in order {
            if corners[j] < q {
                return Ok(false);
            }
            let s = self.orientation(corners, j, &q_at)?;
            if s != 0 {
                return Ok(s > 0);
            }
        }
        Ok(false)
    }

    /// Does the point q (none of the cell's corners) make this cell of a Delaunay triangulation go?
    pub fn conflict(&mut self, t: &Sphere, c: u32, q: u32) -> Result<bool, Error> {
        let (d, corners) = (self.d, t.cell(c));
        let plane = &self.planes[c as usize * (d + 1)..][..d + 1];
        match corners.iter().position(|&v| v == NONE) {
            None => {
                if let Some(hit) = filter::sphere(self.scaled(corners[0]), self.scaled(q), &plane[..d], plane[d]) {
                    return Ok(hit);
                }
                self.inside(corners, q)
            }
            Some(i) => {
                let first = corners[(i == 0) as usize];
                if let (Some(hit), _) = filter::side(self.scaled(first), self.scaled(q), &plane[..d], plane[d]) {
                    return Ok(hit);
                }
                let q_at = self.point(q).to_vec();
                match self.orientation(corners, i, &q_at)? {
                    // in the plane of the facet: what the cell behind it says
                    0 => self.conflict(t, t.around(c)[i], q),
                    s => Ok(s > 0),
                }
            }
        }
    }
    /// Is q strictly outside this facet of a hull?  And its computed distance, with a sign.
    pub fn above(&mut self, corners: &[u32], c: u32, q: u32) -> Result<(bool, f64), Error> {
        let d = self.d;
        let plane = &self.planes[c as usize * (d + 1)..][..d + 1];
        let (hit, far) = filter::side(self.scaled(corners[0]), self.scaled(q), &plane[..d], plane[d]);
        if let Some(hit) = hit {
            return Ok((hit, far));
        }
        let all = [corners, &[q]].concat();
        let q_at = self.point(q).to_vec();
        Ok((self.orientation(&all, d, &q_at)? > 0, 0.0))
    }

    /// Is q, which isn't outside, in the plane of this facet?
    pub fn on_plane(&mut self, corners: &[u32], c: u32, q: u32) -> Result<bool, Error> {
        let d = self.d;
        let plane = &self.planes[c as usize * (d + 1)..][..d + 1];
        if filter::side(self.scaled(corners[0]), self.scaled(q), &plane[..d], plane[d]).0.is_some() {
            return Ok(false);
        }
        let all = [corners, &[q]].concat();
        let q_at = self.point(q).to_vec();
        Ok(self.orientation(&all, d, &q_at)? == 0)
    }
    /// Are the scaled coordinates the coordinates themselves, as nothing is decided in floating point?
    pub fn exact_only(&self) -> bool {
        !self.filter
    }

    /// Let floating point compute, though not decide, where it otherwise may not: with coordinates below 2^-900 times the largest taken for 0.  Returns
    /// what `restore` needs.
    pub fn rounded(&mut self) -> Result<Option<(Vec<f64>, i64)>, Error> {
        if self.filter {
            return Ok(None);
        }
        // x = m 2^e, 1/2 <= |m| < 1, also for subnormal numbers
        let up = |v: f64| if v.is_normal() { (v, 0) } else { (v * power(200), -200) };
        let top = self.x.iter().filter(|v| **v != 0.0).map(|&v| up(v)).map(|(v, e)| exponent(v) + e).max().unwrap_or(0);
        let mut s = room(self.x.len())?;
        s.extend(self.x.iter().map(|&v| {
            let (m, e) = up(v);
            if v == 0.0 || exponent(m) + e < top - 900 { 0.0 } else { scale(m, e - top) }
        }));
        (self.filter, self.flushed) = (true, true);
        Ok(Some((std::mem::replace(&mut self.s, s), std::mem::replace(&mut self.shift, top))))
    }
    pub fn restore(&mut self, old: Option<(Vec<f64>, i64)>) {
        if let Some((s, shift)) = old {
            (self.s, self.shift, self.filter, self.flushed) = (s, shift, false, false);
        }
    }

    /// Room for the planes of cells up to this number.
    pub fn planes_for(&mut self, cells: usize) -> Result<(), Error> {
        let missing = (cells * (self.d + 1)).saturating_sub(self.planes.len());
        crate::grow(&mut self.planes, missing, f64::NAN)
    }
    pub fn forget_planes(&mut self) {
        self.planes = Vec::new();
    }
    /// The matrix of a finite cell and its inverse, verified; false if nothing is proved about it.
    pub fn invert(&mut self, corners: &[u32]) -> bool {
        let d = self.d;
        let m = self.inverse.matrix(d);
        let first = &self.s[corners[0] as usize * d..][..d];
        for (row, &v) in m.chunks_exact_mut(d).zip(&corners[1..]) {
            for ((a, b), c) in row.iter_mut().zip(&self.s[v as usize * d..][..d]).zip(first) {
                *a = b - c;
            }
        }
        self.filter && self.inverse.set()
    }
    /// A power of 2 for each coordinate, that times which its range is about 1.
    pub fn wide(&self) -> Vec<f64> {
        let range = |j: usize| {
            let (low, high) = self.s.chunks_exact(self.d).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), p| (l.min(p[j]), h.max(p[j])));
            high - low
        };
        (0..self.d).map(range).map(|v| if v > 0.0 { power(-exponent(v)) } else { 1.0 }).collect()
    }
    /// As `invert`, each column times the number given for it.
    pub fn invert_by(&mut self, corners: &[u32], by: &[f64]) -> bool {
        let _ = self.invert(corners);
        self.inverse.m.chunks_exact_mut(self.d).for_each(|row| row.iter_mut().zip(by).for_each(|(a, b)| *a *= b));
        self.filter && self.inverse.set()
    }
    /// The centre of a finite cell's sphere minus its first corner, in units of 2^shift, and a bound of its error (NaN: none is
    /// known), after `invert`.
    pub fn centre(&mut self, x: &mut [f64]) -> f64 {
        let d = self.d;
        for (b, row) in self.b.iter_mut().zip(self.inverse.m.chunks_exact(d)) {
            *b = 0.5 * row.iter().map(|v| v * v).sum::<f64>();
        }
        self.inverse.solve(&self.b, filter::unit(d), x)
    }
    pub fn sphere_plane(&mut self, t: &Sphere, c: u32) {
        let d = self.d;
        let mut plane = std::mem::take(&mut self.planes);
        let p = &mut plane[c as usize * (d + 1)..][..d + 1];
        p[d] = if self.invert(t.cell(c)) { self.centre(&mut p[..d]) } else { f64::NAN };
        self.planes = plane;
    }
    /// The outer normal of the hyperplane through d points; `inner` are points not outside it, one of them strictly inside.
    pub fn facet_plane(&mut self, c: u32, facet: &[u32], inner: &[u32]) {
        let d = self.d;
        let mut plane = std::mem::take(&mut self.planes);
        let p = &mut plane[c as usize * (d + 1)..][..d + 1];
        p[d] = self.normal(facet, &mut p[..d]);
        if p[d].is_finite() {
            let known = inner.iter().find_map(|&w| filter::side(self.scaled(facet[0]), self.scaled(w), &p[..d], p[d]).0);
            match known {
                Some(true) => p[..d].iter_mut().for_each(|v| *v = -*v),
                Some(false) => {}
                None => p[d] = f64::NAN,
            }
        }
        self.planes = plane;
    }
    /// A normal of the hyperplane through d points, of which one component is 1 (its number is in `free`); its bound.
    pub fn normal(&mut self, facet: &[u32], n: &mut [f64]) -> f64 {
        let d = self.d;
        if !self.filter {
            return f64::NAN;
        }
        let m = self.inverse.matrix(d);
        let first = &self.s[facet[0] as usize * d..][..d];
        for (row, &v) in m.chunks_exact_mut(d).zip(&facet[1..]) {
            for ((a, b), c) in row.iter_mut().zip(&self.s[v as usize * d..][..d]).zip(first) {
                *a = b - c;
            }
        }
        // the coordinate that elimination with exchanges of columns leaves over: the normal isn't small there
        let mut a = m[..(d - 1) * d].to_vec();
        let mut used = vec![false; d];
        for i in 0..d - 1 {
            let (mut c, mut best) = (NONE as usize, 0.0);
            for j in 0..d {
                if !used[j] && a[i * d + j].abs() > best {
                    (c, best) = (j, a[i * d + j].abs());
                }
            }
            if c == NONE as usize {
                return f64::NAN;
            }
            used[c] = true;
            for t in i + 1..d - 1 {
                let f = a[t * d + c] / a[i * d + c];
                for j in 0..d {
                    a[t * d + j] -= f * a[i * d + j];
                }
            }
        }
        let free = used.iter().position(|u| !u).unwrap_or(0);
        self.free = free;
        self.inverse.m[(d - 1) * d + free] = 1.0;
        if !self.inverse.set() {
            return f64::NAN;
        }
        self.b.iter_mut().for_each(|b| *b = 0.0);
        self.b[d - 1] = 1.0;
        self.inverse.solve(&self.b, 0.0, n)
    }

    /// An order in which to insert all points but those of `first` (ascending): a random half of them last, half of the rest before
    /// that, and so on; within each of these rounds along a z-order curve through the points' ranks on the axes, forwards and backwards
    /// in turn.
    pub fn order(&self, first: &[u32]) -> Result<Vec<u32>, Error> {
        let keys = curve(&self.s, self.d)?;
        let rounds = usize::BITS - self.n.leading_zeros();
        let mut state = 0u64;
        let mut all: Vec<(u32, u64, u32)> = room(self.n)?;
        for i in 0..self.n as u32 {
            // (splitmix64)
            state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = state;
            z = (z ^ z >> 30).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ z >> 27).wrapping_mul(0x94d0_49bb_1331_11eb);
            z ^= z >> 31;
            let round = rounds - z.trailing_zeros().min(rounds);
            if first.binary_search(&i).is_err() {
                let k = keys[i as usize];
                all.push((round, if round % 2 == 0 { k } else { !k }, i));
            }
        }
        all.sort_unstable();
        let mut order = room(all.len())?;
        order.extend(all.iter().map(|t| t.2));
        Ok(order)
    }
}

/// Places on a z-order curve through the ranks of the points on each axis.
pub(crate) fn curve(s: &[f64], d: usize) -> Result<Vec<u64>, Error> {
    let n = s.len() / d;
    let axes = d.min(64);
    let bits = (64 / axes).min(20) as u32;
    let mut keys = filled(n, 0u64)?;
    let mut by: Vec<u32> = room(n)?;
    by.extend(0..n as u32);
    for a in 0..axes {
        by.sort_unstable_by(|&i, &j| s[i as usize * d + a].total_cmp(&s[j as usize * d + a]));
        for (r, &i) in by.iter().enumerate() {
            let r = ((r as u64) << bits) / n as u64;
            for b in 0..bits {
                keys[i as usize] |= (r >> b & 1) << (b as usize * axes + a);
            }
        }
    }
    Ok(keys)
}

/// A point in units of 2^shift as it was given.
pub(crate) fn unscale(v: f64, shift: i64) -> f64 {
    if v == 0.0 || !v.is_normal() { v * power(shift.clamp(-1074, 1023)) } else { scale(v, shift) }
}
