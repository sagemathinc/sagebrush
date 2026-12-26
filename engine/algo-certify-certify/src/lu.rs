//! Sparse LU factorisation modulo a prime p < 2^62, with Markowitz's choice of pivots; a dense block takes over when
//! the rest has filled up. Rank revealing: a row or column that becomes zero gets no pivot.

use crate::num::{Ctl, Error, Tick};
use sagebrush_bigint::nmod::{mul_shoup, Modulus};
use std::collections::BTreeSet;

/// One sparse pivot step.
struct Step {
    row: u32,
    col: u32,
    inv: u64,
    /// Ends of this step's parts of `l` and `u`.
    lend: usize,
    uend: usize,
}

pub(crate) struct Lu {
    p: Modulus,
    k: usize,
    steps: Vec<Step>,
    /// (row, multiplier) of the rows eliminated in each step.
    l: Vec<(u32, u64)>,
    /// (column, value) of the pivot row, without the pivot.
    u: Vec<(u32, u64)>,
    drows: Vec<u32>,
    dcols: Vec<u32>,
    dinv: Vec<u64>,
    /// The dense block in pivot order: multipliers below the diagonal, U on and above it.
    d: Vec<u64>,
}

/// A sum of products below 2^124, reduced in time.
struct Acc {
    s: u128,
    n: u32,
}

impl Acc {
    #[inline(always)]
    fn new(x: u64) -> Acc {
        Acc { s: x as u128, n: 0 }
    }
    #[inline(always)]
    fn add(&mut self, p: &Modulus, a: u64, b: u64) {
        self.s += a as u128 * b as u128;
        self.n += 1;
        if self.n == 14 {
            self.s = p.reduce_u128(self.s) as u128;
            self.n = 0;
        }
    }
}

fn dense_dot(p: &Modulus, a: &[u64], b: &[u64]) -> u64 {
    let mut r = 0u128;
    for (x, y) in a.chunks(14).zip(b.chunks(14)) {
        for (&s, &t) in x.iter().zip(y) {
            r += s as u128 * t as u128;
        }
        r = p.reduce_u128(r) as u128;
    }
    r as u64
}

impl Lu {
    /// Factor the k by k matrix with these rows (distinct columns, values in 1..p).
    pub fn new(p: Modulus, k: usize, mut rows: Vec<Vec<(u32, u64)>>, ctl: &Ctl) -> Result<Lu, Error> {
        let mut lu = Lu { p, k, steps: vec![], l: vec![], u: vec![], drows: vec![], dcols: vec![], dinv: vec![], d: vec![] };
        let mut cols: Vec<Vec<u32>> = vec![vec![]; k];
        let mut nnz = 0usize;
        for (i, r) in rows.iter().enumerate() {
            nnz += r.len();
            for &(j, _) in r {
                cols[j as usize].push(i as u32);
            }
        }
        // the nonzero active rows and columns by their number of entries
        let mut byrow: BTreeSet<(u32, u32)> = (0..k).filter(|&i| !rows[i].is_empty()).map(|i| (rows[i].len() as u32, i as u32)).collect();
        let mut bycol: BTreeSet<(u32, u32)> = (0..k).filter(|&j| !cols[j].is_empty()).map(|j| (cols[j].len() as u32, j as u32)).collect();
        // position + 1 of each column in the row being changed
        let mut at = vec![0u32; k];
        let mut tick = Tick::new(ctl);
        while let (Some(&(rc, ri)), Some(&(cc, cj))) = (byrow.first(), bycol.first()) {
            // (an entry takes 16 bytes)
            ctl.admit(lu.l.len() + lu.u.len() + nnz, 128, "factorisation")?;
            // (in u64: on a 32-bit machine the product passes usize from order 65536 on)
            let area = byrow.len() as u64 * bycol.len() as u64;
            if rc > 1 && cc > 1 && nnz as u64 * 5 > area {
                break;
            }
            // the pivot
            let (pi, pj) = if cc == 1 {
                (cols[cj as usize][0], cj)
            } else if rc == 1 {
                (ri, rows[ri as usize][0].0)
            } else {
                let mut best = (u64::MAX, 0, 0);
                for &(cc, j) in bycol.iter().take(4) {
                    tick.add(cc as usize)?;
                    for &i in &cols[j as usize] {
                        let cost = (cc as u64 - 1) * (rows[i as usize].len() as u64 - 1);
                        best = best.min((cost, i, j));
                    }
                }
                for &(rc, i) in byrow.iter().take(4) {
                    tick.add(rc as usize)?;
                    for &(j, _) in &rows[i as usize] {
                        let cost = (rc as u64 - 1) * (cols[j as usize].len() as u64 - 1);
                        best = best.min((cost, i, j));
                    }
                }
                (best.1, best.2)
            };
            let (pi_, pj_) = (pi as usize, pj as usize);
            let mut prow = std::mem::take(&mut rows[pi_]);
            byrow.remove(&(prow.len() as u32, pi));
            nnz -= prow.len();
            let at_p = prow.iter().position(|e| e.0 == pj).ok_or(Error::Internal("LU: pivot"))?;
            let pv = prow.swap_remove(at_p).1;
            let inv = p.inv(pv).ok_or(Error::Internal("LU: pivot not invertible"))?;
            // take the pivot row out of its columns
            for &(j, _) in &prow {
                let c = &mut cols[j as usize];
                tick.add(c.len() + 1)?;
                bycol.remove(&(c.len() as u32, j));
                if let Some(t) = c.iter().position(|&i| i == pi) {
                    c.swap_remove(t);
                }
            }
            let below = std::mem::take(&mut cols[pj_]);
            bycol.remove(&(below.len() as u32, pj));
            for &i in below.iter().filter(|&&i| i != pi) {
                let row = &mut rows[i as usize];
                tick.add(row.len() + 4 * prow.len() + 1)?;
                byrow.remove(&(row.len() as u32, i));
                nnz -= row.len();
                let t = row.iter().position(|e| e.0 == pj).ok_or(Error::Internal("LU: column list"))?;
                let f = p.mul(row.swap_remove(t).1, inv);
                lu.l.push((i, f));
                let (nf, nfp) = (p.neg(f), p.shoup(p.neg(f)));
                for (t, e) in row.iter().enumerate() {
                    at[e.0 as usize] = t as u32 + 1;
                }
                let old = row.len();
                let mut dead = false;
                for &(j, v) in &prow {
                    let w = mul_shoup(v, nf, nfp, p.n);
                    match at[j as usize] {
                        0 => {
                            row.push((j, w));
                            cols[j as usize].push(i);
                        }
                        t => {
                            let e = &mut row[t as usize - 1];
                            e.1 = p.add(e.1, w);
                            dead |= e.1 == 0;
                        }
                    }
                }
                for e in &row[..old] {
                    at[e.0 as usize] = 0;
                }
                if dead {
                    for e in row.iter().filter(|e| e.1 == 0) {
                        let c = &mut cols[e.0 as usize];
                        if let Some(t) = c.iter().position(|&r| r == i) {
                            c.swap_remove(t);
                        }
                    }
                    row.retain(|e| e.1 != 0);
                }
                nnz += row.len();
                if !row.is_empty() {
                    byrow.insert((row.len() as u32, i));
                }
            }
            for &(j, _) in &prow {
                let c = cols[j as usize].len() as u32;
                if c > 0 {
                    bycol.insert((c, j));
                }
            }
            lu.u.append(&mut prow);
            lu.steps.push(Step { row: pi, col: pj, inv, lend: lu.l.len(), uend: lu.u.len() });
        }
        if !byrow.is_empty() && !bycol.is_empty() {
            let rs: Vec<u32> = byrow.iter().map(|t| t.1).collect();
            let cs: Vec<u32> = bycol.iter().map(|t| t.1).collect();
            lu.dense(&rows, rs, cs, &mut tick, ctl)?;
        }
        Ok(lu)
    }

    fn dense(&mut self, rows: &[Vec<(u32, u64)>], mut rs: Vec<u32>, cs: Vec<u32>, tick: &mut Tick, ctl: &Ctl) -> Result<(), Error> {
        let p = self.p;
        let w = cs.len();
        ctl.admit(rs.len().saturating_mul(w), 64, "dense part of the factorisation")?;
        let mut at = vec![0usize; self.k];
        for (t, &j) in cs.iter().enumerate() {
            at[j as usize] = t;
        }
        let mut a: Vec<Vec<u64>> = Vec::with_capacity(rs.len());
        for &i in &rs {
            let mut r = vec![0u64; w];
            for &(j, v) in &rows[i as usize] {
                r[at[j as usize]] = v;
            }
            a.push(r);
        }
        // pivots are taken in blocks of B columns: the rows to the right of a block get B updates at once, so that
        // B products share one reduction
        const B: usize = 14;
        let mut pc: Vec<usize> = vec![]; // the pivot columns
        let mut c0 = 0;
        while c0 < w && pc.len() < a.len() {
            let c1 = (c0 + B).min(w);
            let t0 = pc.len();
            for c in c0..c1 {
                let t = pc.len();
                // column c is up to date in its block
                let Some(r) = (t..a.len()).find(|&r| a[r][c] != 0) else { continue };
                a.swap(t, r);
                rs.swap(t, r);
                let inv = p.inv(a[t][c]).ok_or(Error::Internal("LU: pivot not invertible"))?;
                self.dinv.push(inv);
                let (top, rest) = a.split_at_mut(t + 1);
                let src = &top[t];
                for row in rest {
                    tick.add(B)?;
                    if row[c] == 0 {
                        continue;
                    }
                    let f = p.mul(row[c], inv);
                    row[c] = f;
                    let nf = p.neg(f);
                    for x in c + 1..c1 {
                        row[x] = p.reduce_u128(row[x] as u128 + nf as u128 * src[x] as u128);
                    }
                }
                pc.push(c);
            }
            // the columns to the right: rows t0.. in order, each with the finished pivot rows above it in the block
            let new = &pc[t0..];
            for r in t0..a.len() {
                let (top, rest) = a.split_at_mut(r);
                let row = &mut rest[0];
                let used = new.len().min(r - t0);
                tick.add(used * (w - c1) + 1)?;
                let f: Vec<(u64, &[u64])> =
                    (0..used).map(|s| (p.neg(row[new[s]]), &top[t0 + s][c1..])).filter(|t| t.0 != 0).collect();
                if f.is_empty() {
                    continue;
                }
                for (x, e) in row[c1..].iter_mut().enumerate() {
                    let mut s = *e as u128;
                    for (g, src) in &f {
                        s += *g as u128 * src[x] as u128;
                    }
                    *e = p.reduce_u128(s);
                }
            }
            c0 = c1;
        }
        let r = pc.len();
        self.d = Vec::with_capacity(r * r);
        for row in &a[..r] {
            self.d.extend(pc.iter().map(|&c| row[c]));
        }
        self.drows = rs[..r].to_vec();
        self.dcols = pc.iter().map(|&c| cs[c]).collect();
        Ok(())
    }

    pub fn rank(&self) -> usize {
        self.steps.len() + self.drows.len()
    }

    /// The rows and the columns that have a pivot, in pivot order.
    pub fn pivots(&self) -> (Vec<u32>, Vec<u32>) {
        let r = self.steps.iter().map(|s| s.row).chain(self.drows.iter().copied()).collect();
        let c = self.steps.iter().map(|s| s.col).chain(self.dcols.iter().copied()).collect();
        (r, c)
    }

    /// Word operations of one solve, roughly.
    pub fn work(&self) -> usize {
        self.k + self.l.len() + self.u.len() + self.d.len()
    }

    /// x with M x = b modulo p, for full rank.
    pub fn solve(&self, mut b: Vec<u64>) -> Vec<u64> {
        let p = &self.p;
        let mut l0 = 0;
        for s in &self.steps {
            let v = b[s.row as usize];
            if v != 0 {
                let nv = p.neg(v);
                for &(i, f) in &self.l[l0..s.lend] {
                    let e = &mut b[i as usize];
                    *e = p.reduce_u128(*e as u128 + f as u128 * nv as u128);
                }
            }
            l0 = s.lend;
        }
        let mut x = vec![0u64; self.k];
        let r = self.drows.len();
        let mut y: Vec<u64> = Vec::with_capacity(r);
        for t in 0..r {
            let s = dense_dot(p, &self.d[t * r..t * r + t], &y);
            y.push(p.sub(b[self.drows[t] as usize], s));
        }
        for t in (0..r).rev() {
            let s = dense_dot(p, &self.d[t * r + t + 1..(t + 1) * r], &y[t + 1..]);
            y[t] = p.mul(p.sub(y[t], s), self.dinv[t]);
            x[self.dcols[t] as usize] = y[t];
        }
        for (t, s) in self.steps.iter().enumerate().rev() {
            let u0 = if t == 0 { 0 } else { self.steps[t - 1].uend };
            let mut acc = Acc::new(0);
            for &(j, v) in &self.u[u0..s.uend] {
                acc.add(p, v, x[j as usize]);
            }
            let r = p.sub(b[s.row as usize], p.reduce_u128(acc.s));
            x[s.col as usize] = p.mul(r, s.inv);
        }
        x
    }

    /// y with M'y = c modulo p, for full rank.
    pub fn solve_t(&self, mut c: Vec<u64>) -> Vec<u64> {
        let p = &self.p;
        let mut w = vec![0u64; self.steps.len()];
        let mut u0 = 0;
        for (t, s) in self.steps.iter().enumerate() {
            let v = p.mul(c[s.col as usize], s.inv);
            w[t] = v;
            if v != 0 {
                let nv = p.neg(v);
                for &(j, f) in &self.u[u0..s.uend] {
                    let e = &mut c[j as usize];
                    *e = p.reduce_u128(*e as u128 + f as u128 * nv as u128);
                }
            }
            u0 = s.uend;
        }
        let r = self.drows.len();
        let mut z: Vec<u64> = self.dcols.iter().map(|&j| c[j as usize]).collect();
        for t in 0..r {
            z[t] = p.mul(z[t], self.dinv[t]);
            axpy(p, z[t], &self.d[t * r + t + 1..(t + 1) * r], t, &mut z);
        }
        for t in (0..r).rev() {
            let v = z[t];
            let nv = p.neg(v);
            let np = p.shoup(nv);
            for (e, &f) in z[..t].iter_mut().zip(&self.d[t * r..t * r + t]) {
                *e = p.add(*e, mul_shoup(f, nv, np, p.n));
            }
        }
        let mut y = vec![0u64; self.k];
        for (t, &i) in self.drows.iter().enumerate() {
            y[i as usize] = z[t];
        }
        for (t, s) in self.steps.iter().enumerate().rev() {
            let l0 = if t == 0 { 0 } else { self.steps[t - 1].lend };
            let mut acc = Acc::new(0);
            for &(i, f) in &self.l[l0..s.lend] {
                acc.add(p, f, y[i as usize]);
            }
            y[s.row as usize] = p.sub(w[t], p.reduce_u128(acc.s));
        }
        y
    }
}

/// z[t+1..] -= v u.
fn axpy(p: &Modulus, v: u64, u: &[u64], t: usize, z: &mut [u64]) {
    let nv = p.neg(v);
    let np = p.shoup(nv);
    for (e, &f) in z[t + 1..].iter_mut().zip(u) {
        *e = p.add(*e, mul_shoup(f, nv, np, p.n));
    }
}
