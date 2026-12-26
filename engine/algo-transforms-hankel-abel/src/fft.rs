//! Complex FFT of any length: radix 2, and Bluestein's chirp for other lengths.

use crate::error::{poll, Cancel, Error};
use crate::special::C;
use std::f64::consts::PI;

pub(crate) fn mul(a: C, b: C) -> C {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}

/// So many numbers are worked on between two cancel checks.
const BLOCK: usize = 1 << 16;

/// A plan for one length; computes `sum_j x_j e^(-2 pi i jk/n)`.
#[derive(Debug, Clone)]
pub(crate) struct Fft {
    n: usize,
    /// `e^(-2 pi i j/m)`, j < m/2, m the power of two in use.
    roots: Vec<C>,
    /// Bluestein: `e^(-pi i j^2/n)` and the transform of its extended conjugate.
    chirp: Vec<C>,
    kernel: Vec<C>,
}

fn unit(num: usize, den: usize) -> C {
    // e^(-2 pi i num/den), num < den
    let (s, c) = (-2.0 * PI * (num as f64 / den as f64)).sin_cos();
    (c, s)
}

impl Fft {
    /// `n >= 1`.
    pub fn new(n: usize, cancel: Cancel<'_>) -> Result<Fft, Error> {
        let pow2 = n.is_power_of_two();
        let m = if pow2 { n } else { n.checked_mul(2).and_then(usize::checked_next_power_of_two).ok_or(Error::TooLarge)? };
        let mut roots: Vec<C> = Vec::with_capacity(m / 2);
        for j in 0..m / 2 {
            if j % BLOCK == 0 {
                poll(cancel)?;
            }
            roots.push(unit(j, m));
        }
        let mut f = Fft { n, roots, chirp: Vec::new(), kernel: Vec::new() };
        if !pow2 {
            // j^2 mod 2n keeps the angle exact
            let two_n = 2 * n as u64;
            f.chirp.reserve_exact(n);
            for j in 0..n as u64 {
                if j % BLOCK as u64 == 0 {
                    poll(cancel)?;
                }
                // (in 128 bits where the square needs them)
                let square = j.checked_mul(j).map_or_else(|| (u128::from(j) * u128::from(j) % u128::from(two_n)) as u64, |s| s % two_n);
                f.chirp.push(unit(square as usize, 2 * n));
            }
            let mut k = vec![(0.0, 0.0); m];
            for (j, c) in f.chirp.iter().enumerate() {
                k[j] = (c.0, -c.1);
                if j > 0 {
                    k[m - j] = (c.0, -c.1);
                }
            }
            radix2(&mut k, &f.roots, cancel)?;
            f.kernel = k;
        }
        Ok(f)
    }

    pub fn forward(&self, x: &mut [C], cancel: Cancel<'_>) -> Result<(), Error> {
        if self.chirp.is_empty() {
            return radix2(x, &self.roots, cancel);
        }
        let m = self.kernel.len();
        poll(cancel)?;
        let mut y = vec![(0.0, 0.0); m];
        for ((y, x), c) in y.iter_mut().zip(x.iter()).zip(&self.chirp) {
            *y = mul(*x, *c);
        }
        radix2(&mut y, &self.roots, cancel)?;
        // inverse transform by conjugation
        poll(cancel)?;
        for (y, k) in y.iter_mut().zip(&self.kernel) {
            let t = mul(*y, *k);
            *y = (t.0, -t.1);
        }
        radix2(&mut y, &self.roots, cancel)?;
        poll(cancel)?;
        let w = 1.0 / m as f64;
        for ((x, y), c) in x.iter_mut().zip(&y).zip(&self.chirp) {
            let t = mul((y.0, -y.1), *c);
            *x = (t.0 * w, t.1 * w);
        }
        Ok(())
    }

    pub fn len(&self) -> usize {
        self.n
    }
}

fn radix2(x: &mut [C], roots: &[C], cancel: Cancel<'_>) -> Result<(), Error> {
    let n = x.len();
    if n < 2 {
        return Ok(());
    }
    let bits = n.trailing_zeros();
    for i in 0..n {
        if i % BLOCK == 0 {
            poll(cancel)?;
        }
        let j = i.reverse_bits() >> (usize::BITS - bits);
        if i < j {
            x.swap(i, j);
        }
    }
    combine(x, roots, 1, cancel)
}

/// Depth first, so that small blocks stay in the cache. The recursion is `log2 n` deep.
fn combine(x: &mut [C], roots: &[C], stride: usize, cancel: Cancel<'_>) -> Result<(), Error> {
    let half = x.len() / 2;
    if half == 0 {
        return Ok(());
    }
    if x.len() <= 256 {
        let mut h = 1;
        while h <= half {
            for block in x.chunks_exact_mut(2 * h) {
                butterflies(block, roots, stride * (half / h));
            }
            h *= 2;
        }
        return Ok(());
    }
    let (lo, hi) = x.split_at_mut(half);
    combine(lo, roots, 2 * stride, cancel)?;
    combine(hi, roots, 2 * stride, cancel)?;
    if half < BLOCK {
        butterflies(x, roots, stride);
        return Ok(());
    }
    let (lo, hi) = x.split_at_mut(half);
    for ((lo, hi), roots) in lo.chunks_mut(BLOCK).zip(hi.chunks_mut(BLOCK)).zip(roots.chunks(BLOCK * stride)) {
        poll(cancel)?;
        pairs(lo, hi, roots, stride);
    }
    Ok(())
}

fn butterflies(x: &mut [C], roots: &[C], stride: usize) {
    let (lo, hi) = x.split_at_mut(x.len() / 2);
    pairs(lo, hi, roots, stride);
}

fn pairs(lo: &mut [C], hi: &mut [C], roots: &[C], stride: usize) {
    for ((a, b), w) in lo.iter_mut().zip(hi).zip(roots.iter().step_by(stride)) {
        let t = mul(*b, *w);
        *b = (a.0 - t.0, a.1 - t.1);
        *a = (a.0 + t.0, a.1 + t.1);
    }
}
