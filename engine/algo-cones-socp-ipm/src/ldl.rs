//! Sparse LDL' of a symmetric quasidefinite matrix with a fixed ordering: supernodal, left-looking.
//!
//! Elimination tree, row subtrees and column counts follow the descriptions in Davis, Rajamanickam, Sid-Lakhdar,
//! "A survey of direct methods for sparse linear systems", Sections 4.1 and 4.2 (the simple O(|L|) count).
//! Any symmetric permutation of a quasidefinite matrix has an LDL' with diagonal D (Vanderbei 1995, Theorem 2), so
//! no pivoting is needed; the sign of every pivot is known in advance and a pivot with the wrong sign, or a
//! negligible one, is replaced (Domahidi, Chu, Boyd 2013, Section IV-A.3).

use crate::order::{amd, POLL};
use crate::{Cancel, Error, Size, Watch};

const NONE: u32 = u32::MAX;

/// The most numbers one array can have.
const MAX_NUMBERS: usize = isize::MAX as usize / 8;

/// A fill-reducing order of elimination. `entries`: off-diagonal pairs (i, j), each unordered pair at most once.
pub(crate) fn order(n: usize, entries: &[(u32, u32)], cancel: Cancel) -> Result<Vec<u32>, Error> {
    let mut watch = Watch::new(cancel);
    let mut cnt = vec![0u32; n];
    for part in entries.chunks(1 << 16) {
        watch.tick(8 * part.len())?;
        for &(i, j) in part {
            cnt[i as usize] += 1;
            cnt[j as usize] += 1;
        }
    }
    let mut adj: Vec<Vec<u32>> = cnt.iter().map(|&c| Vec::with_capacity(c as usize)).collect();
    for part in entries.chunks(1 << 16) {
        watch.tick(16 * part.len())?;
        for &(i, j) in part {
            adj[i as usize].push(j);
            adj[j as usize].push(i);
        }
    }
    amd(adj, cancel)
}

/// The elimination tree in postorder and the dense blocks of the factor (supernodes), for a given order.
pub(crate) struct Shape {
    n: usize,
    perm: Vec<u32>,
    inv: Vec<u32>,
    up: Vec<usize>,
    ui: Vec<u32>,
    par: Vec<u32>,
    /// (first, width, rows, stored zeros)
    sns: Vec<(usize, usize, usize, usize)>,
    vptr: Vec<usize>,
}

pub(crate) struct Symbolic {
    pub n: usize,
    /// perm[k] = original index of the k-th pivot
    perm: Vec<u32>,
    /// first column of each supernode, and n at the end
    first: Vec<u32>,
    /// rows of supernode s: rows[rptr[s]..rptr[s+1]], ascending, its own columns first
    rptr: Vec<usize>,
    rows: Vec<u32>,
    /// start of the column-major panel of s in the values
    vptr: Vec<usize>,
    /// position of each off-diagonal entry in the values
    pos: Vec<usize>,
    /// position of each diagonal entry (original index)
    dpos: Vec<usize>,
    /// supernode of each column
    sn: Vec<u32>,
}

impl Symbolic {
    pub fn lnz(&self) -> usize {
        self.vptr.last().copied().unwrap_or(0)
    }

    #[cfg(test)]
    pub fn new(n: usize, entries: &[(u32, u32)], max_lnz: usize, cancel: Cancel) -> Result<Symbolic, Error> {
        Symbolic::of(Shape::new(n, entries, &order(n, entries, cancel)?, max_lnz, cancel)?, entries, cancel)
    }
}

impl Shape {
    /// `order[k]` is the k-th pivot, for `n` pivots; the pairs of `entries` as in [`order`].
    pub fn new(n: usize, entries: &[(u32, u32)], order: &[u32], max_lnz: usize, cancel: Cancel) -> Result<Shape, Error> {
        let max_lnz = max_lnz.min(MAX_NUMBERS);
        let mut watch = Watch::new(cancel);
        let mut inv = invert(order);
        let (mut up, mut ui) = upper_rows(n, entries, &inv, &mut watch)?;
        let parent = etree(n, &up, &ui, &mut watch)?;
        let post = postorder(&parent);
        // renumber by the postorder
        let ip = invert(&post);
        let perm: Vec<u32> = post.iter().map(|&k| order[k as usize]).collect();
        inv = invert(&perm);
        let mut par = vec![NONE; n];
        for k in 0..n {
            let p = parent[k];
            par[ip[k] as usize] = if p == NONE { NONE } else { ip[p as usize] };
        }
        (up, ui) = upper_rows(n, entries, &inv, &mut watch)?;

        // column counts
        let mut count = vec![1usize; n];
        let mut mark = vec![NONE; n];
        let mut total = n;
        let mut polled = 0;
        for k in 0..n {
            if total + k >= polled + POLL {
                polled = total + k;
                if cancel() {
                    return Err(Error::Cancelled);
                }
            }
            mark[k] = k as u32;
            for &i in &ui[up[k]..up[k + 1]] {
                let mut i = i as usize;
                while mark[i] != k as u32 {
                    mark[i] = k as u32;
                    count[i] += 1;
                    total += 1;
                    if par[i] == NONE {
                        break;
                    }
                    i = par[i] as usize;
                }
            }
            if total > max_lnz {
                return Err(Error::TooLarge("the factor would exceed max_factor_entries"));
            }
        }

        // supernodes
        let mut sns: Vec<(usize, usize, usize, usize)> = Vec::with_capacity(n);
        let mut j = 0;
        while j < n {
            let f = j;
            while j + 1 < n && par[j] == (j + 1) as u32 && count[j] == count[j + 1] + 1 {
                j += 1;
            }
            j += 1;
            let (mut f, mut w, mut r, mut z) = (f, j - f, count[f], 0usize);
            // merge the child that ends just before this supernode while that stores few zeros
            while let Some(&(cf, cw, cr, cz)) = sns.last() {
                let pl = par[cf + cw - 1];
                if pl == NONE || (pl as usize) < f || (pl as usize) >= f + w {
                    break;
                }
                let nz = z + cz + cw * (cw + r - cr);
                let nw = w + cw;
                let size = nw * (cw + r) - nw * (nw - 1) / 2;
                let frac = nz as f64 / size as f64;
                if !(nw <= 4 || (nw <= 16 && frac < 0.4) || (nw <= 48 && frac < 0.12) || frac < 0.03) {
                    break;
                }
                sns.pop();
                (f, w, r, z) = (cf, nw, cw + r, nz);
            }
            sns.push((f, w, r, z));
        }
        let mut vptr = vec![0usize; sns.len() + 1];
        for (s, &(_, w, r, _)) in sns.iter().enumerate() {
            let sz = w.checked_mul(r).and_then(|x| x.checked_add(vptr[s])).filter(|&x| x <= max_lnz.saturating_mul(2).min(MAX_NUMBERS));
            vptr[s + 1] = sz.ok_or(Error::TooLarge("the factor would exceed max_factor_entries"))?;
        }
        Ok(Shape { n, perm, inv, up, ui, par, sns, vptr })
    }

    pub fn size(&self) -> Size {
        let most = |f: fn(&(usize, usize, usize, usize)) -> usize| self.sns.iter().map(f).max().unwrap_or(0);
        Size {
            numbers: self.vptr[self.sns.len()],
            rows: self.sns.iter().map(|s| s.2).sum(),
            block: most(|s| s.1 * s.2),
            width: most(|s| s.1),
            height: most(|s| s.2),
        }
    }
}

impl Symbolic {
    pub fn of(shape: Shape, entries: &[(u32, u32)], cancel: Cancel) -> Result<Symbolic, Error> {
        let nrows = shape.size().rows;
        let Shape { n, perm, inv, up, ui, par, sns, vptr } = shape;
        let mut watch = Watch::new(cancel);
        let ns = sns.len();
        let mut first = Vec::with_capacity(ns + 1);
        let mut sn = vec![0u32; n];
        for (s, &(f, w, ..)) in sns.iter().enumerate() {
            first.push(f as u32);
            sn[f..f + w].iter_mut().for_each(|x| *x = s as u32);
        }
        first.push(n as u32);

        // rows of the supernodes
        let mut kids: Vec<Vec<u32>> = vec![Vec::new(); ns];
        for s in 0..ns {
            let p = par[first[s + 1] as usize - 1];
            if p != NONE {
                kids[sn[p as usize] as usize].push(s as u32);
            }
        }
        // lower triangle by columns
        let mut lp = vec![0usize; n + 1];
        for &i in &ui {
            lp[i as usize + 1] += 1;
        }
        for k in 0..n {
            lp[k + 1] += lp[k];
        }
        let mut li = vec![0u32; ui.len()];
        let mut nx = lp.clone();
        for k in 0..n {
            watch.tick(8 * (up[k + 1] - up[k]) + 1)?;
            for &i in &ui[up[k]..up[k + 1]] {
                li[nx[i as usize]] = k as u32;
                nx[i as usize] += 1;
            }
        }
        let mut rptr = vec![0usize; ns + 1];
        let mut rows: Vec<u32> = Vec::with_capacity(nrows);
        let mut mark = vec![NONE; n];
        for s in 0..ns {
            let (f, e) = (first[s] as usize, first[s + 1] as usize);
            let start = rows.len();
            for k in f..e {
                mark[k] = s as u32;
                rows.push(k as u32);
            }
            for &i in &li[lp[f]..lp[e]] {
                if mark[i as usize] != s as u32 {
                    mark[i as usize] = s as u32;
                    rows.push(i);
                }
            }
            for &c in &kids[s] {
                watch.tick(4 * (rptr[c as usize + 1] - rptr[c as usize]))?;
                for q in rptr[c as usize]..rptr[c as usize + 1] {
                    let i = rows[q];
                    if i >= f as u32 && mark[i as usize] != s as u32 {
                        mark[i as usize] = s as u32;
                        rows.push(i);
                    }
                }
            }
            rows[start..].sort_unstable();
            watch.tick(32 * (rows.len() - start) + 4 * (lp[e] - lp[f]))?;
            rptr[s + 1] = rows.len();
            if rows.len() - start != sns[s].2 {
                return Err(Error::Internal("symbolic factorisation"));
            }
        }

        // where each entry of the matrix goes
        let place = |i: usize, j: usize| -> Result<usize, Error> {
            let s = sn[j] as usize;
            let r = &rows[rptr[s]..rptr[s + 1]];
            let q = r.binary_search(&(i as u32)).map_err(|_| Error::Internal("entry outside the factor"))?;
            Ok(vptr[s] + (j - first[s] as usize) * r.len() + q)
        };
        let mut pos = Vec::with_capacity(entries.len());
        for &(i, j) in entries {
            watch.tick(32)?;
            let (a, b) = (inv[i as usize] as usize, inv[j as usize] as usize);
            pos.push(place(a.max(b), a.min(b))?);
        }
        let mut dpos = Vec::with_capacity(n);
        for i in 0..n {
            dpos.push(place(inv[i] as usize, inv[i] as usize)?);
        }
        Ok(Symbolic { n, perm, first, rptr, rows, vptr, pos, dpos, sn })
    }
}

fn invert(p: &[u32]) -> Vec<u32> {
    let mut q = vec![0u32; p.len()];
    for (k, &i) in p.iter().enumerate() {
        q[i as usize] = k as u32;
    }
    q
}

/// For each row k of the permuted matrix the columns i < k.
fn upper_rows(n: usize, entries: &[(u32, u32)], inv: &[u32], watch: &mut Watch) -> Result<(Vec<usize>, Vec<u32>), Error> {
    let mut p = vec![0usize; n + 1];
    let pair = |&(i, j): &(u32, u32)| {
        let (a, b) = (inv[i as usize], inv[j as usize]);
        (a.min(b), a.max(b))
    };
    for part in entries.chunks(1 << 16) {
        watch.tick(8 * part.len())?;
        for e in part {
            p[pair(e).1 as usize + 1] += 1;
        }
    }
    for k in 0..n {
        p[k + 1] += p[k];
    }
    let mut nx = p.clone();
    let mut idx = vec![0u32; entries.len()];
    for part in entries.chunks(1 << 16) {
        watch.tick(16 * part.len())?;
        for e in part {
            let (a, b) = pair(e);
            idx[nx[b as usize]] = a;
            nx[b as usize] += 1;
        }
    }
    Ok((p, idx))
}

fn etree(n: usize, up: &[usize], ui: &[u32], watch: &mut Watch) -> Result<Vec<u32>, Error> {
    let mut parent = vec![NONE; n];
    let mut anc = vec![NONE; n]; // compressed paths
    for k in 0..n {
        watch.tick(8 * (up[k + 1] - up[k]) + 1)?;
        for &i in &ui[up[k]..up[k + 1]] {
            let mut i = i as usize;
            while i != k {
                let a = anc[i];
                anc[i] = k as u32;
                if a == NONE {
                    parent[i] = k as u32;
                    break;
                }
                i = a as usize;
            }
        }
    }
    Ok(parent)
}

fn postorder(parent: &[u32]) -> Vec<u32> {
    let n = parent.len();
    let mut head = vec![NONE; n];
    let mut next = vec![NONE; n];
    let mut roots = Vec::new();
    for i in (0..n).rev() {
        if parent[i] == NONE {
            roots.push(i as u32);
        } else {
            next[i] = head[parent[i] as usize];
            head[parent[i] as usize] = i as u32;
        }
    }
    let mut out = Vec::with_capacity(n);
    let mut stack = Vec::new();
    while let Some(r) = roots.pop() {
        stack.push(r);
        while let Some(&v) = stack.last() {
            let c = head[v as usize];
            if c != NONE {
                head[v as usize] = next[c as usize];
                stack.push(c);
            } else {
                stack.pop();
                out.push(v);
            }
        }
    }
    out
}

/// dst[i] -= sum_k a_k[i] * coef[k], a_k = column k of a panel (leading dimension ld, `off` its first row used).
#[inline]
fn axpys(dst: &mut [f64], a: &[f64], ld: usize, off: usize, coef: &[f64]) {
    let m = dst.len();
    let mut k = 0;
    while k + 4 <= coef.len() {
        let c = [coef[k], coef[k + 1], coef[k + 2], coef[k + 3]];
        let (a0, a1) = (&a[k * ld + off..][..m], &a[(k + 1) * ld + off..][..m]);
        let (a2, a3) = (&a[(k + 2) * ld + off..][..m], &a[(k + 3) * ld + off..][..m]);
        for i in 0..m {
            dst[i] -= a0[i] * c[0] + a1[i] * c[1] + a2[i] * c[2] + a3[i] * c[3];
        }
        k += 4;
    }
    while k < coef.len() {
        let c = coef[k];
        if c != 0.0 {
            for (d, &x) in dst.iter_mut().zip(&a[k * ld + off..][..m]) {
                *d -= x * c;
            }
        }
        k += 1;
    }
}

/// Micro-kernel: c (4 rows x 4 columns, column major) = sum over k of a[k] (4 rows) times b[k] (4 columns).
#[inline]
fn micro(a: &[f64], b: &[f64]) -> [[f64; 4]; 4] {
    let mut c = [[0.0f64; 4]; 4];
    for (x, y) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        for j in 0..4 {
            for i in 0..4 {
                c[j][i] += x[i] * y[j];
            }
        }
    }
    c
}

/// Makes `v` hold `len` zeros, in pieces: the memory of a large factor takes the system longer to provide than a poll may wait.
fn zeros(v: &mut Vec<f64>, len: usize, watch: &mut Watch) -> Result<(), Error> {
    v.clear();
    while v.len() < len {
        watch.tick(4 << 16)?;
        v.resize(len.min(v.len() + (1 << 16)), 0.0);
    }
    Ok(())
}

/// Buffers of the dense updates, and the poll for a cancellation.
struct Work<'a> {
    pa: Vec<f64>,
    pb: Vec<f64>,
    /// multiplications since the last poll
    since: f64,
    cancel: Cancel<'a>,
}

impl Work<'_> {
    fn poll(&mut self, work: usize) -> Result<(), Error> {
        self.since += work as f64;
        if self.since > 5e6 {
            self.since = 0.0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }

    /// out -= (rows off..off+m of the w columns of `a`) * diag(d) * (rows off..off+q)'; entries above the
    /// diagonal of the leading q x q block may be written with anything.
    fn update(&mut self, out: &mut [f64], ldo: usize, a: &[f64], ld: usize, off: usize, m: usize, q: usize, d: &[f64]) -> Result<(), Error> {
        let w = d.len();
        if w < 6 || m < 8 {
            let mut coef = vec![0.0; w];
            for j in 0..q {
                for k in 0..w {
                    coef[k] = a[k * ld + off + j] * d[k];
                }
                axpys(&mut out[j * ldo + j..j * ldo + m], a, ld, off + j, &coef);
                self.poll((m - j) * w)?;
            }
            return Ok(());
        }
        const KC: usize = 192;
        const MC: usize = 128;
        let mut k0 = 0;
        while k0 < w {
            let kc = KC.min(w - k0);
            // pack the q target columns by groups of 4, multiplied by D
            let qp = q.div_ceil(4);
            self.pb.clear();
            self.pb.resize(qp * 4 * kc, 0.0);
            for g in 0..qp {
                let pb = &mut self.pb[g * 4 * kc..(g + 1) * 4 * kc];
                for jj in 0..4.min(q - 4 * g) {
                    let r = off + 4 * g + jj;
                    for k in 0..kc {
                        pb[4 * k + jj] = a[(k0 + k) * ld + r] * d[k0 + k];
                    }
                }
            }
            let mut i0 = 0;
            while i0 < m {
                let mc = MC.min(m - i0);
                let mp = mc.div_ceil(4);
                self.pa.clear();
                self.pa.resize(mp * 4 * kc, 0.0);
                for k in 0..kc {
                    let col = &a[(k0 + k) * ld + off + i0..][..mc];
                    for (g, x) in col.chunks(4).enumerate() {
                        self.pa[g * 4 * kc + 4 * k..][..x.len()].copy_from_slice(x);
                    }
                }
                for g in 0..qp {
                    if 4 * g >= i0 + mc {
                        break; // strictly above the diagonal
                    }
                    self.poll(4 * mc * kc)?;
                    let pb = &self.pb[g * 4 * kc..(g + 1) * 4 * kc];
                    for r in 0..mp {
                        let i = i0 + 4 * r;
                        if i + 4 <= 4 * g {
                            continue;
                        }
                        let c = micro(&self.pa[r * 4 * kc..(r + 1) * 4 * kc], pb);
                        let ni = 4.min(m - i);
                        for (jj, cj) in c.iter().enumerate().take(4.min(q - 4 * g)) {
                            let o = &mut out[(4 * g + jj) * ldo + i..][..ni];
                            for (x, y) in o.iter_mut().zip(cj) {
                                *x -= y;
                            }
                        }
                    }
                }
                i0 += mc;
            }
            k0 += kc;
        }
        Ok(())
    }
}

pub(crate) struct Factor {
    val: Vec<f64>,
    d: Vec<f64>,
    /// pivots replaced because of their size or sign
    pub replaced: usize,
}

/// Pivot rule: a pivot whose signed value is at most `tiny` becomes sign * `repl`.
#[derive(Clone, Copy)]
pub(crate) struct PivotRule {
    pub tiny: f64,
    pub repl: f64,
}

impl Factor {
    pub fn new(sym: &Symbolic, cancel: Cancel) -> Result<Factor, Error> {
        let mut val = Vec::with_capacity(sym.lnz());
        zeros(&mut val, sym.lnz(), &mut Watch::new(cancel))?;
        Ok(Factor { val, d: vec![0.0; sym.n], replaced: 0 })
    }

    /// `offdiag[e]` is the value of entry e, `diag[i]` and `sign[i]` belong to the original index i.
    pub fn factor(&mut self, sym: &Symbolic, offdiag: &[f64], diag: &[f64], sign: &[i8], rule: PivotRule, cancel: Cancel) -> Result<(), Error> {
        let mut watch = Watch::new(cancel);
        for part in self.val.chunks_mut(1 << 16) {
            watch.tick(part.len())?;
            part.fill(0.0);
        }
        self.replaced = 0;
        for (p, v) in sym.pos.chunks(1 << 16).zip(offdiag.chunks(1 << 16)) {
            watch.tick(16 * p.len())?;
            p.iter().zip(v).for_each(|(&p, &v)| self.val[p] += v);
        }
        for (&p, &v) in sym.dpos.iter().zip(diag) {
            self.val[p] += v;
        }
        let ns = sym.first.len() - 1;
        // supernodes that still update later ones, by the next supernode they reach
        let mut head = vec![NONE; ns];
        let mut next = vec![NONE; ns];
        let mut at = vec![0usize; ns]; // index into the rows of a descendant
        let mut map = vec![0u32; sym.n];
        let mut buf: Vec<f64> = Vec::new();
        let mut wk = Work { pa: Vec::new(), pb: Vec::new(), since: 0.0, cancel };
        for s in 0..ns {
            let (f, e) = (sym.first[s] as usize, sym.first[s + 1] as usize);
            let rows = &sym.rows[sym.rptr[s]..sym.rptr[s + 1]];
            let (nr, w) = (rows.len(), e - f);
            let (done, rest) = self.val.split_at_mut(sym.vptr[s]);
            let panel = &mut rest[..nr * w];
            for (q, &r) in rows.iter().enumerate() {
                map[r as usize] = q as u32;
            }
            let mut k = head[s];
            while k != NONE {
                let ku = k as usize;
                let nk = next[ku];
                let kr = &sym.rows[sym.rptr[ku]..sym.rptr[ku + 1]];
                let (kf, ke) = (sym.first[ku] as usize, sym.first[ku + 1] as usize);
                let p1 = at[ku];
                let mut p2 = p1;
                while p2 < kr.len() && (kr[p2] as usize) < e {
                    p2 += 1;
                }
                let (m, q) = (kr.len() - p1, p2 - p1);
                buf.clear();
                buf.reserve(m * q);
                zeros(&mut buf, m * q, &mut watch)?;
                let kp = &done[sym.vptr[ku]..sym.vptr[ku + 1]];
                wk.update(&mut buf, m, kp, kr.len(), p1, m, q, &self.d[kf..ke])?;
                for j in 0..q {
                    let cj = (kr[p1 + j] as usize - f) * nr;
                    let col = &mut panel[cj..cj + nr];
                    watch.tick(2 * (m - j))?;
                    for i in j..m {
                        col[map[kr[p1 + i] as usize] as usize] += buf[j * m + i];
                    }
                }
                if p2 < kr.len() {
                    at[ku] = p2;
                    let t = sym.sn[kr[p2] as usize] as usize;
                    next[ku] = head[t];
                    head[t] = k;
                }
                k = nk;
            }
            self.replaced += dense_ldl(panel, nr, w, &mut self.d[f..e], |j| sign[sym.perm[f + j] as usize], rule, &mut wk)?;
            if nr > w {
                at[s] = w;
                let t = sym.sn[rows[w] as usize] as usize;
                next[s] = head[t];
                head[t] = s as u32;
            }
        }
        Ok(())
    }

    /// Solves L D L' x = r in place (original numbering).
    pub fn solve(&self, sym: &Symbolic, r: &mut [f64], tmp: &mut Vec<f64>, cancel: Cancel) -> Result<(), Error> {
        let mut watch = Watch::new(cancel);
        tmp.clear();
        tmp.extend(sym.perm.iter().map(|&i| r[i as usize]));
        let ns = sym.first.len() - 1;
        let mut buf: Vec<f64> = Vec::new();
        for s in 0..ns {
            let (f, e) = (sym.first[s] as usize, sym.first[s + 1] as usize);
            let rows = &sym.rows[sym.rptr[s]..sym.rptr[s + 1]];
            let (nr, w) = (rows.len(), e - f);
            let panel = &self.val[sym.vptr[s]..sym.vptr[s + 1]];
            for j in 0..w {
                watch.tick(w - j)?;
                let x = tmp[f + j];
                if x != 0.0 {
                    let col = &panel[j * nr + j + 1..j * nr + w];
                    for (t, l) in tmp[f + j + 1..e].iter_mut().zip(col) {
                        *t -= l * x;
                    }
                }
            }
            if nr > w {
                watch.tick(4 * (nr - w))?;
                if w == 1 {
                    let x = tmp[f];
                    for (&i, &l) in rows[1..].iter().zip(&panel[1..]) {
                        tmp[i as usize] -= l * x;
                    }
                } else {
                    buf.clear();
                    buf.resize(nr - w, 0.0);
                    // (by groups of columns: a block can have 1e8 numbers)
                    for (g, coef) in tmp[f..e].chunks(64).enumerate() {
                        watch.tick(coef.len() * (nr - w))?;
                        axpys(&mut buf, &panel[64 * g * nr..], nr, w, coef);
                    }
                    for (&i, &b) in rows[w..].iter().zip(&buf) {
                        tmp[i as usize] += b;
                    }
                }
            }
        }
        for (x, d) in tmp.iter_mut().zip(&self.d) {
            *x /= d;
        }
        for s in (0..ns).rev() {
            let (f, e) = (sym.first[s] as usize, sym.first[s + 1] as usize);
            let rows = &sym.rows[sym.rptr[s]..sym.rptr[s + 1]];
            let (nr, w) = (rows.len(), e - f);
            let panel = &self.val[sym.vptr[s]..sym.vptr[s + 1]];
            buf.clear();
            buf.extend(rows[w..].iter().map(|&i| tmp[i as usize]));
            for j in (0..w).rev() {
                watch.tick(nr - j)?;
                let mut x = tmp[f + j];
                x -= crate::dd::fdot(&panel[j * nr + w..(j + 1) * nr], &buf);
                x -= crate::dd::fdot(&panel[j * nr + j + 1..j * nr + w], &tmp[f + j + 1..e]);
                tmp[f + j] = x;
            }
        }
        for (&i, &x) in sym.perm.iter().zip(tmp.iter()) {
            r[i as usize] = x;
        }
        Ok(())
    }
}

/// LDL' of the leading w x w block of a panel, and the rows below it; returns the number of replaced pivots.
#[allow(clippy::too_many_arguments)]
fn dense_ldl(p: &mut [f64], nr: usize, w: usize, d: &mut [f64], sign: impl Fn(usize) -> i8, rule: PivotRule, wk: &mut Work) -> Result<usize, Error> {
    const NB: usize = 32;
    let mut replaced = 0;
    let mut b0 = 0;
    while b0 < w {
        let b1 = (b0 + NB).min(w);
        // columns b0..b1, left-looking inside the block
        for j in b0..b1 {
            let (left, right) = p.split_at_mut(j * nr);
            let col = &mut right[..nr];
            let mut coef = [0.0; NB];
            for k in b0..j {
                coef[k - b0] = left[k * nr + j] * d[k];
            }
            axpys(&mut col[j..], &left[b0 * nr..], nr, j, &coef[..j - b0]);
            wk.poll((nr - j) * (j - b0 + 1))?;
            let sg = f64::from(sign(j));
            let mut dj = col[j];
            if !(dj * sg > rule.tiny) {
                dj = sg * rule.repl;
                replaced += 1;
            }
            d[j] = dj;
            col[j] = 1.0;
            for x in &mut col[j + 1..] {
                *x /= dj;
            }
        }
        // update the columns to the right
        if b1 < w {
            let (left, right) = p.split_at_mut(b1 * nr);
            wk.update(&mut right[b1..], nr, &left[b0 * nr..], nr, b1, nr - b1, w - b1, &d[b0..b1])?;
        }
        b0 = b1;
    }
    Ok(replaced)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Diagonal matrices: a pivot of the wrong sign, or not above 1e-13, becomes +-1e-7 and is counted.
    #[test]
    fn replaced_pivots_by_hand() {
        let sym = Symbolic::new(6, &[], 100, &|| false).unwrap();
        let mut f = Factor::new(&sym, &|| false).unwrap();
        let (diag, sign) = ([0.0, 0.0, 0.9e-13, -1.1e-13, -3.0, 4.0], [1, -1, 1, -1, 1, 1]);
        f.factor(&sym, &[], &diag, &sign, crate::ipm::PIVOT, &|| false).unwrap();
        assert_eq!(f.replaced, 4);
        let mut r = [1.0; 6];
        f.solve(&sym, &mut r, &mut Vec::new(), &|| false).unwrap();
        assert_eq!(r, [1.0 / 1e-7, -1.0 / 1e-7, 1.0 / 1e-7, -1.0 / 1.1e-13, 1.0 / 1e-7, 0.25]);
    }

    #[test]
    fn random_quasidefinite() {
        let mut seed = 7u64;
        let mut rnd = move || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as usize
        };
        for case in 0..120 {
            let n = [1, 2, 3, 10, 40, 150, 300][case % 7];
            let dens = [1, 2, 6, n][(case / 7) % 4];
            let mut seen = std::collections::BTreeSet::new();
            for _ in 0..n * dens {
                let (i, j) = (rnd() % n, rnd() % n);
                if i != j {
                    seen.insert(((i.min(j)) as u32, (i.max(j)) as u32));
                }
            }
            let ent: Vec<_> = seen.into_iter().collect();
            let sign: Vec<i8> = (0..n).map(|_| if rnd() % 2 == 0 { 1 } else { -1 }).collect();
            let val: Vec<f64> = ent.iter().map(|_| (rnd() % 1000) as f64 / 500.0 - 1.0).collect();
            // quasidefinite: diagonally dominant within each sign class
            let mut diag: Vec<f64> = sign.iter().map(|_| 1.0).collect();
            for (&(i, j), v) in ent.iter().zip(&val) {
                if sign[i as usize] == sign[j as usize] {
                    diag[i as usize] += v.abs();
                    diag[j as usize] += v.abs();
                }
            }
            for i in 0..n {
                diag[i] *= f64::from(sign[i]);
            }
            let sym = Symbolic::new(n, &ent, 1 << 24, &|| false).unwrap();
            let mut f = Factor::new(&sym, &|| false).unwrap();
            f.factor(&sym, &val, &diag, &sign, PivotRule { tiny: 0.0, repl: 1.0 }, &|| false).unwrap();
            assert_eq!(f.replaced, 0);
            let x: Vec<f64> = (0..n).map(|_| (rnd() % 1000) as f64 / 100.0).collect();
            let mut r: Vec<f64> = (0..n).map(|i| diag[i] * x[i]).collect();
            for (&(i, j), v) in ent.iter().zip(&val) {
                r[i as usize] += v * x[j as usize];
                r[j as usize] += v * x[i as usize];
            }
            f.solve(&sym, &mut r, &mut Vec::new(), &|| false).unwrap();
            for i in 0..n {
                assert!((r[i] - x[i]).abs() < 1e-8, "case {case} n {n}: {} {}", r[i], x[i]);
            }
        }
    }
}
