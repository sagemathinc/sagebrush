//! Sparse LDL' with a fixed pivot order: elimination tree, relaxed supernodes, multifrontal factorisation.
//! For matrices whose pivots have known signs (positive definite, quasidefinite). No pivoting.

use crate::kernel::{update, Pack};
use crate::order::amd;
use crate::poll::Poll;

const NONE: usize = usize::MAX;
const PANEL: usize = 48;
/// A pivot below this part of the terms it was computed from is only rounding error.
const NOISE: f64 = 1e-14;

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Fail {
    Cancelled,
    /// Numbers needed (at least).
    Memory(usize),
    /// Pivot (in elimination order) that isn't positive after correction by its sign; only in strict mode.
    Pivot(usize),
}

/// The part that depends on the pattern only.
pub struct Symbolic {
    pub n: usize,
    /// perm[k] = original index of pivot k.
    pub perm: Vec<usize>,
    /// Supernode s has the columns first[s]..first[s+1].
    first: Vec<usize>,
    /// Row indices of each front: its own columns, then the rows below.
    rows: Vec<Vec<usize>>,
    /// Parent of each supernode that has one.
    parent: Vec<usize>,
    /// Position of the update rows in the parent's front.
    rel: Vec<Vec<usize>>,
    /// Start of each panel in the factor.
    start: Vec<usize>,
    /// Where each input entry goes.
    slot: Vec<usize>,
    pub factor_len: usize,
    pub nnz_l: usize,
    pub flops: f64,
}

/// Numbers held at one time, and the most so far.
#[derive(Default)]
struct Held {
    now: usize,
    most: usize,
}

impl Held {
    fn more(&mut self, k: usize) {
        self.now = self.now.saturating_add(k);
        self.most = self.most.max(self.now);
    }
    fn less(&mut self, k: usize) {
        self.now = self.now.saturating_sub(k);
    }
}

pub struct Numeric {
    pub l: Vec<f64>,
    pub d: Vec<f64>,
    /// Pivots replaced because rounding had destroyed their sign.
    pub lifted: usize,
}

/// The elimination order and the supernodes: everything whose size is proportional to the pattern.
struct Tree {
    perm: Vec<usize>,
    /// inv[perm[k]] = k
    inv: Vec<usize>,
    /// The neighbours of index i are ind[ptr[i]..ptr[i + 1]].
    ptr: Vec<usize>,
    ind: Vec<u32>,
    first: Vec<usize>,
    /// The supernode of each pivot.
    group: Vec<usize>,
    /// Size of each front: its columns and the rows below.
    front: Vec<usize>,
    parent: Vec<usize>,
}

impl Tree {
    /// `entries`: positions (i, j) of one triangle, diagonal included, in any order; no position twice.
    /// `wait[i]`: eliminate i after one of its neighbours (see `amd`).
    /// `cap`: limit for the entries of L, where the count ends.
    fn new(n: usize, entries: &[(u32, u32)], wait: &[bool], cap: usize, stop: &Poll) -> Result<Tree, Fail> {
        // the neighbours of each index
        let mut ptr = vec![0usize; n + 1];
        for &(i, j) in entries.iter().filter(|e| e.0 != e.1) {
            ptr[i as usize] += 1;
            ptr[j as usize] += 1;
        }
        let mut sum = 0;
        for p in &mut ptr {
            sum += std::mem::replace(p, sum);
        }
        if stop.tick(entries.len()) {
            return Err(Fail::Cancelled);
        }
        let mut ind = vec![0u32; sum];
        let mut at = ptr.clone();
        for part in entries.chunks(1 << 20) {
            for &(i, j) in part.iter().filter(|e| e.0 != e.1) {
                for (a, b) in [(i as usize, j), (j as usize, i)] {
                    ind[at[a]] = b;
                    at[a] += 1;
                }
            }
            if stop.tick(8 * part.len()) {
                return Err(Fail::Cancelled);
            }
        }
        drop(at);
        let adj = |i: usize| ind[ptr[i]..ptr[i + 1]].iter().map(|&j| j as usize);
        let order = amd(&ptr, &ind, wait, stop).ok_or(Fail::Cancelled)?;
        let mut inv = vec![0usize; n];
        for (k, &i) in order.iter().enumerate() {
            inv[i] = k;
        }
        // elimination tree with path compression
        let mut parent = vec![NONE; n];
        let mut anc = vec![NONE; n];
        for k in 0..n {
            if stop.tick(64 + 8 * (ptr[order[k] + 1] - ptr[order[k]])) {
                return Err(Fail::Cancelled);
            }
            for j in adj(order[k]) {
                let mut i = inv[j];
                while i < k {
                    let a = anc[i];
                    if a == k {
                        break;
                    }
                    anc[i] = k;
                    if a == NONE {
                        parent[i] = k;
                        break;
                    }
                    i = a;
                }
            }
        }
        // postorder
        let mut head = vec![NONE; n];
        let mut next = vec![NONE; n];
        let mut roots = Vec::new();
        for k in (0..n).rev() {
            if parent[k] == NONE {
                roots.push(k);
            } else {
                next[k] = head[parent[k]];
                head[parent[k]] = k;
            }
        }
        let mut post = Vec::with_capacity(n);
        let mut stack = Vec::new();
        while let Some(r) = roots.pop() {
            stack.push(r);
            while let Some(&t) = stack.last() {
                if head[t] == NONE {
                    post.push(t);
                    stack.pop();
                } else {
                    let c = head[t];
                    head[t] = next[c];
                    stack.push(c);
                }
            }
        }
        let mut newpos = vec![0usize; n];
        for (k, &o) in post.iter().enumerate() {
            newpos[o] = k;
        }
        let perm: Vec<usize> = post.iter().map(|&k| order[k]).collect();
        let par: Vec<usize> = post.iter().map(|&k| if parent[k] == NONE { NONE } else { newpos[parent[k]] }).collect();
        for (k, &i) in perm.iter().enumerate() {
            inv[i] = k;
        }
        // column counts from the row subtrees
        let mut count = vec![1usize; n];
        let mut mark = vec![NONE; n];
        let mut nnz_l = n;
        for k in 0..n {
            let before = nnz_l;
            mark[k] = k;
            for j in adj(perm[k]) {
                let mut i = inv[j];
                if i > k {
                    continue;
                }
                while i != NONE && mark[i] != k {
                    count[i] += 1;
                    nnz_l += 1;
                    mark[i] = k;
                    i = par[i];
                }
            }
            if stop.tick(64 + 4 * (nnz_l - before + ptr[perm[k] + 1] - ptr[perm[k]])) {
                return Err(Fail::Cancelled);
            }
            if nnz_l > cap {
                return Err(Fail::Memory(nnz_l));
            }
        }
        if stop.tick(128 * n) {
            return Err(Fail::Cancelled);
        }
        // supernodes: (first column, width, front size, entries that are not padding)
        let mut sn: Vec<(usize, usize, usize, usize)> = Vec::new();
        for j in 0..n {
            if let Some(s) = sn.last_mut() {
                if par[j - 1] == j && count[j - 1] == count[j] + 1 {
                    s.1 += 1;
                    s.3 += count[j];
                    continue;
                }
            }
            sn.push((j, 1, count[j], count[j]));
        }
        let mut merged: Vec<(usize, usize, usize, usize)> = Vec::new();
        for mut s in sn {
            while let Some(&c) = merged.last() {
                let up = par[s.0 - 1];
                if up == NONE || up >= s.0 + s.1 {
                    break;
                }
                let (w, f, nz) = (c.1 + s.1, c.1 + s.2, c.3 + s.3);
                let all = w * f - w * (w - 1) / 2;
                let pad = all.saturating_sub(nz) as f64 / all as f64;
                // measured: RESULTS.md
                let limit = match w {
                    0..=8 => 0.6,
                    9..=32 => 0.25,
                    _ => 0.05,
                };
                if pad > limit {
                    break;
                }
                s = (c.0, w, f, nz);
                merged.pop();
            }
            merged.push(s);
        }
        let ns = merged.len();
        let mut group = vec![0usize; n];
        let mut first = Vec::with_capacity(ns + 1);
        for (s, m) in merged.iter().enumerate() {
            first.push(m.0);
            group[m.0..m.0 + m.1].fill(s);
        }
        first.push(n);
        let front = merged.iter().map(|m| m.2).collect();
        // the first row below a front belongs to the parent of its last column
        let parent = (0..ns).map(|s| par[first[s + 1] - 1]).map(|p| if p == NONE { NONE } else { group[p] }).collect();
        Ok(Tree { perm, inv, ptr, ind, first, group, front, parent })
    }

    /// The numbers that `Symbolic::factor` holds at once, L and the stack of updates, and the row indices of all fronts.
    fn size(&self) -> (usize, usize) {
        let ns = self.front.len();
        let width = |s: usize| self.first[s + 1] - self.first[s];
        let below = |s: usize| self.front[s] - width(s);
        // the same steps as `factor`: which updates are held at once
        let mut held = Held::default();
        let mut up = vec![0usize; ns];
        let mut wait = vec![0usize; ns];
        let (mut len, mut rows) = (0usize, 0usize);
        for s in 0..ns {
            len = len.saturating_add(width(s).saturating_mul(self.front[s]));
            rows = rows.saturating_add(self.front[s]);
            let u = below(s);
            let full = u.saturating_mul(u);
            if up[s] == 0 {
                up[s] = full;
                held.more(full);
            }
            held.less(std::mem::take(&mut wait[s]));
            if u > 0 {
                let p = self.parent[s];
                let room = below(p).saturating_mul(below(p));
                wait[p] = wait[p].saturating_add(up[s]);
                if wait[p] > room {
                    if up[p] == 0 {
                        up[p] = room;
                        held.more(room);
                    }
                    held.less(std::mem::take(&mut wait[p]));
                }
            }
        }
        (len.saturating_add(held.most), rows)
    }
}

/// The numbers that the factorisation of this pattern holds at once, and the row indices of its fronts: what `Symbolic::new` counts,
/// found in memory proportional to `entries`. More than `cap` entries of L: their number so far, at least.
pub fn size(n: usize, entries: &[(u32, u32)], wait: &[bool], cap: usize, stop: &Poll) -> Option<(usize, usize)> {
    match Tree::new(n, entries, wait, cap, stop) {
        Ok(t) => Some(t.size()),
        Err(Fail::Memory(k)) => Some((k, 0)),
        Err(_) => None,
    }
}

impl Symbolic {
    /// The arguments of `Tree::new`; `cap`: limit for the numbers held at once by the factor and the stack of updates.
    pub fn new(n: usize, entries: &[(u32, u32)], wait: &[bool], cap: usize, stop: &Poll) -> Result<Symbolic, Fail> {
        let tree = Tree::new(n, entries, wait, cap, stop)?;
        let (need, _) = tree.size();
        if need > cap {
            return Err(Fail::Memory(need));
        }
        let Tree { perm, inv, ptr, ind, first, group, front, parent } = tree;
        let ns = front.len();
        let adj = |i: usize| ind[ptr[i]..ptr[i + 1]].iter().map(|&j| j as usize);
        let mut mark = vec![NONE; n];
        // rows of the fronts
        let mut rows: Vec<Vec<usize>> = Vec::with_capacity(ns);
        let mut children = vec![Vec::new(); ns];
        for s in 0..ns {
            let (a, b) = (first[s], first[s + 1]);
            let mut below = Vec::new();
            for k in a..b {
                for j in adj(perm[k]) {
                    let i = inv[j];
                    if i >= b && mark[i] != s {
                        mark[i] = s;
                        below.push(i);
                    }
                }
            }
            for &c in &children[s] {
                let c: usize = c;
                let r: &Vec<usize> = &rows[c];
                for &i in &r[first[c + 1] - first[c]..] {
                    if i >= b && mark[i] != s {
                        mark[i] = s;
                        below.push(i);
                    }
                }
            }
            below.sort_unstable();
            if let Some(&r) = below.first() {
                children[group[r]].push(s);
            }
            let mut r: Vec<usize> = (a..b).collect();
            r.extend(below);
            let work: usize = (a..b).map(|k| ptr[perm[k] + 1] - ptr[perm[k]]).sum::<usize>() + children[s].iter().map(|&c: &usize| rows[c].len()).sum::<usize>();
            if stop.tick(512 + 8 * (work + r.len())) {
                return Err(Fail::Cancelled);
            }
            rows.push(r);
        }
        // positions, sizes, flops
        let mut start = Vec::with_capacity(ns + 1);
        let mut rel = vec![Vec::new(); ns];
        let mut len = 0usize;
        let mut flops = 0f64;
        let mut nnz_l = 0usize;
        let mut pos = vec![0usize; n];
        for s in 0..ns {
            let w = first[s + 1] - first[s];
            let f = rows[s].len();
            start.push(len);
            len = len.saturating_add(w.saturating_mul(f));
            nnz_l += w * f - w * (w - 1) / 2;
            for (p, &i) in rows[s].iter().enumerate() {
                pos[i] = p;
            }
            for &c in &children[s] {
                let cw = first[c + 1] - first[c];
                rel[c] = rows[c][cw..].iter().map(|&i| pos[i]).collect();
            }
            for k in 0..w {
                let r = (f - k) as f64;
                flops += r * r;
            }
        }
        start.push(len);
        let mut slot = Vec::with_capacity(entries.len());
        for (k, &(i, j)) in entries.iter().enumerate() {
            if k % 1024 == 0 && stop.tick(1 << 15) {
                return Err(Fail::Cancelled);
            }
            let (i, j) = (i as usize, j as usize);
            let (a, b) = (inv[i].min(inv[j]), inv[i].max(inv[j]));
            let s = group[a];
            let r = &rows[s];
            // present by construction; binary search because the rows are sorted
            let p = r.binary_search(&b).unwrap_or(0);
            slot.push(start[s] + (a - first[s]) * r.len() + p);
        }
        Ok(Symbolic { n, perm, first, rows, parent, rel, start, slot, factor_len: len, nnz_l, flops })
    }

    /// `values` in the order of `entries`; `sign[i]` = +1 or -1, the sign expected of the pivot of original index i.
    /// `reg` = [for negative pivots, for positive ones] is added (with that sign) to every pivot. Strict: stop at the first pivot that is not positive (after the sign and `reg`).
    pub fn factor(&self, values: &[f64], sign: &[f64], reg: [f64; 2], strict: bool, num: &mut Numeric, stop: &Poll) -> Result<(), Fail> {
        num.l.clear();
        num.l.resize(self.factor_len, 0.0);
        num.d.clear();
        num.d.resize(self.n, 0.0);
        num.lifted = 0;
        for (&p, &v) in self.slot.iter().zip(values) {
            num.l[p] += v;
        }
        let ns = self.rows.len();
        let mut upd: Vec<Vec<f64>> = vec![Vec::new(); ns];
        // for each diagonal entry, the sum of the sizes of everything added to it: its rounding error is a few 1e-16 of that
        let mut mag = vec![0.0f64; self.n];
        let mut pack = Pack::default();
        // updates of finished children that are not yet in their parent, and how many numbers they hold
        let mut wait: Vec<(Vec<usize>, usize)> = vec![(Vec::new(), 0); ns];
        if stop.tick(self.factor_len) {
            return Err(Fail::Cancelled);
        }
        for s in 0..ns {
            let a = self.first[s];
            let w = self.first[s + 1] - a;
            let f = self.rows[s].len();
            let u = f - w;
            if stop.tick(256) {
                return Err(Fail::Cancelled);
            }
            for k in 0..w {
                mag[a + k] += num.l[self.start[s] + k * f + k].abs();
            }
            if upd[s].is_empty() {
                upd[s] = vec![0.0; u * u];
            }
            if self.gather(s, &mut wait[s], &mut upd, &mut num.l, stop) {
                return Err(Fail::Cancelled);
            }
            let mut up = std::mem::take(&mut upd[s]);
            let panel = &mut num.l[self.start[s]..self.start[s + 1]];
            let mut k0 = 0;
            while k0 < w {
                let k1 = (k0 + PANEL).min(w);
                for k in k0..k1 {
                    if stop.tick((k1 - k) * (f - k)) {
                        return Err(Fail::Cancelled);
                    }
                    let (left, right) = panel.split_at_mut((k + 1) * f);
                    let col = &mut left[k * f..];
                    let sg = sign[self.perm[a + k]];
                    let reg = if sg < 0.0 { reg[0] } else { reg[1] };
                    let mut p = sg * col[k] + reg;
                    if strict {
                        num.d[a + k] = p;
                        if p.is_nan() || p <= 0.0 {
                            return Err(Fail::Pivot(a + k));
                        }
                    } else {
                        // below the rounding error of the subtractions that led here: the value means nothing
                        let floor = NOISE * mag[a + k];
                        if p.is_nan() || p < reg.max(floor) {
                            p = reg.max(floor);
                            num.lifted += 1;
                        }
                    }
                    let d = sg * p;
                    num.d[a + k] = d;
                    let inv = 1.0 / d;
                    for x in &mut col[k + 1..] {
                        *x *= inv;
                    }
                    if !strict {
                        for (&i, &x) in self.rows[s][k + 1..].iter().zip(&col[k + 1..]) {
                            mag[i] += x * x * p;
                        }
                    }
                    col[k] = 1.0;
                    for (t, c2) in right.chunks_exact_mut(f).take(k1 - k - 1).enumerate() {
                        let j = k + 1 + t;
                        let g = col[j] * d;
                        if g != 0.0 {
                            for (x, &v) in c2[j..].iter_mut().zip(&col[j..]) {
                                *x -= g * v;
                            }
                        }
                    }
                }
                let d = &num.d[a + k0..a + k1];
                let (done, rest) = panel.split_at_mut(k1 * f);
                let lp = &done[k0 * f..];
                if k1 < w {
                    if update(&mut rest[k1..], f, f - k1, w - k1, lp, f, k1, d, &mut pack, stop) {
                        return Err(Fail::Cancelled);
                    }
                }
                if u > 0 {
                    if update(&mut up, u, u, u, lp, f, w, d, &mut pack, stop) {
                        return Err(Fail::Cancelled);
                    }
                }
                k0 = k1;
            }
            upd[s] = up;
            if u > 0 {
                // the updates of many children can be far larger than their parent: then they are added now
                let p = self.parent[s];
                let pu = self.rows[p].len() - (self.first[p + 1] - self.first[p]);
                wait[p].0.push(s);
                wait[p].1 += u * u;
                if wait[p].1 > pu * pu {
                    if upd[p].is_empty() {
                        upd[p] = vec![0.0; pu * pu];
                    }
                    if self.gather(p, &mut wait[p], &mut upd, &mut num.l, stop) {
                        return Err(Fail::Cancelled);
                    }
                }
            }
        }
        Ok(())
    }

    /// Adds the waiting updates to the front of p: its panel in `l` and its own update. `true`: cancelled.
    fn gather(&self, p: usize, wait: &mut (Vec<usize>, usize), upd: &mut [Vec<f64>], l: &mut [f64], stop: &Poll) -> bool {
        let w = self.first[p + 1] - self.first[p];
        let f = self.rows[p].len();
        let u = f - w;
        let mut up = std::mem::take(&mut upd[p]);
        let panel = &mut l[self.start[p]..self.start[p + 1]];
        wait.1 = 0;
        for c in std::mem::take(&mut wait.0) {
            let cu = std::mem::take(&mut upd[c]);
            let rel = &self.rel[c];
            let m = rel.len();
            if stop.tick(m * m) {
                return true;
            }
            for (j, &pj) in rel.iter().enumerate() {
                let src = &cu[j * m + j..(j + 1) * m];
                if pj < w {
                    let col = &mut panel[pj * f..(pj + 1) * f];
                    for (&pi, &v) in rel[j..].iter().zip(src) {
                        col[pi] += v;
                    }
                } else {
                    let col = &mut up[(pj - w) * u..(pj - w + 1) * u];
                    for (&pi, &v) in rel[j..].iter().zip(src) {
                        col[pi - w] += v;
                    }
                }
            }
        }
        upd[p] = up;
        false
    }

    /// Solves L D L' x = b in place; `work` has length n.
    pub fn solve(&self, num: &Numeric, b: &mut [f64], work: &mut [f64]) {
        for (x, &i) in work.iter_mut().zip(&self.perm) {
            *x = b[i];
        }
        let ns = self.rows.len();
        for s in 0..ns {
            let a = self.first[s];
            let w = self.first[s + 1] - a;
            let f = self.rows[s].len();
            let panel = &num.l[self.start[s]..self.start[s + 1]];
            for (k, col) in panel.chunks_exact(f).enumerate() {
                let v = work[a + k];
                if v != 0.0 {
                    for (x, &c) in work[a + k + 1..a + w].iter_mut().zip(&col[k + 1..w]) {
                        *x -= c * v;
                    }
                    for (&i, &c) in self.rows[s][w..].iter().zip(&col[w..]) {
                        work[i] -= c * v;
                    }
                }
            }
        }
        for (x, &d) in work.iter_mut().zip(&num.d) {
            *x /= d;
        }
        for s in (0..ns).rev() {
            self.back(num, s, self.first[s + 1], work);
        }
        for (&x, &i) in work.iter().zip(&self.perm) {
            b[i] = x;
        }
    }

    /// Backward substitution with the columns of supernode s below `end`.
    fn back(&self, num: &Numeric, s: usize, end: usize, x: &mut [f64]) {
        let a = self.first[s];
        let w = self.first[s + 1] - a;
        let f = self.rows[s].len();
        let panel = &num.l[self.start[s]..self.start[s + 1]];
        for k in (0..end - a).rev() {
            let col = &panel[k * f..(k + 1) * f];
            let mut t = x[a + k];
            for (&c, &v) in col[k + 1..w].iter().zip(&x[a + k + 1..a + w]) {
                t -= c * v;
            }
            for (&i, &c) in self.rows[s][w..].iter().zip(&col[w..]) {
                t -= c * x[i];
            }
            x[a + k] = t;
        }
    }

    /// After `Fail::Pivot(k)`: v = L^-T e_k in the original order, with v'Mv = the pivot k (without exact arithmetic: nearly).
    pub fn negative_direction(&self, num: &Numeric, k: usize) -> Vec<f64> {
        let mut x = vec![0.0; self.n];
        x[k] = 1.0;
        let mut s = self.first.partition_point(|&a| a <= k) - 1;
        self.back(num, s, k, &mut x);
        while s > 0 {
            s -= 1;
            self.back(num, s, self.first[s + 1], &mut x);
        }
        let mut v = vec![0.0; self.n];
        for (&t, &i) in x.iter().zip(&self.perm) {
            v[i] = t;
        }
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn random_quasidefinite() {
        let mut s = 7u64;
        let mut r = move || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 33) as f64 / (1u64 << 31) as f64
        };
        for trial in 0..200 {
            let n = 1 + (r() * 90.0) as usize;
            let dens = [0.01, 0.05, 0.2, 0.9][trial % 4];
            let neg = (r() * n as f64) as usize;
            let sign: Vec<f64> = (0..n).map(|i| if i < neg { -1.0 } else { 1.0 }).collect();
            let mut e = Vec::new();
            let mut v = Vec::new();
            let mut m = vec![vec![0.0; n]; n];
            for j in 0..n {
                for i in 0..j {
                    if r() < dens {
                        let mut t = 2.0 * r() - 1.0;
                        if sign[i] == sign[j] {
                            t *= 0.5;
                        }
                        m[i][j] = t;
                        m[j][i] = t;
                        // either triangle is allowed
                        e.push(if r() < 0.5 { (i as u32, j as u32) } else { (j as u32, i as u32) });
                        v.push(t);
                    }
                }
            }
            for i in 0..n {
                let t: f64 = (0..n).filter(|&j| sign[j] == sign[i]).map(|j| m[i][j].abs()).sum::<f64>() + 0.1;
                m[i][i] = sign[i] * t;
                e.push((i as u32, i as u32));
                v.push(m[i][i]);
            }
            let sy = Symbolic::new(n, &e, &vec![false; n], 1 << 30, &Poll::new(&|| false)).unwrap();
            // the count without the fronts is that of the fronts
            let (all, rows) = size(n, &e, &vec![false; n], 1 << 30, &Poll::new(&|| false)).unwrap();
            assert!(all >= sy.factor_len && rows == sy.rows.iter().map(Vec::len).sum::<usize>());
            let mut num = Numeric { l: vec![], d: vec![], lifted: 0 };
            sy.factor(&v, &sign, [0.0; 2], false, &mut num, &Poll::new(&|| false)).unwrap();
            assert_eq!(num.lifted, 0);
            let x0: Vec<f64> = (0..n).map(|_| r() - 0.5).collect();
            let mut b: Vec<f64> = (0..n).map(|i| (0..n).map(|j| m[i][j] * x0[j]).sum()).collect();
            sy.solve(&num, &mut b, &mut vec![0.0; n]);
            for i in 0..n {
                assert!((b[i] - x0[i]).abs() < 1e-9, "{trial} {n} {i} {} {}", b[i], x0[i]);
            }
        }
    }
    #[test]
    fn negative_direction_and_caps() {
        // tridiagonal, indefinite only through the last pivots
        let n = 60;
        let mut e = Vec::new();
        let mut v = Vec::new();
        for i in 0..n {
            e.push((i as u32, i as u32));
            v.push(1.9);
            if i > 0 {
                e.push((i as u32 - 1, i as u32));
                v.push(-1.0);
            }
        }
        let sy = Symbolic::new(n, &e, &vec![false; n], 1 << 20, &Poll::new(&|| false)).unwrap();
        let mut num = Numeric { l: vec![], d: vec![], lifted: 0 };
        let Err(Fail::Pivot(k)) = sy.factor(&v, &vec![1.0; n], [0.0; 2], true, &mut num, &Poll::new(&|| false)) else { panic!() };
        let x = sy.negative_direction(&num, k);
        let q: f64 = (0..n).map(|i| 1.9 * x[i] * x[i] - if i > 0 { 2.0 * x[i] * x[i - 1] } else { 0.0 }).sum();
        assert!((q - num.d[k]).abs() < 1e-10 && q < 0.0);
        assert!(matches!(Symbolic::new(n, &e, &vec![false; n], 50, &Poll::new(&|| false)), Err(Fail::Memory(_))));
        assert!(matches!(Symbolic::new(n, &e, &vec![false; n], 1 << 20, &{ let p = Poll::new(&|| true); p.ask(); p }), Err(Fail::Cancelled)));
    }
}
