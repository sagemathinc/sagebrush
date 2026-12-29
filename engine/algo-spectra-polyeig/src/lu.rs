//! P M = L U with row exchanges, for complex matrices, and solves with M and M^H.
use crate::driver::Error;
use crate::scalar::{add_product, plain};
use qz::{Cancel, C64};

const BLOCK: usize = 48;

pub(crate) struct Lu {
    n: usize,
    /// U on and above the diagonal, L (with ones on its diagonal) below it
    f: Vec<C64>,
    /// row j was exchanged with row p[j]
    p: Vec<usize>,
}

/// A pivot smaller than `least` > 0 is replaced by it: the factors are then those of a matrix that differs from M by at most
/// `least` (plus itself) in that entry.
pub(crate) fn factor(n: usize, mut f: Vec<C64>, least: f64, cancel: Cancel) -> Result<Lu, Error> {
    let mut p = Vec::with_capacity(n);
    let mut top = vec![C64::ZERO; BLOCK * n];
    for k0 in (0..n).step_by(BLOCK) {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let k1 = (k0 + BLOCK).min(n);
        for j in k0..k1 {
            // the columns of the block: all rows from j on, columns j..k1
            let (mut r, mut best) = (j, -1.0);
            for i in j..n {
                let s = f[i + j * n].abs1();
                if s > best {
                    (r, best) = (i, s);
                }
            }
            p.push(r);
            if r != j {
                (0..n).for_each(|c| f.swap(j + c * n, r + c * n));
            }
            if !(best >= least) {
                f[j + j * n] = C64::new(least, 0.0);
            }
            let d = f[j + j * n];
            f[j + 1 + j * n..(j + 1) * n].iter_mut().for_each(|x| *x = x.div(d));
            let (left, right) = f.split_at_mut((j + 1) * n);
            let l = &left[j + 1 + j * n..];
            for c in 0..k1 - j - 1 {
                let col = &mut right[c * n + j..(c + 1) * n];
                let u = col[0];
                col[1..].iter_mut().zip(l).for_each(|(x, l)| *x -= *l * u);
            }
        }
        // the rows of U beside the block, then the rest
        let (left, right) = f.split_at_mut(k1 * n);
        let kb = k1 - k0;
        for c in 0..n - k1 {
            let col = &mut right[c * n + k0..c * n + k1];
            for j in 0..kb {
                let u = col[j];
                (j + 1..kb).for_each(|i| col[i] -= left[k0 + i + (k0 + j) * n] * u);
            }
            top[c * kb..(c + 1) * kb].copy_from_slice(col);
        }
        if k1 < n {
            add_product(n - k1, n - k1, kb, -1.0, plain(&left[k1 + k0 * n..], n), plain(&top, kb), &mut right[k1..], n);
        }
    }
    Ok(Lu { n, f, p })
}

impl Lu {
    /// Their product is det M (a row exchange changes the sign of the first number given).
    pub fn pivots(&self) -> impl Iterator<Item = C64> + '_ {
        let odd = self.p.iter().enumerate().filter(|(j, p)| j != *p).count() % 2 == 1;
        (0..self.n).map(move |j| if odd && j == 0 { -self.f[j * (self.n + 1)] } else { self.f[j * (self.n + 1)] })
    }
    /// x := M^-1 x
    pub fn solve(&self, x: &mut [C64]) {
        let n = self.n;
        (0..n).for_each(|j| x.swap(j, self.p[j]));
        for j in 0..n {
            let u = x[j];
            (j + 1..n).for_each(|i| x[i] -= self.f[i + j * n] * u);
        }
        for j in (0..n).rev() {
            x[j] = x[j].div(self.f[j + j * n]);
            let u = x[j];
            (0..j).for_each(|i| x[i] -= self.f[i + j * n] * u);
        }
    }
    /// x := M^-H x: U^H first, L^H second, the exchanges backwards.
    pub fn solve_adjoint(&self, x: &mut [C64]) {
        let n = self.n;
        for j in 0..n {
            let mut s = x[j];
            (0..j).for_each(|i| s -= self.f[i + j * n].conj() * x[i]);
            x[j] = s.div(self.f[j + j * n].conj());
        }
        for j in (0..n).rev() {
            let mut s = x[j];
            (j + 1..n).for_each(|i| s -= self.f[i + j * n].conj() * x[i]);
            x[j] = s;
        }
        (0..n).rev().for_each(|j| x.swap(j, self.p[j]));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn solves() {
        for n in [1usize, 2, 5, 47, 48, 49, 130] {
            let mut s = n as u64;
            let mut next = || {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (s >> 40) as f64 / 8388608.0 - 1.0
            };
            let m: Vec<C64> = (0..n * n).map(|_| C64::new(next(), next())).collect();
            let x: Vec<C64> = (0..n).map(|_| C64::new(next(), next())).collect();
            let f = factor(n, m.clone(), 1e-300, &|| false).unwrap();
            let (mut b, mut c) = (vec![C64::ZERO; n], vec![C64::ZERO; n]);
            for j in 0..n {
                for i in 0..n {
                    b[i] += m[i + j * n] * x[j];
                    c[j] += m[i + j * n].conj() * x[i];
                }
            }
            f.solve(&mut b);
            f.solve_adjoint(&mut c);
            for i in 0..n {
                assert!((b[i] - x[i]).abs() < 1e-11 && (c[i] - x[i]).abs() < 1e-11);
            }
        }
        // [1e-12 1; 1 1] x = (1, 2) needs the exchange
        let e = |x: f64| C64::new(x, 0.0);
        let mut x = [e(1.0), e(2.0)];
        factor(2, vec![e(1e-12), e(1.0), e(1.0), e(1.0)], 1e-300, &|| false).unwrap().solve(&mut x);
        assert!((x[0].re - 1.0).abs() < 1e-11 && (x[1].re - 1.0).abs() < 1e-11);
        let mut x = [e(1.0), e(2.0)];
        factor(2, vec![e(1e-20), e(1.0), e(1.0), e(1.0)], 1e-300, &|| false).unwrap().solve_adjoint(&mut x);
        assert!((x[0].re - 1.0).abs() < 1e-15 && (x[1].re - 1.0).abs() < 1e-15);
        let mut x = [C64::ONE];
        factor(1, vec![C64::ZERO], 0.5, &|| false).unwrap().solve(&mut x);
        assert_eq!(x[0], C64::new(2.0, 0.0));
    }
}
