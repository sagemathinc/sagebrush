//! Sparse symmetric indefinite factorisation `S A S = L D L'` with 1x1 and 2x2 pivots, and its inertia.
//!
//! Multifrontal: a minimum degree ordering, one dense front per group of pivots, threshold pivoting inside
//! the front, and pivots that fail the threshold test are delayed to the parent front. At a root every
//! column is fully summed, so nothing is left there except entries that are zero to rounding; those are
//! counted as zero eigenvalues. A dense matrix gives one front, which is then an ordinary dense LDL'.

use std::collections::{BTreeMap, BTreeSet};

/// Why a factorisation was not made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LdlError {
    /// An index out of range, or lists of different lengths.
    BadInput,
    /// More entries at one time than the limit allows.
    TooLarge,
    /// A value that is NaN or infinite, given or by overflow on the way.
    NonFinite,
    /// The cancel check said stop.
    Cancelled,
}

/// Numbers of positive, negative and zero eigenvalues.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Inertia {
    pub pos: usize,
    pub neg: usize,
    pub zero: usize,
}

struct Front {
    piv: Vec<usize>,
    rows: Vec<usize>,
    children: Vec<usize>,
    /// Entries of A assembled here: their numbers in the caller's list.
    entries: Vec<usize>,
}

/// The ordering and the fronts for one pattern; reusable for any values.
pub struct Symbolic {
    n: usize,
    ri: Vec<usize>,
    ci: Vec<usize>,
    /// In an order where children come before their parent.
    fronts: Vec<Front>,
    /// The place of each index in the elimination order.
    when: Vec<usize>,
    predicted: usize,
    peak: usize,
    max_entries: usize,
}

/// A contribution block waiting for its parent: indices (the first `nd` are delayed pivots, the others in
/// elimination order), the lower triangle by columns, the largest term subtracted so far.
struct Waiting {
    idx: Vec<usize>,
    nd: usize,
    v: Vec<f64>,
    grown: f64,
}

/// The union of two blocks' index lists, if one block for both takes no more room than the two.
fn union(a: (&[usize], usize), b: (&[usize], usize), when: &[usize]) -> Option<(Vec<usize>, usize)> {
    let mut u: Vec<usize> = Vec::with_capacity(a.0.len().max(b.0.len()));
    u.extend_from_slice(&a.0[..a.1]);
    u.extend_from_slice(&b.0[..b.1]);
    let (ra, rb) = (&a.0[a.1..], &b.0[b.1..]);
    let (mut i, mut j) = (0, 0);
    while i < ra.len() || j < rb.len() {
        let (x, y) = (ra.get(i).map_or(usize::MAX, |&g| when[g]), rb.get(j).map_or(usize::MAX, |&g| when[g]));
        u.push(if x <= y { ra[i] } else { rb[j] });
        i += usize::from(x <= y);
        j += usize::from(y <= x);
    }
    let sq = |n: usize| n.saturating_mul(n);
    (sq(u.len()) <= sq(a.0.len()).saturating_add(sq(b.0.len()))).then_some((u, a.1 + b.1))
}

/// Add a block to the lower triangle `a` (f by f) of a matrix in which index g has place pos[g].
fn scatter(a: &mut [f64], f: usize, pos: &[usize], idx: &[usize], v: &[f64]) {
    let m = idx.len();
    let loc: Vec<usize> = idx.iter().map(|&g| pos[g]).collect();
    let run = loc.windows(2).all(|w| w[1] == w[0] + 1);
    for (q, &j) in loc.iter().enumerate() {
        let col = &v[q * m + q..(q + 1) * m];
        if run {
            for (x, y) in a[j * f + j..].iter_mut().zip(col) {
                *x += y;
            }
        } else {
            for (&i, y) in loc[q..].iter().zip(col) {
                a[i.max(j) + i.min(j) * f] += y;
            }
        }
    }
}

impl Symbolic {
    /// Analyse an `n` by `n` symmetric pattern given as a list of positions in one triangle (either one;
    /// a position given twice is summed; give each off-diagonal pair once).
    ///
    /// `zero_diag[i]` marks rows whose diagonal is zero or tiny (constraints): they are ordered after at
    /// least one neighbour. The last `border` indices are treated as dense and eliminated last.
    /// `max_entries` bounds the numbers held at one time while factorising: the factor, the front being
    /// eliminated and the contribution blocks that wait. The bound is tested here for the case that no pivot is
    /// delayed, and in `factor` before every allocation.
    pub fn new(n: usize, ri: &[usize], ci: &[usize], zero_diag: &[bool], border: usize, max_entries: usize) -> Result<Symbolic, LdlError> {
        Symbolic::with_cancel(n, ri, ci, zero_diag, border, max_entries, &mut || false)
    }

    /// The same with a cancel check, asked for while the ordering is made (about 1 s for a million entries).
    pub fn with_cancel(n: usize, ri: &[usize], ci: &[usize], zero_diag: &[bool], border: usize, max_entries: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Symbolic, LdlError> {
        if ri.len() != ci.len() || zero_diag.len() != n || border > n || ri.iter().chain(ci).any(|&i| i >= n) {
            return Err(LdlError::BadInput);
        }
        let nn = n - border;
        let mut adj: Vec<Vec<usize>> = vec![Vec::new(); nn];
        for (&i, &j) in ri.iter().zip(ci) {
            if i != j && i < nn && j < nn {
                adj[i].push(j);
                adj[j].push(i);
            }
        }
        for a in adj.iter_mut() {
            a.sort_unstable();
            a.dedup();
        }
        // ---- minimum degree with elements (a quotient graph) and approximate degrees
        let mut elems: Vec<Vec<usize>> = vec![Vec::new(); nn];
        let mut members: Vec<Vec<usize>> = vec![Vec::new(); nn];
        let mut alive_el = vec![false; nn];
        let mut done = vec![false; nn];
        let mut key: Vec<usize> = (0..nn).map(|i| adj[i].len() + if zero_diag[i] { nn } else { 0 }).collect();
        let mut queue: BTreeSet<(usize, usize)> = (0..nn).map(|i| (key[i], i)).collect();
        let mut mark = vec![usize::MAX; nn];
        let mut wst = vec![usize::MAX; nn];
        let mut w = vec![0usize; nn];
        let mut order = Vec::with_capacity(nn);
        let mut structs: Vec<Vec<usize>> = Vec::with_capacity(nn);
        let mut total = 0usize;
        let mut work = 0usize;
        while let Some((_, p)) = queue.pop_first() {
            if work > 1 << 20 {
                work = 0;
                if cancel() {
                    return Err(LdlError::Cancelled);
                }
            }
            let step = order.len();
            done[p] = true;
            mark[p] = step;
            let mut lp = Vec::new();
            for &j in &adj[p] {
                if !done[j] && mark[j] != step {
                    mark[j] = step;
                    lp.push(j);
                }
            }
            for e in std::mem::take(&mut elems[p]) {
                if alive_el[e] {
                    alive_el[e] = false;
                    for j in std::mem::take(&mut members[e]) {
                        if !done[j] && mark[j] != step {
                            mark[j] = step;
                            lp.push(j);
                        }
                    }
                }
            }
            adj[p] = Vec::new();
            for &i in &lp {
                elems[i].retain(|&e| alive_el[e]);
                work += 8 + elems[i].len() + adj[i].len();
                for &e in &elems[i] {
                    if wst[e] != step {
                        wst[e] = step;
                        w[e] = members[e].len();
                    }
                    w[e] -= 1;
                }
            }
            for &i in &lp {
                adj[i].retain(|&j| mark[j] != step && !done[j]);
                let mut d = adj[i].len() + lp.len() - 1;
                for &e in &elems[i] {
                    if w[e] == 0 {
                        alive_el[e] = false; // (inside the new element)
                    } else {
                        d += w[e];
                    }
                }
                elems[i].retain(|&e| alive_el[e]);
                elems[i].push(p);
                queue.remove(&(key[i], i));
                key[i] = d.min(nn);
                queue.insert((key[i], i));
            }
            alive_el[p] = true;
            total = total.saturating_add(1 + lp.len() + border);
            if total > max_entries {
                return Err(LdlError::TooLarge);
            }
            members[p] = lp.clone();
            order.push(p);
            structs.push(lp);
        }
        // ---- the tree, and fronts: a child joins its parent where that adds few zeros
        let mut when: Vec<usize> = (0..n).collect();
        for (k, &p) in order.iter().enumerate() {
            when[p] = k;
        }
        let nodes = nn + usize::from(border > 0);
        let mut piv: Vec<Vec<usize>> = order.iter().map(|&p| vec![p]).collect();
        let mut nrow: Vec<usize> = structs.iter().map(|s| s.len() + border).collect();
        if border > 0 {
            piv.push((nn..n).collect());
            nrow.push(0);
            structs.push(Vec::new());
        }
        let mut parent = vec![usize::MAX; nodes];
        for k in 0..nn {
            parent[k] = structs[k].iter().map(|&j| when[j]).min().unwrap_or(if border > 0 { nn } else { usize::MAX });
        }
        let mut zeros = vec![0usize; nodes];
        let mut into: Vec<usize> = (0..nodes).collect();
        for k in 0..nodes {
            let q = parent[k];
            if q == usize::MAX {
                continue;
            }
            let (np, nr, pq, rq) = (piv[k].len(), nrow[k], piv[q].len(), nrow[q]);
            let extra = np * (pq + rq).saturating_sub(nr);
            let z = zeros[k] + zeros[q] + extra;
            let tot = (np + pq) * (np + pq + 2 * rq + 1) / 2;
            if extra == 0 || (np + pq + rq <= 24 && z * 2 <= tot) || z * 12 <= tot {
                into[k] = q;
                zeros[q] = z;
                let mut a = std::mem::take(&mut piv[k]);
                a.append(&mut piv[q]);
                piv[q] = a;
            }
        }
        // (parents have larger numbers: resolve from the top)
        for k in (0..nodes).rev() {
            if into[k] != k {
                into[k] = into[into[k]];
            }
        }
        let mut kids: Vec<Vec<usize>> = vec![Vec::new(); nodes];
        let mut roots = Vec::new();
        for k in 0..nodes {
            if into[k] == k {
                match parent[k] {
                    usize::MAX => roots.push(k),
                    q => kids[into[q]].push(k),
                }
            }
        }
        // ---- brothers with the same rows go into one front, up to SAME pivots: n leaves on m common rows would each
        // move an m by m block
        const SAME: usize = 32;
        for q in 0..nodes {
            if kids[q].len() < 2 {
                continue;
            }
            let mut first: BTreeMap<Vec<usize>, usize> = BTreeMap::new();
            for k in std::mem::take(&mut kids[q]) {
                let mut key = structs[k].clone();
                key.sort_unstable();
                match first.get(&key) {
                    Some(&f) if key.len() > SAME && piv[f].len() + piv[k].len() <= SAME => {
                        let mut p = std::mem::take(&mut piv[k]);
                        piv[f].append(&mut p);
                        let mut c = std::mem::take(&mut kids[k]);
                        kids[f].append(&mut c);
                        into[k] = f;
                    }
                    _ => {
                        first.insert(key, k);
                        kids[q].push(k);
                    }
                }
            }
        }
        for k in 0..nodes {
            into[k] = into[into[k]];
        }
        // ---- children first (depth first, so few contribution blocks wait)
        let mut post = Vec::new();
        let mut stack: Vec<(usize, usize)> = Vec::new();
        for &r in &roots {
            stack.push((r, 0));
            while let Some((k, c)) = stack.pop() {
                if c < kids[k].len() {
                    stack.push((k, c + 1));
                    stack.push((kids[k][c], 0));
                } else {
                    post.push(k);
                }
            }
        }
        let mut num = vec![usize::MAX; nodes];
        for (a, &k) in post.iter().enumerate() {
            num[k] = a;
        }
        let mut fronts = Vec::with_capacity(post.len());
        let mut predicted = 0usize;
        for &k in &post {
            let mut rows = std::mem::take(&mut structs[k]);
            if k < nn {
                rows.extend(nn..n);
            }
            rows.sort_unstable_by_key(|&g| when[g]);
            predicted = predicted.saturating_add(piv[k].len().saturating_mul(piv[k].len() + rows.len()));
            fronts.push(Front { piv: std::mem::take(&mut piv[k]), rows, children: kids[k].iter().map(|&c| num[c]).collect(), entries: Vec::new() });
        }
        // ---- the most that is held at one time: the same steps as in `factor`, with index lists only
        let sq = |n: usize| n.saturating_mul(n);
        let (mut held, mut peak) = (0usize, 0usize);
        let mut wait: Vec<Vec<Vec<usize>>> = (0..fronts.len()).map(|_| Vec::new()).collect();
        let mut up = vec![usize::MAX; fronts.len()];
        for (a, fr) in fronts.iter().enumerate() {
            for &c in &fr.children {
                up[c] = a;
            }
        }
        for (a, fr) in fronts.iter().enumerate() {
            let (np, f) = (fr.piv.len(), fr.piv.len() + fr.rows.len());
            peak = peak.max(held.saturating_add(sq(f)));
            held -= std::mem::take(&mut wait[a]).iter().map(|w| sq(w.len())).sum::<usize>();
            if up[a] != usize::MAX {
                let mut new = fr.rows.clone();
                peak = peak.max(held.saturating_add(sq(f)).saturating_add(sq(new.len())));
                held = held.saturating_add(np * f).saturating_add(sq(new.len()));
                let list = &mut wait[up[a]];
                if let Some((u, _)) = list.last().and_then(|o| union((o, 0), (&new, 0), &when)) {
                    let old = list.pop().map_or(0, |o| o.len());
                    if u.len() > old.max(new.len()) {
                        peak = peak.max(held.saturating_add(sq(u.len())));
                    }
                    held = held.saturating_add(sq(u.len())) - sq(old) - sq(new.len());
                    new = u;
                }
                list.push(new);
            } else {
                held = held.saturating_add(np * f);
            }
            if peak.max(held) > max_entries {
                return Err(LdlError::TooLarge);
            }
        }
        let mut home = vec![0usize; n];
        for i in 0..n {
            home[i] = if i < nn { when[i] } else { nn };
        }
        for (e, (&i, &j)) in ri.iter().zip(ci).enumerate() {
            let k = into[home[i].min(home[j])];
            fronts[num[k]].entries.push(e);
        }
        Ok(Symbolic { n, ri: ri.to_vec(), ci: ci.to_vec(), fronts, when, predicted, peak, max_entries })
    }

    /// Entries the factor will hold if no pivot is delayed.
    pub fn predicted_entries(&self) -> usize {
        self.predicted
    }
    /// The most numbers held at one time while factorising if no pivot is delayed.
    pub fn peak_entries(&self) -> usize {
        self.peak
    }

    /// Factorise the matrix with these values (in the order of the pattern's list). `u` in (0, 0.5] is the
    /// pivot threshold.
    pub fn factor(&self, vals: &[f64], u: f64, cancel: &mut dyn FnMut() -> bool) -> Result<Factor, LdlError> {
        if vals.len() != self.ri.len() {
            return Err(LdlError::BadInput);
        }
        if vals.iter().any(|v| !v.is_finite()) {
            return Err(LdlError::NonFinite);
        }
        let u = if u > 0.0 && u <= 0.5 { u } else { 0.01 };
        // ---- equilibration (Ruiz's iteration on the largest entry of each row); a congruence keeps the inertia
        let mut s = vec![1.0f64; self.n];
        let mut r = vec![0.0f64; self.n];
        for _ in 0..12 {
            r.fill(0.0);
            for ((&i, &j), &v) in self.ri.iter().zip(&self.ci).zip(vals) {
                let a = (v.abs() * s[i]) * s[j];
                r[i] = r[i].max(a);
                r[j] = r[j].max(a);
            }
            let mut worst = 0.0f64;
            for i in 0..self.n {
                if r[i] > 0.0 && r[i].is_finite() {
                    worst = worst.max((r[i] - 1.0).abs());
                    s[i] = (s[i] / r[i].sqrt()).clamp(1e-150, 1e150);
                }
            }
            if worst < 0.1 {
                break;
            }
        }
        let mut pos = vec![usize::MAX; self.n];
        let mut blocks: Vec<Block> = Vec::with_capacity(self.fronts.len());
        let mut wait: Vec<Vec<Waiting>> = (0..self.fronts.len()).map(|_| Vec::new()).collect();
        let mut up = vec![usize::MAX; self.fronts.len()];
        for (a, fr) in self.fronts.iter().enumerate() {
            for &c in &fr.children {
                up[c] = a;
            }
        }
        let mut held = 0usize; // numbers in `blocks` and `wait`
        let room = |held: usize, n: usize| match n.checked_mul(n).and_then(|v| v.checked_add(held)) {
            Some(v) if v <= self.max_entries => Ok(()),
            _ => Err(LdlError::TooLarge),
        };
        let mut inertia = Inertia::default();
        let mut stored = 0usize;
        let mut delayed = 0usize;
        let mut work = 0usize;
        for (a_no, fr) in self.fronts.iter().enumerate() {
            // ---- the front's index list: fully summed first
            let mut idx: Vec<usize> = Vec::new();
            let below = std::mem::take(&mut wait[a_no]);
            for w in &below {
                idx.extend_from_slice(&w.idx[..w.nd]);
            }
            idx.extend_from_slice(&fr.piv);
            let nfs = idx.len();
            idx.extend_from_slice(&fr.rows);
            let f = idx.len();
            work += f * f;
            if work > 1 << 16 {
                work = 0;
                if cancel() {
                    return Err(LdlError::Cancelled);
                }
            }
            room(held, f)?;
            for (k, &g) in idx.iter().enumerate() {
                pos[g] = k;
            }
            let mut a = vec![0.0f64; f * f];
            for &e in &fr.entries {
                let (gi, gj) = (self.ri[e], self.ci[e]);
                let (i, j) = (pos[gi], pos[gj]);
                a[i.max(j) + i.min(j) * f] += vals[e] * s[gi] * s[gj];
            }
            let mut grown = 1.0f64; // (the scaled matrix's entries are at most about 1)
            for w in below {
                grown = grown.max(w.grown);
                held -= w.v.len();
                work += w.v.len();
                scatter(&mut a, f, &pos, &w.idx, &w.v);
            }
            // (at a root a pivot with threshold 1/2 always exists: SPEC.md, "Pivots")
            let u = if f == nfs { 0.5 } else { u };
            let (npiv, d, e2) = eliminate(&mut a, f, nfs, &mut idx, u, &mut grown, &mut inertia, cancel)?;
            let root = f == nfs;
            // (an overflow would be lost in the comparisons above: it must not pass as a factorisation)
            if d.iter().chain(&a[..npiv * f]).any(|v| !v.is_finite()) || !grown.is_finite() {
                return Err(LdlError::NonFinite);
            }
            let mut new = None;
            if root {
                // (what is left was no larger than rounding, or it isn't finite)
                if (npiv..f).any(|q| a[q * f + q..(q + 1) * f].iter().any(|v| !v.is_finite())) {
                    return Err(LdlError::NonFinite);
                }
                inertia.zero += nfs - npiv;
            } else {
                delayed += nfs - npiv;
                let m = f - npiv;
                room(held + f * f, m)?;
                let mut cb = vec![0.0f64; m * m];
                for q in 0..m {
                    cb[q * m + q..(q + 1) * m].copy_from_slice(&a[(npiv + q) * f + npiv + q..(npiv + q + 1) * f]);
                }
                if cb.iter().any(|v| !v.is_finite()) {
                    return Err(LdlError::NonFinite);
                }
                new = Some(Waiting { idx: idx[npiv..].to_vec(), nd: nfs - npiv, v: cb, grown });
            }
            stored += npiv * f;
            a.truncate(npiv * f);
            a.shrink_to_fit();
            held += npiv * f;
            // ---- blocks for the same parent are added up as they come, so few wait
            if let Some(mut w) = new {
                held += w.v.len();
                let list = &mut wait[up[a_no]];
                if let Some((u, nd)) = list.last().and_then(|o| union((&o.idx, o.nd), (&w.idx, w.nd), &self.when)) {
                    if let Some(mut o) = list.pop() {
                        for (k, &g) in u.iter().enumerate() {
                            pos[g] = k;
                        }
                        let n = u.len();
                        work += n * n;
                        if n == w.idx.len() && o.nd == 0 {
                            std::mem::swap(&mut o, &mut w);
                        }
                        let both = o.v.len() + w.v.len();
                        if n == o.idx.len() && w.nd == 0 {
                            scatter(&mut o.v, n, &pos, &w.idx, &w.v);
                            o.grown = o.grown.max(w.grown);
                            w = o;
                        } else {
                            room(held, n)?;
                            let mut v = vec![0.0f64; n * n];
                            scatter(&mut v, n, &pos, &o.idx, &o.v);
                            scatter(&mut v, n, &pos, &w.idx, &w.v);
                            w = Waiting { idx: u, nd, v, grown: o.grown.max(w.grown) };
                        }
                        held = held + w.v.len() - both;
                    }
                }
                list.push(w);
            }
            blocks.push(Block { idx, npiv, l: a, d, e: e2 });
        }
        Ok(Factor { n: self.n, s, blocks, inertia, stored, delayed })
    }
}

/// Eliminate what the threshold allows among the first `nfs` columns of the lower triangle `a` (f by f, by
/// columns). Returns the number of pivots and D (diagonal, and the subdiagonal of 2x2 blocks at their first
/// column). Rows and columns are exchanged only among the first `nfs`.
#[allow(clippy::too_many_arguments)]
fn eliminate(a: &mut [f64], f: usize, nfs: usize, idx: &mut [usize], u: f64, grown: &mut f64, inertia: &mut Inertia, cancel: &mut dyn FnMut() -> bool) -> Result<(usize, Vec<f64>, Vec<f64>), LdlError> {
    let mut d = Vec::with_capacity(nfs);
    let mut e = Vec::with_capacity(nfs);
    let mut k = 0;
    let mut work = 0usize;
    // (largest |a_ij| of row and column j over i >= k except j and `skip`; and the largest fully summed one)
    let scan = |a: &[f64], k: usize, j: usize, skip: usize| -> (f64, f64, usize) {
        let (mut all, mut fs, mut r) = (0.0f64, 0.0f64, usize::MAX);
        for i in k..j {
            let v = a[j + i * f].abs();
            if i != skip && v > fs {
                fs = v;
                r = i;
            }
        }
        let col = &a[j * f..(j + 1) * f];
        for (i, v) in col.iter().enumerate().take(nfs).skip(j + 1) {
            let v = v.abs();
            if i != skip && v > fs {
                fs = v;
                r = i;
            }
        }
        for v in &col[nfs.max(j + 1)..] {
            all = all.max(v.abs());
        }
        (all.max(fs), fs, r)
    };
    'pivots: while k < nfs {
        // an entry this small may be nothing but the rounding of what was subtracted (SPEC.md, "Zero pivots")
        let zero = f64::EPSILON * *grown * f.max(10) as f64;
        let mut found = None;
        for j in k..nfs {
            work += f;
            let ajj = a[j + j * f].abs();
            let (g, _, r) = scan(a, k, j, usize::MAX);
            if ajj > zero && ajj >= u * g {
                found = Some((j, usize::MAX));
                break;
            }
            if r == usize::MAX {
                continue;
            }
            let (lo, hi) = (j.min(r), j.max(r));
            let (p, q, o) = (a[j + j * f], a[r + r * f], a[hi + lo * f]);
            let big = p.abs().max(q.abs()).max(o.abs());
            let det = p * q - o * o;
            if big > zero && det.abs() > zero * big {
                let gj = scan(a, k, j, r).0;
                let gr = scan(a, k, r, j).0;
                let lim = det.abs() / u;
                if q.abs() * gj + o.abs() * gr <= lim && o.abs() * gj + p.abs() * gr <= lim {
                    found = Some((lo, hi));
                    break;
                }
            }
        }
        let Some((p, q)) = found else { break 'pivots };
        swap(a, f, idx, k, p);
        if q == usize::MAX {
            let piv = a[k + k * f];
            if piv > 0.0 {
                inertia.pos += 1;
            } else {
                inertia.neg += 1;
            }
            d.push(piv);
            e.push(0.0);
            let (left, right) = a.split_at_mut((k + 1) * f);
            let lk = &mut left[k * f..];
            let g = lk[k + 1..f].iter().fold(0.0f64, |m, v| m.max(v.abs()));
            *grown = grown.max(g * (g / piv.abs()));
            for j in k + 1..nfs {
                let c = lk[j] / piv;
                if c != 0.0 {
                    let col = &mut right[(j - k - 1) * f..(j - k) * f];
                    for (x, y) in col[j..].iter_mut().zip(&lk[j..f]) {
                        *x -= c * *y;
                    }
                }
            }
            for x in lk[k + 1..f].iter_mut() {
                *x /= piv;
            }
            work += (nfs - k) * (f - k);
            k += 1;
        } else {
            // (q > p >= k; if q was k it has moved to p, but then p == k, so q stays where it is)
            swap(a, f, idx, k + 1, q);
            let (p11, p21, p22) = (a[k + k * f], a[k + 1 + k * f], a[k + 1 + (k + 1) * f]);
            let det = p11 * p22 - p21 * p21;
            if det < 0.0 {
                inertia.pos += 1;
                inertia.neg += 1;
            } else if p11 > 0.0 {
                inertia.pos += 2;
            } else {
                inertia.neg += 2;
            }
            d.push(p11);
            d.push(p22);
            e.push(p21);
            e.push(0.0);
            let (left, right) = a.split_at_mut((k + 2) * f);
            let (l1, l2) = left[k * f..].split_at_mut(f);
            let g1 = l1[k + 2..f].iter().fold(0.0f64, |m, v| m.max(v.abs()));
            let g2 = l2[k + 2..f].iter().fold(0.0f64, |m, v| m.max(v.abs()));
            let (c1, c2) = ((p22.abs() * g1 + p21.abs() * g2) / det.abs(), (p21.abs() * g1 + p11.abs() * g2) / det.abs());
            *grown = grown.max(c1 * g1 + c2 * g2);
            for j in k + 2..nfs {
                let (w1, w2) = (l1[j], l2[j]);
                let c1 = (p22 * w1 - p21 * w2) / det;
                let c2 = (p11 * w2 - p21 * w1) / det;
                if c1 != 0.0 || c2 != 0.0 {
                    let col = &mut right[(j - k - 2) * f..(j - k - 1) * f];
                    for ((x, y1), y2) in col[j..].iter_mut().zip(&l1[j..f]).zip(&l2[j..f]) {
                        *x -= c1 * *y1 + c2 * *y2;
                    }
                }
            }
            for (y1, y2) in l1[k + 2..f].iter_mut().zip(l2[k + 2..f].iter_mut()) {
                let (w1, w2) = (*y1, *y2);
                *y1 = (p22 * w1 - p21 * w2) / det;
                *y2 = (p11 * w2 - p21 * w1) / det;
            }
            l1[k + 1] = 0.0;
            work += 2 * (nfs - k) * (f - k);
            k += 2;
        }
        if work > 1 << 20 {
            work = 0;
            if cancel() {
                return Err(LdlError::Cancelled);
            }
        }
    }
    // ---- the rest of the front: C -= L D L', four pivots at a time
    if nfs < f && k > 0 {
        let (left, right) = a.split_at_mut(nfs * f);
        let mut w = vec![0.0f64; 4 * (f - nfs)];
        let nc = f - nfs;
        let mut p = 0;
        while p < k {
            let mut np = (k - p).min(4);
            if np == 4 && p + 4 <= k && e[p + 3] != 0.0 {
                np = 3; // (a 2x2 block stays together)
            }
            if np == 1 && e[p] != 0.0 {
                np = 2;
            }
            // w = D L' for these pivots
            let mut t = 0;
            while t < np {
                let c = p + t;
                if e[c] != 0.0 {
                    for j in 0..nc {
                        let (x, y) = (left[c * f + nfs + j], left[(c + 1) * f + nfs + j]);
                        w[4 * j + t] = d[c] * x + e[c] * y;
                        w[4 * j + t + 1] = e[c] * x + d[c + 1] * y;
                    }
                    t += 2;
                } else {
                    for j in 0..nc {
                        w[4 * j + t] = d[c] * left[c * f + nfs + j];
                    }
                    t += 1;
                }
            }
            for t in np..4 {
                for j in 0..nc {
                    w[4 * j + t] = 0.0;
                }
            }
            let l = |t: usize| -> &[f64] { &left[(p + t.min(np - 1)) * f + nfs..(p + t.min(np - 1) + 1) * f] };
            let (l0, l1, l2, l3) = (l(0), l(1), l(2), l(3));
            for j in 0..nc {
                let (w0, w1, w2, w3) = (w[4 * j], w[4 * j + 1], w[4 * j + 2], w[4 * j + 3]);
                if w0 == 0.0 && w1 == 0.0 && w2 == 0.0 && w3 == 0.0 {
                    continue;
                }
                let col = &mut right[j * f + nfs + j..(j + 1) * f];
                let m = col.len();
                let (a0, a1, a2, a3) = (&l0[j..j + m], &l1[j..j + m], &l2[j..j + m], &l3[j..j + m]);
                for i in 0..m {
                    col[i] -= w0 * a0[i] + w1 * a1[i] + w2 * a2[i] + w3 * a3[i];
                }
            }
            p += np;
            work += 4 * nc * nc;
            if work > 1 << 22 {
                work = 0;
                if cancel() {
                    return Err(LdlError::Cancelled);
                }
            }
        }
    }
    Ok((k, d, e))
}

/// Exchange rows and columns i <= j of the symmetric matrix (and rows of L to their left).
fn swap(a: &mut [f64], f: usize, idx: &mut [usize], i: usize, j: usize) {
    if i == j {
        return;
    }
    idx.swap(i, j);
    for c in 0..i {
        a.swap(i + c * f, j + c * f);
    }
    a.swap(i + i * f, j + j * f);
    for c in i + 1..j {
        a.swap(c + i * f, j + c * f);
    }
    for r in j + 1..f {
        a.swap(r + i * f, r + j * f);
    }
}

struct Block {
    idx: Vec<usize>,
    npiv: usize,
    l: Vec<f64>,
    d: Vec<f64>,
    e: Vec<f64>,
}

/// A factorisation: solve with it, or read its inertia.
pub struct Factor {
    n: usize,
    s: Vec<f64>,
    blocks: Vec<Block>,
    inertia: Inertia,
    stored: usize,
    delayed: usize,
}

impl Factor {
    pub fn inertia(&self) -> Inertia {
        self.inertia
    }
    /// Entries stored.
    pub fn entries(&self) -> usize {
        self.stored
    }
    /// How often a pivot was put off to the parent front.
    pub fn delayed(&self) -> usize {
        self.delayed
    }
    /// Solve A x = b in place (components of zero pivots are set to 0). False if the length is wrong.
    pub fn solve(&self, b: &mut [f64]) -> bool {
        if b.len() != self.n {
            return false;
        }
        for (x, s) in b.iter_mut().zip(&self.s) {
            *x *= s;
        }
        for k in &self.blocks {
            let f = k.idx.len();
            for p in 0..k.npiv {
                let v = b[k.idx[p]];
                if v != 0.0 {
                    for (l, &g) in k.l[p * f + p + 1..(p + 1) * f].iter().zip(&k.idx[p + 1..]) {
                        b[g] -= l * v;
                    }
                }
            }
            let mut p = 0;
            while p < k.npiv {
                let i = k.idx[p];
                if k.e[p] != 0.0 {
                    let j = k.idx[p + 1];
                    let (a, c, o) = (k.d[p], k.d[p + 1], k.e[p]);
                    // (scaled by the off-diagonal, against overflow)
                    let (ao, co) = (a / o, c / o);
                    let t = ao * co - 1.0;
                    let (x, y) = (b[i] / o, b[j] / o);
                    b[i] = (co * x - y) / t;
                    b[j] = (ao * y - x) / t;
                    p += 2;
                } else {
                    b[i] /= k.d[p];
                    p += 1;
                }
            }
        }
        // zero pivots: never eliminated anywhere
        let mut seen = vec![false; self.n];
        for k in &self.blocks {
            for &g in &k.idx[..k.npiv] {
                seen[g] = true;
            }
        }
        for (x, s) in b.iter_mut().zip(&seen) {
            if !s {
                *x = 0.0;
            }
        }
        for k in self.blocks.iter().rev() {
            let f = k.idx.len();
            for p in (0..k.npiv).rev() {
                let mut t = b[k.idx[p]];
                for (l, &g) in k.l[p * f + p + 1..(p + 1) * f].iter().zip(&k.idx[p + 1..]) {
                    t -= l * b[g];
                }
                b[k.idx[p]] = t;
            }
        }
        for (x, s) in b.iter_mut().zip(&self.s) {
            *x *= s;
        }
        true
    }
}
