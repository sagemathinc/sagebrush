//! Sparse LU of the basis matrix (Markowitz order) with product form updates.

use crate::model::Error;
use crate::num::Num;

type Sparse<T> = Vec<(usize, T)>;

/// B = the matrix whose column q (a basis position) has entries in rows 0..m.
#[derive(Clone, Debug)]
pub struct Lu<T> {
    /// step k eliminates with row p[k] and position q[k]
    p: Vec<usize>,
    q: Vec<usize>,
    piv: Vec<T>,
    /// multipliers of step k: (row, factor)
    low: Vec<Sparse<T>>,
    /// U by rows: (position, value), without the pivot
    urow: Vec<Sparse<T>>,
    /// U by columns, for the position q[k]: (row, value), without the pivot
    ucol: Vec<Sparse<T>>,
    /// updates: position r replaced, by a column whose solution is w (w_r apart)
    eta: Vec<(usize, T, Sparse<T>)>,
    eta_nnz: usize,
    nnz: usize,
    /// most entries, with the updates
    limit: usize,
}

pub type Stop<'a> = &'a dyn Fn() -> bool;

impl<T: Num> Lu<T> {
    /// Factor the m x m matrix given by columns.
    pub fn new(m: usize, cols: &[Sparse<T>], max_fill: usize, stop: Stop) -> Result<Lu<T>, Error> {
        let mut rows: Vec<Sparse<T>> = vec![vec![]; m];
        // rows that have, or had, an entry in the column
        let mut pat: Vec<Vec<usize>> = vec![vec![]; m];
        let mut count = vec![0usize; m];
        let mut scale = vec![0f64; m];
        let mut live = 0usize;
        for (q, col) in cols.iter().enumerate() {
            for (i, x) in col {
                rows[*i].push((q, x.clone()));
                pat[q].push(*i);
                scale[q] = scale[q].max(x.mag());
            }
            count[q] = col.len();
            live += col.len();
        }
        let mut lu = Lu {
            p: Vec::with_capacity(m),
            q: Vec::with_capacity(m),
            piv: Vec::with_capacity(m),
            low: Vec::with_capacity(m),
            urow: Vec::with_capacity(m),
            ucol: vec![],
            eta: vec![],
            eta_nnz: 0,
            nnz: 0,
            limit: max_fill,
        };
        let (mut row_done, mut col_done) = (vec![false; m], vec![false; m]);
        let mut col_stack: Vec<usize> = (0..m).rev().filter(|&q| count[q] == 1).collect();
        let mut row_stack: Vec<usize> = (0..m).rev().filter(|&i| rows[i].len() == 1).collect();
        let mut active: Vec<usize> = vec![];
        let mut listed = false;
        // position in the row being updated of each column, plus one
        let mut at = vec![0usize; m];
        // columns in which an entry has become zero: its row is still in `pat`, and must not be put there again each
        // time the entry comes back, or `pat` would outgrow the matrix
        let mut gone = vec![false; m];
        for _ in 0..m {
            if stop() {
                return Err(Error::Cancelled);
            }
            let mut pick = None;
            while let Some(q) = col_stack.pop() {
                if !col_done[q] && count[q] == 1 {
                    pick = pat[q].iter().find(|&&i| !row_done[i] && rows[i].iter().any(|e| e.0 == q)).map(|&i| (i, q));
                    break;
                }
            }
            if pick.is_none() {
                while let Some(i) = row_stack.pop() {
                    if !row_done[i] && rows[i].len() == 1 {
                        pick = Some((i, rows[i][0].0));
                        break;
                    }
                }
            }
            if pick.is_none() {
                if !listed {
                    active = (0..m).filter(|&q| !col_done[q]).collect();
                    listed = true;
                }
                active.retain(|&q| !col_done[q]);
                let q = active.iter().copied().min_by_key(|&q| (count[q], q)).ok_or(Error::Singular)?;
                let mut cand: Vec<(usize, f64)> = vec![];
                pat[q].retain(|&i| {
                    let e = if row_done[i] { None } else { rows[i].iter().find(|e| e.0 == q) };
                    if let Some(e) = e {
                        cand.push((i, e.1.mag()));
                    }
                    e.is_some()
                });
                let big = cand.iter().fold(0f64, |a, e| a.max(e.1));
                pick = cand
                    .iter()
                    .filter(|e| T::EXACT || e.1 >= 0.1 * big)
                    .min_by_key(|e| (rows[e.0].len(), e.0))
                    .map(|e| (e.0, q));
            }
            let (r, q) = pick.ok_or(Error::Singular)?;
            let mut prow = std::mem::take(&mut rows[r]);
            let k = prow.iter().position(|e| e.0 == q).ok_or(Error::Singular)?;
            let piv = prow.swap_remove(k).1;
            if piv.is_zero() || (!T::EXACT && piv.mag() <= 1e-28 * scale[q]) {
                return Err(Error::Singular);
            }
            if !piv.is_finite() {
                return Err(Error::Overflow);
            }
            row_done[r] = true;
            col_done[q] = true;
            live -= prow.len() + 1;
            for (c, _) in &prow {
                count[*c] -= 1;
                if count[*c] == 1 {
                    col_stack.push(*c);
                }
            }
            let mut low = vec![];
            if count[q] > 1 {
                for i in std::mem::take(&mut pat[q]) {
                    if row_done[i] {
                        continue;
                    }
                    let row = &mut rows[i];
                    let Some(k) = row.iter().position(|e| e.0 == q) else { continue };
                    let f = row.swap_remove(k).1.div(&piv);
                    let before = row.len() + 1;
                    if !prow.is_empty() {
                        for (k, e) in row.iter().enumerate() {
                            at[e.0] = k + 1;
                        }
                        for (c, x) in &prow {
                            if at[*c] > 0 {
                                let e = &mut row[at[*c] - 1].1;
                                *e = e.sub_mul(&f, x);
                            } else {
                                row.push((*c, f.mul(x).neg()));
                                if !gone[*c] || !pat[*c].contains(&i) {
                                    pat[*c].push(i);
                                }
                                count[*c] += 1;
                            }
                        }
                        for e in row.iter() {
                            at[e.0] = 0;
                        }
                        row.retain(|e| {
                            if e.1.is_zero() {
                                gone[e.0] = true;
                                count[e.0] -= 1;
                                if count[e.0] == 1 {
                                    col_stack.push(e.0);
                                }
                            }
                            !e.1.is_zero()
                        });
                    }
                    live = live + row.len() - before;
                    if row.len() == 1 {
                        row_stack.push(i);
                    }
                    low.push((i, f));
                }
                if stop() {
                    return Err(Error::Cancelled);
                }
            }
            lu.nnz += low.len() + prow.len() + 1;
            if lu.nnz.saturating_add(live) > max_fill {
                return Err(Error::TooLarge);
            }
            lu.p.push(r);
            lu.q.push(q);
            lu.piv.push(piv);
            lu.low.push(low);
            lu.urow.push(prow);
        }
        let mut step = vec![0usize; m];
        for (k, q) in lu.q.iter().enumerate() {
            step[*q] = k;
        }
        lu.ucol = vec![vec![]; m];
        for (k, row) in lu.urow.iter().enumerate() {
            for (c, x) in row {
                lu.ucol[step[*c]].push((lu.p[k], x.clone()));
            }
        }
        Ok(lu)
    }

    /// Solve B x = a: `a` is indexed by rows, the result by positions. If `size` is given (by equations, that is rows; only
    /// without updates), it is raised to the size of the terms met on the way: x solves the equations up to errors of
    /// that size times the rounding unit.
    pub fn ftran(&self, mut a: Vec<T>, mut size: Option<&mut Vec<f64>>) -> Vec<T> {
        let m = self.p.len();
        let mut second = vec![0f64; if size.is_some() { m } else { 0 }];
        for (k, low) in self.low.iter().enumerate() {
            if low.is_empty() || a[self.p[k]].is_zero() {
                continue;
            }
            let v = a[self.p[k]].clone();
            for (i, f) in low {
                a[*i] = a[*i].sub_mul(f, &v);
                if let Some(g) = size.as_deref_mut() {
                    g[*i] = g[*i].max(f.mag() * v.mag());
                }
            }
        }
        let mut x = vec![T::zero(); m];
        for k in (0..m).rev() {
            let p = self.p[k];
            if a[p].is_zero() {
                continue;
            }
            let v = a[p].div(&self.piv[k]);
            for (i, f) in &self.ucol[k] {
                a[*i] = a[*i].sub_mul(f, &v);
                if size.is_some() {
                    second[*i] = second[*i].max(f.mag() * v.mag());
                }
            }
            x[self.q[k]] = v;
        }
        if let Some(g) = size {
            // errors of the triangular system U x = v, taken back through L
            for k in (0..m).rev() {
                let v = second[self.p[k]];
                for (i, f) in &self.low[k] {
                    second[*i] = second[*i].max(f.mag() * v);
                }
            }
            g.iter_mut().zip(second).for_each(|(g, s)| *g = g.max(s));
        }
        for (r, wr, w) in &self.eta {
            if x[*r].is_zero() {
                continue;
            }
            let v = x[*r].div(wr);
            for (i, f) in w {
                x[*i] = x[*i].sub_mul(f, &v);
            }
            x[*r] = v;
        }
        x
    }

    /// Solve y' B = c': `c` is indexed by positions, the result by rows; `size` as in `ftran`, equations are positions.
    pub fn btran(&self, mut c: Vec<T>, mut size: Option<&mut Vec<f64>>) -> Vec<T> {
        for (r, wr, w) in self.eta.iter().rev() {
            let mut v = c[*r].clone();
            for (i, f) in w {
                if !c[*i].is_zero() {
                    v = v.sub_mul(f, &c[*i]);
                }
            }
            c[*r] = v.div(wr);
        }
        let m = self.p.len();
        let mut y = vec![T::zero(); m];
        for k in 0..m {
            let q = self.q[k];
            if c[q].is_zero() {
                continue;
            }
            let v = c[q].div(&self.piv[k]);
            for (i, f) in &self.urow[k] {
                c[*i] = c[*i].sub_mul(f, &v);
                if let Some(g) = size.as_deref_mut() {
                    g[*i] = g[*i].max(f.mag() * v.mag());
                }
            }
            y[self.p[k]] = v;
        }
        let mut second = vec![0f64; if size.is_some() { m } else { 0 }];
        for (k, low) in self.low.iter().enumerate().rev() {
            if low.is_empty() {
                continue;
            }
            let mut v = y[self.p[k]].clone();
            for (i, f) in low {
                if !y[*i].is_zero() {
                    v = v.sub_mul(f, &y[*i]);
                    if size.is_some() {
                        second[self.p[k]] = second[self.p[k]].max(f.mag() * y[*i].mag());
                    }
                }
            }
            y[self.p[k]] = v;
        }
        if let Some(g) = size {
            // errors of the triangular system in L, taken back through U
            for k in 0..m {
                let (q, v) = (self.q[k], second[self.p[k]]);
                g[q] = g[q].max(self.piv[k].mag() * v);
                for (i, f) in &self.urow[k] {
                    g[*i] = g[*i].max(f.mag() * v);
                }
            }
        }
        y
    }

    /// Position r now holds a column whose solution was w. `false` if it is time to factor afresh instead.
    pub fn update(&mut self, r: usize, w: &[T]) -> bool {
        // f64: always afresh, so that rounding errors do not pile up over the pivots
        if !T::EXACT || self.eta.len() >= 60 || self.eta_nnz > 2 * self.nnz + 1000 || w[r].is_zero() {
            return false;
        }
        let rest: Sparse<T> = w.iter().enumerate().filter(|(i, x)| *i != r && !x.is_zero()).map(|(i, x)| (i, x.clone())).collect();
        if self.nnz.saturating_add(self.eta_nnz + rest.len() + 1) > self.limit {
            return false;
        }
        self.eta_nnz += rest.len() + 1;
        self.eta.push((r, w[r].clone(), rest));
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::num::{Dd, Rat, Scalar};

    /// f64: a pivot of 1e-28 of its column is taken for zero.
    #[test]
    fn a_tiny_pivot_is_singular() {
        // (1 1; 1 1 + e): the second pivot is e, whatever the order
        let run = |e: f64| {
            let cols = [vec![(0, Dd::one()), (1, Dd::one())], vec![(0, Dd::one()), (1, Dd::one().add(&e.up()))]];
            Lu::new(2, &cols, 100, &|| false).err()
        };
        assert_eq!((run(2e-28), run(5e-29)), (None, Some(Error::Singular)));
    }

    /// f64: the row with fewer entries is taken if its entry is at least a tenth of the largest in the column.
    #[test]
    fn threshold_pivoting() {
        let first = |x: f64| {
            let cols = [vec![(0, 1.0), (1, x)], vec![(0, 1.0), (1, 2.0), (2, 1.0)], vec![(0, 1.0), (2, 3.0)]];
            let cols = cols.map(|c| c.iter().map(|e| (e.0, e.1.up())).collect());
            Lu::<Dd>::new(3, &cols, 100, &|| false).unwrap().p[0]
        };
        assert_eq!((first(0.11), first(0.09)), (1, 0));
    }

    /// f64: solutions of (2 1; 4 5) x = (3, 6) and of the transposed system, by hand; and the sizes of the terms.
    #[test]
    fn solutions_and_sizes() {
        let dd = |v: [f64; 2]| v.map(|x| x.up()).to_vec();
        let cols = [vec![(0, 2f64.up()), (1, 4f64.up())], vec![(0, 1f64.up()), (1, 5f64.up())]];
        let lu = Lu::new(2, &cols, 100, &|| false).unwrap();
        let (mut g, mut h) = (vec![0.0; 2], vec![0.0; 2]);
        // x = (3/2, 0): the elimination takes 2 * 3 from the 6, nothing comes back from x1 = 0
        assert_eq!((lu.ftran(dd([3.0, 6.0]), Some(&mut g)), g), (dd([1.5, 0.0]), vec![0.0, 6.0]));
        // y = (17/6, -1/6) for (5, 2): 2 y0 + 4 y1 = 5, y0 + 5 y1 = 2
        let y = lu.btran(dd([5.0, 2.0]), Some(&mut h));
        assert!((f64::down(&y[0]) * 6.0 - 17.0).abs() < 1e-14 && (f64::down(&y[1]) * 6.0 + 1.0).abs() < 1e-14);
        assert_eq!((h[0] * 6.0, h[1]), (4.0, 2.5));
    }

    /// `Options::max_fill` covers the updates too: when there is no room, the caller factors afresh.
    #[test]
    fn updates_count_against_the_limit() {
        let unit: Vec<Sparse<Rat>> = (0..3).map(|i| vec![(i, Rat::one())]).collect();
        let w = [Rat::one(), Rat::one(), Rat::zero()];
        for (limit, room) in [(3, false), (4, false), (5, true), (usize::MAX, true)] {
            let mut lu = Lu::new(3, &unit, limit, &|| false).unwrap();
            assert_eq!(lu.update(0, &w), room, "{limit}");
        }
    }
}
