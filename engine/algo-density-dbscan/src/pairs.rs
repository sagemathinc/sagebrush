//! Indexes without geometry: all pairs, and given neighbour lists.
use crate::scan::Index;
use crate::util::{filled, with_room, Ticker};
use crate::{Error, Graph};

pub struct Brute<F> {
    n: usize,
    /// Work units per pair.
    unit: usize,
    near: F,
    /// The unclaimed points.
    free: Vec<u32>,
}

const BLOCK: usize = 256;

impl<F: Fn(usize, usize) -> bool> Brute<F> {
    pub fn new(n: usize, unit: usize, near: F) -> Result<Self, Error> {
        let mut free = with_room(n)?;
        free.extend(0..n as u32);
        Ok(Brute { n, unit, near, free })
    }
    fn tick(&self, pairs: usize, t: &mut Ticker) -> Result<(), Error> {
        t.tick(pairs.saturating_mul(self.unit))
    }
}

impl<F: Fn(usize, usize) -> bool> Index for Brute<F> {
    fn count(&mut self, i: usize, stop: usize, t: &mut Ticker) -> Result<usize, Error> {
        let mut c = 0;
        for a in (0..self.n).step_by(BLOCK) {
            self.tick(BLOCK, t)?;
            c += (a..self.n.min(a + BLOCK)).filter(|&j| (self.near)(i, j)).count();
            if c >= stop {
                break;
            }
        }
        Ok(c)
    }
    fn total(&mut self, i: usize, w: &[f64], t: &mut Ticker) -> Result<f64, Error> {
        let mut s = 0.0;
        for a in (0..self.n).step_by(BLOCK) {
            self.tick(BLOCK, t)?;
            for j in a..self.n.min(a + BLOCK) {
                if (self.near)(i, j) {
                    s += w[j];
                }
            }
        }
        Ok(s)
    }
    fn ball(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        for a in (0..self.n).step_by(BLOCK) {
            self.tick(BLOCK, t)?;
            out.extend((a..self.n.min(a + BLOCK)).filter(|&j| (self.near)(i, j)).map(|j| j as u32));
        }
        Ok(())
    }
    fn claim(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        let mut keep = 0;
        for a in 0..self.free.len() {
            if a % BLOCK == 0 {
                self.tick(BLOCK, t)?;
            }
            let j = self.free[a];
            if (self.near)(i, j as usize) {
                out.push(j);
            } else {
                self.free[keep] = j;
                keep += 1;
            }
        }
        self.free.truncate(keep);
        Ok(())
    }
}

/// The lists as bare neighbours: within eps, ascending, without the point itself.
pub struct Lists {
    start: Vec<usize>,
    to: Vec<u32>,
    claimed: Vec<bool>,
}

impl Lists {
    pub fn new(g: &Graph, t: &mut Ticker) -> Result<Self, Error> {
        let Graph { n, indptr, indices, distances } = *g;
        let nnz = indices.len();
        if n.checked_add(1) != Some(indptr.len()) || indptr[0] != 0 || indptr[n] != nnz || indptr.windows(2).any(|w| w[0] > w[1]) {
            return Err(Error::Shape);
        }
        if indices.iter().any(|&j| j >= n) || distances.is_some_and(|(v, _)| v.len() != nnz) {
            return Err(Error::Shape);
        }
        if let Some((v, _)) = distances {
            crate::finite(v)?;
            if let Some(i) = v.iter().position(|&x| x < 0.0) {
                return Err(Error::Negative(i));
            }
        }
        let value = |e: usize| distances.map_or(0.0, |(v, _)| v[e]);
        // Entry numbers, ascending by column within each row.
        let mut entry: Vec<usize> = with_room(nnz)?;
        for a in (0..nnz).step_by(1 << 16) {
            t.tick(1 << 16)?;
            entry.extend(a..nnz.min(a + (1 << 16)));
        }
        for i in 0..n {
            let row = &mut entry[indptr[i]..indptr[i + 1]];
            t.tick(row.len() + 1)?;
            row.sort_unstable_by_key(|&e| indices[e]);
            if let Some(w) = row.windows(2).find(|w| indices[w[0]] == indices[w[1]]) {
                return Err(Error::Duplicate(i, indices[w[0]]));
            }
        }
        // Going through (i, j) by ascending i must meet the entries of every row j in order.
        let mut next: Vec<usize> = with_room(n)?;
        next.extend_from_slice(&indptr[..n]);
        let mut start = with_room(n + 1)?;
        let mut to = with_room(nnz)?;
        start.push(0);
        for i in 0..n {
            t.tick(indptr[i + 1] - indptr[i] + 1)?;
            for &e in &entry[indptr[i]..indptr[i + 1]] {
                let j = indices[e];
                let at = next[j];
                if at == indptr[j + 1] || indices[entry[at]] != i || value(entry[at]) != value(e) {
                    return Err(Error::Asymmetric(i, j));
                }
                next[j] += 1;
                if i == j {
                    if value(e) != 0.0 {
                        return Err(Error::Diagonal(i));
                    }
                } else if distances.map_or(true, |(v, eps)| v[e] <= eps) {
                    to.push(j as u32);
                }
            }
            start.push(to.len());
        }
        Ok(Lists { start, to, claimed: filled(n, false)? })
    }
}

impl Index for Lists {
    fn count(&mut self, i: usize, _: usize, _: &mut Ticker) -> Result<usize, Error> {
        Ok(self.start[i + 1] - self.start[i] + 1)
    }
    fn total(&mut self, i: usize, w: &[f64], t: &mut Ticker) -> Result<f64, Error> {
        let row = &self.to[self.start[i]..self.start[i + 1]];
        t.tick(row.len())?;
        Ok(row.iter().fold(w[i], |s, &j| s + w[j as usize]))
    }
    fn ball(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        let row = &self.to[self.start[i]..self.start[i + 1]];
        t.tick(row.len())?;
        out.push(i as u32);
        out.extend_from_slice(row);
        Ok(())
    }
    fn claim(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        let row = &self.to[self.start[i]..self.start[i + 1]];
        t.tick(row.len())?;
        for &j in [i as u32].iter().chain(row) {
            if !std::mem::replace(&mut self.claimed[j as usize], true) {
                out.push(j);
            }
        }
        Ok(())
    }
}
