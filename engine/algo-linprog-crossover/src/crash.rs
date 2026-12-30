//! The starting basis: the first linearly independent columns in the order of preference.

use crate::work::{Fault, Work, NONE};
use crate::Error;
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// A remainder up to this share of the numbers it came from counts as zero.
const DEPENDENT: f64 = 1e-9;
/// Multiplications after which the rest of the basis is filled with slacks.
const BUDGET: usize = 200_000_000;

impl Work<'_> {
    /// Variables strictly between their bounds first, by decreasing distance from the nearer one (free ones have the
    /// distance infinity); then those at a bound with reduced cost 0; then the others by increasing |z|. Ties by index.
    fn preference(&self) -> Vec<u32> {
        let key = |j: usize| {
            let s = self.scale[j];
            if self.is_free(j) {
                (0, 0.0)
            } else if self.z[j] != 0.0 {
                (3, (self.z[j] / s).abs())
            } else if self.at_bound(j) {
                (2, 0.0)
            } else {
                (1, -(self.x[j] - self.lo[j]).min(self.up[j] - self.x[j]) * s)
            }
        };
        let mut order: Vec<(u8, f64, u32)> = (0..self.n + self.m).map(|j| (key(j), j as u32)).map(|((c, k), j)| (c, k, j)).collect();
        order.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.cmp(&b.2)));
        order.into_iter().map(|e| e.2).collect()
    }

    /// Eliminates the columns one after the other, left-looking; a column without a sound pivot is left out.
    pub fn crash(&mut self) -> Result<(), Error> {
        let m = self.m;
        let mut pivot_of = vec![NONE; m];
        let mut pivot_row: Vec<u32> = Vec::with_capacity(m);
        let (mut lptr, mut lidx, mut lval) = (vec![0usize], Vec::<u32>::new(), Vec::<f64>::new());
        let mut basis: Vec<u32> = Vec::with_capacity(m);
        let (mut w, mut big, mut seen) = (vec![0.0f64; m], vec![0.0f64; m], vec![false; m]);
        let mut touched: Vec<u32> = Vec::new();
        let mut heap = BinaryHeap::new();
        let (mut work, mut polled) = (0usize, 0usize);
        for j in self.preference() {
            if basis.len() == m || work > BUDGET || lidx.len() > self.opts.max_entries {
                break;
            }
            if work - polled > 1 << 20 {
                polled = work;
                if (self.cancel)() {
                    return Err(Error::Cancelled);
                }
            }
            let (idx, val) = self.column(j as usize);
            for (&i, &v) in idx.iter().zip(val) {
                let k = i as usize;
                (w[k], big[k], seen[k]) = (v, v.abs(), true);
                touched.push(i);
                if pivot_of[k] != NONE {
                    heap.push(Reverse(pivot_of[k]));
                }
            }
            work += idx.len() + 1;
            while let Some(Reverse(k)) = heap.pop() {
                let k = k as usize;
                let v = w[pivot_row[k] as usize];
                if v == 0.0 {
                    continue;
                }
                let part = lptr[k]..lptr[k + 1];
                work += part.len() + 1;
                for (&i, &l) in lidx[part.clone()].iter().zip(&lval[part]) {
                    let r = i as usize;
                    if !seen[r] {
                        seen[r] = true;
                        touched.push(i);
                        if pivot_of[r] != NONE {
                            heap.push(Reverse(pivot_of[r]));
                        }
                    }
                    w[r] -= l * v;
                    big[r] = big[r].max((l * v).abs());
                }
            }
            let sound = |i: u32| pivot_of[i as usize] == NONE && w[i as usize].abs() > DEPENDENT * big[i as usize];
            let most = touched.iter().filter(|&&i| sound(i)).fold(0.0f64, |a, &i| a.max(w[i as usize].abs()));
            let mut best: Option<(usize, u32)> = None;
            for &i in touched.iter().filter(|&&i| sound(i) && w[i as usize].abs() >= 0.1 * most) {
                let key = (self.row_len(i as usize), i);
                if best.is_none_or(|b| key < b) {
                    best = Some(key);
                }
            }
            if let Some((_, r)) = best.filter(|_| most > DEPENDENT && most.is_finite()) {
                let d = w[r as usize];
                for &i in &touched {
                    if i != r && pivot_of[i as usize] == NONE && w[i as usize] != 0.0 {
                        lidx.push(i);
                        lval.push(w[i as usize] / d);
                    }
                }
                lptr.push(lidx.len());
                pivot_of[r as usize] = pivot_row.len() as u32;
                pivot_row.push(r);
                basis.push(j);
            }
            for &i in &touched {
                (w[i as usize], big[i as usize], seen[i as usize]) = (0.0, 0.0, false);
            }
            touched.clear();
        }
        // a slack without a pivot row of its own isn't in the list yet: its column would have been left as it is
        basis.extend((0..m).filter(|&i| pivot_of[i] == NONE).map(|i| (self.n + i) as u32));
        // (the elimination's memory, before the factors take theirs)
        drop((lptr, lidx, lval, w, big, seen, touched, heap));
        self.set_basis(basis);
        self.refactor()?;
        Ok(())
    }
}

impl From<Fault> for Error {
    fn from(f: Fault) -> Self {
        match f {
            Fault::Stop(e) => e,
            Fault::Trouble => Error::Overflow,
        }
    }
}
