//! Discrete Fourier transforms, complex and real. A prime factor r of the length n costs n r multiplications, so lengths
//! with small prime factors are fast and a large prime isn't.
//! Self-sorting (Stockham) passes; a pass of radix r turns transforms of length l into transforms of length l r.

use crate::cx::{c64, check_size, poll, C64, Cancel, Error};

/// The plan of one length.
#[derive(Clone, Debug)]
pub struct Fft {
    n: usize,
    radices: Vec<usize>,
    /// e^{-2 pi i k/n}
    w: Vec<C64>,
}

/// e^{-2 pi i k/n}, 0 <= k < n: the angle is reduced to [0, pi/4] in integers first
fn root(k: usize, n: usize) -> C64 {
    let (k, n) = (k as u128, n as u128);
    let oct = 8 * k / n;
    // the distance from the octant's even end, in units of 2 pi / (8 n)
    let r = 8 * k - oct * n;
    let r = if oct % 2 == 0 { r } else { n - r };
    let (s, c) = (std::f64::consts::FRAC_PI_4 * (r as f64 / n as f64)).sin_cos();
    let (c, s) = match oct {
        0 => (c, s),
        1 => (s, c),
        2 => (-s, c),
        3 => (-c, s),
        4 => (-c, -s),
        5 => (-s, -c),
        6 => (s, -c),
        _ => (c, -s),
    };
    c64(c, -s)
}

impl Fft {
    /// n >= 1.
    pub fn new(n: usize) -> Result<Fft, Error> {
        if n == 0 {
            return Err(Error::BadInput("a transform has length >= 1"));
        }
        check_size(&[n, 2])?;
        let mut radices = Vec::new();
        let mut m = n;
        while m % 4 == 0 {
            radices.push(4);
            m /= 4;
        }
        let mut p = 2;
        while p <= m / p {
            while m % p == 0 {
                radices.push(p);
                m /= p;
            }
            p += 1;
        }
        if m != 1 {
            radices.push(m);
        }
        Ok(Fft { n, radices, w: (0..n).map(|k| root(k, n)).collect() })
    }

    pub fn len(&self) -> usize {
        self.n
    }
    pub fn is_empty(&self) -> bool {
        false
    }

    /// x_k := sum_j x_j e^{-2 pi i jk/n} (`inverse`: with e^{+2 pi i jk/n}); no factor 1/n either way. False, and
    /// x unchanged, if x hasn't the plan's length.
    pub fn transform(&self, x: &mut Vec<C64>, inverse: bool) -> bool {
        self.transform_polled(x, inverse, None).is_ok()
    }

    /// [`Fft::transform`], stopped by `cancel` (x is lost then).
    pub fn transform_polled(&self, x: &mut Vec<C64>, inverse: bool, cancel: Cancel) -> Result<(), Error> {
        if x.len() != self.n {
            return Err(Error::BadInput("the values haven't the plan's length"));
        }
        if inverse {
            x.iter_mut().for_each(|v| *v = v.conj());
        }
        let mut y = vec![C64::default(); self.n];
        let mut l = 1;
        for &r in &self.radices {
            self.pass(x, &mut y, l, r, cancel)?;
            std::mem::swap(x, &mut y);
            l *= r;
        }
        if inverse {
            x.iter_mut().for_each(|v| *v = v.conj());
        }
        Ok(())
    }

    /// in: x[j r m + t m + k] = coefficient j of the transform of length l of the samples k + t m, k + (t + r) m, ...
    /// out: y[(j + l s) m + k] = coefficient j + l s of the transform of length l r of the samples k, k + m, ...
    fn pass(&self, x: &[C64], y: &mut [C64], l: usize, r: usize, cancel: Cancel) -> Result<(), Error> {
        let m = self.n / (l * r);
        let mut since = 0; // multiplications since the last poll
        for j in 0..l {
            let block = &x[j * r * m..(j + 1) * r * m];
            let tw = |t: usize| self.w[t * j * m];
            match r {
                2 => {
                    let w1 = tw(1);
                    for k in 0..m {
                        let (a, b) = (block[k], w1 * block[m + k]);
                        y[j * m + k] = a + b;
                        y[(j + l) * m + k] = a - b;
                    }
                }
                4 => {
                    let (w1, w2, w3) = (tw(1), tw(2), tw(3));
                    for k in 0..m {
                        let (a, b, c, d) = (block[k], w1 * block[m + k], w2 * block[2 * m + k], w3 * block[3 * m + k]);
                        let (p, q, s, e) = (a + c, a - c, b + d, b - d);
                        let ie = c64(e.im, -e.re); // -i e
                        y[j * m + k] = p + s;
                        y[(j + l) * m + k] = q + ie;
                        y[(j + 2 * l) * m + k] = p - s;
                        y[(j + 3 * l) * m + k] = q - ie;
                    }
                }
                _ => {
                    for s in 0..r {
                        since += r * m;
                        if since > 1 << 22 {
                            since = 0;
                            poll(cancel)?;
                        }
                        let o = &mut y[(j + l * s) * m..(j + l * s + 1) * m];
                        o.copy_from_slice(&block[..m]);
                        for t in 1..r {
                            // e^{-2 pi i t (j + l s)/(l r)}
                            let w = self.w[(t as u64 * (j + l * s) as u64 % (l * r) as u64) as usize * m];
                            for (a, &b) in o.iter_mut().zip(&block[t * m..(t + 1) * m]) {
                                *a = *a + w * b;
                            }
                        }
                    }
                }
            }
            if r < 5 {
                since += r * m;
                if since > 1 << 22 {
                    since = 0;
                    poll(cancel)?;
                }
            }
        }
        Ok(())
    }
}

/// Real transforms of even length n through one complex transform of length n/2.
#[derive(Clone, Debug)]
pub(crate) struct RealFft {
    n: usize,
    half: Fft,
    w: Vec<C64>,
}

impl RealFft {
    pub fn new(n: usize) -> Result<RealFft, Error> {
        if n < 2 || n % 2 != 0 {
            return Err(Error::BadInput("a real field needs an even number of points in x"));
        }
        Ok(RealFft { n, half: Fft::new(n / 2)?, w: (0..=n / 2).map(|k| root(k, n)).collect() })
    }
    /// the coefficients 0..=n/2, without a factor 1/n
    pub fn forward(&self, x: &[f64], cancel: Cancel) -> Result<Vec<C64>, Error> {
        let m = self.n / 2;
        let mut z: Vec<C64> = x.chunks_exact(2).map(|p| c64(p[0], p[1])).collect();
        self.half.transform_polled(&mut z, false, cancel)?;
        Ok((0..=m)
            .map(|k| {
                let (a, b) = (z[k % m], z[(m - k) % m].conj());
                let d = self.w[k] * (a - b);
                // (a + b)/2 - i d/2
                c64(0.5 * (a.re + b.re + d.im), 0.5 * (a.im + b.im - d.re))
            })
            .collect())
    }
    /// sum over -n/2 < k <= n/2 of X_k e^{2 pi i jk/n}, X_{-k} = conj X_k; the imaginary parts of X_0 and X_{n/2}
    /// don't count
    pub fn inverse(&self, x: &[C64], out: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        let m = self.n / 2;
        let at = |k: usize| if k == 0 || k == m { c64(x[k].re, 0.0) } else { x[k] };
        let mut z: Vec<C64> = (0..m)
            .map(|k| {
                let (a, b) = (at(k), at(m - k).conj());
                let d = self.w[k].conj() * (a - b);
                // a + b + i d
                c64(a.re + b.re - d.im, a.im + b.im + d.re)
            })
            .collect();
        self.half.transform_polled(&mut z, true, cancel)?;
        for (o, v) in out.chunks_exact_mut(2).zip(&z) {
            o[0] = v.re;
            o[1] = v.im;
        }
        Ok(())
    }
}
