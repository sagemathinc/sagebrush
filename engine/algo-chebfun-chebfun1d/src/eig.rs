//! Eigenvalues of the colleague matrix.
//! `colleague`: scaling adapted from NumPy 2.5.1 `chebcompanion`.
//! `balance`: adapted from LAPACK 3.2 `dgebal.f` (scaling loop only).
//! `hqr`: adapted from LAPACK 3.2 `dlahqr.f` (eigenvalues only).
//! `reflector`: adapted from LAPACK 3.2 `dlarfg.f`, for lengths 2 and 3.
//! `two_by_two`: adapted from LAPACK 3.2 `dlanv2.f`, real eigenvalues only; the scaling is our own.

use crate::{poll, Cancel, Error};

/// Dense square matrix by rows.
struct Mat {
    n: usize,
    a: Vec<f64>,
}

impl Mat {
    #[inline]
    fn at(&self, i: usize, j: usize) -> f64 {
        self.a[i * self.n + j]
    }
    #[inline]
    fn set(&mut self, i: usize, j: usize, v: f64) {
        self.a[i * self.n + j] = v;
    }
}

/// Upper Hessenberg, last column dense. `c` has length n+1 >= 2 and c[n] != 0.
fn colleague(c: &[f64]) -> Mat {
    let n = c.len() - 1;
    let lead = c[n];
    let mut m = Mat { n, a: vec![0.0; n * n] };
    if n == 1 {
        m.set(0, 0, -c[0] / lead);
        return m;
    }
    let h = 0.5f64.sqrt();
    for i in 0..n - 1 {
        let v = if i == 0 { h } else { 0.5 };
        m.set(i, i + 1, v);
        m.set(i + 1, i, v);
    }
    for (i, &ci) in c[..n].iter().enumerate() {
        // scale factors 1 and sqrt(1/2) for x_0 and the others
        let s = if i == 0 { 1.0 / h } else { 1.0 };
        let v = m.at(i, n - 1) - 0.5 * s * (ci / lead);
        m.set(i, n - 1, v);
    }
    m
}

/// Diagonal similarity by powers of two that brings row and column sums together.
fn balance(m: &mut Mat) {
    let n = m.n;
    for _ in 0..100 {
        let mut changed = false;
        for i in 0..n {
            let (mut c, mut r) = (0.0f64, 0.0f64);
            for j in (0..n).filter(|&j| j != i) {
                c += m.at(j, i).abs();
                r += m.at(i, j).abs();
            }
            if c == 0.0 || r == 0.0 || !(c + r).is_finite() {
                continue;
            }
            let s = c + r;
            let mut f = 1.0f64;
            while c < r / 2.0 && f < 1e100 {
                f *= 2.0;
                c *= 2.0;
                r /= 2.0;
            }
            while c / 2.0 >= r && f > 1e-100 {
                f /= 2.0;
                c /= 2.0;
                r *= 2.0;
            }
            if c + r < 0.95 * s && f != 1.0 {
                changed = true;
                for j in 0..n {
                    let v = m.at(i, j) / f;
                    m.set(i, j, v);
                }
                for j in 0..n {
                    let v = m.at(j, i) * f;
                    m.set(j, i, v);
                }
            }
        }
        if !changed {
            return;
        }
    }
}

/// Eigenvalues of [[a,b],[c,d]].
fn two_by_two(a: f64, b: f64, c: f64, d: f64) -> [(f64, f64); 2] {
    let s = a.abs() + b.abs() + c.abs() + d.abs();
    if s == 0.0 {
        return [(0.0, 0.0); 2];
    }
    let (a, b, c, d) = (a / s, b / s, c / s, d / s);
    let p = 0.5 * (a - d);
    let disc = p * p + b * c;
    if disc >= 0.0 {
        let z = p + if p >= 0.0 { disc.sqrt() } else { -disc.sqrt() };
        // d + z and d - bc/z, the second without cancellation
        let r1 = d + z;
        let r2 = if z != 0.0 { d - b * c / z } else { d };
        [(r1 * s, 0.0), (r2 * s, 0.0)]
    } else {
        let (re, im) = (0.5 * (a + d) * s, (-disc).sqrt() * s);
        [(re, im), (re, -im)]
    }
}

/// Householder vector (1, v2, v3) and factor tau for x of length 2 or 3; returns (beta, v2, v3, tau).
fn reflector(x: [f64; 3]) -> (f64, f64, f64, f64) {
    let tail = x[1].hypot(x[2]);
    if tail == 0.0 {
        return (x[0], 0.0, 0.0, 0.0);
    }
    let norm = x[0].hypot(tail);
    let beta = if x[0] >= 0.0 { -norm } else { norm };
    let d = x[0] - beta;
    (beta, x[1] / d, x[2] / d, (beta - x[0]) / beta)
}

fn hqr(h: &mut Mat) -> Option<Vec<(f64, f64)>> {
    const ULP: f64 = f64::EPSILON;
    let n = h.n;
    let small = f64::MIN_POSITIVE * (n as f64 / ULP);
    let mut ev = Vec::with_capacity(n);
    let mut end = n; // the active block is l..end
    let mut its = 0;
    while end > 0 {
        let i = end - 1;
        // a negligible subdiagonal entry splits the matrix
        let mut l = i;
        while l > 0 {
            let sub = h.at(l, l - 1).abs();
            if sub <= small {
                break;
            }
            let mut tst = h.at(l - 1, l - 1).abs() + h.at(l, l).abs();
            if tst == 0.0 {
                if l >= 2 {
                    tst += h.at(l - 1, l - 2).abs();
                }
                if l + 1 < n {
                    tst += h.at(l + 1, l).abs();
                }
            }
            if sub <= ULP * tst {
                let sup = h.at(l - 1, l).abs();
                let (ab, ba) = (sub.max(sup), sub.min(sup));
                let (d, e) = (h.at(l, l).abs(), (h.at(l - 1, l - 1) - h.at(l, l)).abs());
                let (aa, bb) = (d.max(e), d.min(e));
                let s = aa + ab;
                if ba * (ab / s) <= small.max(ULP * (bb * (aa / s))) {
                    break;
                }
            }
            l -= 1;
        }
        if l > 0 {
            h.set(l, l - 1, 0.0);
        }
        if l == i {
            ev.push((h.at(i, i), 0.0));
            end -= 1;
            its = 0;
            continue;
        }
        if l + 1 == i {
            ev.extend(two_by_two(h.at(l, l), h.at(l, i), h.at(i, l), h.at(i, i)));
            end -= 2;
            its = 0;
            continue;
        }
        if its == 60 {
            return None;
        }
        // shifts: exceptional at every tenth step
        let (h11, h21, h12, h22) = if its % 20 == 10 {
            let s = h.at(l + 1, l).abs() + h.at(l + 2, l + 1).abs();
            let d = 0.75 * s + h.at(l, l);
            (d, s, -0.4375 * s, d)
        } else if its > 0 && its % 20 == 0 {
            let s = h.at(i, i - 1).abs() + h.at(i - 1, i - 2).abs();
            let d = 0.75 * s + h.at(i, i);
            (d, s, -0.4375 * s, d)
        } else {
            (h.at(i - 1, i - 1), h.at(i, i - 1), h.at(i - 1, i), h.at(i, i))
        };
        its += 1;
        let s = h11.abs() + h12.abs() + h21.abs() + h22.abs();
        let (mut r1, mut i1, mut r2, mut i2) = (0.0, 0.0, 0.0, 0.0);
        if s != 0.0 {
            let (a, c, b, d) = (h11 / s, h21 / s, h12 / s, h22 / s);
            let tr = (a + d) / 2.0;
            let det = (a - tr) * (d - tr) - b * c;
            let rt = det.abs().sqrt();
            if det >= 0.0 {
                (r1, r2, i1, i2) = (tr * s, tr * s, rt * s, -rt * s);
            } else {
                let (x, y) = (tr + rt, tr - rt);
                r1 = if (x - d).abs() <= (y - d).abs() { x * s } else { y * s };
                r2 = r1;
            }
        }
        // two consecutive small subdiagonal entries
        let mut m = i - 2;
        let mut v;
        loop {
            let hmm = h.at(m, m);
            let s = (hmm - r2).abs() + i2.abs() + h.at(m + 1, m).abs();
            let h21s = h.at(m + 1, m) / s;
            v = [
                h21s * h.at(m, m + 1) + (hmm - r1) * ((hmm - r2) / s) - i1 * (i2 / s),
                h21s * (hmm + h.at(m + 1, m + 1) - r1 - r2),
                h21s * h.at(m + 2, m + 1),
            ];
            let s = v[0].abs() + v[1].abs() + v[2].abs();
            if s != 0.0 {
                v = v.map(|x| x / s);
            }
            if m == l {
                break;
            }
            let near = h.at(m - 1, m - 1).abs() + hmm.abs() + h.at(m + 1, m + 1).abs();
            if h.at(m, m - 1).abs() * (v[1].abs() + v[2].abs()) <= ULP * v[0].abs() * near {
                break;
            }
            m -= 1;
        }
        // double-shift sweep on rows and columns l..=i
        for k in m..i {
            let three = k + 2 <= i;
            if k > m {
                v = [h.at(k, k - 1), h.at(k + 1, k - 1), if three { h.at(k + 2, k - 1) } else { 0.0 }];
            } else if !three {
                v[2] = 0.0;
            }
            let (beta, v2, v3, t1) = reflector(v);
            if k > m {
                h.set(k, k - 1, beta);
                h.set(k + 1, k - 1, 0.0);
                if three {
                    h.set(k + 2, k - 1, 0.0);
                }
            } else if m > l {
                let x = h.at(k, k - 1) * (1.0 - t1);
                h.set(k, k - 1, x);
            }
            let (t2, t3) = (t1 * v2, t1 * v3);
            let w = h.n;
            let (r0, rest) = h.a[k * w..].split_at_mut(w);
            let (r1, rest) = rest.split_at_mut(w);
            if three {
                let r2 = &mut rest[..w];
                for j in k..=i {
                    let s = r0[j] + v2 * r1[j] + v3 * r2[j];
                    r0[j] -= s * t1;
                    r1[j] -= s * t2;
                    r2[j] -= s * t3;
                }
            } else {
                for j in k..=i {
                    let s = r0[j] + v2 * r1[j];
                    r0[j] -= s * t1;
                    r1[j] -= s * t2;
                }
            }
            for row in h.a[l * w..].chunks_exact_mut(w).take((k + 3).min(i) + 1 - l) {
                if three {
                    let s = row[k] + v2 * row[k + 1] + v3 * row[k + 2];
                    row[k] -= s * t1;
                    row[k + 1] -= s * t2;
                    row[k + 2] -= s * t3;
                } else {
                    let s = row[k] + v2 * row[k + 1];
                    row[k] -= s * t1;
                    row[k + 1] -= s * t2;
                }
            }
        }
    }
    Some(ev)
}

/// All complex roots (re, im) of sum c_k T_k. The leading coefficient must not be 0.
pub(crate) fn series_eigenvalues(c: &[f64], cancel: Cancel) -> Result<Vec<(f64, f64)>, Error> {
    if c.len() < 2 {
        return Ok(Vec::new());
    }
    poll(cancel)?;
    let mut m = colleague(c);
    if m.a.iter().any(|x| !x.is_finite()) {
        return Err(Error::NoConvergence);
    }
    balance(&mut m);
    hqr(&mut m).ok_or(Error::NoConvergence)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roots_of_t_n() {
        for n in 1..=60usize {
            let mut c = vec![0.0; n + 1];
            c[n] = 1.0;
            let mut e = series_eigenvalues(&c, &|| false).unwrap();
            e.sort_by(|a, b| b.0.total_cmp(&a.0));
            assert_eq!(e.len(), n);
            for (k, z) in e.iter().enumerate() {
                let x = (std::f64::consts::PI * (2 * k + 1) as f64 / (2 * n) as f64).cos();
                assert!((z.0 - x).abs() < 1e-14 && z.1 == 0.0, "{n} {k} {z:?} {x}");
            }
        }
    }

    #[test]
    fn complex_pair_and_double() {
        // t^2 + 1 = 3/2 + T_2/2
        let e = series_eigenvalues(&[1.5, 0.0, 0.5], &|| false).unwrap();
        assert!(e.iter().all(|z| z.0.abs() < 1e-15 && (z.1.abs() - 1.0).abs() < 1e-15));
        // t^4 = 3/8 + T_2/2 + T_4/8
        let e = series_eigenvalues(&[0.375, 0.0, 0.5, 0.0, 0.125], &|| false).unwrap();
        assert!(e.len() == 4 && e.iter().all(|z| z.0.hypot(z.1) < 1e-3), "{e:?}");
    }
}
