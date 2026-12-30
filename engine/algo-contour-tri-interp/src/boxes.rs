//! A balanced tree of bounding boxes over points, edges, triangles or
//! tetrahedra: all boxes that contain q, or the nearest item.

use crate::{filled, pause, tick, Cancel, Error};

pub(crate) type Bx<const D: usize> = ([f64; D], [f64; D]);

const LEAF: usize = 4;

#[derive(Clone)]
struct Node<const D: usize> {
    lo: [f64; D],
    hi: [f64; D],
    /// Leaf (count > 0): first item.  Otherwise the first of two children.
    first: u32,
    count: u32,
}

pub(crate) struct Tree<const D: usize> {
    nodes: Vec<Node<D>>,
    items: Vec<u32>,
}

impl<const D: usize> Tree<D> {
    /// Items `ids` with finite boxes.
    pub fn new(ids: Vec<u32>, bx: &dyn Fn(u32) -> Bx<D>, cancel: Cancel) -> Result<Tree<D>, Error> {
        let n = ids.len();
        let empty = Node { lo: [f64::INFINITY; D], hi: [f64::NEG_INFINITY; D], first: 0, count: 0 };
        let mut nodes: Vec<Node<D>> = Vec::new();
        nodes.try_reserve(n / 2 + 4).map_err(|_| Error::Memory)?;
        let mut items = ids;
        nodes.push(empty.clone());
        let mut keys = filled(n, (0.0f64, 0u32))?;
        let mut stack: Vec<(usize, usize, usize)> = vec![(0, 0, n)];
        let mut steps = 0;
        while let Some((at, a, b)) = stack.pop() {
            let mut nd = empty.clone();
            let mut clo = [f64::INFINITY; D];
            let mut chi = [f64::NEG_INFINITY; D];
            for &i in &items[a..b] {
                steps += 1;
                tick(steps, cancel)?;
                let (lo, hi) = bx(i);
                for d in 0..D {
                    nd.lo[d] = nd.lo[d].min(lo[d]);
                    nd.hi[d] = nd.hi[d].max(hi[d]);
                    let c = lo[d] / 2.0 + hi[d] / 2.0;
                    clo[d] = clo[d].min(c);
                    chi[d] = chi[d].max(c);
                }
            }
            if b - a <= LEAF {
                nd.first = a as u32;
                nd.count = (b - a) as u32;
                nodes[at] = nd;
                continue;
            }
            let mut axis = 0;
            for d in 1..D {
                if chi[d] / 2.0 - clo[d] / 2.0 > chi[axis] / 2.0 - clo[axis] / 2.0 {
                    axis = d;
                }
            }
            for (k, &i) in keys[a..b].iter_mut().zip(&items[a..b]) {
                steps += 1;
                tick(steps, cancel)?;
                let (lo, hi) = bx(i);
                *k = (lo[axis] / 2.0 + hi[axis] / 2.0, i);
            }
            let mid = (b - a) / 2;
            keys[a..b].select_nth_unstable_by(mid, |x, y| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1)));
            for (k, i) in keys[a..b].iter().zip(&mut items[a..b]) {
                steps += 1;
                tick(steps, cancel)?;
                *i = k.1;
            }
            let c = nodes.len();
            nd.first = c as u32;
            nodes[at] = nd;
            nodes.try_reserve(2).map_err(|_| Error::Memory)?;
            nodes.push(empty.clone());
            nodes.push(empty.clone());
            stack.push((c, a, a + mid));
            stack.push((c + 1, a + mid, b));
        }
        Ok(Tree { nodes, items })
    }

    /// The box around everything.
    pub fn whole(&self) -> Bx<D> {
        (self.nodes[0].lo, self.nodes[0].hi)
    }

    /// Calls `f` for every item of every leaf whose box contains q; adds the number of boxes seen to `work`.
    pub fn containing(&self, q: [f64; D], stack: &mut Vec<u32>, work: &mut usize, cancel: Cancel, f: &mut dyn FnMut(u32)) -> Result<(), Error> {
        stack.clear();
        stack.push(0);
        while let Some(at) = stack.pop() {
            *work += 1;
            pause(work, cancel)?;
            let nd = &self.nodes[at as usize];
            if (0..D).any(|d| q[d] < nd.lo[d] || q[d] > nd.hi[d]) {
                continue;
            }
            if nd.count > 0 {
                for &i in &self.items[nd.first as usize..(nd.first + nd.count) as usize] {
                    f(i);
                }
            } else if nd.first > 0 {
                stack.push(nd.first);
                stack.push(nd.first + 1);
            }
        }
        Ok(())
    }

    /// The item with the least (distance, id); `dist` gives squared distances
    /// of coordinates multiplied by `s`.  `slack` <= 1 lowers the bound of a box.
    pub fn nearest(&self, q: [f64; D], s: f64, slack: f64, work: &mut usize, cancel: Cancel, dist: &dyn Fn(u32) -> f64) -> Result<Option<u32>, Error> {
        let bound = |nd: &Node<D>| {
            let mut t = 0.0;
            for d in 0..D {
                let g = (nd.lo[d] * s - q[d] * s).max(q[d] * s - nd.hi[d] * s).max(0.0);
                t += g * g;
            }
            t * slack
        };
        let mut best = (f64::INFINITY, u32::MAX);
        let mut stack: Vec<(f64, u32)> = vec![(0.0, 0)];
        while let Some((b, at)) = stack.pop() {
            *work += 1;
            pause(work, cancel)?;
            if b > best.0 {
                continue;
            }
            let nd = &self.nodes[at as usize];
            if nd.count > 0 {
                for &i in &self.items[nd.first as usize..(nd.first + nd.count) as usize] {
                    let v = (dist(i), i);
                    if v < best {
                        best = v;
                    }
                }
            } else if nd.first > 0 {
                let (x, y) = (nd.first, nd.first + 1);
                let (bx, by) = (bound(&self.nodes[x as usize]), bound(&self.nodes[y as usize]));
                if bx <= by {
                    stack.push((by, y));
                    stack.push((bx, x));
                } else {
                    stack.push((bx, x));
                    stack.push((by, y));
                }
            }
        }
        Ok((best.1 != u32::MAX).then_some(best.1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// Never more than 1024 boxes are computed between two questions.
    #[test]
    fn cancel_is_asked_while_the_tree_is_built() {
        let (since, most) = (Cell::new(0), Cell::new(0));
        let bx = |i: u32| {
            since.set(since.get() + 1);
            most.set(most.get().max(since.get()));
            ([f64::from(i)], [f64::from(i)])
        };
        let ask = || {
            since.set(0);
            false
        };
        Tree::<1>::new((0..50_000).collect(), &bx, &ask).unwrap();
        assert!(most.get() <= 1024, "{}", most.get());
    }
}
