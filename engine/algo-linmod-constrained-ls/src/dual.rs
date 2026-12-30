//! The dual active-set method (Goldfarb and Idnani 1983) for the projection problem
//! minimise (1/2)|w|^2 subject to c_i' w >= d_i.
//!
//! The active normals are kept as N = Q R, Q with orthonormal columns grown by Gram-Schmidt with reorthogonalisation
//! and shrunk by Givens rotations (Daniel, Gragg, Kaufman and Stewart 1976).

use crate::la::{axpy, dot, norm, M};
use crate::{every, poll, Active, Cancel, Error};

pub struct Row {
    pub id: Active,
    /// Column of `cg` (rows of G) or of `ck` (bounds) and the sign of the normal.
    pub from_g: bool,
    pub col: usize,
    pub sign: f64,
    pub d: f64,
    /// Absolute tolerance of the row besides what depends on w.
    pub tol: f64,
}

pub enum End {
    Solved,
    /// Coefficients >= 0 whose combination of the normals vanishes while that of the d_i is positive.
    Infeasible(Vec<(Active, f64)>),
    Cap,
    /// |w| has stopped growing, which exact arithmetic excludes: rounding has the better of it.
    Stalled,
}

pub struct Out {
    pub end: End,
    pub w: Vec<f64>,
    pub active: Vec<Active>,
    pub changes: usize,
}

struct Factor {
    q: Vec<Vec<f64>>,
    /// R by columns, column k with k + 1 entries.
    r: Vec<Vec<f64>>,
}

impl Factor {
    /// (Q'c, c - Q Q'c); the projection is repeated where the first one cancelled.
    fn split(&self, c: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let mut z = c.to_vec();
        let mut s = vec![0.0; self.q.len()];
        let mut before = norm(&z);
        for _ in 0..3 {
            for (s, q) in s.iter_mut().zip(&self.q) {
                let t = dot(q, &z);
                *s += t;
                axpy(-t, q, &mut z);
            }
            let after = norm(&z);
            if after > 0.7 * before {
                break;
            }
            before = after;
        }
        (s, z)
    }
    /// R^-1 s
    fn solve(&self, s: &[f64]) -> Vec<f64> {
        let mut x = s.to_vec();
        for j in (0..x.len()).rev() {
            x[j] /= self.r[j][j];
            let t = x[j];
            axpy(-t, &self.r[j][..j], &mut x[..j]);
        }
        x
    }
    fn push(&mut self, mut s: Vec<f64>, mut z: Vec<f64>, nz: f64) {
        z.iter_mut().for_each(|x| *x /= nz);
        s.push(nz);
        self.q.push(z);
        self.r.push(s);
    }
    /// Remove normal k; `s` and `z` = split(c) follow, so that they are split(c) for the smaller factor.
    fn remove(&mut self, k: usize, s: &mut Vec<f64>, z: &mut [f64]) {
        self.r.remove(k);
        for j in k..self.r.len() {
            // rows j, j+1 of the columns from j on
            let (a, b) = (self.r[j][j], self.r[j][j + 1]);
            let t = a.hypot(b);
            let (c, sn) = if t == 0.0 { (1.0, 0.0) } else { (a / t, b / t) };
            for col in &mut self.r[j..] {
                let (x, y) = (col[j], col[j + 1]);
                col[j] = c * x + sn * y;
                col[j + 1] = c * y - sn * x;
            }
            self.r[j].truncate(j + 1);
            (s[j], s[j + 1]) = (c * s[j] + sn * s[j + 1], c * s[j + 1] - sn * s[j]);
            let (lo, hi) = self.q.split_at_mut(j + 1);
            for (x, y) in lo[j].iter_mut().zip(hi[0].iter_mut()) {
                let (a, b) = (*x, *y);
                *x = c * a + sn * b;
                *y = c * b - sn * a;
            }
        }
        if let (Some(q), Some(t)) = (self.q.pop(), s.pop()) {
            axpy(t, &q, z);
        }
    }
}

/// `size(w)` is a length that every row's tolerance also grows with, by 1e-12 of it.
pub fn run(q: usize, cg: &M, ck: &M, rows: &[Row], size: &dyn Fn(&[f64]) -> f64, cap: usize, cancel: Cancel) -> Result<Out, Error> {
    let normal = |r: &Row| if r.from_g { cg.col(r.col) } else { ck.col(r.col) };
    let mut work = 0;
    let len = rows.iter().map(|r| every(&mut work, q, cancel).map(|()| norm(normal(r)))).collect::<Result<Vec<f64>, _>>()?;
    let mut w = vec![0.0; q];
    let mut act: Vec<usize> = Vec::new();
    let mut is_active = vec![false; rows.len()];
    let mut u: Vec<f64> = Vec::new();
    let mut fac = Factor { q: Vec::new(), r: Vec::new() };
    let mut changes = 0;
    let mut cand: Vec<usize> = Vec::new();
    let mut tol = vec![0.0; rows.len()];
    let slack = |i: usize, w: &[f64]| rows[i].sign * dot(normal(&rows[i]), w) - rows[i].d;
    // violation over the normal's length, 0 when within tolerance
    let short = |i: usize, w: &[f64], tol: &[f64]| {
        let s = slack(i, w);
        if s < -tol[i] {
            if len[i] > 0.0 { -s / len[i] } else { f64::INFINITY }
        } else {
            0.0
        }
    };
    let (mut top, mut idle) = (0.0f64, 0usize);
    let keep = 64.max(rows.len() / 10);
    let end = 'outer: loop {
        poll(cancel)?;
        // The most violated of the candidates; when they are all satisfied, a pass over every row makes new ones.
        let mut best = (0.0, usize::MAX);
        for &i in &cand {
            if !is_active[i] {
                let v = short(i, &w, &tol);
                if v > best.0 {
                    best = (v, i);
                }
            }
        }
        if best.1 == usize::MAX {
            let (zs, ws) = (size(&w), norm(&w));
            let mut all: Vec<(f64, usize)> = Vec::new();
            for i in 0..rows.len() {
                every(&mut work, q, cancel)?;
                tol[i] = rows[i].tol + 1e-12 * zs + 4.0 * f64::EPSILON * (len[i] * ws + rows[i].d.abs());
                if !is_active[i] {
                    let v = short(i, &w, &tol);
                    if v > 0.0 {
                        all.push((v, i));
                    }
                }
            }
            all.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
            all.truncate(keep);
            match all.first() {
                None => break End::Solved,
                Some(&f) => best = f,
            }
            cand = all.iter().map(|x| x.1).collect();
        }
        let p = best.1;
        let c: Vec<f64> = normal(&rows[p]).iter().map(|x| x * rows[p].sign).collect();
        let mut up = 0.0;
        let (mut s, mut z) = fac.split(&c);
        let mut fresh = true;
        loop {
            poll(cancel)?;
            if changes >= cap {
                break 'outer End::Cap;
            }
            changes += 1;
            let r = fac.solve(&s);
            let nz = norm(&z);
            let inside = fac.q.len() >= q || nz <= 1e-10 * len[p];
            // the longest step that keeps the multipliers >= 0 (smallest constraint index on a tie)
            let mut t1 = f64::INFINITY;
            let mut k1 = usize::MAX;
            let rtop = r.iter().fold(0.0f64, |m, x| m.max(x.abs()));
            for (k, &rk) in r.iter().enumerate() {
                if rk > 1e-13 * rtop {
                    let t = u[k] / rk;
                    if t < t1 || (t == t1 && k1 != usize::MAX && act[k] < act[k1]) {
                        (t1, k1) = (t, k);
                    }
                }
            }
            let t2 = if inside { f64::INFINITY } else { (-slack(p, &w) / nz / nz).max(0.0) };
            if t1 == f64::INFINITY && t2 == f64::INFINITY {
                let mut y = vec![(rows[p].id, 1.0)];
                y.extend(act.iter().zip(&r).filter(|(_, &r)| r < 0.0).map(|(&i, &r)| (rows[i].id, -r)));
                break 'outer End::Infeasible(y);
            }
            let t = t1.min(t2);
            if !t.is_finite() {
                return Err(Error::Range);
            }
            if !inside {
                axpy(t, &z, &mut w);
            }
            for (u, r) in u.iter_mut().zip(&r) {
                *u = (*u - t * r).max(0.0);
            }
            up += t;
            if t2 <= t1 {
                // orthogonalised afresh: the updates of z leave rounding errors along the active normals
                let (s, z) = if fresh { (s, z) } else { fac.split(&c) };
                let nz = norm(&z);
                fac.push(s, z, nz);
                act.push(p);
                is_active[p] = true;
                u.push(up);
                let now = norm(&w);
                idle = if now > top { 0 } else { idle + 1 };
                top = top.max(now);
                if idle > 50 {
                    break 'outer End::Stalled;
                }
                break;
            }
            if k1 == usize::MAX {
                return Err(Error::Range);
            }
            fresh = false;
            fac.remove(k1, &mut s, &mut z);
            is_active[act.remove(k1)] = false;
            u.remove(k1);
        }
    };
    Ok(Out { end, w, active: act.into_iter().map(|i| rows[i].id).collect(), changes })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_vector_nearly_in_the_span_is_projected_twice() {
        // by hand: q = (3, 4) / 5 and c = 5 q + 1e-9 (-4, 3): what is left is 1e-9 (-4, 3), at a right angle to q to its own last digits
        let f = Factor { q: vec![vec![0.6, 0.8]], r: vec![vec![1.0]] };
        let (s, z) = f.split(&[3.0 - 4e-9, 4.0 + 3e-9]);
        assert!((s[0] - 5.0).abs() < 1e-14 && (z[0] + 4e-9).abs() < 1e-15 && (z[1] - 3e-9).abs() < 1e-15);
        assert!(dot(&f.q[0], &z).abs() <= 1e-15 * norm(&z), "{:e}", dot(&f.q[0], &z));
    }
}
