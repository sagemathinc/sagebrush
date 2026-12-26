//! Eigenvalues of the companion matrix by balancing and Hessenberg QR: LAPACK 3.12's small-matrix path
//! (dgebal's scaling, dlahqr, dlanv2, zgebal, zlahqr), eigenvalues only, so the order is the one numpy.roots shows.
//! Adapted from LAPACK 3.12.1, routine by routine: PROVENANCE.md lists the files, LICENSE-LAPACK.txt has the licence.
//! LAPACK is Copyright (c) 1992-2023 The University of Tennessee and The University of Tennessee Research Foundation,
//! (c) 2000-2023 The University of California Berkeley, (c) 2006-2023 The University of Colorado Denver;
//! modified BSD licence.
use crate::types::{poll, C64, Cancel, Error};

const SAFMIN: f64 = f64::MIN_POSITIVE;
const ULP: f64 = f64::EPSILON;
const DAT1: f64 = 0.75;
const DAT2: f64 = -0.4375;

fn sign(a: f64, b: f64) -> f64 {
    a.abs().copysign(b)
}

trait Entry: Copy {
    fn mag2(self, s: f64) -> f64;
    fn mag(self) -> f64;
    fn times(self, s: f64) -> Self;
}
impl Entry for f64 {
    fn mag2(self, s: f64) -> f64 {
        (self * s) * (self * s)
    }
    fn mag(self) -> f64 {
        self.abs()
    }
    fn times(self, s: f64) -> f64 {
        self * s
    }
}
impl Entry for C64 {
    fn mag2(self, s: f64) -> f64 {
        (self.re * s) * (self.re * s) + (self.im * s) * (self.im * s)
    }
    fn mag(self) -> f64 {
        self.abs()
    }
    fn times(self, s: f64) -> C64 {
        self.scale(s)
    }
}

fn nrm2<T: Entry>(it: impl Iterator<Item = T> + Clone) -> f64 {
    let m = it.clone().map(|x| x.mag()).fold(0.0, f64::max);
    if m == 0.0 {
        return 0.0;
    }
    let (s, t) = if m > 1e140 {
        (f64::from_bits(((1023 - 500) as u64) << 52), f64::from_bits(((1023 + 500) as u64) << 52))
    } else if m < 1e-140 {
        (f64::from_bits(((1023 + 500) as u64) << 52), f64::from_bits(((1023 - 500) as u64) << 52))
    } else {
        (1.0, 1.0)
    };
    it.map(|x| x.mag2(s)).sum::<f64>().sqrt() * t
}

/// dgebal's scaling loop on the whole matrix (its permutation never applies to a companion matrix with a_0 != 0).
fn balance<T: Entry>(a: &mut [T], n: usize, cancel: Cancel) -> Result<(), Error> {
    let sfmin1 = SAFMIN / ULP;
    let sfmax1 = 1.0 / sfmin1;
    let sfmin2 = sfmin1 * 2.0;
    let sfmax2 = 1.0 / sfmin2;
    let mut scale = vec![1.0f64; n];
    // (each pass that changes anything lowers a norm by 5% or more; the bound is a safety net)
    for _ in 0..10_000 {
        poll(cancel)?;
        let mut again = false;
        for i in 0..n {
            if i % 16 == 15 {
                poll(cancel)?;
            }
            let mut c = nrm2(a[i * n..(i + 1) * n].iter().copied());
            let mut r = nrm2(a[i..].iter().step_by(n).copied());
            let mut ca = a[i * n..(i + 1) * n].iter().map(|x| x.mag()).fold(0.0, f64::max);
            let mut ra = a[i..].iter().step_by(n).map(|x| x.mag()).fold(0.0, f64::max);
            if c == 0.0 || r == 0.0 || !(c + ca + r + ra).is_finite() {
                continue;
            }
            let mut g = r / 2.0;
            let mut f = 1.0f64;
            let s = c + r;
            while c < g && f.max(c).max(ca) < sfmax2 && r.min(g).min(ra) > sfmin2 {
                f *= 2.0;
                c *= 2.0;
                ca *= 2.0;
                r /= 2.0;
                g /= 2.0;
                ra /= 2.0;
            }
            g = c / 2.0;
            while g >= r && r.max(ra) < sfmax2 && f.min(c).min(g).min(ca) > sfmin2 {
                f /= 2.0;
                c /= 2.0;
                g /= 2.0;
                ca /= 2.0;
                r *= 2.0;
                ra *= 2.0;
            }
            if c + r >= 0.95 * s {
                continue;
            }
            if f < 1.0 && scale[i] < 1.0 && f * scale[i] <= sfmin1 {
                continue;
            }
            if f > 1.0 && scale[i] > 1.0 && scale[i] >= sfmax1 / f {
                continue;
            }
            scale[i] *= f;
            again = true;
            for x in a[i..].iter_mut().step_by(n) {
                *x = x.times(1.0 / f);
            }
            for x in a[i * n..(i + 1) * n].iter_mut() {
                *x = x.times(f);
            }
        }
        if !again {
            break;
        }
    }
    Ok(())
}

/// dlanv2: the eigenvalues of [a b; c d], a complex pair with the positive imaginary part first.
pub(crate) fn eig2(mut a: f64, mut b: f64, mut c: f64, mut d: f64) -> (C64, C64) {
    if c == 0.0 {
    } else if b == 0.0 {
        core::mem::swap(&mut a, &mut d);
        b = -c;
        c = 0.0;
    } else if a - d == 0.0 && sign(1.0, b) != sign(1.0, c) {
    } else {
        let mut temp = a - d;
        let mut p = 0.5 * temp;
        let bcmax = b.abs().max(c.abs());
        let bcmis = b.abs().min(c.abs()) * sign(1.0, b) * sign(1.0, c);
        let mut scale = p.abs().max(bcmax);
        let mut z = (p / scale) * p + (bcmax / scale) * bcmis;
        if z >= 4.0 * ULP {
            z = p + sign(scale.sqrt() * z.sqrt(), p);
            a = d + z;
            d -= (bcmax / z) * bcmis;
            c = 0.0;
        } else {
            let mut sigma = b + c;
            let (lo, hi) = (f64::from_bits((1023 - 485) << 52), f64::from_bits((1023 + 485) << 52));
            for _ in 0..20 {
                scale = temp.abs().max(sigma.abs());
                if scale >= hi {
                    sigma *= lo;
                    temp *= lo;
                } else if scale <= lo {
                    sigma *= hi;
                    temp *= hi;
                } else {
                    break;
                }
            }
            p = 0.5 * temp;
            let tau = sigma.hypot(temp);
            let cs = (0.5 * (1.0 + sigma.abs() / tau)).sqrt();
            let sn = -(p / (tau * cs)) * sign(1.0, sigma);
            let aa = a * cs + b * sn;
            let bb = -a * sn + b * cs;
            let cc = c * cs + d * sn;
            let dd = -c * sn + d * cs;
            a = aa * cs + cc * sn;
            b = bb * cs + dd * sn;
            c = -aa * sn + cc * cs;
            d = -bb * sn + dd * cs;
            temp = 0.5 * (a + d);
            a = temp;
            d = temp;
            if c != 0.0 {
                if b != 0.0 {
                    if sign(1.0, b) == sign(1.0, c) {
                        let p = sign(b.abs().sqrt() * c.abs().sqrt(), c);
                        a = temp + p;
                        d = temp - p;
                        c = 0.0;
                    }
                } else {
                    c = 0.0;
                }
            }
        }
    }
    if c == 0.0 {
        (C64::new(a, 0.0), C64::new(d, 0.0))
    } else {
        let w = b.abs().sqrt() * c.abs().sqrt();
        (C64::new(a, w), C64::new(d, -w))
    }
}

/// dlarfg for a vector of 1 + (0, 1 or 2) entries: (beta, v2, v3, tau).
fn larfg(alpha: f64, x: [f64; 2]) -> (f64, f64, f64, f64) {
    let xn = x[0].hypot(x[1]);
    if xn == 0.0 {
        return (alpha, 0.0, 0.0, 0.0);
    }
    let small = SAFMIN / (ULP / 2.0);
    let (mut al, mut x, mut xn) = (alpha, x, xn);
    let mut beta = -sign(al.hypot(xn), al);
    let mut k = 0;
    while beta.abs() < small && k < 20 {
        x = [x[0] / small, x[1] / small];
        beta /= small;
        al /= small;
        k += 1;
    }
    if k > 0 {
        xn = x[0].hypot(x[1]);
        beta = -sign(al.hypot(xn), al);
    }
    let tau = (beta - al) / beta;
    let q = 1.0 / (al - beta);
    for _ in 0..k {
        beta *= small;
    }
    (beta, x[0] * q, x[1] * q, tau)
}

/// dlahqr with WANTT = WANTZ = false. `h` is column-major n x n.
fn hqr_real(h: &mut [f64], n: usize, w: &mut [C64], cancel: Cancel) -> Result<(), Error> {
    macro_rules! h {
        ($i:expr, $j:expr) => {
            h[($i) - 1 + (($j) - 1) * n]
        };
    }
    if n == 1 {
        w[0] = C64::new(h[0], 0.0);
        return Ok(());
    }
    let smlnum = SAFMIN * (n as f64 / ULP);
    let itmax = 30 * n.max(10);
    let mut kdefl = 0usize;
    let mut i = n;
    while i >= 1 {
        let mut done = 0usize;
        for _its in 0..=itmax {
            poll(cancel)?;
            let mut k = i;
            while k > 1 {
                let sub = h!(k, k - 1).abs();
                if sub <= smlnum {
                    break;
                }
                let mut tst = h!(k - 1, k - 1).abs() + h!(k, k).abs();
                if tst == 0.0 {
                    if k >= 3 {
                        tst += h!(k - 1, k - 2).abs();
                    }
                    if k < n {
                        tst += h!(k + 1, k).abs();
                    }
                }
                if sub <= ULP * tst {
                    let sup = h!(k - 1, k).abs();
                    let (ab, ba) = (sub.max(sup), sub.min(sup));
                    let (hk, df) = (h!(k, k).abs(), (h!(k - 1, k - 1) - h!(k, k)).abs());
                    let (aa, bb) = (hk.max(df), hk.min(df));
                    let s = aa + ab;
                    if ba * (ab / s) <= smlnum.max(ULP * (bb * (aa / s))) {
                        break;
                    }
                }
                k -= 1;
            }
            let l = k;
            if l > 1 {
                h!(l, l - 1) = 0.0;
            }
            if l + 1 >= i {
                done = l;
                break;
            }
            kdefl += 1;
            let (i1, i2) = (l, i);
            let (mut h11, mut h21, mut h12, mut h22);
            if kdefl % 20 == 0 {
                let s = h!(i, i - 1).abs() + h!(i - 1, i - 2).abs();
                h11 = DAT1 * s + h!(i, i);
                h12 = DAT2 * s;
                h21 = s;
                h22 = h11;
            } else if kdefl % 10 == 0 {
                let s = h!(l + 1, l).abs() + h!(l + 2, l + 1).abs();
                h11 = DAT1 * s + h!(l, l);
                h12 = DAT2 * s;
                h21 = s;
                h22 = h11;
            } else {
                h11 = h!(i - 1, i - 1);
                h21 = h!(i, i - 1);
                h12 = h!(i - 1, i);
                h22 = h!(i, i);
            }
            let s = h11.abs() + h12.abs() + h21.abs() + h22.abs();
            let (mut rt1r, mut rt1i, mut rt2r, mut rt2i) = (0.0, 0.0, 0.0, 0.0);
            if s != 0.0 {
                h11 /= s;
                h21 /= s;
                h12 /= s;
                h22 /= s;
                let tr = (h11 + h22) / 2.0;
                let det = (h11 - tr) * (h22 - tr) - h12 * h21;
                let rtdisc = det.abs().sqrt();
                if det >= 0.0 {
                    rt1r = tr * s;
                    rt2r = rt1r;
                    rt1i = rtdisc * s;
                    rt2i = -rt1i;
                } else {
                    rt1r = tr + rtdisc;
                    rt2r = tr - rtdisc;
                    let t = if (rt1r - h22).abs() <= (rt2r - h22).abs() { rt1r * s } else { rt2r * s };
                    rt1r = t;
                    rt2r = t;
                }
            }
            let mut v = [0.0f64; 3];
            let mut m = i - 2;
            loop {
                let h21s = h!(m + 1, m);
                let s = (h!(m, m) - rt2r).abs() + rt2i.abs() + h21s.abs();
                let h21s = h21s / s;
                v[0] = h21s * h!(m, m + 1) + (h!(m, m) - rt1r) * ((h!(m, m) - rt2r) / s) - rt1i * (rt2i / s);
                v[1] = h21s * (h!(m, m) + h!(m + 1, m + 1) - rt1r - rt2r);
                v[2] = h21s * h!(m + 2, m + 1);
                let s = v[0].abs() + v[1].abs() + v[2].abs();
                v = [v[0] / s, v[1] / s, v[2] / s];
                if m == l {
                    break;
                }
                let (h00, h10, h11) = (h!(m - 1, m - 1).abs(), h!(m, m - 1).abs(), h!(m, m).abs());
                if h10 * (v[1].abs() + v[2].abs()) <= ULP * v[0].abs() * (h00 + h11 + h!(m + 1, m + 1).abs()) {
                    break;
                }
                m -= 1;
            }
            for k in m..i {
                if k % 32 == 0 {
                    poll(cancel)?;
                }
                let nr = 3.min(i - k + 1);
                if k > m {
                    v = [h!(k, k - 1), h!(k + 1, k - 1), if nr == 3 { h!(k + 2, k - 1) } else { 0.0 }];
                }
                let (beta, v2, v3, t1) = larfg(v[0], [v[1], if nr == 3 { v[2] } else { 0.0 }]);
                if k > m {
                    h!(k, k - 1) = beta;
                    h!(k + 1, k - 1) = 0.0;
                    if k < i - 1 {
                        h!(k + 2, k - 1) = 0.0;
                    }
                } else if m > l {
                    h!(k, k - 1) *= 1.0 - t1;
                }
                let t2 = t1 * v2;
                if nr == 3 {
                    let t3 = t1 * v3;
                    for j in k..=i2 {
                        let s = h!(k, j) + v2 * h!(k + 1, j) + v3 * h!(k + 2, j);
                        h!(k, j) -= s * t1;
                        h!(k + 1, j) -= s * t2;
                        h!(k + 2, j) -= s * t3;
                    }
                    for j in i1..=(k + 3).min(i) {
                        let s = h!(j, k) + v2 * h!(j, k + 1) + v3 * h!(j, k + 2);
                        h!(j, k) -= s * t1;
                        h!(j, k + 1) -= s * t2;
                        h!(j, k + 2) -= s * t3;
                    }
                } else {
                    for j in k..=i2 {
                        let s = h!(k, j) + v2 * h!(k + 1, j);
                        h!(k, j) -= s * t1;
                        h!(k + 1, j) -= s * t2;
                    }
                    for j in i1..=i {
                        let s = h!(j, k) + v2 * h!(j, k + 1);
                        h!(j, k) -= s * t1;
                        h!(j, k + 1) -= s * t2;
                    }
                }
            }
        }
        if done == 0 {
            return Err(Error::NoConvergence);
        }
        if done == i {
            w[i - 1] = C64::new(h!(i, i), 0.0);
        } else {
            let (a, b) = eig2(h!(i - 1, i - 1), h!(i - 1, i), h!(i, i - 1), h!(i, i));
            w[i - 2] = a;
            w[i - 1] = b;
        }
        kdefl = 0;
        i = done - 1;
    }
    Ok(())
}

/// zlahqr with WANTT = WANTZ = false; the subdiagonal is real on entry.
fn hqr_complex(h: &mut [C64], n: usize, w: &mut [C64], cancel: Cancel) -> Result<(), Error> {
    macro_rules! h {
        ($i:expr, $j:expr) => {
            h[($i) - 1 + (($j) - 1) * n]
        };
    }
    if n == 1 {
        w[0] = h[0];
        return Ok(());
    }
    let smlnum = SAFMIN * (n as f64 / ULP);
    let itmax = 30 * n.max(10);
    let mut kdefl = 0usize;
    let mut i = n;
    while i >= 1 {
        let mut done = 0usize;
        for _its in 0..=itmax {
            poll(cancel)?;
            let mut k = i;
            while k > 1 {
                if h!(k, k - 1).abs1() <= smlnum {
                    break;
                }
                let mut tst = h!(k - 1, k - 1).abs1() + h!(k, k).abs1();
                if tst == 0.0 {
                    if k >= 3 {
                        tst += h!(k - 1, k - 2).re.abs();
                    }
                    if k < n {
                        tst += h!(k + 1, k).re.abs();
                    }
                }
                if h!(k, k - 1).re.abs() <= ULP * tst {
                    let (sub, sup) = (h!(k, k - 1).abs1(), h!(k - 1, k).abs1());
                    let (ab, ba) = (sub.max(sup), sub.min(sup));
                    let (hk, df) = (h!(k, k).abs1(), (h!(k - 1, k - 1) - h!(k, k)).abs1());
                    let (aa, bb) = (hk.max(df), hk.min(df));
                    let s = aa + ab;
                    if ba * (ab / s) <= smlnum.max(ULP * (bb * (aa / s))) {
                        break;
                    }
                }
                k -= 1;
            }
            let l = k;
            if l > 1 {
                h!(l, l - 1) = C64::ZERO;
            }
            if l >= i {
                done = l;
                break;
            }
            kdefl += 1;
            let (i1, i2) = (l, i);
            let t;
            if kdefl % 20 == 0 {
                t = h!(i, i) + C64::new(DAT1 * h!(i, i - 1).re.abs(), 0.0);
            } else if kdefl % 10 == 0 {
                t = h!(l, l) + C64::new(DAT1 * h!(l + 1, l).re.abs(), 0.0);
            } else {
                let hii = h!(i, i);
                let u = h!(i - 1, i).sqrt() * h!(i, i - 1).sqrt();
                let mut s = u.abs1();
                if s != 0.0 {
                    let x = (h!(i - 1, i - 1) - hii).scale(0.5);
                    let sx = x.abs1();
                    s = s.max(sx);
                    let (xs, us) = (x.scale(1.0 / s), u.scale(1.0 / s));
                    let mut y = (xs * xs + us * us).sqrt().scale(s);
                    if sx > 0.0 && (x.re / sx) * y.re + (x.im / sx) * y.im < 0.0 {
                        y = -y;
                    }
                    t = hii - u * u.div(x + y);
                } else {
                    t = hii;
                }
            }
            let mut v;
            let mut m = i - 1;
            loop {
                let h11 = h!(m, m);
                let h22 = h!(m + 1, m + 1);
                let h11s = h11 - t;
                let h21 = h!(m + 1, m).re;
                let s = h11s.abs1() + h21.abs();
                let h11s = h11s.scale(1.0 / s);
                let h21 = h21 / s;
                v = [h11s, C64::new(h21, 0.0)];
                if m == l {
                    break;
                }
                let h10 = h!(m, m - 1).re;
                if h10.abs() * h21.abs() <= ULP * (h11s.abs1() * (h11.abs1() + h22.abs1())) {
                    break;
                }
                m -= 1;
            }
            for k in m..i {
                if k % 32 == 0 {
                    poll(cancel)?;
                }
                if k > m {
                    v = [h!(k, k - 1), h!(k + 1, k - 1)];
                }
                let (beta, v2, t1) = zlarfg(v[0], v[1]);
                if k > m {
                    h!(k, k - 1) = C64::new(beta, 0.0);
                    h!(k + 1, k - 1) = C64::ZERO;
                }
                let t2 = (t1 * v2).re;
                for j in k..=i2 {
                    let s = t1.conj() * h!(k, j) + h!(k + 1, j).scale(t2);
                    h!(k, j) = h!(k, j) - s;
                    h!(k + 1, j) = h!(k + 1, j) - s * v2;
                }
                for j in i1..=(k + 2).min(i) {
                    let s = t1 * h!(j, k) + h!(j, k + 1).scale(t2);
                    h!(j, k) = h!(j, k) - s;
                    h!(j, k + 1) = h!(j, k + 1) - s * v2.conj();
                }
                if k == m && m > l {
                    let temp = C64::ONE - t1;
                    let a = temp.abs();
                    let temp = if a > 0.0 { temp.scale(1.0 / a) } else { C64::ONE };
                    h!(m + 1, m) = h!(m + 1, m) * temp.conj();
                    if m + 2 <= i {
                        h!(m + 2, m + 1) = h!(m + 2, m + 1) * temp;
                    }
                    for j in m..=i {
                        if j % 16 == 0 {
                            poll(cancel)?;
                        }
                        if j != m + 1 {
                            for q in j + 1..=i2 {
                                h!(j, q) = h!(j, q) * temp;
                            }
                            for q in i1..j {
                                h!(q, j) = h!(q, j) * temp.conj();
                            }
                        }
                    }
                }
            }
            let temp = h!(i, i - 1);
            if temp.im != 0.0 {
                let r = temp.abs();
                h!(i, i - 1) = C64::new(r, 0.0);
                let temp = temp.scale(1.0 / r);
                for q in i1..i {
                    h!(q, i) = h!(q, i) * temp;
                }
            }
        }
        if done == 0 {
            return Err(Error::NoConvergence);
        }
        w[i - 1] = h!(i, i);
        kdefl = 0;
        i = done - 1;
    }
    Ok(())
}

/// zlarfg for two entries: (beta, v2, tau).
fn zlarfg(alpha: C64, x: C64) -> (f64, C64, C64) {
    if x.is_zero() && alpha.im == 0.0 {
        return (alpha.re, C64::ZERO, C64::ZERO);
    }
    let small = SAFMIN / (ULP / 2.0);
    let (mut al, mut x) = (alpha, x);
    let mut beta = -sign(al.abs().hypot(x.abs()), al.re);
    let mut k = 0;
    while beta.abs() < small && k < 20 {
        x = x.scale(1.0 / small);
        al = al.scale(1.0 / small);
        beta = -sign(al.abs().hypot(x.abs()), al.re);
        k += 1;
    }
    let tau = C64::new((beta - al.re) / beta, -al.im / beta);
    let q = C64::ONE.div(al - C64::new(beta, 0.0));
    for _ in 0..k {
        beta *= small;
    }
    (beta, x * q, tau)
}

/// max |entry| beyond which dgeev scales the matrix first.
const BIG: f64 = 1.488_565_707_357_403e138; // 2^459

/// Eigenvalues of numpy.roots' companion matrix. `high`: highest power first, first and last nonzero, degree >= 1.
/// None: an entry is out of range.
pub(crate) fn companion_eigenvalues(high: &[C64], cancel: Cancel) -> Result<Option<Vec<C64>>, Error> {
    let n = high.len() - 1;
    let lead = high[0];
    let real = high.iter().all(|c| c.im == 0.0);
    let row: Vec<C64> = high[1..]
        .iter()
        .map(|&c| if real { C64::new(-c.re / lead.re, 0.0) } else { -c.div(lead) })
        .collect();
    if row.iter().any(|c| !c.is_finite() || c.abs1() > 1e270) || row[n - 1].abs1() < 1e-270 {
        return Ok(None);
    }
    let big = row.iter().map(|c| c.abs()).fold(1.0, f64::max);
    let (s, t) = if n > 1 && big > BIG { (BIG / big, big / BIG) } else { (1.0, 1.0) };
    let mut w = vec![C64::ZERO; n];
    if real {
        let mut a = Vec::with_capacity(n * n);
        for (j, c) in row.iter().enumerate() {
            if j % 32 == 0 {
                poll(cancel)?;
            }
            a.resize((j + 1) * n, 0.0f64);
            a[j * n] = c.re * s;
            if j + 1 < n {
                a[j + 1 + j * n] = s;
            }
        }
        balance(&mut a, n, cancel)?;
        hqr_real(&mut a, n, &mut w, cancel)?;
    } else {
        let mut a = Vec::with_capacity(n * n);
        for (j, c) in row.iter().enumerate() {
            if j % 32 == 0 {
                poll(cancel)?;
            }
            a.resize((j + 1) * n, C64::ZERO);
            a[j * n] = c.scale(s);
            if j + 1 < n {
                a[j + 1 + j * n] = C64::new(s, 0.0);
            }
        }
        balance(&mut a, n, cancel)?;
        hqr_complex(&mut a, n, &mut w, cancel)?;
    }
    for x in w.iter_mut() {
        *x = x.scale(t);
    }
    Ok(Some(w))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn two_by_two() {
        let (a, b) = eig2(3.0, -2.0, 1.0, 0.0);
        assert_eq!((a, b), (C64::new(2.0, 0.0), C64::new(1.0, 0.0)));
        let (a, b) = eig2(0.0, -1.0, 1.0, 0.0);
        assert_eq!((a, b), (C64::new(0.0, 1.0), C64::new(0.0, -1.0)));
        // off-diagonal entries of different size: trace 4 and determinant 13, 2 +- 3i; trace 5 and determinant 4
        let (a, b) = eig2(1.0, -5.0, 2.0, 3.0);
        assert!((a - C64::new(2.0, 3.0)).abs() < 2e-15 && b == a.conj(), "{a:?}");
        let (a, b) = eig2(2.0, 1.0, 2.0, 3.0);
        assert!((a - C64::new(1.0, 0.0)).abs() < 1e-15 && (b - C64::new(4.0, 0.0)).abs() < 2e-15, "{a:?} {b:?}");
    }
    #[test]
    fn big_constant() {
        assert_eq!(BIG, f64::from_bits((1023 + 459) << 52));
    }
}
