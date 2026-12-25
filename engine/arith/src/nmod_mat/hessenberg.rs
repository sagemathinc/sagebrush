//! Cohen's Hessenberg reduction, applied one column at a time. At step k,
//! H = T^-1 A T with T a product of swaps and unit lower triangular
//! shears. Only column k of H is needed, both for the next pivot and for
//! the polynomial recurrence. Form A T e_k, then apply the recorded row
//! operations in order. This keeps the unreduced sums in a single vector
//! and never writes the trailing square of H.

use super::{axpy32, fold64, reduce32, Family, Mat, Modulus, Poll};

// An original column of A. Store short columns as index/value pairs so
// that applying A does work proportional to the number of nonzeros there.
enum Column {
    Full(Vec<u64>),
    Short(Vec<(usize, u64)>),
}

struct Step {
    swap: usize,
    // L_i = I + u e_i^t, u zero through i. Only its tail is stored.
    tail: Vec<u64>,
    subdiag: u64,
}

struct Kernel {
    m: Modulus,
    pinv: u64,
    fold: usize,
    poll: Poll,
}

impl Kernel {
    // Leave room for the *whole* next slice before starting it, including
    // when the previous slice ended just short of the polling interval.
    #[inline]
    fn charge(&mut self, family: Family, len: usize) {
        if self.poll.since + len as u64 >= 1 << 16 {
            self.poll.add(1 << 16);
        }
        self.poll.add(len);
        self.poll.count(family, len as u64);
    }

    fn reduce(&mut self, dst: &mut [u64]) {
        for chunk in dst.chunks_mut(1 << 15) {
            self.charge(Family::ModArith, chunk.len());
            for x in chunk {
                *x = reduce32(*x, self.m.n, self.pinv);
            }
        }
    }

    // Each component starts below p. After a full batch of additions it is at most
    // p - 1 + fold (p - 1)^2 <= u64::MAX. Only the still-live suffix
    // needs folding. Swaps within it preserve the same bound.
    #[inline]
    fn room(&mut self, dst: &mut [u64], used: &mut usize) {
        if *used == self.fold {
            self.reduce(dst);
            *used = 0;
        }
        *used += 1;
    }

    #[inline]
    fn add(&mut self, dst: &mut [u64], src: &[u64], f: u64, used: &mut usize) {
        self.room(dst, used);
        for (a, b) in dst.chunks_mut(1 << 15).zip(src.chunks(1 << 15)) {
            self.charge(Family::MulSchool, b.len());
            axpy32(a, b, f);
        }
    }

    fn column(&mut self, a: &[Column], steps: &[Step], y: &mut [u64]) {
        let k = steps.len() - 1;
        // The columns of A already reflect the swaps. Earlier shears fix
        // every coordinate vector in the current suffix, so T e_k uses
        // just the last tail in this order.
        if k != 0 {
            y.fill(0);
        }
        self.poll.count(Family::Move, y.len() as u64);
        let mut used = 0;
        for (col, f) in a[k..].iter().zip(std::iter::once(1).chain(steps[k].tail.iter().copied())) {
            if f == 0 {
                continue;
            }
            match col {
                Column::Full(v) => self.add(y, v, f, &mut used),
                Column::Short(v) => {
                    self.room(y, &mut used);
                    for chunk in v.chunks(1 << 15) {
                        self.charge(Family::MulSchool, chunk.len());
                        for &(i, x) in chunk {
                            y[i] += x * f;
                        }
                    }
                }
            }
        }

        // T^-1 on the left. Finalize a pivot only when it is read.
        for (i, step) in steps.iter().enumerate() {
            if step.swap != i {
                y.swap(i, step.swap);
                self.poll.count(Family::Move, 2);
            }
            self.charge(Family::ModArith, 1);
            let c = reduce32(y[i], self.m.n, self.pinv);
            y[i] = c;
            if c != 0 && !step.tail.is_empty() {
                self.add(&mut y[i + 1..], &step.tail, self.m.neg(c), &mut used);
            }
        }
        self.reduce(&mut y[k + 1..]);
    }

    // Expand the last column of xI - H. p[i] is the polynomial of the
    // leading i-square. A zero subdiagonal ends the expansion exactly.
    fn next(&mut self, y: &[u64], steps: &[Step], p: &[Vec<u64>]) -> Vec<u64> {
        let k = steps.len() - 1;
        let mut c = vec![0; k + 2];
        c[1..].copy_from_slice(&p[k]);
        self.poll.count(Family::Move, (k + 2 + p[k].len()) as u64);
        let mut t = 1;
        let mut used = 0;
        for i in (0..=k).rev() {
            if y[i] != 0 {
                self.charge(Family::ModArith, 1);
                let f = self.m.neg(self.m.mul(t, y[i]));
                self.add(&mut c, &p[i], f, &mut used);
            }
            if steps[i].subdiag == 0 {
                break;
            }
            self.charge(Family::ModArith, 1);
            t = self.m.mul(t, steps[i].subdiag);
        }
        if used != 0 {
            self.reduce(&mut c);
        }
        c
    }
}

pub(super) fn charpoly(a: &Mat) -> Vec<u64> {
    let (m, n) = (a.m, a.rows);
    let mut kernel = Kernel { m, pinv: u64::MAX / m.n, fold: fold64(&m), poll: Poll::new() };
    // Release each column after use. Its n words pay for the next tail
    // and prefix polynomial together (n + O(1) words).
    let mut cols = Vec::with_capacity(n);
    for j in 0..n {
        let v: Vec<_> = (0..n).map(|i| a.get(i, j)).collect();
        kernel.poll.add(n);
        kernel.poll.count(Family::Move, n as u64);
        let nz = v.iter().filter(|&&x| x != 0).count();
        cols.push(if nz <= n / 8 {
            let mut pairs = Vec::with_capacity(nz);
            pairs.extend(v.into_iter().enumerate().filter(|&(_, x)| x != 0));
            kernel.poll.count(Family::Move, 2 * nz as u64);
            Column::Short(pairs)
        } else {
            Column::Full(v)
        });
    }
    let mut p = Vec::with_capacity(n + 1);
    p.push(vec![1]);
    let mut y = vec![0; n];
    let mut steps = Vec::with_capacity(n);
    steps.push(Step { swap: 0, tail: Vec::new(), subdiag: 0 });
    for k in 0..n {
        kernel.column(&cols, &steps, &mut y);
        cols[k] = Column::Short(Vec::new());
        p.push(kernel.next(&y, &steps, &p));
        let i = k + 1;
        if i == n {
            break;
        }
        let mut step = Step { swap: i, tail: Vec::new(), subdiag: 0 };
        if let Some(j) = (i..n).find(|&j| y[j] != 0) {
            if j != i {
                cols.swap(i, j);
                y.swap(i, j);
                step.swap = j;
                kernel.poll.count(Family::Move, 4);
            }
            step.subdiag = y[i];
            if y[i + 1..].iter().any(|&x| x != 0) {
                kernel.charge(Family::ModArith, 1);
                let inv = m.inv(y[i]).expect("modulus not prime");
                step.tail = Vec::with_capacity(n - i - 1);
                for chunk in y[i + 1..].chunks(1 << 15) {
                    kernel.charge(Family::ModArith, chunk.len());
                    step.tail.extend(chunk.iter().map(|&x| reduce32(x * inv, m.n, kernel.pinv)));
                }
            }
        }
        steps.push(step);
    }
    p.pop().unwrap()
}
