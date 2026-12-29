//! Dense LU with row scaling and partial pivoting (SPEC.md, "Linear algebra"). Row-major.

/// Multiplications between two questions whether to stop: some milliseconds.
const PAUSE: usize = 1 << 22;

pub(crate) struct Lu {
    n: usize,
    a: Vec<f64>,
    piv: Vec<usize>,
    scale: Vec<f64>,
}

impl Lu {
    pub fn new(n: usize) -> Lu {
        Lu { n, a: vec![0.0; n * n], piv: vec![0; n], scale: vec![1.0; n] }
    }

    /// The matrix to be factored, to be filled by the caller.
    pub fn matrix(&mut self) -> &mut [f64] {
        &mut self.a
    }

    /// Divides each row by its largest entry, then factors in place. False if a pivot is not
    /// above `least` (relative to the scaled rows) or something is not finite. None: `cancel` said stop.
    pub fn factor(&mut self, least: f64, cancel: &mut dyn FnMut() -> bool) -> Option<bool> {
        let n = self.n;
        for (row, s) in self.a.chunks_exact_mut(n).zip(&mut self.scale) {
            let big = row.iter().fold(0.0f64, |m, x| m.max(x.abs()));
            if !(big > 0.0 && big.is_finite()) || row.iter().any(|x| x.is_nan()) {
                return Some(false);
            }
            *s = big;
            row.iter_mut().for_each(|x| *x /= big);
        }
        let mut work = 0;
        for k in 0..n {
            work += (n - k) * (n - k);
            if work >= PAUSE {
                work = 0;
                if cancel() {
                    return None;
                }
            }
            let (mut p, mut big) = (k, -1.0);
            for i in k..n {
                let x = self.a[i * n + k].abs();
                if x > big {
                    (p, big) = (i, x);
                }
            }
            if !(big > least && big.is_finite()) {
                return Some(false);
            }
            self.piv[k] = p;
            let (top, rest) = self.a.split_at_mut((k + 1) * n);
            let pivot_row = &mut top[k * n..];
            if p != k {
                pivot_row.swap_with_slice(&mut rest[(p - k - 1) * n..(p - k) * n]);
            }
            let (d, tail) = (pivot_row[k], &pivot_row[k + 1..]);
            for row in rest.chunks_exact_mut(n) {
                let m = row[k] / d;
                row[k] = m;
                if m != 0.0 {
                    for (x, u) in row[k + 1..].iter_mut().zip(tail) {
                        *x -= m * u;
                    }
                }
            }
        }
        Some(true)
    }

    /// Solves in place.
    pub fn solve(&self, b: &mut [f64]) {
        let n = self.n;
        for (x, s) in b.iter_mut().zip(&self.scale) {
            *x /= s;
        }
        for k in 0..n {
            b.swap(k, self.piv[k]);
        }
        for i in 0..n {
            let row = &self.a[i * n..i * n + i];
            let s: f64 = row.iter().zip(&b[..i]).map(|(l, x)| l * x).sum();
            b[i] -= s;
        }
        for i in (0..n).rev() {
            let row = &self.a[i * n + i..(i + 1) * n];
            let s: f64 = row[1..].iter().zip(&b[i + 1..]).map(|(u, x)| u * x).sum();
            b[i] = (b[i] - s) / row[0];
        }
    }
}
