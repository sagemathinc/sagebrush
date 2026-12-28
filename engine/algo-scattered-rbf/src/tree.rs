//! The q nearest points: a k-d tree with a bounding box at every node (after Friedman, Bentley and Finkel 1977).
//!
//! The order is by (squared distance as computed, index). A box is skipped only when its computed bound is strictly
//! above the q-th best, and the bound never exceeds the computed distance of a point inside (SPEC.md), so the result is
//! exactly that of a full scan.

use crate::system::{exponent, ldexp};
use crate::{check, zeros, Cancel, Error};
use std::collections::BinaryHeap;

const LEAF: usize = 16;

struct Node {
    start: u32,
    end: u32,
    /// the right child (the left one is the next node); 0 for a leaf
    right: u32,
}

pub(crate) struct Tree {
    d: usize,
    /// the power of two every difference is multiplied by
    unit: f64,
    order: Vec<u32>,
    /// the points in tree order, row by row
    rows: Vec<f64>,
    nodes: Vec<Node>,
    /// per node: d lower ends, then d upper ends
    boxes: Vec<f64>,
}

#[inline]
fn dist2(x: &[f64], p: &[f64], unit: f64) -> f64 {
    let mut s = 0.0;
    for (&x, &p) in x.iter().zip(p) {
        let v = unit * (x - p);
        s += v * v;
    }
    s
}

#[inline]
fn box2(x: &[f64], lo: &[f64], hi: &[f64], unit: f64) -> f64 {
    let mut s = 0.0;
    for ((&x, &l), &h) in x.iter().zip(lo).zip(hi) {
        let v = if x < l {
            unit * (x - l)
        } else if x > h {
            unit * (x - h)
        } else {
            0.0
        };
        s += v * v;
    }
    s
}

impl Tree {
    /// `points` is n x d row by row, finite, n < 2^32.
    pub(crate) fn new(points: &[f64], n: usize, d: usize, cancel: Cancel) -> Result<Tree, Error> {
        let mut order: Vec<u32> = Vec::new();
        order.try_reserve_exact(n).map_err(|_| Error::Memory)?;
        order.extend(0..n as u32);
        let (mut nodes, mut boxes): (Vec<Node>, Vec<f64>) = (Vec::new(), Vec::new());
        // (start, end, the parent whose right child this is)
        let mut todo: Vec<(usize, usize, Option<usize>)> = vec![(0, n, None)];
        let mut widest_all = 0.0f64;
        while let Some((start, end, parent)) = todo.pop() {
            check(cancel)?;
            let id = nodes.len();
            if let Some(p) = parent {
                nodes[p].right = id as u32;
            }
            nodes.try_reserve(1).map_err(|_| Error::Memory)?;
            boxes.try_reserve(2 * d).map_err(|_| Error::Memory)?;
            nodes.push(Node { start: start as u32, end: end as u32, right: 0 });
            let at = boxes.len();
            boxes.resize(at + d, f64::INFINITY);
            boxes.resize(at + 2 * d, f64::NEG_INFINITY);
            for &i in &order[start..end] {
                for (t, &v) in points[i as usize * d..(i as usize + 1) * d].iter().enumerate() {
                    boxes[at + t] = boxes[at + t].min(v);
                    boxes[at + d + t] = boxes[at + d + t].max(v);
                }
            }
            let (mut wide, mut dim) = (0.0, 0);
            for t in 0..d {
                let v = boxes[at + d + t] - boxes[at + t];
                if v > wide {
                    (wide, dim) = (v, t);
                }
            }
            widest_all = widest_all.max(wide);
            if end - start <= LEAF || wide == 0.0 {
                continue;
            }
            let half = (end - start) / 2;
            order[start..end].select_nth_unstable_by(half, |&a, &b| {
                let (pa, pb) = (points[a as usize * d + dim], points[b as usize * d + dim]);
                pa.total_cmp(&pb).then(a.cmp(&b))
            });
            todo.push((start + half, end, Some(id)));
            todo.push((start, start + half, None));
        }
        let mut rows = zeros(points.len())?;
        for (row, &i) in rows.chunks_exact_mut(d).zip(&order) {
            row.copy_from_slice(&points[i as usize * d..(i as usize + 1) * d]);
        }
        let unit = if widest_all > 0.0 { ldexp(1.0, (-exponent(widest_all)).clamp(-1000, 1000)) } else { 1.0 };
        Ok(Tree { d, unit, order, rows, nodes, boxes })
    }

    /// The indices of the q nearest points to x, ascending, into `out` (length q <= n).
    pub(crate) fn nearest(&self, x: &[f64], heap: &mut BinaryHeap<(u64, u32)>, todo: &mut Vec<(u32, f64)>, out: &mut [u32]) -> Result<(), Error> {
        let (d, q) = (self.d, out.len());
        heap.clear();
        todo.clear();
        let bound = |id: usize| {
            let b = &self.boxes[id * 2 * d..(id + 1) * 2 * d];
            box2(x, &b[..d], &b[d..], self.unit)
        };
        todo.push((0, bound(0)));
        while let Some((id, low)) = todo.pop() {
            // (squared distances are >= 0, so their bit patterns are ordered as they are; infinity included)
            if heap.len() == q && heap.peek().is_some_and(|w| low.to_bits() > w.0) {
                continue;
            }
            let id = id as usize;
            let node = &self.nodes[id];
            if node.right == 0 {
                for i in node.start as usize..node.end as usize {
                    let key = (dist2(x, &self.rows[i * d..(i + 1) * d], self.unit).to_bits(), self.order[i]);
                    if heap.len() < q {
                        heap.push(key);
                    } else if let Some(mut w) = heap.peek_mut() {
                        if key < *w {
                            *w = key;
                        }
                    }
                }
            } else {
                let (l, r) = ((id + 1) as u32, node.right);
                let (bl, br) = (bound(id + 1), bound(r as usize));
                if bl <= br {
                    todo.push((r, br));
                    todo.push((l, bl));
                } else {
                    todo.push((l, bl));
                    todo.push((r, br));
                }
            }
        }
        if heap.peek().is_some_and(|w| w.0 >= f64::INFINITY.to_bits()) {
            return Err(Error::Range);
        }
        for (o, k) in out.iter_mut().zip(heap.iter()) {
            *o = k.1;
        }
        out.sort_unstable();
        Ok(())
    }
}
