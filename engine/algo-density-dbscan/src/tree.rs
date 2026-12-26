//! A balanced k-d tree with the tight box of every node, over a reordered copy of the points.
use crate::metric::{Coord, Side, Space};
use crate::scan::Index;
use crate::util::{filled, with_room, Ticker};
use crate::Error;

const LEAF: usize = 16;

/// Points handled between two ticks in the set-up.
const BLOCK: usize = 4096;

struct Node {
    start: u32,
    end: u32,
    /// Children are `child` and `child + 1`; 0 for a leaf.
    child: u32,
    parent: u32,
    /// Unclaimed points. Right for a node whose ancestors all have some.
    free: u32,
    /// All points are equal.
    point: bool,
    weight: f64,
}

pub struct Tree<'a, C, S> {
    d: usize,
    points: &'a [C],
    space: &'a S,
    order: Vec<u32>,
    coords: Vec<C>,
    claimed: Vec<bool>,
    nodes: Vec<Node>,
    /// lo then hi of each node.
    boxes: Vec<C>,
    stack: Vec<u32>,
}

impl<'a, C: Coord, S: Space<C>> Tree<'a, C, S> {
    /// `n >= 1`, `d >= 1`.
    pub fn new(points: &'a [C], n: usize, d: usize, space: &'a S, weights: Option<&[f64]>, t: &mut Ticker) -> Result<Self, Error> {
        let mut order: Vec<u32> = with_room(n)?;
        order.extend(0..n as u32);
        // Every split leaves at least LEAF/2 points on both sides.
        let most = n / (LEAF / 2) * 2 + 1;
        let mut nodes: Vec<Node> = with_room(most)?;
        let mut boxes: Vec<C> = with_room(most.checked_mul(2 * d).ok_or(Error::TooLarge)?)?;
        nodes.push(Node { start: 0, end: n as u32, child: 0, parent: 0, free: n as u32, point: false, weight: 0.0 });
        let mut at = 0;
        while at < nodes.len() {
            let (start, end) = (nodes[at].start as usize, nodes[at].end as usize);
            t.tick((end - start) * d)?;
            let row = |i: u32| &points[i as usize * d..(i as usize + 1) * d];
            let base = boxes.len();
            boxes.extend_from_slice(row(order[start]));
            boxes.extend_from_slice(row(order[start]));
            let (lo, hi) = boxes[base..].split_at_mut(d);
            for block in order[start + 1..end].chunks(BLOCK) {
                if end - start > BLOCK {
                    t.tick(BLOCK * d)?;
                }
                for &i in block {
                    for ((&x, l), h) in row(i).iter().zip(lo.iter_mut()).zip(hi.iter_mut()) {
                        if x < *l {
                            *l = x;
                        }
                        if x > *h {
                            *h = x;
                        }
                    }
                }
            }
            let (mut axis, mut width) = (0, -1.0);
            for k in 0..d {
                let w = C::width(lo[k], hi[k]);
                if w > width {
                    (axis, width) = (k, w);
                }
            }
            let point = lo.iter().zip(hi.iter()).all(|(l, h)| l == h);
            nodes[at].point = point;
            if end - start > LEAF && !point {
                let mid = (end - start) / 2;
                order[start..end].select_nth_unstable_by(mid, |&a, &b| row(a)[axis].order(row(b)[axis]).then(a.cmp(&b)));
                let child = nodes.len() as u32;
                nodes[at].child = child;
                for (s, e) in [(start, start + mid), (start + mid, end)] {
                    nodes.push(Node { start: s as u32, end: e as u32, child: 0, parent: at as u32, free: (e - s) as u32, point: false, weight: 0.0 });
                }
            }
            at += 1;
        }
        let mut coords = with_room(points.len())?;
        for block in order.chunks(BLOCK) {
            t.tick(block.len() * d)?;
            for &i in block {
                coords.extend_from_slice(&points[i as usize * d..(i as usize + 1) * d]);
            }
        }
        if let Some(w) = weights {
            for v in &mut nodes {
                if v.child == 0 {
                    v.weight = order[v.start as usize..v.end as usize].iter().fold(0.0, |s, &i| s + w[i as usize]);
                }
            }
            for a in (1..nodes.len()).rev() {
                let (p, w) = (nodes[a].parent as usize, nodes[a].weight);
                nodes[p].weight += w;
            }
        }
        Ok(Tree { d, points, space, order, coords, claimed: filled(n, false)?, nodes, boxes, stack: with_room(128)? })
    }

    /// Calls `f(self, node, side)` for nodes that together cover the ball of `i`: `In` whole, or a leaf with side `Mixed`. `f` answers whether to go on.
    #[inline(always)]
    fn visit(&mut self, i: usize, free_only: bool, t: &mut Ticker, mut f: impl FnMut(&mut Self, usize, Side)-> bool) -> Result<(), Error> {
        let d = self.d;
        let x = &self.points[i * d..(i + 1) * d];
        self.stack.clear();
        self.stack.push(0);
        while let Some(a) = self.stack.pop() {
            let a = a as usize;
            let node = &self.nodes[a];
            if free_only && node.free == 0 {
                continue;
            }
            t.tick(d)?;
            let (lo, hi) = self.boxes[a * 2 * d..(a + 1) * 2 * d].split_at(d);
            let side = if !node.point {
                self.space.boxed(x, lo, hi)
            } else if self.space.near(x, lo) {
                Side::In
            } else {
                Side::Out
            };
            match side {
                Side::Out => {}
                Side::Mixed if node.child != 0 => {
                    let c = node.child;
                    self.stack.push(c + 1);
                    self.stack.push(c);
                }
                side => {
                    t.tick(if side == Side::In && !free_only { 1 } else { (node.end - node.start) as usize * d })?;
                    if !f(self, a, side) {
                        return Ok(());
                    }
                }
            }
        }
        Ok(())
    }
    #[inline(always)]
    fn leaf(&self, a: usize) -> std::ops::Range<usize> {
        self.nodes[a].start as usize..self.nodes[a].end as usize
    }
    #[inline(always)]
    fn near(&self, i: usize, at: usize) -> bool {
        let d = self.d;
        self.space.near(&self.points[i * d..(i + 1) * d], &self.coords[at * d..(at + 1) * d])
    }
}

impl<C: Coord, S: Space<C>> Index for Tree<'_, C, S> {
    fn order(&self, k: usize) -> usize {
        self.order[k] as usize
    }
    fn count(&mut self, i: usize, stop: usize, t: &mut Ticker) -> Result<usize, Error> {
        let mut c = 0;
        self.visit(i, false, t, |s, a, side| {
            c += match side {
                Side::In => s.leaf(a).len(),
                _ => s.leaf(a).filter(|&at| s.near(i, at)).count(),
            };
            c < stop
        })?;
        Ok(c)
    }
    fn total(&mut self, i: usize, w: &[f64], t: &mut Ticker) -> Result<f64, Error> {
        let mut sum = 0.0;
        self.visit(i, false, t, |s, a, side| {
            sum += match side {
                Side::In => s.nodes[a].weight,
                _ => s.leaf(a).filter(|&at| s.near(i, at)).fold(0.0, |v, at| v + w[s.order[at] as usize]),
            };
            true
        })?;
        Ok(sum)
    }
    fn ball(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        self.visit(i, false, t, |s, a, side| {
            match side {
                Side::In => out.extend_from_slice(&s.order[s.leaf(a)]),
                _ => out.extend(s.leaf(a).filter(|&at| s.near(i, at)).map(|at| s.order[at])),
            }
            true
        })
    }
    fn claim(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        self.visit(i, true, t, |s, a, side| {
            let old = out.len();
            for at in s.leaf(a) {
                if !s.claimed[at] && (side == Side::In || s.near(i, at)) {
                    s.claimed[at] = true;
                    out.push(s.order[at]);
                }
            }
            let (new, mut a) = ((out.len() - old) as u32, a);
            if new > 0 {
                // Below an emptied inner node the counts stay behind, but it is never entered again.
                loop {
                    s.nodes[a].free -= new;
                    if a == 0 {
                        break;
                    }
                    a = s.nodes[a].parent as usize;
                }
            }
            true
        })
    }
}
