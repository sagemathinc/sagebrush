//! Sparse matrices by columns and by rows, and the sparse work vector.

/// Below this an entry of a computed vector is dropped (Koberstein, Table 6.1, drop tolerance).
pub const DROP: f64 = 1e-14;
/// Stands for "zero, but its index is already in the list".
pub const DUST: f64 = 1e-150;

/// Asks the cancel check now and then within a pass over all the data.
pub struct Pace<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    work: usize,
}

/// The cancel check said stop.
#[derive(Debug)]
pub struct Stop;

impl Pace<'_> {
    pub fn new(cancel: &mut dyn FnMut() -> bool) -> Pace<'_> {
        Pace { cancel, work: 0 }
    }

    /// Counts `work` more entries; a call for each 2 10^5, some milliseconds of exact sums.
    #[inline]
    pub fn tick(&mut self, work: usize) -> Result<(), Stop> {
        self.work += work;
        if self.work < 200_000 {
            return Ok(());
        }
        self.work = 0;
        if (self.cancel)() { Err(Stop) } else { Ok(()) }
    }
}

/// The m x n matrix by columns. Column n + i is the logical of row i, -e_i, and is not stored.
#[derive(Clone, Debug, Default)]
pub struct Mat {
    pub m: usize,
    pub n: usize,
    pub ptr: Vec<usize>,
    pub ind: Vec<u32>,
    pub val: Vec<f64>,
}

impl Mat {
    pub fn col(&self, j: usize) -> (&[u32], &[f64]) {
        let r = self.ptr[j]..self.ptr[j + 1];
        (&self.ind[r.clone()], &self.val[r])
    }

    pub fn iter(&self, j: usize) -> impl Iterator<Item = (usize, f64)> + '_ {
        let (i, v) = self.col(j);
        i.iter().map(|&i| i as usize).zip(v.iter().copied())
    }

    pub fn transpose(&self) -> Mat {
        let mut ptr = vec![0usize; self.m + 1];
        for &i in &self.ind {
            ptr[i as usize + 1] += 1;
        }
        for i in 0..self.m {
            ptr[i + 1] += ptr[i];
        }
        let mut at = ptr.clone();
        let mut ind = vec![0u32; self.ind.len()];
        let mut val = vec![0.0; self.ind.len()];
        for j in 0..self.n {
            for (i, v) in self.iter(j) {
                ind[at[i]] = j as u32;
                val[at[i]] = v;
                at[i] += 1;
            }
        }
        Mat { m: self.n, n: self.m, ptr, ind, val }
    }
}

/// A vector with the list of its nonzero positions. Every position with a nonzero value is in `idx` exactly once.
#[derive(Clone, Debug, Default)]
pub struct SVec {
    pub val: Vec<f64>,
    pub idx: Vec<u32>,
}

impl SVec {
    pub fn new(n: usize) -> SVec {
        SVec { val: vec![0.0; n], idx: Vec::new() }
    }

    pub fn clear(&mut self) {
        if self.idx.len() * 4 > self.val.len() {
            self.val.fill(0.0);
        } else {
            for &i in &self.idx {
                self.val[i as usize] = 0.0;
            }
        }
        self.idx.clear();
    }

    #[inline]
    pub fn add(&mut self, i: usize, v: f64) {
        let old = self.val[i];
        if old == 0.0 {
            self.idx.push(i as u32);
        }
        let new = old + v;
        self.val[i] = if new.abs() < DROP { DUST } else { new };
    }

    pub fn copy_from(&mut self, o: &SVec) {
        self.clear();
        self.idx.extend_from_slice(&o.idx);
        for &i in &o.idx {
            self.val[i as usize] = o.val[i as usize];
        }
    }

    /// Drops the entries below DROP.
    pub fn tidy(&mut self) {
        let val = &mut self.val;
        self.idx.retain(|&i| {
            let keep = val[i as usize].abs() >= DROP;
            if !keep {
                val[i as usize] = 0.0;
            }
            keep
        });
    }

    /// Lists the nonzeros again from the values.
    pub fn relist(&mut self) {
        self.idx.clear();
        for (i, v) in self.val.iter_mut().enumerate() {
            if v.abs() >= DROP {
                self.idx.push(i as u32);
            } else {
                *v = 0.0;
            }
        }
    }

    pub fn norm2(&self) -> f64 {
        self.idx.iter().map(|&i| self.val[i as usize] * self.val[i as usize]).sum()
    }
}
