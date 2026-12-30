//! The Forrest-Tomlin update.

use crate::solve::{push_solve, Seq, Vecx};
use crate::{next_stamp, BasisLu, Entering, Error, Ticker, UpdateInfo, ASK_UPDATES, MAX_UPDATES, NONE};

/// A pivot at most this multiple of the largest term it was computed from can't be told from zero.
const ZERO: f64 = 1e-13;
/// For the disagreement, and for the uncertainty of alpha_p that it is measured with.
const ASK_DISAGREEMENT: f64 = 1e-7;
const ASK_PIVOT: f64 = 1e-11;
const ASK_FILL: usize = 3;

impl BasisLu {
    /// Solves B alpha = a for a column that may enter the basis, and keeps the spike that `replace` needs.
    pub fn prepare(&mut self, idx: &[u32], val: &[f64], cancel: &dyn Fn() -> bool) -> Result<Entering, Error> {
        let mut t = Ticker::new(cancel)?;
        let a = self.load(idx, val)?;
        self.nonsingular()?;
        let mut mag = Vecx { val: self.work.take(self.m), pat: None };
        let mut v = Vecx { val: self.work.take(self.m), pat: a.pat.clone() };
        let col: Vec<(u32, f64)> = a.pat.iter().flatten().map(|&i| (i, a.val[i as usize])).collect();
        for &(i, x) in &col {
            v.val[i as usize] = x;
            mag.val[i as usize] = x.abs();
        }
        self.lower(&mut v, Some(&mut mag.val), &mut t)?;
        let spike: Vec<(u32, f64, f64)> = match &v.pat {
            Some(p) => p.iter().map(|&i| (i, v.val[i as usize], mag.val[i as usize])).collect(),
            None => (0..self.m).filter(|&i| mag.val[i] != 0.0).map(|i| (i as u32, v.val[i], mag.val[i])).collect(),
        };
        mag.pat.clone_from(&v.pat);
        self.work.give(mag);
        if spike.iter().any(|s| !s.1.is_finite()) {
            return Err(Error::Overflow);
        }
        let x = self.upper(v, &mut t)?;
        let mut doubt = Vec::new();
        let (x, quality) = self.finish(x, a, false, Some(&mut doubt), &mut t)?;
        let alpha = self.unload(x, quality);
        Ok(Entering { stamp: self.stamp, col, spike, doubt, alpha })
    }

    /// Puts the prepared column into slot `p`. After an error nothing has changed.
    pub fn replace(&mut self, p: usize, e: &Entering, cancel: &dyn Fn() -> bool) -> Result<UpdateInfo, Error> {
        let mut t = Ticker::new(cancel)?;
        if p >= self.m {
            return Err(Error::IndexOutOfRange { index: p, limit: self.m });
        }
        if e.stamp != self.stamp {
            return Err(Error::Stale);
        }
        self.nonsingular()?;
        if self.eta_row.len() >= MAX_UPDATES {
            return Err(Error::UpdateLimit);
        }
        let r = self.row_of[p];
        let ri = r as usize;
        // mu' U = row r of U without its diagonal
        let mut z = Vecx { val: self.work.take(self.m), pat: Some(self.urow.idx(ri).to_vec()) };
        self.urow.iter(ri).for_each(|(s, u)| z.val[s as usize] = u);
        push_solve(&self.urow, Some(&self.diag), Seq::Forward(&self.order), &mut z, None, &mut self.work, &mut t)?;
        let (mut pivot, mut top, mut largest) = (0.0f64, 0.0f64, 0.0f64);
        for &(i, s, mag) in &e.spike {
            largest = largest.max(s.abs());
            if i == r {
                pivot += s;
                top = top.max(mag);
            } else {
                let mu = z.val[i as usize];
                pivot -= mu * s;
                top = top.max((mu * mag).abs());
            }
        }
        let mu: Vec<(u32, f64)> = match &z.pat {
            Some(q) => q.iter().map(|&i| (i, z.val[i as usize])).filter(|e| e.1 != 0.0).collect(),
            None => (0..self.m as u32).map(|i| (i, z.val[i as usize])).filter(|e| e.1 != 0.0).collect(),
        };
        self.work.give(z);
        if mu.iter().any(|e| !e.1.is_finite()) {
            return Err(Error::Overflow);
        }
        if !pivot.is_finite() || pivot.abs() <= ZERO * top || pivot == 0.0 {
            return Err(Error::ZeroPivot { pivot });
        }
        // the entries after the update: row and column r of U go, the spike and the eta come
        let gone = self.ucol.len(ri) + self.urow.len(ri);
        let size = self.entries() - gone + mu.len() + e.spike.iter().filter(|x| x.0 != r && x.1 != 0.0).count();
        let size_b = self.bcol.live() - self.bcol.len(p) + e.col.len();
        if size.max(size_b) > self.opts.max_entries {
            return Err(Error::TooLarge { size: size.max(size_b), limit: self.opts.max_entries });
        }
        let alpha = e.alpha.idx.iter().position(|&i| i as usize == p).map_or(0.0, |k| e.alpha.val[k]);
        let other = alpha * self.diag[ri];
        let gap = (pivot - other).abs() / pivot.abs().max(other.abs());
        let disagreement = if gap.is_nan() { f64::INFINITY } else { gap };
        // Both numbers come from the same factors, so an error of earlier updates can be in both and not show. B itself
        // knows: alpha_p is wrong by rho'r, where r is the residual of alpha and rho = B'^-1 e_p. In a singular new
        // basis alpha_p is nothing but this error. (e_r - mu)'U = d e_r', so d rho needs only the solve with (L R)'.
        let mut rho = Vecx { val: self.work.take(self.m), pat: Some(mu.iter().map(|x| x.0).chain([r]).collect()) };
        mu.iter().for_each(|&(i, x)| rho.val[i as usize] = -x);
        rho.val[ri] = 1.0;
        self.lower_transposed(&mut rho, &mut t)?;
        let error: f64 = e.doubt.iter().map(|&(i, w)| rho.val[i as usize].abs() * w).sum();
        self.work.give(rho);
        if error >= other.abs() && error.is_finite() {
            return Err(Error::ZeroPivot { pivot });
        }
        let uncertain = error.is_nan() || error > ASK_DISAGREEMENT * other.abs();

        // From here on nothing can fail.
        for (i, _) in self.ucol.iter(ri) {
            self.urow.remove(i as usize, r);
        }
        for (s, _) in self.urow.iter(ri) {
            self.ucol.remove(s as usize, r);
        }
        self.ucol.clear(ri);
        self.urow.clear(ri);
        for &(i, s, _) in e.spike.iter().filter(|x| x.0 != r && x.1 != 0.0) {
            self.ucol.push(ri, i, s);
            self.urow.push(i as usize, r, s);
        }
        self.diag[ri] = pivot;
        self.etas.add_line(mu.into_iter());
        self.eta_row.push(r);
        self.order[self.pos[ri] as usize] = NONE;
        self.pos[ri] = self.order.len() as u32;
        self.order.push(r);
        for (i, _) in self.bcol.iter(p) {
            self.brow.remove(i as usize, p as u32);
        }
        self.bcol.clear(p);
        for &(i, x) in &e.col {
            self.bcol.push(p, i, x);
            self.brow.push(i as usize, p as u32, x);
        }
        for lines in [&mut self.bcol, &mut self.brow, &mut self.ucol, &mut self.urow] {
            lines.tidy();
        }
        self.stamp = next_stamp();
        Ok(UpdateInfo {
            pivot,
            disagreement,
            ask_disagreement: uncertain || disagreement > ASK_DISAGREEMENT,
            ask_small_pivot: pivot.abs() < ASK_PIVOT * largest,
            ask_fill: self.entries() > ASK_FILL * self.info.factor_entries,
            ask_count: self.eta_row.len() >= ASK_UPDATES,
        })
    }

    /// Replaces the column of slot `p` by the column with these entries: `prepare`, then `replace`.
    pub fn update(&mut self, p: usize, idx: &[u32], val: &[f64], cancel: &dyn Fn() -> bool) -> Result<UpdateInfo, Error> {
        if p >= self.m {
            return Err(Error::IndexOutOfRange { index: p, limit: self.m });
        }
        let e = self.prepare(idx, val, cancel)?;
        self.replace(p, &e, cancel)
    }
}

#[cfg(test)]
mod tests {
    use crate::{BasisLu, ColMatrix, Error, Options};

    /// A full column goes from slot to slot and leaves unit columns behind: the entries stay few, and so must the arenas.
    #[test]
    fn arenas_follow_the_entries() {
        let (m, never) = (300usize, || false);
        let a = ColMatrix::new(m, 0, &[0], &[], &[]).unwrap();
        let mut lu = BasisLu::factor(&a, &(0..m).collect::<Vec<_>>(), Options::default(), &never).unwrap();
        let all: Vec<u32> = (0..m as u32).collect();
        for p in 0..m {
            let val: Vec<f64> = (0..m).map(|i| if i == p { 1000.0 } else { 1.0 }).collect();
            lu.update(p, &all, &val, &never).unwrap();
            lu.update(p, &[p as u32], &[1.0], &never).unwrap();
            for l in [&lu.bcol, &lu.brow, &lu.ucol, &lu.urow] {
                assert!(l.live() <= 2 * m && l.arena() <= 4 * (l.live() + m), "{} for {} after slot {p}", l.arena(), l.live());
            }
        }
    }

    /// `max_entries` is compared with the entries there will be: what the update takes out is not counted.
    #[test]
    fn the_entry_limit_of_an_update_is_exact() {
        let (m, never) = (12usize, || false);
        let ptr: Vec<usize> = (0..=m).map(|j| 3 * j).collect();
        let row: Vec<usize> = (0..m).flat_map(|j| [j, (j + 1) % m, (j + 5) % m]).collect();
        let val: Vec<f64> = (0..m).flat_map(|j| [9.0, 1.0 + j as f64 / 4.0, -2.0]).collect();
        let a = ColMatrix::new(m, m, &ptr, &row, &val).unwrap();
        let mut lu = BasisLu::factor(&a, &(0..m).collect::<Vec<_>>(), Options::default(), &never).unwrap();
        for k in 0..60usize {
            let p = 7 * k % m;
            let (idx, val) = if k % 3 == 0 { (vec![p as u32], vec![3.0]) } else { (vec![p as u32, (p * k + 1) as u32 % m as u32], vec![8.0, 1.0]) };
            if idx.len() == 2 && idx[0] == idx[1] {
                continue;
            }
            lu.opts.max_entries = usize::MAX;
            let mut next = lu.clone();
            next.update(p, &idx, &val, &never).unwrap();
            let size = next.entries().max(next.bcol.live());
            lu.opts.max_entries = size - 1;
            let before = lu.factors();
            assert_eq!(lu.update(p, &idx, &val, &never), Err(Error::TooLarge { size, limit: size - 1 }));
            assert_eq!(before, lu.factors());
            lu.opts.max_entries = size;
            lu.update(p, &idx, &val, &never).unwrap();
        }
        assert!(lu.updates() > 40);
        // the limit for B itself
        let a = ColMatrix::new(2, 0, &[0], &[], &[]).unwrap();
        let mut lu = BasisLu::factor(&a, &[0, 1], Options { max_entries: 2, ..Options::default() }, &never).unwrap();
        lu.update(0, &[0], &[2.0], &never).unwrap();
        assert_eq!(lu.update(0, &[0, 1], &[2.0, 1.0], &never), Err(Error::TooLarge { size: 3, limit: 2 }));
    }
}
