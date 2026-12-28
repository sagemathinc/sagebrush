//! The Schur complement M_ij = <A_i, X A_j S^-1> (Helmberg, Rendl, Vanderbei, Wolkowicz 1996, section 4), formed
//! block by block with a choice among three ways per matrix (Fujisawa, Kojima, Nakata 1997 as described by
//! Toh, Tutuncu, Todd 2001, section 3.2.1): the whole product U = X A S^-1, only its needed elements, or the
//! double sum over nonzeros. And the Gram matrix <A_i, A_j>.

use crate::dense::{axpy, dot, poll, Cancel, Gemm};
use crate::problem::{Block, BlockMat, Item};
use crate::Error;

/// the part of one A_i in one dense block: all nonzeros, both triangles
struct Part {
    i: usize,
    /// (row, col, value), off-diagonal elements twice
    full: Vec<(u32, u32, f64)>,
    /// the distinct rows (= columns) with nonzeros
    rows: Vec<u32>,
}

enum Plan {
    /// parts sorted by decreasing number of nonzeros, with the nonzeros of this part and all later ones
    /// `flat`: position and value (off-diagonal ones doubled) of the upper triangles, part t in start[t]..start[t+1]
    Dense { n: usize, parts: Vec<Part>, suffix: Vec<usize>, flat: Vec<(u32, f64)>, start: Vec<usize> },
    /// for every position l: the (i, value) with a nonzero there
    Diag { cols: Vec<Vec<(u32, f64)>> },
}

pub(crate) struct Schur {
    plans: Vec<Plan>,
    m: usize,
}

impl Schur {
    pub fn new(blocks: &[Block], a: &[Vec<Item>]) -> Result<Schur, Error> {
        let mut plans: Vec<Plan> = blocks
            .iter()
            .map(|b| match *b {
                Block::Dense(n) => Plan::Dense { n, parts: Vec::new(), suffix: Vec::new(), flat: Vec::new(), start: vec![0] },
                Block::Diag(n) => Plan::Diag { cols: vec![Vec::new(); n] },
            })
            .collect();
        for (i, l) in a.iter().enumerate() {
            for run in l.chunk_by(|x, y| x.block == y.block) {
                let Some(first) = run.first() else { continue };
                match &mut plans[first.block] {
                    Plan::Dense { parts, .. } => {
                        let mut full = Vec::with_capacity(2 * run.len());
                        for x in run {
                            full.push((x.row as u32, x.col as u32, x.v));
                            if x.row != x.col {
                                full.push((x.col as u32, x.row as u32, x.v));
                            }
                        }
                        let mut rows: Vec<u32> = full.iter().map(|x| x.0).collect();
                        rows.sort_unstable();
                        rows.dedup();
                        parts.push(Part { i, full, rows });
                    }
                    Plan::Diag { cols } => {
                        for x in run {
                            cols[x.row].push((i as u32, x.v));
                        }
                    }
                }
            }
        }
        for p in &mut plans {
            if let Plan::Dense { n, parts, suffix, flat, start } = p {
                parts.sort_by_key(|q| std::cmp::Reverse(q.full.len()));
                *suffix = parts.iter().map(|q| q.full.len()).collect();
                for t in (1..suffix.len()).rev() {
                    suffix[t - 1] += suffix[t];
                }
                for q in parts.iter() {
                    // n <= MAX_BLOCK = 2^16 (checked by the solver), so the positions fit
                    flat.extend(q.full.iter().filter(|x| x.0 <= x.1).map(|&(a, b, v)| (a + b * *n as u32, if a == b { v } else { 2.0 * v })));
                    start.push(flat.len());
                }
            }
        }
        Ok(Schur { plans, m: a.len() })
    }

    /// M, in the lower triangle of `out` (m x m); the rest of `out` is set to zero.
    pub fn form(&self, g: &mut Gemm, x: &BlockMat, sinv: &BlockMat, out: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        out.fill(0.0);
        let m = self.m;
        for ((p, x), si) in self.plans.iter().zip(x).zip(sinv) {
            match p {
                Plan::Diag { cols } => {
                    for (l, c) in cols.iter().enumerate() {
                        if l % 64 == 0 || c.len() > 500 {
                            poll(cancel)?;
                        }
                        diag_col(c, x[l] * si[l], out, m);
                    }
                }
                Plan::Dense { n, parts, suffix, flat, start } => {
                    let n = *n;
                    let mut u: Vec<f64> = Vec::new();
                    for (t, part) in parts.iter().enumerate() {
                        let (nz, r, later) = (part.full.len(), part.rows.len(), suffix[t]);
                        // rough costs in units of one indirect multiply-add
                        let c3 = 2.0 * nz as f64 * later as f64;
                        let cw = 0.5 * nz as f64 * n as f64;
                        let c2 = cw + later as f64 * (r as f64 + 4.0);
                        let c1 = cw + 0.15 * r as f64 * (n as f64) * (n as f64) + (n as f64) * (n as f64) + 0.6 * later as f64;
                        if t % 16 == 0 || c3.min(c2).min(c1) > 1e5 {
                            poll(cancel)?;
                        }
                        let mut put = |k: usize, v: f64| {
                            let (lo, hi) = (part.i.min(k), part.i.max(k));
                            out[hi + lo * m] += v;
                        };
                        if c3 <= c2 && c3 <= c1 {
                            for q in &parts[t..] {
                                let mut s = 0.0;
                                for &(a, b, v) in &part.full {
                                    let (xa, sb) = (&x[a as usize * n..(a as usize + 1) * n], &si[b as usize * n..(b as usize + 1) * n]);
                                    let mut z = 0.0;
                                    for &(p, q, w) in &q.full {
                                        z += w * xa[p as usize] * sb[q as usize];
                                    }
                                    s += v * z;
                                }
                                put(q.i, s);
                            }
                            continue;
                        }
                        // W' = (A S^-1)' on the nonzero rows: n x r
                        let mut wt = vec![0.0; n * r];
                        for &(a, b, v) in &part.full {
                            let k = part.rows.partition_point(|&z| z < a);
                            axpy(v, &si[b as usize * n..(b as usize + 1) * n], &mut wt[k * n..(k + 1) * n]);
                        }
                        if c2 <= c1 {
                            // U_pq = sum_k X[p, rows k] W[k, q], for the needed (p, q) only; W and X[rows, :] by columns
                            let mut w = vec![0.0; n * r];
                            let mut xr = vec![0.0; n * r];
                            for (k, &a) in part.rows.iter().enumerate() {
                                let xa = &x[a as usize * n..(a as usize + 1) * n];
                                for q in 0..n {
                                    w[k + q * r] = wt[q + k * n];
                                    xr[k + q * r] = xa[q];
                                }
                            }
                            for q in &parts[t..] {
                                let mut s = 0.0;
                                for &(a, b, v) in &q.full {
                                    s += v * dot(&xr[a as usize * r..(a as usize + 1) * r], &w[b as usize * r..(b as usize + 1) * r]);
                                }
                                put(q.i, s);
                            }
                        } else {
                            // U' = (X[:, rows] W)' = W' X[rows, :]
                            let mut xr = vec![0.0; n * r];
                            for (k, &a) in part.rows.iter().enumerate() {
                                for (q, &v) in x[a as usize * n..(a as usize + 1) * n].iter().enumerate() {
                                    xr[k + q * r] = v;
                                }
                            }
                            u.resize(n * n, 0.0);
                            g.mul(&wt, &xr, &mut u, n, r, n, cancel)?;
                            // A_j is symmetric: <A_j, U> = <A_j, (U + U') / 2>, upper triangle
                            crate::dense::symmetrize(&mut u, n);
                            for (s, q) in parts.iter().enumerate().skip(t) {
                                put(q.i, gather(&flat[start[s]..start[s + 1]], &u));
                            }
                        }
                    }
                }
            }
        }
        Ok(())
    }
}

/// sum of v u[at]
fn gather(l: &[(u32, f64)], u: &[f64]) -> f64 {
    let mut s = [0.0f64; 4];
    let c = l.chunks_exact(4);
    let tail: f64 = c.remainder().iter().map(|&(p, v)| v * u[p as usize]).sum();
    for q in c {
        for (s, &(p, v)) in s.iter_mut().zip(q) {
            *s += v * u[p as usize];
        }
    }
    s[0] + s[1] + s[2] + s[3] + tail
}

/// adds w v v' to the lower triangle of the m x m `out`, for the sparse column v (indices increasing)
fn diag_col(c: &[(u32, f64)], w: f64, out: &mut [f64], m: usize) {
    for (t, &(i, v)) in c.iter().enumerate() {
        let col = &mut out[i as usize * m..(i as usize + 1) * m];
        for &(k, z) in &c[t..] {
            col[k as usize] += w * v * z;
        }
    }
}

/// The Gram matrix <A_i, A_j>, lower triangle of `out`.
pub(crate) fn gram(blocks: &[Block], a: &[Vec<Item>], out: &mut [f64], cancel: Cancel) -> Result<(), Error> {
    let m = a.len();
    out.fill(0.0);
    let mut all: Vec<(usize, usize, usize, u32, f64)> = Vec::new();
    all.try_reserve_exact(a.iter().map(Vec::len).sum()).map_err(|_| Error::OutOfMemory)?;
    for (i, l) in a.iter().enumerate() {
        for x in l {
            // an off-diagonal element counts twice in the inner product
            let w = if matches!(blocks[x.block], Block::Dense(_)) && x.row != x.col { std::f64::consts::SQRT_2 } else { 1.0 };
            all.push((x.block, x.col, x.row, i as u32, x.v * w));
        }
    }
    poll(cancel)?;
    all.sort_unstable_by_key(|e| (e.0, e.1, e.2, e.3));
    let mut col = Vec::new();
    for (t, run) in all.chunk_by(|p, q| (p.0, p.1, p.2) == (q.0, q.1, q.2)).enumerate() {
        if t % 64 == 0 || run.len() > 500 {
            poll(cancel)?;
        }
        col.clear();
        col.extend(run.iter().map(|e| (e.3, e.4)));
        diag_col(&col, 1.0, out, m);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// all three ways against trace(A_i X A_j S) written out, and the Gram matrix against trace(A_i A_j)
    #[test]
    fn against_the_definition() {
        let n = 14;
        let blocks = [Block::Dense(n), Block::Diag(3)];
        let f = |i: usize, j: usize, k: usize| ((i.min(j) * 7 + i.max(j) * 3 + k * 5 + i * j) as f64).sin();
        let item = |row: usize, col: usize, k| Item { block: 0, row, col, v: f(row, col, k) };
        let all = |k| (0..n).flat_map(move |j| (0..=j).map(move |i| item(i, j, k)));
        // full, full, two rows, single elements, and a part in the diagonal block
        let mut a: Vec<Vec<Item>> = vec![all(1).collect(), all(2).collect(), all(3).filter(|x| x.row < 2).collect(), vec![item(2, 9, 4)], vec![item(5, 5, 5)]];
        for (k, l) in a.iter_mut().enumerate() {
            l.extend((0..3).filter(|r| (r + k) % 2 == 0).map(|r| Item { block: 1, row: r, col: r, v: 1.0 + (r + k) as f64 }));
        }
        let sym = |k| (0..n * n).map(|c| f(c % n, c / n, k)).collect::<Vec<f64>>();
        let (x, s) = (vec![sym(11), vec![1.0, 2.0, 3.0]], vec![sym(12), vec![0.5, 4.0, 0.25]]);
        let full = |l: &[Item]| {
            let mut t = vec![0.0; n * n];
            for i in l.iter().filter(|i| i.block == 0) {
                (t[i.row + i.col * n], t[i.col + i.row * n]) = (i.v, i.v);
            }
            t
        };
        let times = |p: &[f64], q: &[f64]| (0..n * n).map(|c| (0..n).map(|k| p[c % n + k * n] * q[k + c / n * n]).sum()).collect::<Vec<f64>>();
        let line = |l: &[Item], r: usize| l.iter().filter(|i| i.block == 1 && i.row == r).map(|i| i.v).sum::<f64>();
        let m = a.len();
        let (mut got, mut inner) = (vec![0.0; m * m], vec![0.0; m * m]);
        Schur::new(&blocks, &a).unwrap().form(&mut Gemm::new().unwrap(), &x, &s, &mut got, &|| false).unwrap();
        gram(&blocks, &a, &mut inner, &|| false).unwrap();
        for i in 0..m {
            for j in 0..=i {
                let (p, q) = (full(&a[i]), full(&a[j]));
                let u = times(&times(&x[0], &q), &s[0]);
                let want = dot(&p, &u) + (0..3).map(|r| line(&a[i], r) * line(&a[j], r) * x[1][r] * s[1][r]).sum::<f64>();
                assert!((got[i + j * m] - want).abs() < 1e-11 * (1.0 + want.abs()), "{i} {j} {} {want}", got[i + j * m]);
                let want = dot(&p, &q) + (0..3).map(|r| line(&a[i], r) * line(&a[j], r)).sum::<f64>();
                assert!((inner[i + j * m] - want).abs() < 1e-12 * (1.0 + want.abs()));
            }
        }
    }
}
