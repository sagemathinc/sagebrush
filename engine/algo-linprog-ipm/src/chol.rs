//! Supernodal left-looking Cholesky factorisation of M = A D A' + R (D, R positive diagonals), and its solves.
//!
//! Elimination tree, row subtrees, postorder, supernodes and the left-looking schedule are as described by Pothen
//! and Toledo, "Elimination structures in scientific computing", sections 1.1 and 1.2.
//!
//! The pattern work never forms A D A'. Let f(k) be the first row (in elimination order) of column k. The star
//! graph with the edges (f(k), i), i in column k, has the same filled graph as A D A' with its cliques: f(k) is
//! eliminated first among the rows of column k, and that makes them a clique. So the star, with at most nnz(A)
//! edges, gives the tree, the counts and the structure of L.

use crate::order::min_degree;
use crate::Error;
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

const NONE: usize = usize::MAX;
/// The column block of the dense factorisation inside a supernode.
const NB: usize = 48;
/// The widest supernode (wider ones are split, so that a cancel request is seen soon and updates stay in cache).
const MAX_WIDTH: usize = 192;
/// Below this many multiplications an update runs in plain loops instead of the packed product.
const SMALL_PRODUCT: usize = 6000;
/// A pivot that is not above this fraction of its diagonal entry before elimination is rounding noise (the row
/// depends on earlier ones, or nearly): it is replaced, and the noise below it by zeros. The factor is then only
/// close to that of M, which conjugate gradients make up for. The new pivot is that fraction (right for a nearly
/// dependent row) or, with `drop`, HUGE, which sets the row's unknown to 0 (right for a dependent one).
const PIVOT_TOL: f64 = 1e-13;
const HUGE: f64 = 1e100;
/// Rows read in the analysis between two questions whether to cancel.
const ASK: usize = 1 << 20;

/// A limit in bytes, cut to what one array can have at most: with a 32-bit `usize` a cap can be above that.
pub fn addressable(cap: usize) -> usize {
    cap.min(isize::MAX as usize)
}

/// The structure of L and the permuted A, for one pattern of A.
pub struct Chol {
    n: usize,
    perm: Vec<usize>,
    // A with rows renumbered by the elimination order, sorted in each column; `src` gives an entry's old place
    aptr: Vec<usize>,
    aidx: Vec<usize>,
    aval: Vec<f64>,
    // the rows' entries: places in aidx, with the end of their column
    rptr: Vec<usize>,
    rpos: Vec<(usize, usize, usize)>, // (place, end of the column, column)
    sptr: Vec<usize>,                 // first column of each supernode
    s_of: Vec<usize>,
    rowptr: Vec<usize>,
    rows: Vec<usize>,
    lptr: Vec<usize>,
    l: Vec<f64>,
    kern: Kernel,
    scratch: Vec<f64>,
    temp: Vec<f64>,
    pack: Vec<f64>,
    /// pivots replaced in the last factorisation
    #[cfg_attr(not(test), allow(dead_code))]
    pub replaced: usize,
}

impl Chol {
    /// Number of stored entries of L (with the zeros that supernodes store).
    pub fn lnz(&self) -> usize {
        self.l.len()
    }

    /// Order and analyse. A is n x (ptr.len() - 1) by columns, entries distinct. The memory of the factor and of
    /// its work space is computed first; above `cap` bytes the answer is `Error::TooLarge` and nothing of that
    /// size has been allocated.
    pub fn analyse(n: usize, ptr: &[usize], idx: &[usize], val: &[f64], cap: usize, cancel: &dyn Fn() -> bool) -> Result<Chol, Error> {
        let nc = ptr.len().saturating_sub(1);
        let cap = addressable(cap);
        let (perm, inv, star, parent, count) = ordered(n, ptr, idx, cap, cancel)?;
        let ask = || if cancel() { Err(Error::Cancelled) } else { Ok(()) };

        let (sptr, ..) = supernodes(&parent, &count);
        let ns = sptr.len() - 1;
        let mut s_of = vec![0usize; n];
        for s in 0..ns {
            for j in sptr[s]..sptr[s + 1] {
                s_of[j] = s;
            }
        }
        // the supernodes' rows: own columns, then the union of the star's rows and the children's rows
        let mut rowptr = vec![0usize];
        let mut rows: Vec<usize> = Vec::new();
        let mut lptr = vec![0usize];
        let mut mark = vec![NONE; n];
        let mut kids: Vec<Vec<usize>> = vec![Vec::new(); ns];
        let (mut lnz, mut temp, mut pack) = (0usize, 0usize, 0usize);
        let mut asked = 0;
        for s in 0..ns {
            // (a supernode's rows are read once here and once by its parent)
            if s & 255 == 0 || rows.len() - asked > ASK {
                asked = rows.len();
                if cancel() {
                    return Err(Error::Cancelled);
                }
            }
            let (f, e) = (sptr[s], sptr[s + 1]);
            let start = rows.len();
            rows.extend(f..e);
            for j in f..e {
                mark[j] = s;
            }
            for j in f..e {
                for &i in star.below(j) {
                    if mark[i] != s {
                        mark[i] = s;
                        rows.push(i);
                    }
                }
            }
            for c in std::mem::take(&mut kids[s]) {
                for t in rowptr[c] + (sptr[c + 1] - sptr[c])..rowptr[c + 1] {
                    let i = rows[t];
                    if mark[i] != s {
                        mark[i] = s;
                        rows.push(i);
                    }
                }
            }
            rows[start + (e - f)..].sort_unstable();
            let nr = rows.len() - start;
            if nr > e - f {
                kids[s_of[rows[start + e - f]]].push(s);
            }
            rowptr.push(rows.len());
            lnz = nr.checked_mul(e - f).and_then(|x| lnz.checked_add(x)).ok_or(Error::TooLarge)?;
            lptr.push(lnz);
            // the largest update this supernode sends: its rows below, times those that fall in one supernode
            let mut p = start + (e - f);
            while p < rows.len() {
                let end = sptr[s_of[rows[p]] + 1];
                let mut q = p;
                while q < rows.len() && rows[q] < end {
                    q += 1;
                }
                temp = temp.max((rows.len() - p).saturating_mul(q - p));
                pack = pack.max((q - p).saturating_mul(e - f));
                p = q;
            }
            pack = pack.max(MAX_WIDTH.min(e - f) * NB);
            let room = lnz.saturating_add(temp).saturating_add(pack).saturating_add(scratch_len()).saturating_add(rows.len());
            // (as a count, so that a cap of usize::MAX doesn't let an overflowed size pass)
            if room > cap / 8 {
                return Err(Error::TooLarge);
            }
        }
        ask()?;
        // A in the new numbering
        let mut aidx = Vec::with_capacity(idx.len());
        let mut aval = Vec::with_capacity(idx.len());
        let mut tmp: Vec<(usize, f64)> = Vec::new();
        let mut rptr = vec![0usize; n + 1];
        for k in 0..nc {
            tmp.clear();
            tmp.extend((ptr[k]..ptr[k + 1]).map(|t| (inv[idx[t]], val[t])));
            tmp.sort_unstable_by_key(|x| x.0);
            for &(i, v) in &tmp {
                aidx.push(i);
                aval.push(v);
                rptr[i + 1] += 1;
            }
        }
        for i in 0..n {
            rptr[i + 1] += rptr[i];
        }
        ask()?;
        let mut fill = rptr.clone();
        let mut rpos = vec![(0, 0, 0); aidx.len()];
        for k in 0..nc {
            for t in ptr[k]..ptr[k + 1] {
                let i = aidx[t];
                rpos[fill[i]] = (t, ptr[k + 1], k);
                fill[i] += 1;
            }
        }
        Ok(Chol {
            n,
            perm,
            aptr: ptr.to_vec(),
            aidx,
            aval,
            rptr,
            rpos,
            sptr,
            s_of,
            rowptr,
            rows,
            lptr,
            l: vec![0.0; lnz],
            kern: Kernel::selected(),
            scratch: vec![0.0; scratch_len()],
            temp: vec![0.0; temp],
            pack: vec![0.0; pack],
            replaced: 0,
        })
    }

    /// Factor M = A diag(d) A' + diag(reg) (reg in A's own row numbering), M's diagonal times 1 + share. `drop`: see PIVOT_TOL. False if a non-finite number came up.
    pub fn factor(&mut self, d: &[f64], reg: &[f64], share: f64, drop: bool, cancel: &dyn Fn() -> bool) -> Result<bool, Error> {
        let ns = self.sptr.len() - 1;
        self.replaced = 0;
        let mut head = vec![NONE; ns];
        let mut link = vec![NONE; ns];
        let mut at = vec![0usize; ns];
        let mut map = vec![0usize; self.n];
        let mut diag = Vec::with_capacity(MAX_WIDTH);
        debug_assert_eq!(self.aptr.len(), d.len() + 1);
        for s in 0..ns {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let (f, e) = (self.sptr[s], self.sptr[s + 1]);
            let nc = e - f;
            let rs = &self.rows[self.rowptr[s]..self.rowptr[s + 1]];
            let nr = rs.len();
            for (t, &i) in rs.iter().enumerate() {
                map[i] = t;
            }
            let (done, rest) = self.l.split_at_mut(self.lptr[s]);
            let panel = &mut rest[..nr * nc];
            panel.fill(0.0);
            diag.clear();
            for (j, col) in (f..e).zip(panel.chunks_exact_mut(nr)) {
                for &(p, end, k) in &self.rpos[self.rptr[j]..self.rptr[j + 1]] {
                    let t = d[k] * self.aval[p];
                    for (&i, &a) in self.aidx[p..end].iter().zip(&self.aval[p..end]) {
                        col[map[i]] += t * a;
                    }
                }
                col[j - f] += reg[self.perm[j]];
                col[j - f] *= 1.0 + share;
                diag.push(col[j - f]);
            }
            // the updates of earlier supernodes with rows among f..e
            let mut k = head[s];
            let mut work = 0usize;
            while k != NONE {
                let after = link[k];
                let kr = &self.rows[self.rowptr[k]..self.rowptr[k + 1]];
                let (kn, kw, p) = (kr.len(), self.sptr[k + 1] - self.sptr[k], at[k]);
                let mut q = p;
                while q < kn && kr[q] < e {
                    q += 1;
                }
                let (h, w) = (kn - p, q - p);
                let size = h.saturating_mul(w).saturating_mul(kw); // (h w kw can pass 2^32)
                work = work.saturating_add(size);
                if work > 1 << 22 {
                    work = 0;
                    if cancel() {
                        return Err(Error::Cancelled);
                    }
                }
                let lk = &done[self.lptr[k]..self.lptr[k + 1]];
                let temp = &mut self.temp[..h * w];
                if size <= SMALL_PRODUCT {
                    temp.fill(0.0);
                    for src in lk.chunks_exact(kn) {
                        for (jj, t) in temp.chunks_exact_mut(h).enumerate() {
                            let m = src[p + jj];
                            if m != 0.0 {
                                for (o, &v) in t[jj..].iter_mut().zip(&src[p + jj..]) {
                                    *o += m * v;
                                }
                            }
                        }
                    }
                } else {
                    let pack = &mut self.pack[..w * kw];
                    for (c, src) in lk.chunks_exact(kn).enumerate() {
                        for jj in 0..w {
                            pack[c + jj * kw] = src[p + jj];
                        }
                    }
                    let ok = match (Mat::new(&lk[p..], h, kw, kn), Mat::new(pack, kw, w, kw)) {
                        (Some(a), Some(b)) => self.kern.gemm_cols(&a, &b, temp, h, 0, w, &mut self.scratch),
                        _ => false,
                    };
                    if !ok {
                        return Ok(false);
                    }
                }
                for (jj, t) in temp.chunks_exact(h).enumerate() {
                    let col = &mut panel[(kr[p + jj] - f) * nr..][..nr];
                    for (&i, &v) in kr[p + jj..].iter().zip(&t[jj..]) {
                        col[map[i]] -= v;
                    }
                }
                if q < kn {
                    at[k] = q;
                    let t = self.s_of[kr[q]];
                    link[k] = head[t];
                    head[t] = k;
                }
                k = after;
            }
            match dense(panel, nr, nc, &diag, drop, self.kern, &mut self.pack, &mut self.scratch) {
                Some(r) => self.replaced += r,
                None => return Ok(false),
            }
            if nr > nc {
                at[s] = nc;
                let t = self.s_of[rs[nc]];
                link[s] = head[t];
                head[t] = s;
            }
        }
        Ok(true)
    }

    /// Solve with the last factor, in place.
    pub fn solve(&self, b: &mut [f64], work: &mut Vec<f64>) {
        work.clear();
        work.extend(self.perm.iter().map(|&i| b[i]));
        let x = &mut work[..];
        let ns = self.sptr.len() - 1;
        for s in 0..ns {
            let (f, rs) = (self.sptr[s], &self.rows[self.rowptr[s]..self.rowptr[s + 1]]);
            for (j, col) in self.l[self.lptr[s]..self.lptr[s + 1]].chunks_exact(rs.len()).enumerate() {
                let t = x[f + j] / col[j];
                x[f + j] = t;
                if t != 0.0 {
                    for (&i, &v) in rs[j + 1..].iter().zip(&col[j + 1..]) {
                        x[i] -= t * v;
                    }
                }
            }
        }
        for s in (0..ns).rev() {
            let (f, rs) = (self.sptr[s], &self.rows[self.rowptr[s]..self.rowptr[s + 1]]);
            for (j, col) in self.l[self.lptr[s]..self.lptr[s + 1]].chunks_exact(rs.len()).enumerate().rev() {
                let mut t = x[f + j];
                for (&i, &v) in rs[j + 1..].iter().zip(&col[j + 1..]) {
                    t -= v * x[i];
                }
                x[f + j] = t / col[j];
            }
        }
        for (t, &i) in self.perm.iter().enumerate() {
            b[i] = work[t];
        }
    }
}

/// The Cholesky factorisation of a supernode's panel (nr x nc by columns, the triangle on top), by blocks of NB
/// columns. Returns the number of replaced pivots, or None for a non-finite pivot.
#[allow(clippy::too_many_arguments)]
fn dense(panel: &mut [f64], nr: usize, nc: usize, diag: &[f64], drop: bool, kern: Kernel, pack: &mut [f64], scratch: &mut [f64]) -> Option<usize> {
    let mut replaced = 0;
    let mut b = 0;
    while b < nc {
        let e = (b + NB).min(nc);
        for j in b..e {
            let (left, right) = panel.split_at_mut(j * nr);
            let col = &mut right[..nr];
            for src in left[b * nr..].chunks_exact(nr) {
                let m = src[j];
                if m != 0.0 {
                    for (o, &v) in col[j..].iter_mut().zip(&src[j..]) {
                        *o -= m * v;
                    }
                }
            }
            let p = col[j];
            if !p.is_finite() {
                return None;
            }
            let least = PIVOT_TOL * diag[j];
            if p > least && p > f64::MIN_POSITIVE {
                let r = p.sqrt();
                col[j] = r;
                for v in &mut col[j + 1..] {
                    *v /= r;
                }
            } else {
                replaced += 1;
                col[j] = if least > f64::MIN_POSITIVE && !drop { least.sqrt() } else { HUGE };
                col[j + 1..].fill(0.0);
            }
        }
        if e < nc {
            let (left, right) = panel.split_at_mut(e * nr);
            let (w, k) = (nc - e, e - b);
            let left = &left[b * nr..];
            let pack = &mut pack[..w * k];
            for (c, src) in left.chunks_exact(nr).enumerate() {
                for jj in 0..w {
                    pack[c + jj * k] = src[e + jj];
                }
            }
            let (a, t) = (Mat::new(&left[e..], nr - e, k, nr)?, Mat::new(pack, k, w, k)?);
            if !kern.gemm_update(&a, &t, &mut right[e..], nr, scratch) {
                return None;
            }
        }
        b = e;
    }
    Some(replaced)
}

/// The elimination order, its inverse, and in that numbering the star graph, the tree and the entries of each column of L.
/// `Error::TooLarge` as soon as L has more than cap / 8 entries.
#[allow(clippy::type_complexity)]
fn ordered(n: usize, ptr: &[usize], idx: &[usize], cap: usize, cancel: &dyn Fn() -> bool) -> Result<(Vec<usize>, Vec<usize>, Star, Vec<usize>, Vec<usize>), Error> {
    let order = min_degree(n, ptr, idx, cancel)?;
    let ask = || if cancel() { Err(Error::Cancelled) } else { Ok(()) };
    ask()?;
    let mut inv = vec![0usize; n];
    for (t, &v) in order.iter().enumerate() {
        inv[v] = t;
    }
    // tree of the ordered pattern, then a postorder of it (same fill), then everything in that numbering
    let star = Star::new(n, ptr, idx, &inv);
    let parent = star.tree();
    let post = postorder(&parent);
    let mut perm = vec![0usize; n];
    for (t, &v) in post.iter().enumerate() {
        perm[t] = order[v];
    }
    for (t, &v) in perm.iter().enumerate() {
        inv[v] = t;
    }
    ask()?;
    let star = Star::new(n, ptr, idx, &inv);
    let parent = star.tree();
    let count = star.counts(&parent, cap / 8, cancel)?;
    Ok((perm, inv, star, parent, count))
}

/// The bytes [`Chol::analyse`] asks for with this pattern, or a little more: found without the supernodes' rows, so in memory
/// linear in A.  `Error::TooLarge` if no memory of this address space holds them.  And the multiplications of one
/// factorisation: half the sum of the squares of the columns' entries.
pub fn room(n: usize, ptr: &[usize], idx: &[usize], cancel: &dyn Fn() -> bool) -> Result<(usize, f64), Error> {
    let (_, _, _, parent, count) = ordered(n, ptr, idx, addressable(usize::MAX), cancel)?;
    let (sptr, _, tops) = supernodes(&parent, &count);
    let work = 0.5 * count.iter().map(|&k| k as f64 * k as f64).sum::<f64>();
    let (mut all, mut temp, mut pack) = (0usize, 0usize, 0usize);
    for (w, &nr) in sptr.windows(2).zip(&tops) {
        let nc = w[1] - w[0];
        let below = nr - nc;
        // (its entries and its rows' numbers; of its rows below at most MAX_WIDTH fall in one supernode)
        all = nr.checked_mul(nc + 1).and_then(|x| all.checked_add(x)).ok_or(Error::TooLarge)?;
        temp = temp.max(below.saturating_mul(below.min(MAX_WIDTH)));
        pack = pack.max(below.min(MAX_WIDTH) * nc).max(nc * NB);
    }
    let all = all.saturating_add(temp).saturating_add(pack).saturating_add(scratch_len()).saturating_mul(8);
    if all > addressable(usize::MAX) { Err(Error::TooLarge) } else { Ok((all, work)) }
}

/// [`room`] at most, for any pattern with n rows.  With every supernode's rows among those from its first column on, sum nr nc <= sum over
/// the columns j of (n - j + MAX_WIDTH), and the rows' numbers, sum nr, are no more than that.
pub fn full_room(n: usize) -> usize {
    let w = n.min(MAX_WIDTH);
    let l = (n.saturating_mul(n + 1) / 2).saturating_add(n.saturating_mul(w)).min(n.saturating_mul(n));
    l.saturating_mul(2).saturating_add(n.saturating_mul(w)).saturating_add(w * w.max(NB)).saturating_add(scratch_len()).saturating_mul(8)
}

/// The star graph of the module's comment, by its lower endpoints and by its upper ones.
struct Star {
    n: usize,
    lo_ptr: Vec<usize>, // below(j): the i > j joined to j
    lo: Vec<usize>,
    up_ptr: Vec<usize>, // above(i): the j < i joined to i
    up: Vec<usize>,
}

impl Star {
    fn new(n: usize, ptr: &[usize], idx: &[usize], inv: &[usize]) -> Star {
        let nc = ptr.len().saturating_sub(1);
        let mut lo_ptr = vec![0usize; n + 1];
        let mut up_ptr = vec![0usize; n + 1];
        let first: Vec<usize> = (0..nc).map(|k| idx[ptr[k]..ptr[k + 1]].iter().map(|&i| inv[i]).min().unwrap_or(NONE)).collect();
        for k in 0..nc {
            for t in ptr[k]..ptr[k + 1] {
                let i = inv[idx[t]];
                if i != first[k] {
                    lo_ptr[first[k] + 1] += 1;
                    up_ptr[i + 1] += 1;
                }
            }
        }
        for i in 0..n {
            lo_ptr[i + 1] += lo_ptr[i];
            up_ptr[i + 1] += up_ptr[i];
        }
        let (mut a, mut b) = (lo_ptr.clone(), up_ptr.clone());
        let mut lo = vec![0; lo_ptr[n]];
        let mut up = vec![0; up_ptr[n]];
        for k in 0..nc {
            for t in ptr[k]..ptr[k + 1] {
                let (i, j) = (inv[idx[t]], first[k]);
                if i != j {
                    lo[a[j]] = i;
                    a[j] += 1;
                    up[b[i]] = j;
                    b[i] += 1;
                }
            }
        }
        Star { n, lo_ptr, lo, up_ptr, up }
    }
    fn below(&self, j: usize) -> &[usize] {
        &self.lo[self.lo_ptr[j]..self.lo_ptr[j + 1]]
    }
    fn above(&self, i: usize) -> &[usize] {
        &self.up[self.up_ptr[i]..self.up_ptr[i + 1]]
    }
    /// The elimination tree (Liu's algorithm with path compression).
    fn tree(&self) -> Vec<usize> {
        let mut parent = vec![NONE; self.n];
        let mut anc = vec![NONE; self.n];
        for k in 0..self.n {
            for &j in self.above(k) {
                let mut r = j;
                while r != k {
                    let up = anc[r];
                    anc[r] = k;
                    if up == NONE {
                        parent[r] = k;
                        break;
                    }
                    r = up;
                }
            }
        }
        parent
    }
    /// Entries in each column of L (diagonal included), by walking every row's subtree: time O(entries of L).
    fn counts(&self, parent: &[usize], cap: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, Error> {
        let mut c = vec![1usize; self.n];
        let mut mark = vec![NONE; self.n];
        let mut total = self.n;
        let mut asked = 0;
        for i in 0..self.n {
            if i & 255 == 0 || total - asked > ASK {
                asked = total;
                if cancel() {
                    return Err(Error::Cancelled);
                }
            }
            mark[i] = i;
            for &j in self.above(i) {
                let mut r = j;
                while mark[r] != i {
                    mark[r] = i;
                    c[r] += 1;
                    total += 1;
                    r = parent[r];
                }
            }
            if total > cap {
                return Err(Error::TooLarge);
            }
        }
        Ok(c)
    }
}

fn postorder(parent: &[usize]) -> Vec<usize> {
    let n = parent.len();
    let (mut child, mut next) = (vec![NONE; n], vec![NONE; n]);
    for v in (0..n).rev() {
        if parent[v] != NONE {
            next[v] = child[parent[v]];
            child[parent[v]] = v;
        }
    }
    let mut out = Vec::with_capacity(n);
    let mut stack = Vec::new();
    for root in (0..n).filter(|&v| parent[v] == NONE) {
        stack.push(root);
        while let Some(&v) = stack.last() {
            if child[v] == NONE {
                stack.pop();
                out.push(v);
            } else {
                let c = child[v];
                child[v] = next[c];
                stack.push(c);
            }
        }
    }
    out
}

/// The supernodes' first columns: fundamental supernodes, then a child merged into its parent when it is the
/// child whose columns come just before and few zeros are stored for it; and wide ones split. With the zeros stored and each
/// supernode's number of rows.
fn supernodes(parent: &[usize], count: &[usize]) -> (Vec<usize>, usize, Vec<usize>) {
    let n = parent.len();
    let mut kids = vec![0usize; n];
    for &p in parent {
        if p != NONE {
            kids[p] += 1;
        }
    }
    // a stack of (first column, last column + 1, rows of the first column, zeros stored)
    let mut st: Vec<(usize, usize, usize, usize)> = Vec::new();
    let mut j = 0;
    while j < n {
        let f = j;
        j += 1;
        while j < n && parent[j - 1] == j && kids[j] == 1 && count[j] + 1 == count[j - 1] {
            j += 1;
        }
        let mut cur = (f, j, count[f], 0usize);
        // the child ending at column f - 1, if its parent is in cur
        while let Some(&(cf, ce, cr, cz)) = st.last() {
            if ce != cur.0 || parent[ce - 1] == NONE || parent[ce - 1] >= cur.1 {
                break;
            }
            let (w, cw) = (cur.1 - cur.0, ce - cf);
            let rows = cw + cur.2;
            // rows below the diagonal in the child's columns grow from cr to rows
            let zeros = cz + cur.3 + (rows - cr) * cw;
            let total = rows * (w + cw) - (w + cw) * (w + cw - 1) / 2;
            let share = zeros as f64 / total as f64;
            let width = w + cw;
            let ok = width <= 4 || (width <= 16 && share < 0.5) || (width <= 48 && share < 0.15) || share < 0.05;
            if !ok || width > MAX_WIDTH {
                break;
            }
            st.pop();
            cur = (cf, cur.1, rows, zeros);
        }
        st.push(cur);
    }
    let mut out = Vec::with_capacity(st.len() + 1);
    let mut zeros = 0;
    let mut tops = Vec::with_capacity(st.len());
    for (f, e, rows, z) in st {
        zeros += z;
        let mut a = f;
        while a < e {
            out.push(a);
            tops.push(rows - (a - f));
            a = if e - a > MAX_WIDTH { a + MAX_WIDTH } else { e };
        }
    }
    out.push(n);
    (out, zeros, tops)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pattern(seed: u64, m: usize, n: usize, per: usize) -> (Vec<usize>, Vec<usize>, Vec<f64>) {
        let mut g = seed | 1;
        let mut next = |k: usize| {
            g ^= g << 13;
            g ^= g >> 7;
            g ^= g << 17;
            (g % k as u64) as usize
        };
        let (mut ptr, mut idx, mut val) = (vec![0], vec![], vec![]);
        for _ in 0..n {
            let mut c: Vec<usize> = (0..next(per + 1)).map(|_| next(m)).collect();
            c.sort_unstable();
            c.dedup();
            // any order of the rows is allowed
            c.reverse();
            for i in c {
                idx.push(i);
                val.push(next(19) as f64 - 9.0);
            }
            ptr.push(idx.len());
        }
        (ptr, idx, val)
    }

    #[test]
    fn solves_and_structure() {
        for seed in 1..60u64 {
            let m = 1 + (seed as usize * 7) % 230;
            let (ptr, idx, val) = pattern(seed * 7919, m, m + 20, 2 + seed as usize % 6);
            let n = ptr.len() - 1;
            let mut ch = Chol::analyse(m, &ptr, &idx, &val, 1 << 30, &|| false).unwrap();
            let mut p = ch.perm.clone();
            p.sort_unstable();
            assert!(p.iter().copied().eq(0..m), "a permutation");
            let d: Vec<f64> = (0..n).map(|j| 1.0 + (j % 5) as f64).collect();
            let mut dense = vec![0.0; m * m];
            for j in 0..n {
                for a in ptr[j]..ptr[j + 1] {
                    for b in ptr[j]..ptr[j + 1] {
                        dense[idx[a] * m + idx[b]] += d[j] * val[a] * val[b];
                    }
                }
            }
            (0..m).for_each(|i| dense[i * m + i] += 0.5);
            assert!(ch.factor(&d, &vec![0.5; m], 0.0, false, &|| false).unwrap());
            assert_eq!(ch.replaced, 0);
            // P M P' = L L'
            let mut l = vec![0.0; m * m];
            for s in 0..ch.sptr.len() - 1 {
                let rows = &ch.rows[ch.rowptr[s]..ch.rowptr[s + 1]];
                for (t, col) in ch.l[ch.lptr[s]..ch.lptr[s + 1]].chunks(rows.len()).enumerate() {
                    for k in t..rows.len() {
                        l[rows[k] * m + ch.sptr[s] + t] = col[k];
                    }
                }
            }
            for i in 0..m {
                for j in 0..=i {
                    let t: f64 = (0..=j).map(|k| l[i * m + k] * l[j * m + k]).sum();
                    let want = dense[ch.perm[i] * m + ch.perm[j]];
                    assert!((t - want).abs() <= 1e-9 * (1.0 + want.abs()), "entry {i} {j}: {t} {want}");
                }
            }
            let x: Vec<f64> = (0..m).map(|i| i as f64 - 3.0).collect();
            let mut b: Vec<f64> = (0..m).map(|i| (0..m).map(|j| dense[i * m + j] * x[j]).sum()).collect();
            ch.solve(&mut b, &mut Vec::new());
            assert!(b.iter().zip(&x).all(|(a, b)| (a - b).abs() < 1e-6 * (1.0 + b.abs())));
        }
    }

    /// (With 64 bits no factor reaches the limit, so the limit itself is tested.)
    #[test]
    fn no_cap_above_the_largest_array() {
        assert_eq!((addressable(usize::MAX), addressable(5000)), (usize::MAX / 2, 5000));
    }

    #[test]
    fn dependent_rows_get_a_replaced_pivot() {
        // two equal rows
        let (ptr, idx, val) = (vec![0, 2, 4], vec![0, 1, 0, 1], vec![1.0, 1.0, 2.0, 2.0]);
        let mut ch = Chol::analyse(2, &ptr, &idx, &val, 1 << 30, &|| false).unwrap();
        assert!(ch.factor(&[1.0, 1.0], &[0.0, 0.0], 0.0, true, &|| false).unwrap());
        assert_eq!(ch.replaced, 1);
        let mut b = [5.0, 5.0];
        ch.solve(&mut b, &mut Vec::new());
        assert!((b[0] + b[1] - 1.0).abs() < 1e-12);
    }

    /// One row: L is a number. M = (3 * 2^2 + 4) (1 + 1/8) = 18; and a pivot below 1e-13 of its diagonal entry.
    #[test]
    fn the_share_the_regularisation_and_small_pivots() {
        let mut ch = Chol::analyse(1, &[0, 1], &[0], &[2.0], 1 << 30, &|| false).unwrap();
        assert!(ch.factor(&[3.0], &[4.0], 0.125, false, &|| false).unwrap());
        assert_eq!((ch.l[0], ch.replaced), (18f64.sqrt(), 0));
        // rows (1, 0) and (1, e): the second pivot is e^2
        for (e, kept) in [(6e-7, true), (3e-7, false)] {
            let mut ch = Chol::analyse(2, &[0, 2, 3], &[0, 1, 1], &[1.0, 1.0, e], 1 << 30, &|| false).unwrap();
            for drop in [false, true] {
                assert!(ch.factor(&[1.0, 1.0], &[0.0, 0.0], 0.0, drop, &|| false).unwrap());
                assert_eq!(ch.replaced, usize::from(!kept));
                // (eliminated in either order, the diagonal entry is 1 up to e^2)
                let last = *ch.l.last().unwrap();
                let want = if kept { e } else if drop { HUGE } else { PIVOT_TOL.sqrt() };
                assert!((last / want - 1.0).abs() < 1e-2, "{last:e} {want:e}");
            }
        }
    }

    /// L of a chain of 12 rows: 2 entries in each column, 1 in the last. By hand: columns are joined in fours (a fifth would make half of the block
    /// zeros), 14 places with 8 entries in the first two blocks and 10 with 7 in the last one, so 6 + 6 + 3 zeros.
    #[test]
    fn the_supernodes_of_a_chain() {
        let parent: Vec<usize> = (1..12).chain([NONE]).collect();
        let count: Vec<usize> = (0..12).map(|j| if j < 11 { 2 } else { 1 }).collect();
        assert_eq!(supernodes(&parent, &count), (vec![0, 4, 8, 12], 15, vec![5, 5, 4]));
    }

    /// A grid Laplacian's edges as columns: the ordering must keep the fill far below a banded factor's.
    #[test]
    fn little_fill_on_a_grid() {
        let k = 60;
        let (mut ptr, mut idx) = (vec![0], vec![]);
        for i in 0..k {
            for j in 0..k {
                for (a, b) in [(i + 1, j), (i, j + 1)] {
                    if a < k && b < k {
                        idx.extend([i * k + j, a * k + b]);
                        ptr.push(idx.len());
                    }
                }
            }
        }
        let val = vec![1.0; idx.len()];
        let ch = Chol::analyse(k * k, &ptr, &idx, &val, 1 << 30, &|| false).unwrap();
        println!("entries of L: {} (banded: {})", ch.lnz(), k * k * k);
        assert!(ch.lnz() < k * k * k / 2);
    }
}
