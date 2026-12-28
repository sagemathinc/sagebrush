//! The Delaunay triangulation of a set of points of the plane or of space: randomized incremental insertion (Bowyer and Watson's cavity),
//! in biased randomized order (Amenta, Choi, Rote 2003), with exact signs and an infinitesimal lift for cospherical points.

use crate::space::{Geo, Geometry, Pt, Space};
use crate::{sort, Error, Meter, WIDE};

/// The vertex at infinity.
pub const INF: u32 = u32::MAX;
const NONE: u32 = u32::MAX;

/// Cells of K = D + 1 vertices. `nbr[c][i]` = 4 (the cell opposite vertex i) + (the index there of the vertex opposite c).
/// Finite cells come first and are positively oriented; the others contain INF, one for each facet of the hull, and would be
/// positive with INF replaced by a point beyond that facet.
#[derive(Clone, Debug)]
pub struct Mesh<const D: usize, const K: usize> {
    pub space: Space<D>,
    pub v: Vec<[u32; K]>,
    pub nbr: Vec<[u32; K]>,
    pub finite: usize,
}

fn index<const K: usize>(v: &[u32; K], x: u32) -> Result<usize, Error> {
    v.iter().position(|&y| y == x).ok_or(Error::Internal("adjacency"))
}

/// 2^64 divided by the golden ratio, rounded down (it is odd): its multiples are spread evenly.
const GOLDEN: u64 = 0x9e37_79b9_7f4a_7c15;

/// Scrambles a vertex number: a fixed permutation standing in for a random one, so that runs are repeatable.
fn hash(i: u32) -> u64 {
    let z = (i as u64 + 1).wrapping_mul(GOLDEN);
    let z = (z ^ (z >> 32)).wrapping_mul(GOLDEN);
    z ^ (z >> 29)
}

/// Rounds of doubling size at random; in each, along a space-filling (Morton) curve.
fn order<const D: usize>(s: &[[f64; D]], stop: &Meter) -> Result<Vec<u32>, Error> {
    let (mut lo, mut hi) = ([f64::INFINITY; D], [f64::NEG_INFINITY; D]);
    for p in s {
        for x in 0..D {
            lo[x] = lo[x].min(p[x]);
            hi[x] = hi[x].max(p[x]);
        }
    }
    // (one scale for all axes: near in the curve's order must mean near)
    let span = (0..D).map(|x| hi[x] / 2.0 - lo[x] / 2.0).fold(0.0, f64::max);
    let bits = 56 / D as u32;
    let top = (1u64 << bits) as f64;
    let rounds = 63 - (s.len() as u64 | 1).leading_zeros();
    let mut key: Vec<(u64, u32)> = Vec::with_capacity(s.len());
    for (i, p) in s.iter().enumerate() {
        stop.spend(4)?;
        let mut m = 0u64;
        for x in 0..D {
            let c = (((p[x] / 2.0 - lo[x] / 2.0) / span * top) as u64).min((1 << bits) - 1);
            for b in 0..bits {
                m |= ((c >> b) & 1) << (b * D as u32 + x as u32);
            }
        }
        let r = rounds - hash(i as u32).trailing_zeros().min(rounds);
        key.push((((r as u64) << 56) | m, i as u32));
    }
    sort(&mut key, |a, b| a.cmp(b), stop)?;
    Ok(key.into_iter().map(|k| k.1).collect())
}

struct Builder<const D: usize, const K: usize> {
    m: Mesh<D, K>,
    free: Vec<u32>,
    mark: Vec<u32>, // stamp: outside the cavity, stamp + 1: in it
    stamp: u32,
    max: usize,
    last: u32,
    cavity: Vec<u32>,
    border: Vec<(u32, u32)>,
    new: Vec<u32>,
}

impl<const D: usize, const K: usize> Mesh<D, K>
where
    Geo: Geometry<D, K>,
{
    /// The points must be distinct, finite and sorted lexicographically: the vertex numbers decide the ties.
    pub fn new(space: Space<D>, max: usize, at_once: bool, stop: &Meter) -> Result<Self, Error> {
        let n = space.s.len();
        let ord = order(&space.s, stop)?;
        let first = simplex::<D, K>(&space, &ord, stop)?;
        let mut b = Builder {
            m: Mesh { space, v: Vec::new(), nbr: Vec::new(), finite: 0 },
            free: Vec::new(),
            mark: Vec::new(),
            stamp: 0,
            max: max.min(1 << 29),
            last: 0,
            cavity: Vec::new(),
            border: Vec::new(),
            new: Vec::new(),
        };
        if at_once {
            b.m.v.try_reserve_exact(b.max).map_err(|_| Error::Memory)?;
            b.m.nbr.try_reserve_exact(b.max).map_err(|_| Error::Memory)?;
            b.mark.try_reserve_exact(b.max).map_err(|_| Error::Memory)?;
        }
        b.start(first)?;
        for &i in &ord {
            if !first.contains(&i) {
                b.insert(i, stop)?;
            }
        }
        debug_assert!(n >= K);
        stop.ask()?;
        b.finish(stop)
    }

    /// Is q (vertex number id) in the open ball of cell c, ties decided by the lift?
    fn conflict(&self, c: usize, q: &Pt<D>, id: u32) -> bool {
        let mut v = self.v[c];
        if let Some(i) = v.iter().position(|&x| x == INF) {
            match self.space.orient(&v, i, q) {
                1 => return true,
                -1 => return false,
                // in the hyperplane of a hull facet: inside its ball iff inside that of the cell behind it
                _ => v = self.v[(self.nbr[c][i] >> 2) as usize],
            }
        }
        let s = self.space.sphere(&v, q);
        if s != 0 {
            return s > 0;
        }
        // the lifts decide, from the largest down: raising q moves it out, raising p_i moves q in iff q is on p_i's side
        let mut o: [usize; K] = std::array::from_fn(|i| i);
        o.sort_unstable_by_key(|&i| std::cmp::Reverse(v[i]));
        for i in o {
            if v[i] < id {
                return false;
            }
            let s = self.space.orient(&v, i, q);
            if s != 0 {
                return s > 0;
            }
        }
        false
    }

    /// Visibility walk from the finite cell c: the closed finite cell with q in it, or an infinite cell whose facet strictly
    /// separates q from the hull. In both cases q is in conflict with it unless it is one of its vertices.
    pub fn walk(&self, mut c: usize, q: &Pt<D>, stop: &Meter) -> Result<usize, Error> {
        let work = if q.wide { WIDE } else { 1 };
        let mut from = usize::MAX;
        // no cell is met twice (SPEC.md, "Termination"), so this many steps are enough
        'cell: for step in 0..=self.v.len() {
            stop.spend(work)?;
            let v = &self.v[c];
            for k in 0..K {
                let i = (k + step) % K;
                let n = (self.nbr[c][i] >> 2) as usize;
                if n != from && self.space.orient(v, i, q) < 0 {
                    if self.v[n].contains(&INF) {
                        return Ok(n);
                    }
                    from = c;
                    c = n;
                    continue 'cell;
                }
            }
            return Ok(c);
        }
        Err(Error::Internal("the walk didn't end"))
    }
}

/// K affinely independent points, positively oriented.
fn simplex<const D: usize, const K: usize>(sp: &Space<D>, ord: &[u32], stop: &Meter) -> Result<[u32; K], Error>
where
    Geo: Geometry<D, K>,
{
    let mut v = [0u32; K];
    if ord.len() < 2 {
        return Err(Error::Degenerate { rank: 0 });
    }
    v[0] = ord[0];
    v[1] = ord[1];
    if D == 2 {
        for &c in ord.iter().skip(2) {
            stop.spend(if sp.wide { WIDE } else { 4 })?;
            v[2] = c;
            if sp.orient(&v, K, &sp.point(c)) != 0 {
                return Ok(positive(sp, v));
            }
        }
        return Err(Error::Degenerate { rank: 1 });
    }
    // three points are collinear iff they are coplanar with every point off a fixed plane: test the coordinate projections instead
    let mut third = false;
    for &c in ord.iter().skip(2) {
        stop.spend(if sp.wide { WIDE } else { 4 })?;
        if !third {
            v[2] = c;
            third = !collinear(sp, v[0], v[1], c);
        } else {
            v[K - 1] = c;
            if sp.orient(&v, K, &sp.point(c)) != 0 {
                return Ok(positive(sp, v));
            }
        }
    }
    // (points before the third one are on the line of the first two, so in every plane through it)
    Err(Error::Degenerate { rank: if third { 2 } else { 1 } })
}

fn collinear<const D: usize>(sp: &Space<D>, a: u32, b: u32, c: u32) -> bool {
    let o = |i: u32, x: usize, y: usize| [sp.o[i as usize][x], sp.o[i as usize][y]];
    (0..D).all(|x| {
        let y = (x + 1) % D;
        let plane = Space::<2>::new::<3>(vec![o(a, x, y), o(b, x, y), o(c, x, y)]);
        plane.orient(&[0, 1, 2], 3, &plane.point(2)) == 0
    })
}

fn positive<const D: usize, const K: usize>(sp: &Space<D>, mut v: [u32; K]) -> [u32; K]
where
    Geo: Geometry<D, K>,
{
    if sp.orient(&v, K, &sp.point(v[0])) < 0 {
        v.swap(0, 1);
    }
    v
}

impl<const D: usize, const K: usize> Builder<D, K>
where
    Geo: Geometry<D, K>,
{
    fn start(&mut self, v: [u32; K]) -> Result<(), Error> {
        let m = &mut self.m;
        m.v.push(v);
        for i in 0..K {
            let mut w = v;
            w[i] = INF;
            w.swap(0, 1);
            m.v.push(w);
        }
        m.nbr.resize(K + 1, [NONE; K]);
        for a in 0..=K {
            for i in 0..K {
                for b in 0..=K {
                    if a == b {
                        continue;
                    }
                    let miss: Vec<usize> = (0..K).filter(|&j| !m.v[a].contains(&m.v[b][j])).collect();
                    if m.v[b].contains(&m.v[a][i]) || miss.len() != 1 {
                        continue;
                    }
                    m.nbr[a][i] = ((b as u32) << 2) | miss[0] as u32;
                }
            }
        }
        self.mark.resize(K + 1, 0);
        Ok(())
    }

    fn insert(&mut self, id: u32, stop: &Meter) -> Result<(), Error> {
        let q = self.m.space.point(id);
        // locate
        let mut c = self.last as usize;
        if let Some(i) = self.m.v[c].iter().position(|&x| x == INF) {
            c = (self.m.nbr[c][i] >> 2) as usize;
        }
        let c = self.m.walk(c, &q, stop)?;
        if self.stamp > u32::MAX - 4 {
            self.mark.fill(0);
            self.stamp = 0;
        }
        self.stamp += 2;
        let (out, inn) = (self.stamp, self.stamp + 1);
        // the cavity
        self.cavity.clear();
        self.border.clear();
        self.new.clear();
        self.cavity.push(c as u32);
        self.mark[c] = inn;
        let mut k = 0;
        let work = if q.wide { 16 * WIDE } else { 16 };
        while k < self.cavity.len() {
            stop.spend(work)?;
            let c = self.cavity[k] as usize;
            k += 1;
            for i in 0..K {
                let n = (self.m.nbr[c][i] >> 2) as usize;
                if self.mark[n] < out {
                    if self.m.conflict(n, &q, id) {
                        self.mark[n] = inn;
                        self.cavity.push(n as u32);
                    } else {
                        self.mark[n] = out;
                    }
                }
                if self.mark[n] == out {
                    self.border.push((c as u32, i as u32));
                }
            }
        }
        // a new cell on each facet of the border
        for &(c, i) in &self.border {
            let (c, i) = (c as usize, i as usize);
            let mut v = self.m.v[c];
            v[i] = id;
            let mut nb = [NONE; K];
            let out = self.m.nbr[c][i];
            nb[i] = out;
            let t = match self.free.pop() {
                Some(t) => {
                    self.m.v[t as usize] = v;
                    self.m.nbr[t as usize] = nb;
                    self.mark[t as usize] = 0;
                    t
                }
                None => {
                    if self.m.v.len() >= self.max {
                        return Err(Error::TooLarge);
                    }
                    if self.m.v.len() == self.m.v.capacity() {
                        let more = (self.m.v.len() / 2 + 16).min(self.max - self.m.v.len());
                        // (each may copy the array)
                        self.m.v.try_reserve_exact(more).map_err(|_| Error::Memory)?;
                        stop.ask()?;
                        self.m.nbr.try_reserve_exact(more).map_err(|_| Error::Memory)?;
                        stop.ask()?;
                        self.mark.try_reserve_exact(more).map_err(|_| Error::Memory)?;
                        stop.ask()?;
                    }
                    self.m.v.push(v);
                    self.m.nbr.push(nb);
                    self.mark.push(0);
                    self.m.v.len() as u32 - 1
                }
            };
            self.m.nbr[(out >> 2) as usize][(out & 3) as usize] = (t << 2) | i as u32;
            self.new.push(t);
        }
        // glue the new cells along the facets through q: turn around each ridge of the border, inside the cavity
        for k in 0..self.border.len() {
            let ((c0, i), t) = (self.border[k], self.new[k] as usize);
            for j in 0..K {
                if j == i as usize || self.m.nbr[t][j] != NONE {
                    continue;
                }
                let (mut c, mut cross) = (c0 as usize, j);
                let mut other = self.m.v[c][i as usize];
                loop {
                    let p = self.m.nbr[c][cross];
                    let (n, back) = ((p >> 2) as usize, (p & 3) as usize);
                    if self.mark[n] != inn {
                        let w = index(&self.m.v[c], other)?;
                        let u = self.m.nbr[n][back] >> 2;
                        self.m.nbr[t][j] = (u << 2) | w as u32;
                        self.m.nbr[u as usize][w] = ((t as u32) << 2) | j as u32;
                        break;
                    }
                    cross = index(&self.m.v[n], other)?;
                    other = self.m.v[n][back];
                    c = n;
                }
            }
        }
        self.last = *self.new.last().ok_or(Error::Internal("empty cavity"))?;
        self.free.append(&mut self.cavity);
        Ok(())
    }

    /// Drop the free cells, finite cells first: in place, the holes in front filled from the back.
    fn finish(self, stop: &Meter) -> Result<Mesh<D, K>, Error> {
        let Builder { m: Mesh { space, mut v, mut nbr, .. }, free, mark, .. } = self;
        drop(mark);
        for &c in &free {
            stop.spend(1)?;
            nbr[c as usize][0] = NONE;
        }
        let total = v.len() - free.len();
        drop(free);
        let mut to: Vec<u32> = (0..v.len() as u32).collect();
        let mut finite = 0;
        for inf in [false, true] {
            // [start, end): not yet decided; cells that belong to this part go to the front
            let (mut a, mut b) = (finite, v.len());
            let part = |v: &[u32; K], n: &[u32; K]| n[0] != NONE && v.contains(&INF) == inf;
            while a < b {
                stop.spend(1)?;
                if part(&v[a], &nbr[a]) {
                    a += 1;
                } else if part(&v[b - 1], &nbr[b - 1]) {
                    b -= 1;
                    v.swap(a, b);
                    nbr.swap(a, b);
                    to.swap(a, b);
                } else {
                    b -= 1;
                }
            }
            if !inf {
                finite = a;
            }
        }
        // `to` holds the old number of each cell
        let mut now = vec![NONE; to.len()];
        for (k, &c) in to[..total].iter().enumerate() {
            stop.spend(1)?;
            now[c as usize] = k as u32;
        }
        drop(to);
        v.truncate(total);
        nbr.truncate(total);
        for n in &mut nbr {
            stop.spend(1)?;
            *n = n.map(|p| (now[(p >> 2) as usize] << 2) | (p & 3));
        }
        v.shrink_to_fit();
        stop.ask()?;
        nbr.shrink_to_fit();
        stop.ask()?;
        Ok(Mesh { space, v, nbr, finite })
    }
}
