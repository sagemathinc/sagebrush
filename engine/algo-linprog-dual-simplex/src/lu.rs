//! Sparse LU of a simplex basis with Forrest-Tomlin updates (Koberstein, Sections 5.2, 5.3.1, 5.4).
//!
//! After `factor` the column pivoted on row i is said to sit at position i, so rows and positions share one index:
//! R_k ... R_1 L^-1 B = U with U upper triangular in the order `order`. L is held as column etas, the R are the row
//! etas of the updates. L and U are kept by columns and by rows, so that all four triangular solves run the same
//! routine, driven by the nonzeros of the right-hand side.

use crate::mat::{Mat, SVec, DROP};

const NONE: u32 = u32::MAX;
/// A pivot below this (the matrix is scaled) counts as zero.
const SINGULAR: f64 = 1e-11;
/// Lists of the Markowitz search that are examined once a candidate is known.
const SEARCH: usize = 4;

/// The elimination goes on in a dense array when at least a quarter of the active part is nonzero, up to this order.
const DENSE_ORDER: usize = 3000;

/// Entries touched inside a factorisation between two calls of the cancel check: some hundredths of a second.
/// The feature `lp_poll` is for tests/search.rs.
const POLL: usize = if cfg!(feature = "lp_poll") { 7 } else { 4_000_000 };

struct Watch<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    work: usize,
}

impl Watch<'_> {
    /// Counts `work` more entries; true when the caller has to stop.
    #[inline]
    fn stop(&mut self, work: usize) -> bool {
        self.work += work;
        if self.work < POLL {
            return false;
        }
        self.work = 0;
        (self.cancel)()
    }
}

/// What the arrays of the factors may still grow by, in bytes. Each grows to at least twice its size, so that all blocks
/// it ever had add up to less than twice the last one: together they take at most twice the room, however the
/// allocator places them. An array that finds no room is left as it is and `short` is set; the caller ends the
/// factorisation or the update then.
#[derive(Clone, Debug)]
struct Room {
    left: usize,
    /// no room since the last factorisation began
    short: bool,
    ever_short: bool,
}

impl Default for Room {
    fn default() -> Room {
        Room { left: usize::MAX, short: false, ever_short: false }
    }
}

impl Room {
    /// Makes room for `more` further entries of v.
    #[inline]
    fn grow<T>(&mut self, v: &mut Vec<T>, more: usize) -> bool {
        more <= v.capacity() - v.len() || self.grow_now(v, more)
    }

    #[cold]
    fn grow_now<T>(&mut self, v: &mut Vec<T>, more: usize) -> bool {
        let size = std::mem::size_of::<T>();
        let cap = v.len().saturating_add(more).max(v.capacity().saturating_mul(2)).max(4);
        let bytes = (cap - v.capacity()).saturating_mul(size);
        if bytes > self.left || cap.saturating_mul(size) > isize::MAX as usize {
            (self.short, self.ever_short) = (true, true);
            return false;
        }
        v.reserve_exact(cap - v.len());
        self.left -= bytes;
        true
    }

    #[inline]
    fn push<T>(&mut self, v: &mut Vec<T>, x: T) {
        if self.grow(v, 1) {
            v.push(x);
        }
    }
}

/// Growable lists of (index, value) in one arena.
#[derive(Clone, Debug, Default)]
struct Lists {
    start: Vec<usize>,
    len: Vec<u32>,
    cap: Vec<u32>,
    ind: Vec<u32>,
    val: Vec<f64>,
}

impl Lists {
    /// Empty lists with room for `counts[i] + spare` entries each; the arena is used again.
    fn reset(&mut self, counts: &[u32], spare: u32, room: &mut Room) {
        self.start.clear();
        self.cap.clear();
        self.len.clear();
        self.len.resize(counts.len(), 0);
        self.start.reserve_exact(counts.len());
        self.cap.reserve_exact(counts.len());
        let mut at = 0;
        for &c in counts {
            self.start.push(at);
            self.cap.push(c + spare);
            at += (c + spare) as usize;
        }
        self.ind.clear();
        self.val.clear();
        if room.grow(&mut self.ind, at) && room.grow(&mut self.val, at) {
            self.ind.resize(at, 0);
            self.val.resize(at, 0.0);
        } else {
            self.cap.fill(0);
            self.start.fill(0);
        }
    }

    fn range(&self, i: usize) -> std::ops::Range<usize> {
        self.start[i]..self.start[i] + self.len[i] as usize
    }

    fn push(&mut self, i: usize, j: u32, v: f64, room: &mut Room) {
        if self.len[i] == self.cap[i] {
            let r = self.range(i);
            let cap = self.cap[i] * 2 + 4;
            if !(room.grow(&mut self.ind, cap as usize) && room.grow(&mut self.val, cap as usize)) {
                return;
            }
            self.start[i] = self.ind.len();
            self.cap[i] = cap;
            self.ind.extend_from_within(r.clone());
            self.val.extend_from_within(r);
            let end = self.start[i] + cap as usize;
            self.ind.resize(end, 0);
            self.val.resize(end, 0.0);
        }
        let k = self.start[i] + self.len[i] as usize;
        self.ind[k] = j;
        self.val[k] = v;
        self.len[i] += 1;
    }

    fn remove_at(&mut self, i: usize, k: usize) {
        let last = self.start[i] + self.len[i] as usize - 1;
        self.ind[k] = self.ind[last];
        self.val[k] = self.val[last];
        self.len[i] -= 1;
    }

    fn remove(&mut self, i: usize, j: u32) {
        if let Some(k) = self.range(i).find(|&k| self.ind[k] == j) {
            self.remove_at(i, k);
        }
    }
}

/// Rows or columns linked by their count of active entries.
struct Buckets {
    head: Vec<u32>,
    next: Vec<u32>,
    prev: Vec<u32>,
    count: Vec<u32>,
}

impl Buckets {
    fn new(items: usize, max: usize) -> Buckets {
        Buckets { head: vec![NONE; max + 2], next: vec![NONE; items], prev: vec![NONE; items], count: vec![NONE; items] }
    }

    fn insert(&mut self, i: usize, c: u32) {
        let h = self.head[c as usize];
        self.next[i] = h;
        self.prev[i] = NONE;
        if h != NONE {
            self.prev[h as usize] = i as u32;
        }
        self.head[c as usize] = i as u32;
        self.count[i] = c;
    }

    fn remove(&mut self, i: usize) {
        let (p, n) = (self.prev[i], self.next[i]);
        if p != NONE {
            self.next[p as usize] = n;
        } else {
            self.head[self.count[i] as usize] = n;
        }
        if n != NONE {
            self.prev[n as usize] = p;
        }
    }

    fn set(&mut self, i: usize, c: u32) {
        if self.count[i] != c {
            self.remove(i);
            self.insert(i, c);
        }
    }
}

/// Scratch of the symbolic phase.
#[derive(Clone, Debug, Default)]
struct Dfs {
    mark: Vec<u32>,
    stamp: u32,
    stack: Vec<(u32, u32)>,
    post: Vec<u32>,
}

/// What `factor` found: position i of the basis is the input position `place[i]`, or for a rank deficient basis
/// `place[i] = u32::MAX`, where the caller has to put the logical of row i; `dropped` lists the columns left over.
pub struct Factored {
    pub place: Vec<u32>,
    pub dropped: Vec<u32>,
}

#[derive(Clone, Debug, Default)]
pub struct Lu {
    m: usize,
    diag: Vec<f64>,
    l_col: Lists,
    l_row: Lists,
    u_col: Lists,
    u_row: Lists,
    /// Rows in pivot order for L (fixed) and for U (updated rows move to the end and leave NONE behind).
    l_order: Vec<u32>,
    u_order: Vec<u32>,
    u_slot: Vec<u32>,
    r_row: Vec<u32>,
    r_ptr: Vec<usize>,
    r_ind: Vec<u32>,
    r_val: Vec<f64>,
    dfs: Dfs,
    /// L^-1 a of the last `ftran_spike`, and the row eta for row `mu_row` left by `btran_unit`.
    spike: SVec,
    mu: SVec,
    mu_row: Option<usize>,
    fresh: usize,
    fill: usize,
    /// Arrays of `factor`, kept to be used again.
    rows: Lists,
    cols: Lists,
    l_new: Vec<(u32, u32, f64)>,
    u_new: Vec<(u32, u32, f64)>,
    /// Relative threshold of the pivot search.
    pub tau: f64,
    room: Room,
}

/// x[i] /= diag[i], then x[t] -= v x[i] for (t, v) in list i, over all i in an order in which every t comes after i.
fn eliminate(g: &Lists, diag: Option<&[f64]>, order: &[u32], rev: bool, x: &mut SVec, dfs: &mut Dfs) {
    let m = x.val.len();
    let step = |i: usize, val: &mut [f64]| {
        let mut p = val[i];
        if p.abs() < DROP {
            val[i] = 0.0;
            return;
        }
        if let Some(d) = diag {
            p /= d[i];
            val[i] = p;
        }
        let r = g.range(i);
        for (&t, &v) in g.ind[r.clone()].iter().zip(&g.val[r]) {
            val[t as usize] -= v * p;
        }
    };
    if x.idx.len() * 20 < m {
        // Gilbert-Peierls: a depth-first search finds the result's pattern in topological order; it is given up when
        // the pattern gets long, since the plain sweep is then cheaper.
        dfs.stamp = dfs.stamp.wrapping_add(1);
        if dfs.stamp == 0 || dfs.mark.len() != m {
            dfs.mark = vec![0; m];
            dfs.stamp = 1;
        }
        dfs.post.clear();
        dfs.stack.clear();
        let mut ok = true;
        'seeds: for &s in &x.idx {
            if dfs.mark[s as usize] == dfs.stamp {
                continue;
            }
            dfs.mark[s as usize] = dfs.stamp;
            dfs.stack.push((s, 0));
            while let Some(top) = dfs.stack.last_mut() {
                let i = top.0 as usize;
                let (mut k, len, start) = (top.1, g.len[i], g.start[i]);
                let mut child = NONE;
                while k < len {
                    let t = g.ind[start + k as usize];
                    k += 1;
                    if dfs.mark[t as usize] != dfs.stamp {
                        child = t;
                        break;
                    }
                }
                top.1 = k;
                if child == NONE {
                    dfs.post.push(i as u32);
                    dfs.stack.pop();
                } else {
                    dfs.mark[child as usize] = dfs.stamp;
                    dfs.stack.push((child, 0));
                    if (dfs.stack.len() + dfs.post.len()) * 10 > m {
                        ok = false;
                        break 'seeds;
                    }
                }
            }
        }
        if ok {
            x.idx.clear();
            for &i in dfs.post.iter().rev() {
                step(i as usize, &mut x.val);
                if x.val[i as usize] != 0.0 {
                    x.idx.push(i);
                }
            }
            return;
        }
    }
    if rev {
        for &i in order.iter().rev().filter(|&&i| i != NONE) {
            step(i as usize, &mut x.val);
        }
    } else {
        for &i in order.iter().filter(|&&i| i != NONE) {
            step(i as usize, &mut x.val);
        }
    }
    x.relist();
}

impl Lu {
    pub fn new(m: usize) -> Lu {
        Lu { m, tau: 0.1, spike: SVec::new(m), mu: SVec::new(m), ..Lu::default() }
    }

    /// The bytes that the lists of the factors may take. (The arrays by row beside them are the caller's to count.)
    pub fn set_room(&mut self, bytes: usize) {
        self.room.left = bytes;
    }

    /// Too little room for the last factorisation or an update since?
    pub fn short(&self) -> bool {
        self.room.short
    }

    pub fn ever_short(&self) -> bool {
        self.room.ever_short
    }

    pub fn updates(&self) -> usize {
        self.r_row.len()
    }

    /// More fill than three times the fresh factors.
    pub fn bloated(&self) -> bool {
        self.fill > 3 * self.fresh + self.m
    }

    /// Factors the basis whose columns are `head` (a value n + i is the logical of row i). None when `cancel` said so or
    /// when the room was too small (`short`); there are no factors then.
    pub fn factor(&mut self, a: &Mat, head: &[u32], cancel: &mut dyn FnMut() -> bool) -> Option<Factored> {
        let mut watch = Watch { cancel, work: 0 };
        self.room.short = false;
        let m = self.m;
        let mut place = vec![NONE; m];
        let mut col_row = vec![NONE; m]; // the pivot row of an input position
        let mut order: Vec<u32> = Vec::with_capacity(m);
        self.diag.clear();
        self.diag.resize(m, -1.0);
        let mut u = std::mem::take(&mut self.u_new); // row, input position, value
        let mut l = std::mem::take(&mut self.l_new); // pivot row, row, multiplier
        u.clear();
        l.clear();
        for (p, &h) in head.iter().enumerate() {
            let i = (h as usize).wrapping_sub(a.n);
            if h as usize >= a.n && place[i] == NONE {
                place[i] = p as u32;
                col_row[p] = i as u32;
                order.push(i as u32);
            }
        }
        // The remaining part by rows, with the entries in rows already pivoted going straight to U.
        let mut rcount = vec![0u32; m];
        let mut ccount = vec![0u32; m];
        for (p, &h) in head.iter().enumerate() {
            if (h as usize) < a.n {
                for (i, v) in a.iter(h as usize) {
                    if place[i] != NONE {
                        self.room.push(&mut u, (i as u32, p as u32, v));
                    } else if v != 0.0 {
                        rcount[i] += 1;
                        ccount[p] += 1;
                    }
                }
            }
        }
        let mut rows = std::mem::take(&mut self.rows);
        rows.reset(&rcount, 0, &mut self.room);
        for (p, &h) in head.iter().enumerate() {
            if ccount[p] > 0 {
                for (i, v) in a.iter(h as usize) {
                    if place[i] == NONE && v != 0.0 {
                        rows.push(i, p as u32, v, &mut self.room);
                    }
                }
            }
        }
        if self.room.short {
            return None;
        }
        // Column singletons: no elimination, the row goes to U.
        let mut queue: Vec<u32> = (0..m as u32).filter(|&p| ccount[p as usize] == 1).collect();
        while let Some(p) = queue.pop() {
            let p = p as usize;
            if ccount[p] != 1 || col_row[p] != NONE {
                continue;
            }
            let Some((i, v)) = a.iter(head[p] as usize).find(|&(i, v)| place[i] == NONE && v != 0.0) else { continue };
            if v.abs() < SINGULAR {
                continue;
            }
            self.diag[i] = v;
            place[i] = p as u32;
            col_row[p] = i as u32;
            order.push(i as u32);
            if watch.stop(a.col(head[p] as usize).0.len() + rows.len[i] as usize) {
                return None;
            }
            for k in rows.range(i) {
                let q = rows.ind[k] as usize;
                if q != p && col_row[q] == NONE {
                    self.room.push(&mut u, (i as u32, q as u32, rows.val[k]));
                    ccount[q] -= 1;
                    if ccount[q] == 1 {
                        queue.push(q as u32);
                    }
                }
            }
        }
        for i in 0..m {
            if place[i] == NONE {
                let mut k = rows.start[i];
                while k < rows.start[i] + rows.len[i] as usize {
                    if col_row[rows.ind[k] as usize] != NONE {
                        rows.remove_at(i, k);
                    } else {
                        k += 1;
                    }
                }
            }
        }
        // Row singletons: the column goes to L, nothing else changes.
        queue.extend((0..m as u32).filter(|&i| place[i as usize] == NONE && rows.len[i as usize] == 1));
        while let Some(i) = queue.pop() {
            let i = i as usize;
            if place[i] != NONE || rows.len[i] != 1 {
                continue;
            }
            let (p, v) = (rows.ind[rows.start[i]] as usize, rows.val[rows.start[i]]);
            if v.abs() < SINGULAR {
                continue;
            }
            self.diag[i] = v;
            place[i] = p as u32;
            col_row[p] = i as u32;
            order.push(i as u32);
            for (t, w) in a.iter(head[p] as usize) {
                if place[t] == NONE && w != 0.0 {
                    self.room.push(&mut l, (i as u32, t as u32, w / v));
                    if watch.stop(rows.len[t] as usize) {
                        return None;
                    }
                    rows.remove(t, p as u32);
                    if rows.len[t] == 1 {
                        queue.push(t as u32);
                    }
                }
            }
        }
        if self.room.short {
            return None;
        }
        if order.len() < m {
            self.nucleus(&mut rows, &mut place, &mut col_row, &mut order, &mut l, &mut u, &mut watch)?;
        }
        let dropped: Vec<u32> = (0..m as u32).filter(|&p| col_row[p as usize] == NONE).collect();
        if self.room.short {
            return None;
        }
        if dropped.is_empty() {
            self.assemble(order, &l, &u, &col_row, &mut watch)?;
        }
        (self.rows, self.l_new, self.u_new) = (rows, l, u);
        Some(Factored { place, dropped })
    }

    /// Markowitz elimination of what the singletons leave (threshold by rows, as in Suhl and Suhl). None: cancelled.
    #[allow(clippy::too_many_arguments)]
    fn nucleus(
        &mut self,
        rows: &mut Lists,
        place: &mut [u32],
        col_row: &mut [u32],
        order: &mut Vec<u32>,
        l: &mut Vec<(u32, u32, f64)>,
        u: &mut Vec<(u32, u32, f64)>,
        watch: &mut Watch,
    ) -> Option<()> {
        let m = self.m;
        let mut ccount = vec![0u32; m];
        let active: Vec<usize> = (0..m).filter(|&i| place[i] == NONE).collect();
        for &i in &active {
            for k in rows.range(i) {
                ccount[rows.ind[k] as usize] += 1;
            }
        }
        let mut cols = std::mem::take(&mut self.cols);
        cols.reset(&ccount, 0, &mut self.room);
        for &i in &active {
            for k in rows.range(i) {
                cols.push(rows.ind[k] as usize, i as u32, 0.0, &mut self.room);
            }
        }
        if self.room.short {
            return None;
        }
        let size = active.len();
        let mut rb = Buckets::new(m, size);
        let mut cb = Buckets::new(m, size);
        let mut rmax = vec![-1.0f64; m];
        for &i in active.iter().rev() {
            rb.insert(i, rows.len[i]);
        }
        for p in (0..m).rev() {
            if col_row[p] == NONE {
                cb.insert(p, cols.len[p]);
            }
        }
        let row_max = |rows: &Lists, rmax: &mut [f64], i: usize| {
            if rmax[i] < 0.0 {
                rmax[i] = rows.val[rows.range(i)].iter().fold(0.0, |s: f64, v| s.max(v.abs()));
            }
            rmax[i]
        };
        let mut w = vec![0.0f64; m];
        let mut hit = vec![NONE; m];
        let mut touched: Vec<u32> = Vec::new();
        for done in 0..size {
            let left = size - done;
            if left <= DENSE_ORDER && (done % 8 == 0 || left < 8) {
                let entries: usize = active.iter().filter(|&&i| place[i] == NONE).map(|&i| rows.len[i] as usize).sum();
                if entries * 4 >= left * left {
                    self.cols = cols;
                    return self.dense(rows, &active, place, col_row, order, l, u, watch);
                }
            }
            // Search
            let mut best: Option<(usize, usize, f64, u64)> = None;
            let mut seen = 0;
            'search: for c in 1..=size {
                let k = (c - 1) as u64;
                if best.is_some_and(|b| b.3 <= k * k) {
                    break;
                }
                let mut p = cb.head[c];
                while p != NONE {
                    let q = p as usize;
                    p = cb.next[q];
                    let mut work = c;
                    for e in cols.range(q) {
                        let i = cols.ind[e] as usize;
                        let cost = k * (rows.len[i] - 1) as u64;
                        if best.is_some_and(|b| b.3 < cost) {
                            continue;
                        }
                        work += rows.len[i] as usize;
                        let Some(at) = rows.range(i).find(|&at| rows.ind[at] as usize == q) else { continue };
                        let v = rows.val[at];
                        let big = v.abs();
                        if big < SINGULAR || big < self.tau * row_max(rows, &mut rmax, i) {
                            continue;
                        }
                        if best.is_none_or(|b| cost < b.3 || big > b.2.abs()) {
                            best = Some((i, q, v, cost));
                        }
                    }
                    seen += 1;
                    if watch.stop(work) {
                        return None;
                    }
                    if best.is_some_and(|b| seen >= SEARCH || b.3 <= k * k) {
                        break 'search;
                    }
                }
                let mut p = rb.head[c];
                while p != NONE {
                    let i = p as usize;
                    p = rb.next[i];
                    let limit = self.tau * row_max(rows, &mut rmax, i);
                    for at in rows.range(i) {
                        let q = rows.ind[at] as usize;
                        let v = rows.val[at];
                        let cost = k * (cols.len[q] - 1) as u64;
                        if v.abs() >= SINGULAR
                            && v.abs() >= limit
                            && best.is_none_or(|b| cost < b.3 || (cost == b.3 && v.abs() > b.2.abs()))
                        {
                            best = Some((i, q, v, cost));
                        }
                    }
                    seen += 1;
                    if watch.stop(2 * c) {
                        return None;
                    }
                    if best.is_some_and(|b| seen >= SEARCH || b.3 <= k * k) {
                        break 'search;
                    }
                }
            }
            let Some((pr, pc, v, _)) = best else { break };
            // Take the pivot row and column out
            self.diag[pr] = v;
            place[pr] = pc as u32;
            col_row[pc] = pr as u32;
            order.push(pr as u32);
            rb.remove(pr);
            cb.remove(pc);
            touched.clear();
            for at in rows.range(pr) {
                let q = rows.ind[at];
                if q as usize != pc {
                    if watch.stop(cols.len[q as usize] as usize) {
                        return None;
                    }
                    cols.remove(q as usize, pr as u32);
                    w[q as usize] = rows.val[at];
                    touched.push(q);
                    self.room.push(u, (pr as u32, q, rows.val[at]));
                }
            }
            for e in cols.range(pc) {
                let i = cols.ind[e] as usize;
                if i == pr {
                    continue;
                }
                let Some(at) = rows.range(i).find(|&at| rows.ind[at] as usize == pc) else { continue };
                if watch.stop(2 * rows.len[i] as usize + touched.len()) {
                    return None;
                }
                let mult = rows.val[at] / v;
                rows.remove_at(i, at);
                self.room.push(l, (pr as u32, i as u32, mult));
                let mut at = rows.start[i];
                while at < rows.start[i] + rows.len[i] as usize {
                    let q = rows.ind[at] as usize;
                    if w[q] != 0.0 {
                        hit[q] = i as u32;
                        let new = rows.val[at] - mult * w[q];
                        if new.abs() < DROP {
                            rows.remove_at(i, at);
                            cols.remove(q, i as u32);
                            continue;
                        }
                        rows.val[at] = new;
                    }
                    at += 1;
                }
                for &q in &touched {
                    let fill = -mult * w[q as usize];
                    if hit[q as usize] != i as u32 && fill.abs() >= DROP {
                        rows.push(i, q, fill, &mut self.room);
                        cols.push(q as usize, i as u32, 0.0, &mut self.room);
                    }
                }
                rmax[i] = -1.0;
                rb.set(i, rows.len[i]);
            }
            for &q in &touched {
                w[q as usize] = 0.0;
                hit[q as usize] = NONE;
                cb.set(q as usize, cols.len[q as usize]);
            }
            if self.room.short {
                return None;
            }
        }
        self.cols = cols;
        Some(())
    }

    /// Gaussian elimination with partial pivoting on what is left of the nucleus.
    #[allow(clippy::too_many_arguments)]
    fn dense(
        &mut self,
        rows: &Lists,
        active: &[usize],
        place: &mut [u32],
        col_row: &mut [u32],
        order: &mut Vec<u32>,
        l: &mut Vec<(u32, u32, f64)>,
        u: &mut Vec<(u32, u32, f64)>,
        watch: &mut Watch,
    ) -> Option<()> {
        let ri: Vec<usize> = active.iter().copied().filter(|&i| place[i] == NONE).collect();
        let mut local = vec![NONE; self.m];
        let mut ci: Vec<usize> = Vec::new();
        for &i in &ri {
            for &q in &rows.ind[rows.range(i)] {
                if local[q as usize] == NONE {
                    local[q as usize] = ci.len() as u32;
                    ci.push(q as usize);
                }
            }
        }
        let k = ci.len();
        let mut a: Vec<Vec<f64>> = Vec::with_capacity(ri.len());
        for &i in &ri {
            let mut r = vec![0.0; k];
            for at in rows.range(i) {
                r[local[rows.ind[at] as usize] as usize] = rows.val[at];
            }
            a.push(r);
        }
        let mut of: Vec<usize> = ri;
        let mut top = 0; // rows pivoted
        for c in 0..k {
            let Some(p) = (top..a.len()).max_by(|&x, &y| a[x][c].abs().total_cmp(&a[y][c].abs())) else { break };
            if a[p][c].abs() < SINGULAR {
                continue;
            }
            a.swap(top, p);
            of.swap(top, p);
            let (head, tail) = a.split_at_mut(top + 1);
            let pivot = &head[top];
            let v = pivot[c];
            let i = of[top];
            self.diag[i] = v;
            place[i] = ci[c] as u32;
            col_row[ci[c]] = i as u32;
            order.push(i as u32);
            if watch.stop((tail.len() + 1) * (k - c)) {
                return None;
            }
            for (t, r) in tail.iter_mut().enumerate() {
                let mult = r[c] / v;
                if mult.abs() >= DROP {
                    self.room.push(l, (i as u32, of[top + 1 + t] as u32, mult));
                    for (x, y) in r[c + 1..].iter_mut().zip(&pivot[c + 1..]) {
                        *x -= mult * y;
                    }
                }
                r[c] = 0.0;
            }
            for (t, &w) in pivot[c + 1..].iter().enumerate() {
                if w.abs() >= DROP {
                    self.room.push(u, (i as u32, ci[c + 1 + t] as u32, w));
                }
            }
            top += 1;
        }
        Some(())
    }

    /// The lists by rows and columns from the entries. None: cancelled, or no room.
    fn assemble(
        &mut self,
        order: Vec<u32>,
        l: &[(u32, u32, f64)],
        u: &[(u32, u32, f64)],
        col_row: &[u32],
        watch: &mut Watch,
    ) -> Option<()> {
        const PIECE: usize = POLL / 4;
        let (m, room) = (self.m, &mut self.room);
        let (mut a, mut b) = (vec![0u32; m], vec![0u32; m]);
        for e in l {
            a[e.0 as usize] += 1;
            b[e.1 as usize] += 1;
        }
        self.l_col.reset(&a, 0, room);
        self.l_row.reset(&b, 0, room);
        for piece in l.chunks(PIECE) {
            for &(i, j, v) in piece {
                self.l_col.push(i as usize, j, v, room);
                self.l_row.push(j as usize, i, v, room);
            }
            if watch.stop(4 * piece.len()) {
                return None;
            }
        }
        a.fill(0);
        b.fill(0);
        for e in u {
            a[e.0 as usize] += 1;
            b[col_row[e.1 as usize] as usize] += 1;
        }
        self.u_row.reset(&a, 3, room);
        self.u_col.reset(&b, 0, room);
        for piece in u.chunks(PIECE) {
            for &(i, q, v) in piece {
                let j = col_row[q as usize];
                self.u_row.push(i as usize, j, v, room);
                self.u_col.push(j as usize, i, v, room);
            }
            if watch.stop(4 * piece.len()) {
                return None;
            }
        }
        if room.short {
            return None;
        }
        self.u_slot.clear();
        self.u_slot.resize(m, 0);
        for (k, &i) in order.iter().enumerate() {
            self.u_slot[i as usize] = k as u32;
        }
        self.l_order.clone_from(&order);
        self.u_order = order;
        self.r_row.clear();
        self.r_ptr.clear();
        self.r_ptr.push(0);
        self.r_ind.clear();
        self.r_val.clear();
        self.mu_row = None;
        self.fresh = l.len() + u.len();
        self.fill = self.fresh;
        Some(())
    }

    fn ftran_l(&mut self, x: &mut SVec) {
        if !self.l_col.ind.is_empty() {
            eliminate(&self.l_col, None, &self.l_order, false, x, &mut self.dfs);
        }
        for (k, &r) in self.r_row.iter().enumerate() {
            let e = self.r_ptr[k]..self.r_ptr[k + 1];
            let s: f64 = self.r_ind[e.clone()].iter().zip(&self.r_val[e]).map(|(&i, v)| v * x.val[i as usize]).sum();
            if s.abs() >= DROP {
                x.add(r as usize, -s);
            }
        }
    }

    /// Solves B x = a in place.
    pub fn ftran(&mut self, x: &mut SVec) {
        self.ftran_l(x);
        eliminate(&self.u_col, Some(&self.diag), &self.u_order, true, x, &mut self.dfs);
    }

    /// `ftran` that keeps the spike for `update`.
    pub fn ftran_spike(&mut self, x: &mut SVec) {
        self.ftran_l(x);
        self.spike.copy_from(x);
        eliminate(&self.u_col, Some(&self.diag), &self.u_order, true, x, &mut self.dfs);
    }

    fn btran_rest(&mut self, x: &mut SVec) {
        for k in (0..self.r_row.len()).rev() {
            let p = x.val[self.r_row[k] as usize];
            if p.abs() >= DROP {
                for e in self.r_ptr[k]..self.r_ptr[k + 1] {
                    x.add(self.r_ind[e] as usize, -self.r_val[e] * p);
                }
            }
        }
        if !self.l_row.ind.is_empty() {
            eliminate(&self.l_row, None, &self.l_order, true, x, &mut self.dfs);
        } else {
            x.tidy();
        }
    }

    /// Solves B'y = c in place.
    pub fn btran(&mut self, x: &mut SVec) {
        eliminate(&self.u_row, Some(&self.diag), &self.u_order, false, x, &mut self.dfs);
        self.btran_rest(x);
    }

    /// Solves B'y = e_r and keeps the row eta that `update` needs for r: with v = U'^-1 e_r the multipliers of
    /// (5.34) are -v_j u_rr.
    pub fn btran_unit(&mut self, r: usize, x: &mut SVec) {
        x.clear();
        x.add(r, 1.0);
        eliminate(&self.u_row, Some(&self.diag), &self.u_order, false, x, &mut self.dfs);
        self.mu.copy_from(x);
        self.mu_row = Some(r);
        self.btran_rest(x);
    }

    /// Replaces the column at position r by the column of the last `ftran_spike`, whose solution had `alpha` at r.
    /// `btran_unit(r)` has to come before it. An unstable update returns false, as does one without room; new factors are
    /// needed then.
    pub fn update(&mut self, r: usize, alpha: f64) -> bool {
        if self.mu_row != Some(r) {
            return false;
        }
        let old = self.diag[r];
        let mut new = self.spike.val[r];
        let mut top = 0.0f64;
        for &i in &self.mu.idx {
            if i as usize != r {
                new += self.mu.val[i as usize] * old * self.spike.val[i as usize];
            }
        }
        for &i in &self.spike.idx {
            top = top.max(self.spike.val[i as usize].abs());
        }
        // (5.43): the new diagonal is alpha times the old one.
        if !new.is_finite() || new.abs() < 1e-11 * top || new == 0.0 || (new - alpha * old).abs() > 1e-6 * new.abs() {
            return false;
        }
        for k in self.u_row.range(r) {
            self.u_col.remove(self.u_row.ind[k] as usize, r as u32);
        }
        self.fill -= (self.u_row.len[r] + self.u_col.len[r]) as usize;
        self.u_row.len[r] = 0;
        for k in self.u_col.range(r) {
            self.u_row.remove(self.u_col.ind[k] as usize, r as u32);
        }
        self.u_col.len[r] = 0;
        for &i in &self.spike.idx {
            let v = self.spike.val[i as usize];
            if i as usize != r && v.abs() >= DROP {
                self.u_col.push(r, i, v, &mut self.room);
                self.u_row.push(i as usize, r as u32, v, &mut self.room);
                self.fill += 1;
            }
        }
        self.diag[r] = new;
        self.u_order[self.u_slot[r] as usize] = NONE;
        self.u_slot[r] = self.u_order.len() as u32;
        self.u_order.push(r as u32);
        for &i in &self.mu.idx {
            let v = -self.mu.val[i as usize] * old;
            if i as usize != r && v.abs() >= DROP {
                self.room.push(&mut self.r_ind, i);
                self.room.push(&mut self.r_val, v);
                self.fill += 1;
            }
        }
        self.r_row.push(r as u32);
        self.r_ptr.push(self.r_ind.len());
        self.mu_row = None;
        !self.room.short
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// xor64 of G. Marsaglia, Xorshift RNGs, J. Statistical Software 8 (2003), issue 14, Section 3, with its seed.
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        fn below(&mut self, n: usize) -> usize {
            (self.next() % n as u64) as usize
        }
    }

    fn random(m: usize, n: usize, per: usize, g: &mut Rng) -> Mat {
        let mut a = Mat { m, n, ptr: vec![0], ..Mat::default() };
        for _ in 0..n {
            let mut rows: Vec<u32> = (0..1 + g.below(per)).map(|_| g.below(m) as u32).collect();
            rows.sort_unstable();
            rows.dedup();
            for i in rows {
                a.ind.push(i);
                a.val.push((g.below(19) as f64 - 9.0) * 0.5 + 0.25);
            }
            a.ptr.push(a.ind.len());
        }
        a
    }

    fn times(a: &Mat, head: &[u32], x: &[f64]) -> Vec<f64> {
        let mut r = vec![0.0; a.m];
        for (p, &h) in head.iter().enumerate() {
            if h as usize >= a.n {
                r[h as usize - a.n] -= x[p];
            } else {
                for (i, v) in a.iter(h as usize) {
                    r[i] += v * x[p];
                }
            }
        }
        r
    }

    /// Factors, putting logicals where columns are dependent; returns the permuted head.
    fn factor(lu: &mut Lu, a: &Mat, mut head: Vec<u32>) -> Vec<u32> {
        for _ in 0..3 {
            let f = lu.factor(a, &head, &mut || false).unwrap();
            if f.dropped.is_empty() {
                return f.place.iter().map(|&p| head[p as usize]).collect();
            }
            let free: Vec<usize> = (0..a.m).filter(|&i| f.place[i] == NONE).collect();
            assert_eq!(free.len(), f.dropped.len());
            for (&p, i) in f.dropped.iter().zip(free) {
                head[p as usize] = (a.n + i) as u32;
            }
        }
        panic!("no basis")
    }

    #[test]
    fn solves_and_updates() {
        let mut g = Rng(88172645463325252);
        for round in 0..200 {
            let m = [1, 2, 5, 12, 40, 300][round % 6];
            let n = 2 * m;
            let a = random(m, n, 1 + round % 5, &mut g);
            let mut lu = Lu::new(m);
            let mut head = factor(&mut lu, &a, (0..m as u32).map(|j| j * 2).collect());
            for step in 0..60 {
                // both solves, for a sparse and a full right-hand side
                for full in [false, true] {
                    let mut x = SVec::new(m);
                    for i in 0..m {
                        if full || i == step % m {
                            x.add(i, 1.0 + i as f64);
                        }
                    }
                    let (b, mut y) = (x.val.clone(), x.clone());
                    lu.ftran(&mut x);
                    let r = times(&a, &head, &x.val);
                    let big = x.val.iter().fold(1.0, |s: f64, v| s.max(v.abs()));
                    for i in 0..m {
                        assert!((r[i] - b[i]).abs() < 1e-8 * big, "ftran {round} {step}: {} {}", r[i], b[i]);
                    }
                    lu.btran(&mut y);
                    let big = y.val.iter().fold(1.0, |s: f64, v| s.max(v.abs()));
                    for (p, &h) in head.iter().enumerate() {
                        let s: f64 = if h as usize >= n {
                            -y.val[h as usize - n]
                        } else {
                            a.iter(h as usize).map(|(i, v)| v * y.val[i]).sum()
                        };
                        assert!((s - b[p]).abs() < 1e-8 * big, "btran {round} {step}");
                    }
                    let mut seen = vec![false; m];
                    for &i in &x.idx {
                        assert!(!std::mem::replace(&mut seen[i as usize], true));
                    }
                    assert!((0..m).all(|i| seen[i] || x.val[i] == 0.0));
                }
                // exchange a column
                let q = g.below(n + m) as u32;
                if head.contains(&q) {
                    continue;
                }
                let mut x = SVec::new(m);
                if q as usize >= n {
                    x.add(q as usize - n, -1.0);
                } else {
                    a.iter(q as usize).for_each(|(i, v)| x.add(i, v));
                }
                lu.ftran_spike(&mut x);
                let r = (0..m).max_by(|&i, &j| x.val[i].abs().total_cmp(&x.val[j].abs())).unwrap();
                if x.val[r].abs() < 1e-3 {
                    continue;
                }
                let mut rho = SVec::new(m);
                lu.btran_unit(r, &mut rho);
                assert!(lu.update(r, x.val[r]), "update {round} {step}");
                head[r] = q;
            }
        }
    }

    #[test]
    fn dependent_columns_are_named() {
        // columns 0 and 1 are equal, column 2 is their row's neighbour
        let a = Mat { m: 3, n: 3, ptr: vec![0, 2, 4, 6], ind: vec![0, 1, 0, 1, 1, 2], val: vec![1.0, 2.0, 1.0, 2.0, 1.0, 1.0] };
        let mut lu = Lu::new(3);
        let f = lu.factor(&a, &[0, 1, 2], &mut || false).unwrap();
        assert_eq!(f.dropped.len(), 1);
        assert!(f.dropped[0] < 2);
        assert_eq!(f.place.iter().filter(|&&p| p == NONE).count(), 1);
    }

    #[test]
    fn a_wrong_pivot_is_refused() {
        let a = Mat { m: 2, n: 2, ptr: vec![0, 2, 3], ind: vec![0, 1, 0], val: vec![1.0, 1.0, 1.0] };
        let mut lu = Lu::new(2);
        lu.factor(&a, &[2, 3], &mut || false).unwrap();
        let mut rho = SVec::new(2);
        lu.btran_unit(0, &mut rho);
        let mut x = SVec::new(2);
        x.add(0, 1.0);
        lu.ftran_spike(&mut x);
        assert!(!lu.update(0, 0.5 * x.val[0]));
        assert!(lu.update(0, x.val[0]));
    }
}
