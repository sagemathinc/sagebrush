//! DCT-I on 2^m + 1 points through a complex FFT of half the length of the even extension.
//! Radix-2 FFT after Cooley and Tukey; the packing is derived in the comments.

use crate::scalar::Scalar;
use crate::{poll, Cancel, Error};
use std::f64::consts::PI;

/// cos(pi j / n), exact at 0 and +-1 and exactly antisymmetric about the middle.
pub(crate) fn cheb_point(j: usize, n: usize) -> f64 {
    (PI * (n as f64 - 2.0 * j as f64) / (2.0 * n as f64)).sin()
}

/// About so many steps between two questions to `cancel`.
const STEPS: usize = 1 << 18;

struct Fft {
    n: usize,
    /// exp(-2 pi i k / (2n)), k <= n (n is the complex length)
    w: Vec<(f64, f64)>,
}

impl Fft {
    fn new(n: usize, cancel: Cancel) -> Result<Self, Error> {
        let mut w = Vec::with_capacity(n + 1);
        for k in 0..=n {
            if k % STEPS == STEPS - 1 {
                poll(cancel)?;
            }
            w.push((cheb_point(k, n), -cheb_point_sin(k, n)));
        }
        Ok(Fft { n, w })
    }

    /// In place, forward, length n = 2^m.
    fn run(&self, z: &mut [(f64, f64)], cancel: Cancel) -> Result<(), Error> {
        let n = self.n;
        if n < 2 {
            return Ok(());
        }
        let bits = n.trailing_zeros();
        for i in 0..n {
            if i % STEPS == STEPS - 1 {
                poll(cancel)?;
            }
            let j = i.reverse_bits() >> (usize::BITS - bits);
            if i < j {
                z.swap(i, j);
            }
        }
        let mut half = 1;
        let mut work = 0;
        while half < n {
            let stride = n / half; // step in w for exp(-pi i k/half)
            for block in z.chunks_exact_mut(2 * half) {
                let (lo, hi) = block.split_at_mut(half);
                // (a long block in parts, so that `cancel` is asked inside it)
                for (i, (lo, hi)) in lo.chunks_mut(STEPS).zip(hi.chunks_mut(STEPS)).enumerate() {
                    crate::steps(lo.len());
                    work += lo.len();
                    if work > STEPS {
                        poll(cancel)?;
                        work = 0;
                    }
                    for (k, (p, q)) in lo.iter_mut().zip(hi).enumerate() {
                        let (c, s) = self.w[(i * STEPS + k) * stride];
                        let t = (q.0 * c - q.1 * s, q.0 * s + q.1 * c);
                        *q = (p.0 - t.0, p.1 - t.1);
                        *p = (p.0 + t.0, p.1 + t.1);
                    }
                }
            }
            half *= 2;
        }
        Ok(())
    }
}

/// sin(pi j / n) with the same symmetry.
fn cheb_point_sin(j: usize, n: usize) -> f64 {
    let j = j.min(n - j);
    (PI * j as f64 / n as f64).sin()
}

/// s_k = v_0/2 + sum_{0<j<n} v_j cos(pi j k/n) + (-1)^k v_n/2 for k = 0..=n; v.len() = n + 1, n = 2^m.
fn dct_real(fft: &Fft, v: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = fft.n;
    // even extension y of length 2n, packed as z_j = y_{2j} + i y_{2j+1}, j < n
    let y = |j: usize| if j <= n { v[j] } else { v[2 * n - j] };
    let mut z: Vec<(f64, f64)> = (0..n).map(|j| (y(2 * j), y(2 * j + 1))).collect();
    poll(cancel)?;
    fft.run(&mut z, cancel)?;
    poll(cancel)?;
    // Y_k = E_k + w^k O_k with E, O the transforms of the even and odd entries; Y_k = 2 s_k is real
    Ok((0..=n)
        .map(|k| {
            let a = z[k % n];
            let b = z[(n - k) % n];
            let e = 0.5 * (a.0 + b.0);
            let (or, oi) = (0.5 * (a.1 + b.1), 0.5 * (b.0 - a.0));
            let (c, s) = fft.w[k];
            0.5 * (e + (or * c - oi * s))
        })
        .collect())
}

fn apply<S: Scalar>(v: &[S], pre: impl Fn(usize, S) -> S, post: impl Fn(usize, S) -> S, cancel: Cancel) -> Result<Vec<S>, Error> {
    let n = v.len() - 1;
    let fft = Fft::new(n, cancel)?;
    let part = |g: fn(S) -> f64| {
        let r: Vec<f64> = v.iter().enumerate().map(|(j, &z)| g(pre(j, z))).collect();
        dct_real(&fft, &r, cancel)
    };
    let re = part(S::re)?;
    poll(cancel)?;
    Ok(if S::COMPLEX {
        let im = part(S::im)?;
        re.iter().zip(&im).enumerate().map(|(k, (&a, &b))| post(k, S::from_parts(a, b))).collect()
    } else {
        re.iter().enumerate().map(|(k, &a)| post(k, S::from_parts(a, 0.0))).collect()
    })
}

/// Values at cos(pi j/n), j = 0..=n (n = 2^m >= 1), to coefficients. Scaled inside, so finite values don't overflow in the sums.
pub(crate) fn values_to_coeffs<S: Scalar>(v: &[S], cancel: Cancel) -> Result<Vec<S>, Error> {
    let n = v.len() - 1;
    let m = v.iter().fold(0.0f64, |m, z| m.max(z.re().abs()).max(z.im().abs()));
    let s = crate::scalar::pow2_scale(m);
    let f = 2.0 / n as f64;
    apply(
        v,
        |_, z| z.scale(s),
        |k, z| z.scale(if k == 0 || k == n { 0.5 * f } else { f }).scale(1.0 / s),
        cancel,
    )
}

/// Coefficients (at most n+1 of them) to values at cos(pi j/n), j = 0..=n, n = 2^m.
pub(crate) fn coeffs_to_values<S: Scalar>(c: &[S], n: usize, cancel: Cancel) -> Result<Vec<S>, Error> {
    let mut v = c.to_vec();
    v.resize(n + 1, S::default());
    apply(&v, |j, z| if j == 0 || j == n { z.scale(2.0) } else { z }, |_, z| z, cancel)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A long transform asks `cancel` inside, and stops there.
    #[test]
    fn a_long_transform_can_be_stopped() {
        let v: Vec<f64> = (0..=1 << 20).map(|j| (j % 7) as f64).collect();
        crate::work::longest();
        let asked = std::cell::Cell::new(0);
        let count = |stop: usize| {
            asked.set(0);
            values_to_coeffs(&v, &|| {
                asked.set(asked.get() + 1);
                asked.get() == stop
            })
        };
        assert!(count(0).is_ok());
        assert!(crate::work::longest() <= 2 * STEPS);
        let all = asked.get();
        assert!(all >= 40, "{all}");
        for stop in [1, 3, 4, 10, all] {
            assert_eq!(count(stop), Err(Error::Cancelled));
        }
    }

    #[test]
    fn three_and_five_points() {
        // by hand: 1 + 2 T_1 + 3 T_2 at 1, 0, -1
        assert_eq!(coeffs_to_values(&[1.0, 2.0, 3.0], 2, &|| false), Ok(vec![6.0, -2.0, 2.0]));
        assert_eq!(values_to_coeffs(&[6.0, -2.0, 2.0], &|| false), Ok(vec![1.0, 2.0, 3.0]));
        // 1 + 2 T_1 + 3 T_4 at 1, r, 0, -r, -1 with r = sqrt(1/2): T_4 is 1, -1, 1, -1, 1
        let r = 0.5f64.sqrt();
        let v = coeffs_to_values(&[1.0, 2.0, 0.0, 0.0, 3.0], 4, &|| false).unwrap();
        for (v, w) in v.iter().zip([6.0, 2.0 * r - 2.0, 4.0, -2.0 * r - 2.0, 2.0]) {
            assert!((v - w).abs() < 2e-15, "{v} {w}");
        }
    }
}
