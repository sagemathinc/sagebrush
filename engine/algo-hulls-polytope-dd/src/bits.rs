//! A matrix of bits, by rows.

use crate::meter::Meter;
use crate::Error;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct BitMat {
    rows: usize,
    cols: usize,
    stride: usize,
    w: Vec<u64>,
}

impl BitMat {
    pub fn new(rows: usize, cols: usize) -> Self {
        let stride = cols.div_ceil(64);
        BitMat { rows, cols, stride, w: vec![0; rows * stride] }
    }
    pub fn rows(&self) -> usize {
        self.rows
    }
    pub fn cols(&self) -> usize {
        self.cols
    }
    pub fn stride(&self) -> usize {
        self.stride
    }
    #[inline]
    pub fn row(&self, i: usize) -> &[u64] {
        &self.w[i * self.stride..(i + 1) * self.stride]
    }
    #[inline]
    pub fn get(&self, i: usize, j: usize) -> bool {
        self.w[i * self.stride + j / 64] >> (j % 64) & 1 == 1
    }
    #[inline]
    pub fn set(&mut self, i: usize, j: usize) {
        self.w[i * self.stride + j / 64] |= 1 << (j % 64);
    }
    pub fn push_row(&mut self, r: &[u64]) {
        debug_assert_eq!(r.len(), self.stride);
        self.w.extend_from_slice(r);
        self.rows += 1;
    }
    pub fn transpose(&self, m: &Meter) -> Result<BitMat, Error> {
        let mut t = BitMat::new(self.cols, self.rows);
        for i in 0..self.rows {
            m.tick(8 * self.stride + count(self.row(i)))?;
            for j in ones(self.row(i)) {
                t.set(j, i);
            }
        }
        Ok(t)
    }
}

#[inline]
pub fn count(a: &[u64]) -> usize {
    a.iter().map(|x| x.count_ones() as usize).sum()
}

/// a is contained in b.
#[inline]
pub fn subset(a: &[u64], b: &[u64]) -> bool {
    a.iter().zip(b).all(|(x, y)| x & !y == 0)
}

/// The positions of the ones, increasing.
pub fn ones(a: &[u64]) -> impl Iterator<Item = usize> + '_ {
    a.iter().enumerate().flat_map(|(i, &x)| {
        let mut x = x;
        std::iter::from_fn(move || {
            if x == 0 {
                return None;
            }
            let t = x.trailing_zeros() as usize;
            x &= x - 1;
            Some(64 * i + t)
        })
    })
}

/// The set {0, ..., n-1}.
pub fn full(n: usize) -> Vec<u64> {
    let mut v = vec![u64::MAX; n.div_ceil(64)];
    if n % 64 != 0 {
        if let Some(l) = v.last_mut() {
            *l = (1 << (n % 64)) - 1;
        }
    }
    v
}
