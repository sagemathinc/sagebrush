//! Optimal leaf order: the recursion of Bar-Joseph, Gifford and Jaakkola, its minimum taken in two steps.

use crate::{check_condensed, pair, pow2, Error, Ticker, Tree, MAX_POINTS};
use std::ops::Range;

/// The tree with every cluster as a range of the present leaf order.
struct Ranges<'t> {
    tree: &'t Tree,
    start: Vec<usize>,
}

impl Ranges<'_> {
    fn of(&self, c: usize) -> Range<usize> {
        self.start[c]..self.start[c] + self.tree.size(c)
    }
    /// For a leaf u of cluster c: the leaves that can stand at the other end.
    fn opposite(&self, c: usize, u: usize) -> Range<usize> {
        let n = self.tree.points();
        if c < n {
            return self.of(c);
        }
        let m = &self.tree.merges[c - n];
        if self.of(m.a).contains(&u) {
            self.of(m.b)
        } else {
            self.of(m.a)
        }
    }
}

impl Tree {
    /// Exchanges children so that the sum of d over neighbouring leaves is smallest; returns that sum too.
    pub fn optimal_order(&self, d: &[f64], cancel: &mut dyn FnMut() -> bool) -> Result<(Tree, f64), Error> {
        let n = self.points();
        if n > MAX_POINTS {
            return Err(Error::TooMany);
        }
        let mut ticker = Ticker::new(cancel);
        check_condensed(n, d, f64::MAX, &mut ticker)?;
        let (tree, sum) = self.arrange(d, 1.0, &mut ticker)?;
        if sum.is_finite() {
            return Ok((tree, sum));
        }
        // every arrangement has a sum above the range of f64: compare them scaled down
        let f = pow2(-20);
        let (tree, sum) = self.arrange(d, f, &mut ticker)?;
        Ok((tree, sum / f))
    }

    /// The best arrangement for the distances d * f. Sums that overflow are infinite and never chosen; the
    /// sum returned is infinite if all are.
    fn arrange(&self, d: &[f64], f: f64, ticker: &mut Ticker) -> Result<(Tree, f64), Error> {
        let n = self.points();
        let r = Ranges { tree: self, start: self.starts() };
        // distances and best sums by place
        let leaves = self.leaves();
        let mut dist = vec![0.0; n * n];
        for p in 0..n {
            for q in 0..n {
                if p != q {
                    dist[p * n + q] = d[pair(n, leaves[p], leaves[q])] * f;
                }
            }
            ticker.tick(n)?;
        }
        let mut best = vec![0.0f64; n * n];
        let mut via = vec![0.0f64; n];
        for m in &self.merges {
            let (left, right) = (r.of(m.a), r.of(m.b));
            for u in left.clone() {
                // via[k] = min over m of best(u, m) + d(m, k)
                let via = &mut via[right.clone()];
                via.fill(f64::INFINITY);
                for m in r.opposite(m.a, u) {
                    let first = best[u * n + m];
                    for (v, x) in via.iter_mut().zip(&dist[m * n..][right.clone()]) {
                        let sum = first + x;
                        *v = if sum < *v { sum } else { *v };
                    }
                    ticker.tick(right.len())?;
                }
                // best(u, w) = min over k of via[k] + best(k, w); row u lies before the rows of the right child
                let (low, high) = best.split_at_mut(right.start * n);
                let target = &mut low[u * n..][..n];
                target[right.clone()].fill(f64::INFINITY);
                for (k, first) in right.clone().zip(via.iter()) {
                    let ends = r.opposite(m.b, k);
                    let row = &high[(k - right.start) * n..][ends.clone()];
                    for (t, x) in target[ends].iter_mut().zip(row) {
                        let sum = first + x;
                        *t = if sum < *t { sum } else { *t };
                    }
                    ticker.tick(right.len())?;
                }
            }
            for u in left {
                for w in right.clone() {
                    best[w * n + u] = best[u * n + w];
                }
                ticker.tick(right.len())?;
            }
        }
        // the best ends of the whole tree, then the inner ends of each merge
        let root = &self.merges[n - 2];
        let mut ends = (0, 0, f64::INFINITY);
        for u in r.of(root.a) {
            for w in r.of(root.b) {
                if best[u * n + w] < ends.2 {
                    ends = (u, w, best[u * n + w]);
                }
            }
            ticker.tick(self.size(root.b))?;
        }
        if ends.2 == f64::INFINITY {
            return Ok((self.clone(), ends.2));
        }
        let mut merges = self.merges.clone();
        let mut stack = vec![(2 * n - 2, ends.0, ends.1)];
        while let Some((c, first, last)) = stack.pop() {
            if c < n {
                continue;
            }
            let m = &mut merges[c - n];
            let turned = !r.of(m.a).contains(&first);
            let (u, w) = if turned { (last, first) } else { (first, last) };
            let mut inner = (u, w, f64::INFINITY);
            for p in r.opposite(m.a, u) {
                for q in r.opposite(m.b, w) {
                    let sum = best[u * n + p] + dist[p * n + q] + best[q * n + w];
                    if sum < inner.2 {
                        inner = (p, q, sum);
                    }
                }
                ticker.tick(self.size(m.b))?;
            }
            if turned {
                stack.push((m.b, w, inner.1));
                stack.push((m.a, inner.0, u));
                std::mem::swap(&mut m.a, &mut m.b);
            } else {
                stack.push((m.a, u, inner.0));
                stack.push((m.b, inner.1, w));
            }
        }
        Ok((Tree { merges }, ends.2))
    }
}
