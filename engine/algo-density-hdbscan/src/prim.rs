//! Core distances and Prim's algorithm over all pairs, in O(n) memory beside the input.
use crate::metric::Space;
use crate::util::{filled, with_room, Ticker, STEP};
use crate::{Edge, Error};

const BLOCK: usize = 512;

/// So many distances at a time that a cancel request comes at least once per 2^16 coordinates, if one distance has no more.
fn block(unit: usize) -> usize {
    (STEP / unit.max(1)).clamp(1, BLOCK)
}

/// Points in places 0, 1, ..., which Prim's algorithm rearranges.
pub trait Source {
    /// Work units per distance.
    fn unit(&self) -> usize;
    /// Chooses the point that the next `fill`s measure from; it is the one in this place.
    fn from(&mut self, place: usize);
    /// The distances to the places `start..start + out.len()`.
    fn fill(&self, start: usize, out: &mut [f64]);
    /// Overwrites a place with another one.
    fn copy(&mut self, from: usize, to: usize);
}

pub struct Columns {
    space: Space,
    n: usize,
    cols: Vec<f64>,
    x: Vec<f64>,
}
impl Columns {
    pub fn new(points: &[f64], space: Space, t: &mut Ticker) -> Result<Self, Error> {
        let d = space.d;
        let mut cols = with_room(points.len())?;
        for k in 0..d {
            t.tick(points.len() / d)?;
            cols.extend(points.iter().skip(k).step_by(d));
        }
        Ok(Columns { space, n: points.len() / d, cols, x: filled(d, 0.0)? })
    }
}
impl Source for Columns {
    fn unit(&self) -> usize {
        self.space.d
    }
    fn from(&mut self, place: usize) {
        for (k, v) in self.x.iter_mut().enumerate() {
            *v = self.cols[k * self.n + place];
        }
    }
    fn fill(&self, start: usize, out: &mut [f64]) {
        let len = out.len();
        self.space.batch(&self.x, |k| &self.cols[k * self.n + start..][..len], out);
    }
    fn copy(&mut self, from: usize, to: usize) {
        for k in 0..self.space.d {
            self.cols[k * self.n + to] = self.cols[k * self.n + from];
        }
    }
}

pub struct Matrix<'a> {
    dist: &'a [f64],
    n: usize,
    at: Vec<u32>,
    row: usize,
}
impl<'a> Matrix<'a> {
    pub fn new(dist: &'a [f64], n: usize) -> Result<Self, Error> {
        let mut at = with_room(n)?;
        at.extend(0..n as u32);
        Ok(Matrix { dist, n, at, row: 0 })
    }
}
impl Source for Matrix<'_> {
    fn unit(&self) -> usize {
        1
    }
    fn from(&mut self, place: usize) {
        self.row = self.at[place] as usize;
    }
    fn fill(&self, start: usize, out: &mut [f64]) {
        // Adding 0 turns -0 into 0, whose lambda is inf and not -inf.
        let row = &self.dist[self.row * self.n..(self.row + 1) * self.n];
        out.iter_mut().zip(&self.at[start..]).for_each(|(v, &j)| *v = row[j as usize] + 0.0);
    }
    fn copy(&mut self, from: usize, to: usize) {
        self.at[to] = self.at[from];
    }
}

/// Without NaN; simpler for the processor than f64::max.
#[inline(always)]
fn larger(a: f64, b: f64) -> f64 {
    if a > b {
        a
    } else {
        b
    }
}

/// Before any `copy`: place i holds point i.
pub fn core_distances<S: Source>(s: &mut S, n: usize, k: usize, t: &mut Ticker) -> Result<Vec<f64>, Error> {
    let mut heap: Vec<f64> = with_room(k)?;
    let mut core = with_room(n)?;
    let mut buf = [0.0; BLOCK];
    let block = block(s.unit());
    for i in 0..n {
        t.tick(s.unit())?;
        s.from(i);
        heap.clear();
        for a in (0..n).step_by(block) {
            let out = &mut buf[..block.min(n - a)];
            t.tick(out.len().saturating_mul(s.unit().saturating_add(1)))?;
            s.fill(a, out);
            for &v in out.iter() {
                if heap.len() < k || v < heap[0] {
                    keep_smallest(&mut heap, k, v);
                }
            }
        }
        core.push(heap[0]);
    }
    Ok(core)
}

/// `heap` is a max-heap of the k smallest values so far.
pub fn keep_smallest(heap: &mut Vec<f64>, k: usize, v: f64) {
    if heap.len() < k {
        heap.push(v);
        let mut i = heap.len() - 1;
        while i > 0 && heap[(i - 1) / 2] < heap[i] {
            heap.swap(i, (i - 1) / 2);
            i = (i - 1) / 2;
        }
    } else if v < heap[0] {
        heap[0] = v;
        let mut i = 0;
        loop {
            let mut j = 2 * i + 1;
            if j >= k {
                break;
            }
            if j + 1 < k && heap[j + 1] > heap[j] {
                j += 1;
            }
            if heap[j] <= heap[i] {
                break;
            }
            heap.swap(i, j);
            i = j;
        }
    }
}

/// Edges in the order of Prim's algorithm from point 0: `b` is the new point, the lowest-numbered of the nearest ones.
pub fn spanning_tree<S: Source>(s: &mut S, core: &[f64], alpha: f64, t: &mut Ticker) -> Result<Vec<Edge>, Error> {
    let n = core.len();
    // By place: the points outside the tree, their core distances, the weight of the lightest edge to the tree, and its end there.
    let mut id: Vec<u32> = with_room(n)?;
    id.extend(0..n as u32);
    let mut c: Vec<f64> = with_room(n)?;
    c.extend_from_slice(core);
    let mut reach = filled(n, f64::INFINITY)?;
    let mut end = filled(n, 0u32)?;
    let mut edges = with_room(n - 1)?;
    let mut buf = [0.0; BLOCK];
    let mut place = 0;
    let block = block(s.unit());
    for left in (1..n).rev() {
        // This point is read, and another one copied.
        t.tick(s.unit().saturating_mul(2))?;
        s.from(place);
        let (new, core_new) = (id[place], c[place]);
        // The last place moves into the free one.
        s.copy(left, place);
        id[place] = id[left];
        c[place] = c[left];
        reach[place] = reach[left];
        end[place] = end[left];
        let mut best = (f64::INFINITY, u32::MAX);
        for a in (0..left).step_by(block) {
            let b = left.min(a + block);
            t.tick((b - a).saturating_mul(s.unit()).saturating_add(16))?;
            let out = &mut buf[..b - a];
            s.fill(a, out);
            if alpha != 1.0 {
                out.iter_mut().for_each(|v| *v /= alpha);
            }
            let (reach_here, end_here) = (&mut reach[a..b], &mut end[a..b]);
            for (v, c) in out.iter_mut().zip(&c[a..b]) {
                *v = larger(larger(*v, *c), core_new);
            }
            // Few places change, so look first: this loop has no branches.
            if out.iter().zip(reach_here.iter()).fold(0u64, |any, (v, r)| any | (v < r) as u64) != 0 {
                for (v, (r, e)) in out.iter().zip(reach_here.iter_mut().zip(end_here)) {
                    if v < r {
                        *r = *v;
                        *e = new;
                    }
                }
            }
            let mut lane = [f64::INFINITY; 8];
            let eights = reach[a..b].chunks_exact(8);
            let mut low = eights.remainder().iter().copied().fold(f64::INFINITY, f64::min);
            for part in eights {
                for l in 0..8 {
                    lane[l] = if part[l] < lane[l] { part[l] } else { lane[l] };
                }
            }
            low = lane.iter().copied().fold(low, f64::min);
            if low <= best.0 {
                for at in a..b {
                    if reach[at] < best.0 || (reach[at] == best.0 && id[at] < best.1) {
                        best = (reach[at], id[at]);
                        place = at;
                    }
                }
            }
        }
        edges.push(Edge { a: end[place] as usize, b: id[place] as usize, weight: reach[place] });
    }
    Ok(edges)
}
