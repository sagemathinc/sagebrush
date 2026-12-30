//! Incremental Delaunay triangulation in dimension 2 or 3, made unique by a symbolic perturbation (SPEC 4.1-4.4).
use crate::cloud::{Cloud, Scalar};
use crate::ring::{InCircle, InSphere, Orient2, Orient3};
use crate::{Error, Limits};
use std::cmp::Ordering;

/// The point at infinity, or "no simplex".
pub const NONE: u32 = u32::MAX;
const NEW: u32 = 1 << 31;

/// Polls the caller's cancel function once per 4096 steps, or per 64 where a step may work with big integers.
pub struct Ticker<'a> {
    f: &'a dyn Fn() -> bool,
    n: u32,
    mask: u32,
}
impl<'a> Ticker<'a> {
    pub fn new(f: &'a dyn Fn() -> bool) -> Self {
        Ticker { f, n: 0, mask: 4095 }
    }
    /// From now on for these points: slow ones have no f64 path.
    pub fn suit<S>(&mut self, c: &Cloud<S>) {
        self.mask = if c.safe { 4095 } else { 63 };
    }
    #[inline(always)]
    pub fn tick(&mut self) -> Result<(), Error> {
        self.n = self.n.wrapping_add(1);
        if self.n & self.mask == 1 && (self.f)() {
            return Err(Error::Cancelled);
        }
        Ok(())
    }
    /// A step with big fractions, whatever the points are.
    pub fn slow(&mut self) -> Result<(), Error> {
        self.n = self.n.wrapping_add(1);
        if self.n & 63 == 1 {
            return self.ask();
        }
        Ok(())
    }
    /// Asks now: after a long step.
    pub fn ask(&self) -> Result<(), Error> {
        if (self.f)() {
            return Err(Error::Cancelled);
        }
        Ok(())
    }
}

/// `sort_unstable` for many items, asking `cancel` between pieces of at most `piece` of them. It halves at the median, so the
/// recursion is at most 32 deep; it allocates nothing.
pub fn sort_asking<T>(v: &mut [T], piece: usize, tick: &Ticker, by: &impl Fn(&T, &T) -> Ordering) -> Result<(), Error> {
    if v.len() <= piece.max(1) {
        v.sort_unstable_by(by);
        return Ok(());
    }
    let (low, _, high) = v.select_nth_unstable_by(v.len() / 2, by);
    tick.ask()?;
    sort_asking(low, piece, tick, by)?;
    tick.ask()?;
    sort_asking(high, piece, tick, by)
}
/// The pieces: some milliseconds each.
pub const PIECE: usize = 1 << 16;

/// Every array whose length grows with the input gets its room here before it is filled (hash maps: `try_reserve`), because
/// `collect`, `vec![]` and a `push` without room abort the process when memory is refused.
pub fn reserve<T>(v: &mut Vec<T>, extra: usize) -> Result<(), Error> {
    v.try_reserve(extra).map_err(|_| Error::OutOfMemory)
}

/// Is there room for this many more bytes? Big integers cannot report a refusal (the process ends or the engine panics), so
/// whoever is about to store many of them asks first. Not a guarantee: the room is given back at once.
pub fn room(bytes: usize) -> Result<(), Error> {
    let mut v: Vec<u8> = Vec::new();
    reserve(&mut v, bytes)?;
    std::hint::black_box(&v); // else the compiler may leave the request out
    Ok(())
}

/// n copies of x.
pub fn filled<T: Clone>(x: T, n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    reserve(&mut v, n)?;
    v.resize(n, x);
    Ok(v)
}

/// det(v1-v0, .., vD-v0).
#[inline(always)]
pub fn orient<S: Scalar, const D: usize>(c: &Cloud<S>, v: &[u32; 4]) -> Ordering {
    if D == 2 {
        c.sign::<Orient2>(&v[..3])
    } else {
        c.sign::<Orient3>(&v[..])
    }
}

/// Is q in the open perturbed ball of the positively oriented simplex v?
#[inline(always)]
fn in_ball<S: Scalar, const D: usize>(c: &Cloud<S>, v: &[u32; 4], q: u32) -> bool {
    let s = if D == 2 {
        c.sign::<InCircle>(&[v[0], v[1], v[2], q])
    } else {
        c.sign::<InSphere>(&[v[0], v[1], v[2], v[3], q])
    };
    match s {
        Ordering::Greater => true,
        Ordering::Less => false,
        Ordering::Equal => tie::<S, D>(c, v, q),
    }
}
#[inline(never)]
fn tie<S: Scalar, const D: usize>(c: &Cloud<S>, v: &[u32; 4], q: u32) -> bool {
    // indices are in lexicographic order; at most D vertices come before q
    let mut below = 0u32;
    loop {
        let mut best = q;
        let mut at = usize::MAX;
        for (i, &x) in v[..=D].iter().enumerate() {
            if x < best && below >> i & 1 == 0 {
                best = x;
                at = i;
            }
        }
        if at == usize::MAX {
            return true;
        }
        below |= 1 << at;
        let mut w = *v;
        w[at] = q;
        match orient::<S, D>(c, &w) {
            Ordering::Less => return true,
            Ordering::Greater => return false,
            Ordering::Equal => {}
        }
    }
}

/// D+1 affinely independent points, or None.
fn first_simplex<S: Scalar, const D: usize>(c: &Cloud<S>, t: &mut Ticker) -> Result<Option<[u32; 4]>, Error> {
    let n = c.pts.len() as u32;
    if n < D as u32 + 1 {
        return Ok(None);
    }
    let mut v = [0, 1, NONE, NONE];
    if D == 2 {
        for k in 2..n {
            t.tick()?;
            v[2] = k;
            match orient::<S, D>(c, &v) {
                Ordering::Greater => return Ok(Some(v)),
                Ordering::Less => return Ok(Some([1, 0, k, NONE])),
                Ordering::Equal => {}
            }
        }
        return Ok(None);
    }
    let mut from = n;
    for k in 2..n {
        t.tick()?;
        if !c.collinear(0, 1, k) {
            from = k;
            break;
        }
    }
    if from == n {
        return Ok(None);
    }
    v[2] = from;
    for k in from + 1..n {
        t.tick()?;
        v[3] = k;
        match orient::<S, D>(c, &v) {
            Ordering::Greater => return Ok(Some(v)),
            Ordering::Less => return Ok(Some([1, 0, from, k])),
            Ordering::Equal => {}
        }
    }
    Ok(None)
}

/// Random rounds of doubling size, each along a z-order curve through the coordinate ranks.
pub fn insertion_order<S: Scalar, const D: usize>(pts: &[[S; 3]], t: &mut Ticker) -> Result<Vec<u32>, Error> {
    let n = pts.len();
    let mut key: Vec<u64> = Vec::new();
    reserve(&mut key, n)?;
    key.resize(n, 0);
    let mut by: Vec<u32> = Vec::new();
    reserve(&mut by, n)?;
    by.extend(0..n as u32);
    let step = if D == 2 { 32 } else { 21 };
    let shift = (64 - (n as u64).leading_zeros()).saturating_sub(step);
    for j in 0..D {
        // (a triangulation's own points come sorted by the first coordinate)
        if j > 0 || !pts.is_sorted_by(|a, b| a[0] <= b[0]) {
            t.tick()?;
            sort_asking(&mut by, PIECE, t, &|&a, &b| {
                let (x, y) = (pts[a as usize][j], pts[b as usize][j]);
                x.partial_cmp(&y).unwrap_or(Ordering::Equal)
            })?;
        }
        let mut rank = 0u64;
        for i in 0..n {
            t.tick()?;
            let p = by[i] as usize;
            if i > 0 && pts[by[i - 1] as usize][j] != pts[p][j] {
                rank = i as u64;
            }
            let r = rank >> shift;
            key[p] |= if D == 2 { spread2(r) << j } else { spread3(r) << j };
        }
    }
    // SplitMix64 (Steele, Lea, Flood 2014, figure 16: GOLDEN_GAMMA, mix64variant13)
    // round: number of heads, so that half of the points come last, a quarter before them, ...
    let mut state = 0x9e37_79b9_7f4a_7c15u64;
    let mut order: Vec<(u32, u64, u32)> = Vec::new();
    reserve(&mut order, n)?;
    for (i, &k) in key.iter().enumerate() {
        t.tick()?;
        state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^= z >> 31;
        let round = z.trailing_ones().min(40);
        // neighbouring rounds run in opposite directions
        order.push((40 - round, if round & 1 == 1 { !k } else { k }, i as u32));
    }
    t.tick()?;
    sort_asking(&mut order, PIECE, t, &Ord::cmp)?;
    by.clear();
    by.extend(order.iter().map(|o| o.2));
    Ok(by)
}
fn spread2(mut x: u64) -> u64 {
    x &= 0xffff_ffff;
    x = (x | x << 16) & 0x0000_ffff_0000_ffff;
    x = (x | x << 8) & 0x00ff_00ff_00ff_00ff;
    x = (x | x << 4) & 0x0f0f_0f0f_0f0f_0f0f;
    x = (x | x << 2) & 0x3333_3333_3333_3333;
    (x | x << 1) & 0x5555_5555_5555_5555
}
fn spread3(mut x: u64) -> u64 {
    x &= 0x1f_ffff;
    x = (x | x << 32) & 0x001f_0000_0000_ffff;
    x = (x | x << 16) & 0x001f_0000_ff00_00ff;
    x = (x | x << 8) & 0x100f_00f0_0f00_f00f;
    x = (x | x << 4) & 0x10c3_0c30_c30c_30c3;
    (x | x << 2) & 0x1249_2492_4924_9249
}

struct Builder<'a, S, const D: usize> {
    c: &'a Cloud<S>,
    v: Vec<[u32; 4]>,
    nb: Vec<[u32; 4]>,
    /// 2 * step + 1: in conflict with the point of this step; 2 * step: not in conflict
    mark: Vec<u32>,
    free: Vec<u32>,
    conflict: Vec<u32>,
    /// new simplex, removed simplex, facet of the removed one
    fresh: Vec<(u32, u32, u8)>,
    last: u32,
    limit: usize,
}

impl<S: Scalar, const D: usize> Builder<'_, S, D> {
    fn alloc(&mut self, v: [u32; 4]) -> Result<u32, Error> {
        if let Some(t) = self.free.pop() {
            self.v[t as usize] = v;
            self.mark[t as usize] = 0;
            return Ok(t);
        }
        if self.v.len() >= self.limit {
            return Err(Error::TooManySimplices);
        }
        if self.v.len() == self.v.capacity() {
            self.grow(2 * self.v.len())?;
        }
        self.v.push(v);
        self.nb.push([NONE; 4]);
        self.mark.push(0);
        Ok(self.v.len() as u32 - 1)
    }

    /// Room for `n` simplices, at most the limit: no more than that is ever taken.
    fn grow(&mut self, n: usize) -> Result<(), Error> {
        let more = n.clamp(1, self.limit.max(1)).saturating_sub(self.v.len());
        let none = |_| Error::OutOfMemory;
        self.v.try_reserve_exact(more).map_err(none)?;
        self.nb.try_reserve_exact(more).map_err(none)?;
        self.mark.try_reserve_exact(more).map_err(none)
    }

    fn start(&mut self, s: [u32; 4]) -> Result<(), Error> {
        let t = self.alloc(s)?;
        let mut ghost = [NONE; 4];
        for i in 0..=D {
            // replace vertex i by infinity and swap two others: positive when infinity
            // is replaced by a point beyond facet i
            let mut g = s;
            g[i] = NONE;
            let (a, b) = ((i + 1) % (D + 1), (i + 2) % (D + 1));
            g.swap(a, b);
            ghost[i] = self.alloc(g)?;
        }
        self.nb[t as usize] = ghost;
        for i in 0..=D {
            let g = ghost[i] as usize;
            for j in 0..=D {
                // opposite infinity: t; opposite s[k]: the ghost of facet k
                let x = self.v[g][j];
                self.nb[g][j] = match s[..=D].iter().position(|&y| y == x) {
                    Some(k) if x != NONE => ghost[k],
                    _ => t,
                };
            }
        }
        self.last = t;
        Ok(())
    }

    #[inline(always)]
    fn infinite(v: &[u32; 4]) -> Option<usize> {
        v[..=D].iter().position(|&x| x == NONE)
    }

    #[inline(always)]
    fn in_conflict(&self, t: u32, q: u32) -> bool {
        let v = &self.v[t as usize];
        let Some(j) = Self::infinite(v) else {
            return in_ball::<S, D>(self.c, v, q);
        };
        let mut w = *v;
        w[j] = q;
        match orient::<S, D>(self.c, &w) {
            Ordering::Greater => true,
            Ordering::Less => false,
            Ordering::Equal => in_ball::<S, D>(self.c, &self.v[self.nb[t as usize][j] as usize], q),
        }
    }

    /// A simplex in conflict with q.
    fn locate(&self, q: u32, tick: &mut Ticker) -> Result<u32, Error> {
        let mut t = self.last;
        let mut from = NONE;
        'walk: loop {
            tick.tick()?;
            let v = &self.v[t as usize];
            for i in 0..=D {
                let n = self.nb[t as usize][i];
                if n == from {
                    continue;
                }
                let mut w = *v;
                w[i] = q;
                if orient::<S, D>(self.c, &w) == Ordering::Less {
                    if Self::infinite(&self.v[n as usize]).is_some() {
                        return Ok(n);
                    }
                    from = t;
                    t = n;
                    continue 'walk;
                }
            }
            return Ok(t);
        }
    }

    fn insert(&mut self, q: u32, step: u32, tick: &mut Ticker) -> Result<(), Error> {
        let first = self.locate(q, tick)?;
        let (yes, no) = (2 * step + 1, 2 * step);
        self.conflict.clear();
        self.fresh.clear();
        reserve(&mut self.conflict, 1)?;
        self.conflict.push(first);
        self.mark[first as usize] = yes;
        let mut at = 0;
        while at < self.conflict.len() {
            tick.tick()?;
            let t = self.conflict[at];
            at += 1;
            for i in 0..=D {
                let n = self.nb[t as usize][i];
                let m = self.mark[n as usize];
                if m == yes {
                    continue;
                }
                if m != no {
                    if self.in_conflict(n, q) {
                        self.mark[n as usize] = yes;
                        reserve(&mut self.conflict, 1)?;
                        self.conflict.push(n);
                        continue;
                    }
                    self.mark[n as usize] = no;
                }
                let mut w = self.v[t as usize];
                w[i] = q;
                let s = self.alloc(w)?;
                self.nb[s as usize][i] = n;
                // two simplices share at most one facet, so exactly one entry of n is t
                if let Some(x) = self.nb[n as usize][..=D].iter().position(|&x| x == t) {
                    self.nb[n as usize][x] = s;
                }
                self.nb[t as usize][i] = NEW | s;
                reserve(&mut self.fresh, 1)?;
                self.fresh.push((s, t, i as u8));
            }
        }
        // glue the new simplices to each other by turning around the ridges inside the cavity
        for f in 0..self.fresh.len() {
            tick.tick()?;
            let (s, t, i) = self.fresh[f];
            let i = i as usize;
            for j in 0..=D {
                if j == i {
                    continue;
                }
                let mut cur = t;
                let mut leave = j; // cross the facet opposite this position
                let mut keep = i; // the vertex to be left behind at the next crossing
                loop {
                    let n = self.nb[cur as usize][leave];
                    if n & NEW != 0 {
                        self.nb[s as usize][j] = n & !NEW;
                        break;
                    }
                    tick.tick()?;
                    let x = self.v[cur as usize][keep];
                    let nn = &self.nb[n as usize];
                    let entry = (0..=D).find(|&k| nn[k] == cur).ok_or(Error::Internal)?;
                    leave = (0..=D).find(|&k| self.v[n as usize][k] == x).ok_or(Error::Internal)?;
                    keep = entry;
                    cur = n;
                }
            }
        }
        reserve(&mut self.free, self.conflict.len())?;
        self.free.append(&mut self.conflict);
        self.last = NONE;
        for &(s, _, _) in &self.fresh {
            if Self::infinite(&self.v[s as usize]).is_none() {
                self.last = s;
                break;
            }
        }
        if self.last == NONE {
            return Err(Error::Internal);
        }
        Ok(())
    }
}

/// Positively oriented simplices and, for each vertex, the neighbour opposite to it (NONE on the hull).
pub struct Mesh {
    pub v: Vec<[u32; 4]>,
    pub nb: Vec<[u32; 4]>,
}

/// Room that is enough for most sets of n points: in the plane 2n - 2 with the unbounded ones, and the few that are replaced
/// in one step; in space random points have fewer than 8n.
pub fn usual_simplices(n: usize, d: usize) -> usize {
    (if d == 2 { 5 * n / 2 } else { 9 * n }) + 1000
}

/// None if the points do not span the space.
pub fn delaunay<S: Scalar, const D: usize>(c: &Cloud<S>, limits: &Limits, tick: &mut Ticker) -> Result<Option<Mesh>, Error> {
    let Some(s) = first_simplex::<S, D>(c, tick)? else {
        return Ok(None);
    };
    let order = insertion_order::<S, D>(&c.pts, tick)?;
    let mut b = Builder::<S, D> {
        c,
        v: Vec::new(),
        nb: Vec::new(),
        mark: Vec::new(),
        free: Vec::new(),
        conflict: Vec::new(),
        fresh: Vec::new(),
        last: 0,
        limit: limits.max_simplices.min(NEW as usize - 1),
    };
    b.grow(usual_simplices(c.pts.len(), D))?;
    b.start(s)?;
    let mut step = 0;
    for q in order {
        if s[..=D].contains(&q) {
            continue;
        }
        step += 1; // below 2^31 (MAX_POINTS), so the marks fit
        b.insert(q, step, tick)?;
    }
    // keep the finite simplices, in place
    let Builder { mut v, mut nb, mark: mut name, free, conflict, fresh, .. } = b;
    drop((conflict, fresh));
    for &t in &free {
        v[t as usize][0] = NONE;
    }
    drop(free);
    let mut m = 0;
    for (t, name) in name.iter_mut().enumerate() {
        tick.tick()?;
        *name = if v[t][..=D].contains(&NONE) {
            NONE
        } else {
            m += 1;
            m - 1
        };
    }
    for t in 0..v.len() {
        tick.tick()?;
        let to = name[t];
        if to != NONE {
            let mut a = nb[t];
            for x in &mut a[..=D] {
                *x = name[*x as usize];
            }
            v[to as usize] = v[t];
            nb[to as usize] = a;
        }
    }
    v.truncate(m as usize);
    // no shrink_to_fit: it aborts the process if the allocator refuses
    nb.truncate(m as usize);
    Ok(Some(Mesh { v, nb }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn sort_asking_sorts_and_asks() {
        for n in (0..70u32).chain([5000]) {
            let mut v: Vec<u32> = (0..n).map(|i| i.wrapping_mul(7919) % 1000).collect(); // many ties
            let mut w = v.clone();
            w.sort_unstable();
            sort_asking(&mut v, 16, &Ticker::new(&|| false), &Ord::cmp).unwrap();
            assert_eq!(v, w);
        }
        let calls = Cell::new(0);
        let fifth = || {
            calls.set(calls.get() + 1);
            calls.get() == 5
        };
        let mut v: Vec<u32> = (0..1000).rev().collect();
        assert_eq!((sort_asking(&mut v, 16, &Ticker::new(&fifth), &Ord::cmp), calls.get()), (Err(Error::Cancelled), 5));
    }
}
