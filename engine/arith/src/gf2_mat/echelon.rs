//! Four Russians elimination (Albrecht, Bard & Hart, Algorithm 898).
//! Keep the forward pivots triangular: their combinations are indexed by
//! the bits they *clear*, which need not be the combination coefficients.
//! This preserves both the ordinary echelon form and the PLE multipliers.
use super::{charge, width, Family, Mat, Poll};

fn panel(rows: usize, cols: usize, allowance: u64) -> usize {
    let mut k = width(rows.min(cols));
    if rows.min(cols) < 64 {
        return 1;
    }
    while k > 1 && (cols.div_ceil(64) as u64) > allowance >> k {
        k -= 1;
    }
    k
}

/// Extra u64s beyond the in-place matrix and min(rows, cols) pivots.
/// A single pivot needs no table.
pub fn table_words(rows: usize, cols: usize, allowance: u64) -> usize {
    let k = panel(rows, cols, allowance);
    if k == 1 { 0 } else { cols.div_ceil(64) << k }
}

fn window(row: &[u64], col: usize, k: usize) -> usize {
    let s = col % 64;
    let mut x = row[col / 64] >> s;
    if s + k > 64 {
        x |= row[col / 64 + 1] << (64 - s);
    }
    x as usize & ((1 << k) - 1)
}

fn copy_words(dst: &mut [u64], src: &[u64], poll: &mut Poll) {
    for (d, s) in dst[..src.len()].chunks_mut(4096).zip(src.chunks(4096)) {
        d.copy_from_slice(s);
        charge(poll, Family::Move, d.len());
    }
}

fn xor(dst: &mut [u64], src: &[u64], poll: &mut Poll) {
    for (d, s) in dst.chunks_mut(4096).zip(src.chunks(4096)) {
        for (x, y) in d.iter_mut().zip(s) {
            *x ^= y;
        }
        charge(poll, Family::ModArith, d.len());
    }
}

impl Mat {
    fn row(&self, i: usize) -> &[u64] {
        &self.data[i * self.stride..(i + 1) * self.stride]
    }

    fn set(&mut self, i: usize, j: usize) {
        self.data[i * self.stride + j / 64] |= 1 << (j % 64);
    }

    fn swap(&mut self, i: usize, j: usize, poll: &mut Poll) {
        if i < j {
            let (a, b) = self.data.split_at_mut(j * self.stride);
            for (x, y) in a[i * self.stride..(i + 1) * self.stride].chunks_mut(4096).zip(b.chunks_mut(4096)) {
                x.swap_with_slice(&mut y[..x.len()]);
                charge(poll, Family::Move, 2 * x.len());
            }
        }
    }

    fn add_row(&mut self, dst: usize, src: usize, word: usize, poll: &mut Poll) {
        let w = self.stride;
        let (a, b) = self.data.split_at_mut(dst.max(src) * w);
        let x = &mut a[dst.min(src) * w + word..(dst.min(src) + 1) * w];
        let y = &mut b[word..w];
        if dst < src {
            xor(x, y, poll);
        } else {
            xor(y, x, poll);
        }
    }

    /// As nmod_mat::Mat::echelon at p=2. The signed product of the
    /// nonzero pivots is always one, even for a rank-deficient input.
    pub fn echelon(&mut self, reduced: bool, allowance: u64) -> Vec<usize> {
        self.eliminate(reduced, allowance, None)
    }

    // When factoring, L and the row permutation follow every swap.
    fn eliminate(&mut self, reduced: bool, allowance: u64, mut factors: Option<(&mut Mat, &mut [usize])>) -> Vec<usize> {
        let mut poll = Poll::new();
        let phase = sagebrush_interrupt::enter("eliminate");
        let k = panel(self.rows, self.cols, allowance);
        let len = table_words(self.rows, self.cols, allowance);
        let mut table = Vec::with_capacity(len);
        while table.len() < len {
            let n = (len - table.len()).min(4096);
            table.resize(table.len() + n, 0);
            charge(&mut poll, Family::Move, n);
        }
        let mut piv: Vec<usize> = Vec::with_capacity(self.rows.min(self.cols));
        let mut col = 0;
        while col < self.cols && piv.len() < self.rows {
            let first = piv.len();
            let bits = k.min(self.cols - col);
            let mut masks = [0usize; 8];
            let mut next = 0;
            while next < bits && piv.len() < self.rows {
                let i = piv.len();
                let mut best = bits;
                let mut pick = i;
                let mut mask = 0;
                // Only reduce the small window while searching. Take the
                // first row at the leftmost remaining nonzero column.
                for j in i..self.rows {
                    let mut x = window(self.row(j), col, bits);
                    charge(&mut poll, Family::Move, 1 + i - first);
                    if x == 0 {
                        continue;
                    }
                    for &m in &masks[..i - first] {
                        if x & (m & m.wrapping_neg()) != 0 {
                            x ^= m;
                        }
                    }
                    let lead = x.trailing_zeros() as usize;
                    if lead < best {
                        (best, pick, mask) = (lead, j, x);
                        if lead == next {
                            break;
                        }
                    }
                }
                if best == bits {
                    break;
                }
                self.swap(i, pick, &mut poll);
                if let Some((l, p)) = &mut factors {
                    l.swap(i, pick, &mut poll);
                    p.swap(i, pick);
                    l.set(i, i);
                }
                for (t, &c) in piv[first..].iter().enumerate() {
                    if window(self.row(i), c, 1) != 0 {
                        self.add_row(i, first + t, col / 64, &mut poll);
                        if let Some((l, _)) = &mut factors {
                            l.set(i, first + t);
                        }
                    }
                }
                masks[i - first] = mask;
                piv.push(col + best);
                next = best + 1;
            }
            if piv.len() > first && piv.len() < self.rows {
                let lower = factors.as_mut().map(|(l, _)| &mut **l);
                self.clear_panel(&piv[first..], first, piv.len()..self.rows, &mut table, lower, &mut poll);
            }
            col += bits;
        }
        drop(phase);
        if reduced {
            let _phase = sagebrush_interrupt::enter("back-substitute");
            let mut end = piv.len();
            while end > 0 {
                let mut first = end - 1;
                while first > 0 && piv[end - 1] - piv[first - 1] < k {
                    first -= 1;
                }
                for i in (first..end).rev() {
                    for j in first..i {
                        charge(&mut poll, Family::Move, 1);
                        if window(self.row(j), piv[i], 1) != 0 {
                            self.add_row(j, i, piv[i] / 64, &mut poll);
                        }
                    }
                }
                if first != 0 {
                    self.clear_panel(&piv[first..end], first, 0..first, &mut table, None, &mut poll);
                }
                end = first;
            }
        }
        piv
    }

    fn clear_panel(&mut self, piv: &[usize], first: usize, rows: std::ops::Range<usize>,
                   table: &mut [u64], mut lower: Option<&mut Mat>, poll: &mut Poll) {
        let col = piv[0];
        let bits = piv[piv.len() - 1] - col + 1;
        let start = col / 64;
        let w = self.stride - start;
        let mask = piv.iter().fold(0, |m, &j| m | (1 << (j - col)));
        let mut lookup = [0u8; 256];
        if piv.len() > 1 {
            // The suffix grows in back substitution. Clear all of row zero
            // before the Gray walk, even when the preceding panel was narrower.
            for chunk in table[..w].chunks_mut(4096) {
                chunk.fill(0);
                charge(poll, Family::Move, chunk.len());
            }
            let mut key = 0;
            let mut prev = 0;
            for i in 1usize..1 << piv.len() {
                let src = self.row(first + i.trailing_zeros() as usize);
                let next = i ^ (i >> 1);
                key ^= window(src, col, bits) & mask;
                lookup[key] = next as u8;
                for j in (0..w).step_by(4096) {
                    let n = (w - j).min(4096);
                    for t in j..j + n {
                        table[next * w + t] = table[prev * w + t] ^ src[start + t];
                    }
                    charge(poll, Family::ModArith, n);
                }
                prev = next;
            }
        }
        for j in rows {
            let key = window(self.row(j), col, bits) & mask;
            charge(poll, Family::Move, 1);
            if key == 0 {
                continue;
            }
            let mut coeff = 1;
            if piv.len() == 1 {
                self.add_row(j, first, start, poll);
            } else {
                coeff = lookup[key] as usize;
                let dst = &mut self.data[j * self.stride + start..(j + 1) * self.stride];
                xor(dst, &table[coeff * w..(coeff + 1) * w], poll);
            }
            if let Some(l) = &mut lower {
                while coeff != 0 {
                    l.set(j, first + coeff.trailing_zeros() as usize);
                    coeff &= coeff - 1;
                }
            }
        }
    }
}

impl Mat {
    /// Transpose without expanding any row into residues.
    pub fn transpose(&self) -> Self {
        let mut poll = Poll::new();
        let mut out = Self::zero(self.cols, self.rows, &mut poll);
        for (pos, &word) in self.data.iter().enumerate() {
            let mut x = word;
            while x != 0 {
                out.set(64 * (pos % self.stride) + x.trailing_zeros() as usize, pos / self.stride);
                x &= x - 1;
            }
            charge(&mut poll, Family::Move, 1 + word.count_ones() as usize);
        }
        out
    }

    /// Solve AX=B, taking B=I for inversion. Free variables stay zero.
    /// The zero padding of A separates the two blocks on a word boundary.
    pub fn solve(&self, rhs: Option<&Self>, allowance: u64) -> Option<Self> {
        let mut poll = Poll::new();
        if rhs.map_or(self.cols != self.rows, |b| b.rows != self.rows) {
            return None;
        }
        let k = rhs.map_or(self.rows, |b| b.cols);
        let mut aug = Self::zero(self.rows, 64 * self.stride + k, &mut poll);
        for i in 0..self.rows {
            let start = i * aug.stride;
            copy_words(&mut aug.data[start..], self.row(i), &mut poll);
            if let Some(b) = rhs {
                copy_words(&mut aug.data[start + self.stride..], b.row(i), &mut poll);
            } else {
                aug.set(i, self.stride * 64 + i);
                charge(&mut poll, Family::Move, 1);
            }
        }
        let piv = aug.echelon(true, allowance);
        if piv.last().is_some_and(|&p| p >= self.cols) {
            return None;
        }
        let mut out = Self::zero(self.cols, k, &mut poll);
        for (i, &p) in piv.iter().enumerate() {
            copy_words(&mut out.data[p * out.stride..], &aug.row(i)[self.stride..], &mut poll);
        }
        Some(out)
    }

    /// Canonical row basis for the right kernel of a reduced matrix.
    /// The caller admits the basis using the rank from the first pass.
    pub fn kernel(&self, rank: usize, allowance: u64) -> Option<Self> {
        if rank > self.rows.min(self.cols) {
            return None;
        }
        let mut poll = Poll::new();
        let mut piv = Vec::with_capacity(rank);
        for i in 0..self.rows {
            for (j, &x) in self.row(i).iter().enumerate() {
                charge(&mut poll, Family::Move, 1);
                if x != 0 {
                    let col = j * 64 + x.trailing_zeros() as usize;
                    if i >= rank || piv.len() != i || piv.last().is_some_and(|&p| p >= col) {
                        return None;
                    }
                    piv.push(col);
                    break;
                }
            }
        }
        if piv.len() != rank {
            return None;
        }
        let mut basis = Self::zero(self.cols - rank, self.cols, &mut poll);
        let mut i = 0;
        for j in 0..self.cols {
            charge(&mut poll, Family::Move, 1);
            if piv.get(i) == Some(&j) {
                i += 1;
                continue;
            }
            basis.set(j - i, j);
            for (r, &p) in piv[..i].iter().enumerate() {
                if window(self.row(r), j, 1) != 0 {
                    basis.set(j - i, p);
                }
                charge(&mut poll, Family::Move, 1);
            }
        }
        basis.echelon(true, allowance);
        Some(basis)
    }

    /// P A = L E for reconstruction tests. The production elimination
    /// omits the factors because no caller needs the row operations.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn ple(&mut self) -> (Vec<usize>, Self, Vec<usize>) {
        let mut l = Self::zero(self.rows, self.rows, &mut Poll::new());
        let mut perm = (0..self.rows).collect::<Vec<_>>();
        let piv = self.eliminate(false, 1 << 24, Some((&mut l, &mut perm)));
        (perm, l, piv)
    }
}
