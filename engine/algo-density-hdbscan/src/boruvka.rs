//! A k-d tree for core distances and for Boruvka's algorithm (proof with equal weights: SPEC.md, 3).
use crate::hierarchy::Union;
use crate::metric::Space;
use crate::prim::keep_smallest;
use crate::util::{filled, with_room, Ticker};
use crate::{Edge, Error};

const LEAF: usize = 12;
const MIXED: u32 = u32::MAX;

struct Node {
    start: u32,
    end: u32,
    /// Children are `child` and `child + 1`; 0 for a leaf.
    child: u32,
}

pub struct Tree {
    space: Space,
    order: Vec<u32>,
    /// In the order of `order`.
    coords: Vec<f64>,
    nodes: Vec<Node>,
    /// lo then hi of each node.
    boxes: Vec<f64>,
}

impl Tree {
    /// At least one point, `d >= 1`.
    pub fn new(points: &[f64], space: Space, t: &mut Ticker) -> Result<Tree, Error> {
        let d = space.d;
        let n = points.len() / d;
        let mut order: Vec<u32> = with_room(n)?;
        order.extend(0..n as u32);
        // Every split leaves at least LEAF/2 points on both sides.
        let most = n / (LEAF / 2) * 2 + 1;
        let mut nodes: Vec<Node> = with_room(most)?;
        let mut boxes: Vec<f64> = with_room(d.checked_mul(2).and_then(|w| w.checked_mul(most)).ok_or(Error::TooLarge)?)?;
        nodes.push(Node { start: 0, end: n as u32, child: 0 });
        let mut at = 0;
        while at < nodes.len() {
            let (start, end) = (nodes[at].start as usize, nodes[at].end as usize);
            t.tick(d)?;
            let row = |i: u32| &points[i as usize * d..(i as usize + 1) * d];
            let base = boxes.len();
            boxes.extend_from_slice(row(order[start]));
            boxes.extend_from_slice(row(order[start]));
            let (lo, hi) = boxes[base..].split_at_mut(d);
            for &i in &order[start + 1..end] {
                t.tick(d)?;
                for ((&x, l), h) in row(i).iter().zip(lo.iter_mut()).zip(hi.iter_mut()) {
                    *l = l.min(x);
                    *h = h.max(x);
                }
            }
            if end - start > LEAF {
                let (mut axis, mut width) = (0, -1.0);
                for k in 0..d {
                    if hi[k] - lo[k] > width {
                        (axis, width) = (k, hi[k] - lo[k]);
                    }
                }
                let mid = (end - start) / 2;
                order[start..end].select_nth_unstable_by(mid, |&a, &b| row(a)[axis].total_cmp(&row(b)[axis]).then(a.cmp(&b)));
                nodes[at].child = nodes.len() as u32;
                nodes.push(Node { start: start as u32, end: (start + mid) as u32, child: 0 });
                nodes.push(Node { start: (start + mid) as u32, end: end as u32, child: 0 });
            }
            at += 1;
        }
        let mut coords = with_room(points.len())?;
        for &i in &order {
            t.tick(d)?;
            coords.extend_from_slice(&points[i as usize * d..(i as usize + 1) * d]);
        }
        Ok(Tree { space, order, coords, nodes, boxes })
    }

    fn point(&self, at: usize) -> &[f64] {
        &self.coords[at * self.space.d..(at + 1) * self.space.d]
    }
    fn bound(&self, x: &[f64], node: usize) -> f64 {
        let d = self.space.d;
        let (lo, hi) = self.boxes[node * 2 * d..(node + 1) * 2 * d].split_at(d);
        self.space.lower(x, lo, hi)
    }

    pub fn core_distances(&self, k: usize, t: &mut Ticker) -> Result<Vec<f64>, Error> {
        let n = self.order.len();
        let mut core = filled(n, 0.0)?;
        let mut heap: Vec<f64> = with_room(k)?;
        let mut stack: Vec<(f64, u32)> = with_room(128)?;
        for at in 0..n {
            let x = self.point(at);
            heap.clear();
            stack.push((0.0, 0));
            while let Some((low, a)) = stack.pop() {
                t.tick(2 * self.space.d)?;
                if heap.len() == k && low >= heap[0] {
                    continue;
                }
                let node = &self.nodes[a as usize];
                if node.child != 0 {
                    self.push_children(x, node.child, &mut stack, |low, _| low);
                    continue;
                }
                for j in node.start as usize..node.end as usize {
                    t.tick(self.space.d)?;
                    keep_smallest(&mut heap, k, self.space.dist(x, self.point(j)));
                }
            }
            core[self.order[at] as usize] = heap[0];
        }
        Ok(core)
    }

    /// The nearer child comes out first.
    fn push_children(&self, x: &[f64], child: u32, stack: &mut Vec<(f64, u32)>, bound: impl Fn(f64, usize) -> f64) {
        let a = (bound(self.bound(x, child as usize), child as usize), child);
        let b = (bound(self.bound(x, child as usize + 1), child as usize + 1), child + 1);
        let (near, far) = if a.0 <= b.0 { (a, b) } else { (b, a) };
        stack.push(far);
        stack.push(near);
    }

    pub fn spanning_tree(&self, core: &[f64], alpha: f64, t: &mut Ticker) -> Result<Vec<Edge>, Error> {
        let n = self.order.len();
        let mut c = with_room(n)?;
        c.extend(self.order.iter().map(|&i| core[i as usize]));
        // The smallest core distance in each node.
        let mut least = filled(self.nodes.len(), f64::INFINITY)?;
        for a in (0..self.nodes.len()).rev() {
            let node = &self.nodes[a];
            least[a] = if node.child == 0 {
                c[node.start as usize..node.end as usize].iter().copied().fold(f64::INFINITY, f64::min)
            } else {
                least[node.child as usize].min(least[node.child as usize + 1])
            };
        }
        let mut union = Union::new(n)?;
        let mut edges = with_room(n - 1)?;
        let mut of_node = filled(self.nodes.len(), MIXED)?;
        let mut of = filled(n, 0u32)?;
        // No edge from a point to another component is lighter than this; components only grow, so it stays true.
        let mut floor = c.clone();
        let mut best: Vec<(f64, u32, u32)> = with_room(n)?;
        let mut found: Vec<(f64, u32, u32)> = with_room(n)?;
        let mut stack: Vec<(f64, u32)> = with_room(128)?;
        while edges.len() < n - 1 {
            t.tick(n)?;
            for (at, comp) in of.iter_mut().enumerate() {
                *comp = union.find(at) as u32;
            }
            for a in (0..self.nodes.len()).rev() {
                let node = &self.nodes[a];
                of_node[a] = if node.child == 0 {
                    let part = &of[node.start as usize..node.end as usize];
                    if part.iter().all(|x| *x == part[0]) { part[0] } else { MIXED }
                } else {
                    let (x, y) = (of_node[node.child as usize], of_node[node.child as usize + 1]);
                    if x == y { x } else { MIXED }
                };
            }
            best.clear();
            best.resize(n, (f64::INFINITY, MIXED, MIXED));
            for at in 0..n {
                t.tick(1)?;
                let comp = of[at];
                let mut b = best[comp as usize];
                if floor[at] >= b.0 {
                    continue;
                }
                let x = self.point(at);
                let own = c[at];
                stack.push((own, 0));
                while let Some((low, a)) = stack.pop() {
                    t.tick(2 * self.space.d)?;
                    if low >= b.0 || of_node[a as usize] == comp {
                        continue;
                    }
                    let node = &self.nodes[a as usize];
                    if node.child != 0 {
                        self.push_children(x, node.child, &mut stack, |low, a| (low / alpha).max(own).max(least[a]));
                        continue;
                    }
                    for j in node.start as usize..node.end as usize {
                        if of[j] == comp || c[j] >= b.0 {
                            continue;
                        }
                        t.tick(self.space.d)?;
                        let r = (self.space.dist(x, self.point(j)) / alpha).max(own).max(c[j]);
                        if r < b.0 {
                            b = (r, at as u32, j as u32);
                        }
                    }
                }
                // Everything lighter than b was looked at.
                floor[at] = floor[at].max(b.0);
                best[comp as usize] = b;
            }
            found.clear();
            found.extend(best.iter().enumerate().filter(|(i, _)| of[*i] as usize == *i).map(|(_, b)| *b));
            // A finite edge is always lighter than infinity, so a missing one means that the distances overflow.
            if found.iter().any(|b| b.1 == MIXED) {
                return Err(Error::Overflow);
            }
            t.tick(found.len())?;
            found.sort_unstable_by(|x, y| x.0.total_cmp(&y.0).then((x.1, x.2).cmp(&(y.1, y.2))));
            for &(weight, a, b) in &found {
                t.tick(8)?;
                if union.join(a as usize, b as usize) {
                    edges.push(Edge { a: self.order[a as usize] as usize, b: self.order[b as usize] as usize, weight });
                }
            }
        }
        Ok(edges)
    }
}
