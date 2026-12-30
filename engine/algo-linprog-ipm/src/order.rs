//! A fill-reducing ordering for the Cholesky factor of A D A': minimum degree with approximate external degrees
//! on a quotient graph (Amestoy, Davis and Duff's algorithm, as described by Chang, Buluc and Demmel,
//! arXiv:2504.17097, section 2).
//!
//! The graph of A D A' is the union of one clique per column of A. A clique is what a quotient graph calls an
//! element, so the elimination starts from the columns of A as elements and there are never variable-variable
//! edges: A D A' itself is not formed, and the graph needs no more room than A.
//!
//! A row in very many columns that is a neighbour of very many pivots would cost its square, since its whole list
//! of elements is read at each of them. Such a row is taken out of the graph once the reading has cost `ROW_WORK`, and is
//! eliminated last. The cost is then bounded: see SPEC.md.

use crate::Error;

const NONE: usize = usize::MAX;
/// A row is postponed when more than this many entries of its list, and more than twice the size of the graph, were read.
const ROW_WORK: usize = 10_000_000;
/// Entries read between two questions whether to cancel (beside what one pivot needs).
const ASK: usize = 1 << 20;

struct Buckets {
    head: Vec<usize>,
    next: Vec<usize>,
    prev: Vec<usize>,
    low: usize,
}

impl Buckets {
    fn new(n: usize) -> Self {
        Buckets { head: vec![NONE; n + 1], next: vec![NONE; n], prev: vec![NONE; n], low: 0 }
    }
    fn insert(&mut self, v: usize, d: usize) {
        let h = self.head[d];
        self.next[v] = h;
        self.prev[v] = NONE;
        if h != NONE {
            self.prev[h] = v;
        }
        self.head[d] = v;
        self.low = self.low.min(d);
    }
    fn remove(&mut self, v: usize, d: usize) {
        let (p, q) = (self.prev[v], self.next[v]);
        if p == NONE {
            self.head[d] = q;
        } else {
            self.next[p] = q;
        }
        if q != NONE {
            self.prev[q] = p;
        }
    }
    fn min(&mut self) -> Option<(usize, usize)> {
        while self.low < self.head.len() {
            if self.head[self.low] != NONE {
                return Some((self.head[self.low], self.low));
            }
            self.low += 1;
        }
        None
    }
}

/// The elimination order of the n rows of a matrix whose columns are `cols(k) = idx[ptr[k]..ptr[k + 1]]`
/// (distinct row indices below n in each): `order[t]` is the t-th row eliminated.
pub fn min_degree(n: usize, ptr: &[usize], idx: &[usize], cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, Error> {
    let nc = ptr.len().saturating_sub(1);
    // elements 0..nc are the columns, nc + p the clique left by pivot p
    let mut le: Vec<Vec<usize>> = Vec::with_capacity(nc + n);
    let mut size: Vec<usize> = Vec::with_capacity(nc + n);
    let mut ev: Vec<Vec<usize>> = vec![Vec::new(); n];
    for k in 0..nc {
        let c = &idx[ptr[k]..ptr[k + 1]];
        if c.len() > 1 {
            for &i in c {
                ev[i].push(k);
            }
            le.push(c.to_vec());
            size.push(c.len());
        } else {
            le.push(Vec::new());
            size.push(0);
        }
    }
    le.resize(nc + n, Vec::new());
    size.resize(nc + n, 0);
    let mut alive = vec![true; nc + n]; // elements
    let mut nv = vec![1usize; n]; // rows a supervariable stands for; 0 once merged or eliminated
    let mut last: Vec<usize> = (0..n).collect(); // the end of a supervariable's member chain
    let mut chain = vec![NONE; n];
    let mut deg = vec![0usize; n];
    let mut q = Buckets::new(n);
    // starting degrees: exact for sparse rows, the union bound for the rest
    let mut mark = vec![NONE; n];
    let mut work = ASK; // entries read since the last question
    for v in 0..n {
        if work >= ASK {
            work = 0;
            if cancel() {
                return Err(Error::Cancelled);
            }
        }
        let bound: usize = ev[v].iter().map(|&e| size[e] - 1).fold(0, usize::saturating_add);
        work += 1 + ev[v].len() + if bound <= 4000 { bound } else { 0 };
        deg[v] = if bound <= 4000 {
            mark[v] = v;
            let mut d = 0;
            for &e in &ev[v] {
                for &i in &le[e] {
                    if mark[i] != v {
                        mark[i] = v;
                        d += 1;
                    }
                }
            }
            d
        } else {
            bound.min(n - 1)
        };
        q.insert(v, deg[v]);
    }
    mark.iter_mut().for_each(|t| *t = NONE);
    let mut order = Vec::with_capacity(n);
    let mut w = vec![0usize; nc + n]; // |Le \ Lp| for the elements seen in this step
    let mut seen = vec![NONE; nc + n];
    let mut step = 0usize;
    let mut left = n; // rows not eliminated and not postponed
    let most = ROW_WORK.max(2 * (idx.len() + n));
    let mut read = vec![0usize; n]; // the entries of each row's list read so far
    let mut late: Vec<usize> = Vec::new(); // the postponed rows
    work = 0;
    let mut hashed: Vec<(u64, usize)> = Vec::new();
    while let Some((p, dp)) = q.min() {
        step += 1;
        if step & 255 == 0 || work > ASK {
            work = 0;
            if cancel() {
                return Err(Error::Cancelled);
            }
        }
        q.remove(p, dp);
        let np = nv[p];
        nv[p] = 0;
        left -= np;
        push_chain(p, &chain, &mut order);
        // Lp: the live neighbours of p
        let mut lp = Vec::new();
        let mut wp = 0usize;
        for e in std::mem::take(&mut ev[p]) {
            if !alive[e] {
                continue;
            }
            alive[e] = false;
            work += le[e].len();
            for i in std::mem::take(&mut le[e]) {
                if nv[i] > 0 && mark[i] != step {
                    mark[i] = step;
                    lp.push(i);
                    wp += nv[i];
                }
            }
        }
        // rows whose lists have cost too much leave the graph
        lp.retain(|&v| {
            read[v] += ev[v].len();
            work += ev[v].len();
            if read[v] <= most {
                return true;
            }
            for e in std::mem::take(&mut ev[v]) {
                size[e] -= if alive[e] { nv[v] } else { 0 };
            }
            q.remove(v, deg[v]);
            wp -= nv[v];
            left -= nv[v];
            nv[v] = 0;
            late.push(v);
            false
        });
        let pe = nc + p;
        // |Le \ Lp| (Algorithm 2.1 of the paper), with time stamps for its "w(e) < 0"
        for &v in &lp {
            for &e in &ev[v] {
                if alive[e] {
                    if seen[e] != step {
                        seen[e] = step;
                        w[e] = size[e];
                    }
                    w[e] = w[e].saturating_sub(nv[v]);
                }
            }
        }
        hashed.clear();
        let mut kept = Vec::with_capacity(lp.len());
        for &v in &lp {
            let mut list = std::mem::take(&mut ev[v]);
            let mut outside = 0usize;
            let mut h = 0u64;
            // (an element inside Lp is absorbed)
            list.retain(|&e| {
                let keep = alive[e] && w[e] > 0;
                if keep {
                    outside = outside.saturating_add(w[e]);
                    h = h.wrapping_add((e as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15));
                } else {
                    alive[e] = false;
                }
                keep
            });
            q.remove(v, deg[v]);
            if list.is_empty() {
                // mass elimination: v has no neighbour outside Lp
                left -= nv[v];
                wp -= nv[v];
                nv[v] = 0;
                push_chain(v, &chain, &mut order);
                continue;
            }
            list.push(pe);
            ev[v] = list;
            deg[v] = deg[v].min(outside); // (completed below, when wp is final)
            hashed.push((h, v));
            kept.push(v);
        }
        // indistinguishable rows: the same elements
        hashed.sort_unstable();
        let mut a = 0;
        while a < hashed.len() {
            let mut b = a + 1;
            while b < hashed.len() && hashed[b].0 == hashed[a].0 {
                b += 1;
            }
            if b - a > 1 {
                for g in &mut hashed[a..b] {
                    ev[g.1].sort_unstable();
                }
                for s in a..b {
                    let i = hashed[s].1;
                    if nv[i] == 0 {
                        continue;
                    }
                    // (a cap on the comparisons keeps a run of equal hashes from costing its square)
                    for t in s + 1..b.min(s + 65) {
                        let j = hashed[t].1;
                        if nv[j] > 0 && ev[i] == ev[j] {
                            nv[i] += nv[j];
                            nv[j] = 0;
                            ev[j] = Vec::new();
                            let end = last[i];
                            chain[end] = j;
                            last[i] = last[j];
                        }
                    }
                }
            }
            a = b;
        }
        kept.retain(|&v| nv[v] > 0);
        for &v in &kept {
            let ext = wp - nv[v];
            // the paper's three bounds: deg[v] is now min(old degree, sum of |Le \\ Lp|)
            let d = deg[v].saturating_add(ext).min(left - nv[v]);
            deg[v] = d;
            q.insert(v, d);
        }
        size[pe] = wp;
        if kept.is_empty() {
            alive[pe] = false;
        } else {
            le[pe] = kept;
        }
    }
    late.iter().for_each(|&v| push_chain(v, &chain, &mut order));
    Ok(order)
}

fn push_chain(p: usize, chain: &[usize], order: &mut Vec<usize>) {
    let mut v = p;
    while v != NONE {
        order.push(v);
        v = chain[v];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Order within 60 s of wall time (a second or so is enough; without the postponing it takes many minutes).
    fn ordered(n: usize, cols: impl Iterator<Item = Vec<usize>>) -> Vec<usize> {
        let (mut ptr, mut idx) = (vec![0], vec![]);
        for c in cols {
            idx.extend(c);
            ptr.push(idx.len());
        }
        let t = std::time::Instant::now();
        let order = min_degree(n, &ptr, &idx, &|| t.elapsed().as_secs() > 60).expect("ordered in time");
        let mut p = order.clone();
        p.sort_unstable();
        assert!(p.into_iter().eq(0..n), "a permutation");
        order
    }

    #[test]
    fn long_rows_do_not_cost_their_square() {
        let k = 250_000;
        // groups of two columns and one budget row over all of them; one more with four budget rows; an arrow
        let order = ordered(k + 1, (0..2 * k).map(|j| vec![j / 2, k]));
        assert_eq!(order[k], k, "the long row comes last");
        ordered(k + 4, (0..k).map(|j| vec![j, k, k + 1, k + 2, k + 3]));
        ordered(300_001, (0..300_000).map(|j| vec![j, 300_000]));
        // a chain beside the budget row: the pivots have other neighbours too
        ordered(k + 1, (0..k - 1).map(|j| vec![j, j + 1, k]));
    }

    /// Rows a, b, c = 0, 1, 2 lie in the column with p = 3 and in one with four more rows (4 to 7); y = 8 lies in one with q = 9 and in one with
    /// five more (10 to 14). By hand: q has 1 neighbour, then p has 3; then a, b, c are one supervariable with 4 others, and y, 4 to 7 and
    /// 10 to 14 have at least 5.
    #[test]
    fn the_order_by_hand() {
        let order = ordered(15, [vec![0, 1, 2, 3], (0..3).chain(4..8).collect(), vec![8, 9], [8].into_iter().chain(10..15).collect()].into_iter());
        let mut group = order[2..5].to_vec();
        group.sort_unstable();
        assert_eq!((&order[..2], &group[..]), (&[9, 3][..], &[0, 1, 2][..]));
    }

    /// The starting degrees of 4001 rows in one column read 4000 entries each, 16 million in all: `cancel` is asked about every
    /// million, not every 1024 rows.
    #[test]
    fn starting_degrees_ask_often_enough() {
        let asked = std::cell::Cell::new(0);
        let idx: Vec<usize> = (0..4001).collect();
        min_degree(4001, &[0, 4001], &idx, &|| { asked.set(asked.get() + 1); false }).expect("an order");
        assert!(asked.get() >= 15, "{}", asked.get());
    }
}
