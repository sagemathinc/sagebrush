//! Four Russians multiplication over GF(2) (Arlazarov et al., 1970,
//! Bard, ch. 9, Albrecht, Bard & Hart, Algorithm 898, §3). Column 0 is
//! the low bit of word 0. Padding starts clear and row XOR preserves it.
//! Move counts packing, unpacking, scans and clears. ModArith counts
//! word XORs, including the construction of the tables.

use crate::cost::Family;
use crate::nmod_mat::Poll;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mat {
    rows: usize,
    cols: usize,
    stride: usize,
    data: Vec<u64>,
}

// Four simultaneous tables, each spanning at most 16 output words.
// Even at k = 8 their combined working set is at most 128 KiB.
const TABLES: usize = 4;
const TILE: usize = 16;

fn width(inner: usize) -> usize {
    (3 * inner.max(1).ilog2() as usize / 4).clamp(1, 8)
}

fn scratch(inner: usize, cols: usize) -> usize {
    (TABLES << width(inner)) * cols.div_ceil(64).min(TILE)
}

fn use_tables(rows: usize, inner: usize, cols: usize, allowance: u64) -> bool {
    rows >= 64 && inner >= 64 && cols != 0 && scratch(inner, cols) as u64 <= allowance
}

/// Packed inputs, result and table workspace, in words. The caller
/// accounts separately for the wire reply and its unpacked entries.
pub fn product_words(rows: usize, inner: usize, cols: usize, allowance: u64) -> Option<usize> {
    let a = rows.checked_mul(inner.div_ceil(64))?;
    let b = inner.checked_mul(cols.div_ceil(64))?;
    let c = rows.checked_mul(cols.div_ceil(64))?;
    let tables = if use_tables(rows, inner, cols, allowance) { scratch(inner, cols) } else { 0 };
    a.checked_add(b)?.checked_add(c)?.checked_add(tables)
}

fn charge(poll: &mut Poll, family: Family, words: usize) {
    poll.count(family, words as u64);
    poll.add(words);
}

impl Mat {
    fn zero(rows: usize, cols: usize, poll: &mut Poll) -> Self {
        let stride = cols.div_ceil(64);
        let len = rows.checked_mul(stride).expect("packed size");
        let mut data = Vec::with_capacity(len);
        while data.len() < len {
            let run = (len - data.len()).min(1 << 16);
            data.resize(data.len() + run, 0);
            charge(poll, Family::Move, run);
        }
        Self { rows, cols, stride, data }
    }

    /// Pack validated row-major residues directly from the caller's view.
    pub fn pack(rows: usize, cols: usize, mut entry: impl FnMut(usize) -> u64) -> Self {
        let mut poll = Poll::new();
        let mut out = Self::zero(rows, cols, &mut poll);
        let mut pos = 0;
        for (i, word) in out.data.iter_mut().enumerate() {
            let bits = (cols - (i % out.stride) * 64).min(64);
            for j in 0..bits {
                *word |= (entry(pos + j) & 1) << j;
            }
            pos += bits;
            charge(&mut poll, Family::Move, bits);
        }
        out
    }

    /// Take row-major words with column zero in the low bit. Nonzero
    /// padding would select rows past the end of the right factor.
    pub fn from_words(rows: usize, cols: usize, data: Vec<u64>) -> Option<Self> {
        let stride = cols.div_ceil(64);
        if rows.checked_mul(stride)? != data.len() {
            return None;
        }
        let tail = cols % 64;
        if tail != 0 {
            let mut poll = Poll::new();
            for row in data.chunks_exact(stride) {
                charge(&mut poll, Family::Move, 1);
                if row[stride - 1] >> tail != 0 {
                    return None;
                }
            }
        }
        Some(Self { rows, cols, stride, data })
    }

    pub fn into_words(self) -> Vec<u64> {
        self.data
    }

    /// One word per entry. The packed words are freed on return, so a
    /// caller never holds them beside both the entries and its reply.
    pub fn unpack(self) -> Vec<u64> {
        let mut poll = Poll::new();
        let mut out = Vec::with_capacity(self.rows.checked_mul(self.cols).expect("unpacked size"));
        for (i, &word) in self.data.iter().enumerate() {
            let bits = (self.cols - (i % self.stride) * 64).min(64);
            out.extend((0..bits).map(|j| (word >> j) & 1));
            charge(&mut poll, Family::Move, bits);
        }
        out
    }

    /// Same decision as product_words, with the workspace allowance in words.
    pub fn mul(&self, b: &Self, allowance: u64) -> Self {
        if use_tables(self.rows, self.cols, b.cols, allowance) {
            self.mul_m4rm(b)
        } else {
            self.mul_naive(b)
        }
    }

    /// XOR a row of B for each set bit in a row of A.
    pub fn mul_naive(&self, b: &Self) -> Self {
        assert_eq!(self.cols, b.rows);
        let mut poll = Poll::new();
        let mut out = Self::zero(self.rows, b.cols, &mut poll);
        if b.stride == 0 || self.stride == 0 {
            return out;
        }
        for (a, c) in self.data.chunks_exact(self.stride).zip(out.data.chunks_exact_mut(b.stride)) {
            for (j, &word) in a.iter().enumerate() {
                let mut bits = word;
                charge(&mut poll, Family::Move, 1);
                while bits != 0 {
                    let start = (64 * j + bits.trailing_zeros() as usize) * b.stride;
                    let row = &b.data[start..start + b.stride];
                    for (dst, src) in c.chunks_mut(4096).zip(row.chunks(4096)) {
                        for (x, y) in dst.iter_mut().zip(src) {
                            *x ^= y;
                        }
                        charge(&mut poll, Family::ModArith, dst.len());
                    }
                    bits &= bits - 1;
                }
            }
        }
        out
    }

    /// Process a panel of A against a column tile of B. The last panel
    /// can have fewer tables and its last table can have fewer rows.
    pub fn mul_m4rm(&self, b: &Self) -> Self {
        assert_eq!(self.cols, b.rows);
        let mut poll = Poll::new();
        let mut out = Self::zero(self.rows, b.cols, &mut poll);
        if self.rows == 0 || self.cols == 0 || b.cols == 0 {
            return out;
        }
        let k = width(self.cols);
        let mut tables = vec![0; scratch(self.cols, b.cols)];
        charge(&mut poll, Family::Move, tables.len());
        for col in (0..b.stride).step_by(TILE) {
            let w = (b.stride - col).min(TILE);
            let size = w << k;
            for first in (0..self.cols).step_by(TABLES * k) {
                let count = (self.cols - first).div_ceil(k).min(TABLES);
                for t in 0..count {
                    let start = first + t * k;
                    let bits = (self.cols - start).min(k);
                    let table = &mut tables[t * size..(t + 1) * size];
                    // Store by binary mask, visit in Gray order. The
                    // transition to g(i) toggles bit ctz(i).
                    table[..w].fill(0);
                    charge(&mut poll, Family::Move, w);
                    let mut prev = 0;
                    for i in 1usize..1 << bits {
                        let next = (i ^ (i >> 1)) * w;
                        let src = (start + i.trailing_zeros() as usize) * b.stride + col;
                        for j in 0..w {
                            table[next + j] = table[prev + j] ^ b.data[src + j];
                        }
                        prev = next;
                        charge(&mut poll, Family::ModArith, w);
                    }
                }
                for (a, c) in self.data.chunks_exact(self.stride).zip(out.data.chunks_exact_mut(b.stride)) {
                    let dst = &mut c[col..col + w];
                    let mut offsets = [0; TABLES];
                    for (t, index) in offsets[..count].iter_mut().enumerate() {
                        let bit = first + t * k;
                        let shift = bit % 64;
                        let mut mask = a[bit / 64] >> shift;
                        if shift + k > 64 && bit / 64 + 1 < a.len() {
                            mask |= a[bit / 64 + 1] << (64 - shift);
                        }
                        // Zero padding selects only initialized combinations.
                        *index = t * size + (mask as usize & ((1 << k) - 1)) * w;
                    }
                    charge(&mut poll, Family::Move, count);
                    let row = |i: usize| &tables[i..i + w];
                    if count == TABLES {
                        let [d, e, f, g] = offsets.map(row);
                        for j in 0..w {
                            dst[j] ^= d[j] ^ e[j] ^ f[j] ^ g[j];
                        }
                    } else {
                        for &offset in &offsets[..count] {
                            for (x, y) in dst.iter_mut().zip(row(offset)) {
                                *x ^= y;
                            }
                        }
                    }
                    charge(&mut poll, Family::ModArith, count * w);
                }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests;

mod echelon;
pub use echelon::table_words;
