//! ln, exp, ln Gamma, sine and cosine in double-double arithmetic: only + - * / of binary64, so the bits are the same on every machine.
//! The constants are printed by tools/constants.py.

use crate::dd::Dw;

pub(crate) const LN2: Dw = Dw::new(0.6931471805599453, 2.3190468138462996e-17);
const PI: [f64; 3] = [3.141592653589793, 1.2246467991473532e-16, -2.9947698097183397e-33];
const HALF_LN_2PI: Dw = Dw::new(0.9189385332046728, -3.8782941580672414e-17);
/// B_2k / (2k (2k-1)), k = 1..13
const STIRLING: [(f64, f64); 13] = [
    (1.0, 12.0),
    (-1.0, 360.0),
    (1.0, 1260.0),
    (-1.0, 1680.0),
    (1.0, 1188.0),
    (-691.0, 360360.0),
    (1.0, 156.0),
    (-3617.0, 122400.0),
    (43867.0, 244188.0),
    (-174611.0, 125400.0),
    (77683.0, 5796.0),
    (-236364091.0, 1506960.0),
    (657931.0, 300.0),
];

pub(crate) fn dw(x: f64) -> Dw {
    Dw::from_f64(x)
}

/// 2^k for -1022 <= k <= 1023; 0 below, the largest power of two above.
pub(crate) fn pow2(k: i64) -> f64 {
    if k < -1022 {
        0.0
    } else {
        f64::from_bits(((k.min(1023) + 1023) as u64) << 52)
    }
}

/// floor(log2 |x|) of a normal x (subnormal and zero: -1023).
pub(crate) fn exponent(x: f64) -> i64 {
    ((x.to_bits() >> 52) & 0x7ff) as i64 - 1023
}

/// (m, e) with x = m 2^e, 1 <= |m| < 2, for finite x != 0 (subnormal, too).
pub(crate) fn frexp(x: f64) -> (f64, i64) {
    let (m, e) = if exponent(x) < -1022 { (x * pow2(100), -100) } else { (x, 0) };
    (f64::from_bits((m.to_bits() & !(0x7ff << 52)) | (1023 << 52)), e + exponent(m))
}

/// x 2^k with one rounding for every k (0 or infinity past the ends).
pub(crate) fn ldexp(x: f64, k: i64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    // at most one inexact step
    let (m, e) = frexp(x);
    let e = e.saturating_add(k);
    if e > 1023 {
        m * f64::INFINITY
    } else if e >= -1022 {
        m * pow2(e)
    } else if e >= -1076 {
        m * pow2(e + 200) * pow2(-200)
    } else {
        m * 0.0
    }
}

/// ln x of a double-double x > 0 with a normal high part: atanh series on [sqrt(1/2), sqrt 2].
pub(crate) fn ln(x: Dw) -> Dw {
    let mut e = exponent(x.hi);
    let mut m = Dw::new(x.hi * pow2(-e), x.lo * pow2(-e));
    if m.hi > 1.4142135623730951 {
        m = m.mul_pow2(-1);
        e += 1;
    }
    let z = (m - 1.0) / (m + 1.0);
    let q = z.sqr();
    // |z| < 0.1716: the first term left out is below 0.1716^45 / 45 < 1e-35
    let mut s = Dw::ZERO;
    for k in (0..22).rev() {
        s = s * q + dw(1.0) / f64::from(2 * k + 1);
    }
    LN2 * (e as f64) + (s * z).mul_pow2(1)
}

/// (m, k) with exp x = m 2^k, m in [0.7, 1.42]. For |x| up to 2^52.
pub(crate) fn exp(x: Dw) -> (Dw, i64) {
    let k = (x.hi * 1.4426950408889634).round_ties_even();
    let r = (x - LN2 * k).mul_pow2(-8);
    // |r| < 0.00136: r^12 / 12! < 1e-43
    let mut s = dw(1.0);
    for n in (1..12).rev() {
        s = s * r / f64::from(n) + 1.0;
    }
    for _ in 0..8 {
        s = s.sqr();
    }
    (s, k as i64)
}

/// ln Gamma(x), x > 0: recurrence up to 32, then Stirling's series (DLMF 5.11.1), whose remainder is below the first term
/// left out (DLMF 5.11(ii)): B_28 / (28 27 32^27) < 1e-36.
pub(crate) fn ln_gamma(x: Dw) -> Dw {
    let mut z = x;
    let mut down = Dw::ZERO;
    if x.hi < 32.0 {
        let mut p = dw(1.0);
        while z.hi < 32.0 {
            p = p * z;
            z = z + 1.0;
        }
        down = ln(p);
    }
    let i = dw(1.0) / z;
    let q = i.sqr();
    let mut s = Dw::ZERO;
    for &(n, d) in STIRLING.iter().rev() {
        s = s * q + dw(n) / d;
    }
    (z - 0.5) * ln(z) - z + HALF_LN_2PI + s * i - down
}

/// (sin phi, cos phi) for 0 < phi < pi; the double nearest to pi/2 stands for pi/2 itself.
pub(crate) fn sin_cos(phi: f64) -> (Dw, Dw) {
    if phi == PI[0] * 0.5 {
        return (dw(1.0), Dw::ZERO);
    }
    let d = phi - PI[0] * 0.5;
    if d.abs() < 0.75 {
        // from the distance to pi/2 (d is exact), so that a small cosine is right, too
        let (s, c) = small(Dw::from_sum(d, -0.5 * PI[1]) - 0.5 * PI[2]);
        return (c, -s);
    }
    let right = d > 0.0;
    let t = if right { Dw::from_sum(PI[0] - phi, PI[1]) + PI[2] } else { dw(phi) };
    let (s, c) = small(t);
    (s, if right { -c } else { c })
}

/// (sin t, cos t) for |t| < pi/2
fn small(t: Dw) -> (Dw, Dw) {
    let t = t.mul_pow2(-4); // below 0.0982
    let q = t.sqr();
    let (mut s, mut c) = (dw(1.0), dw(1.0));
    for k in (1..11).rev() {
        s = dw(1.0) - s * q / f64::from(2 * k * (2 * k + 1));
        c = dw(1.0) - c * q / f64::from(2 * k * (2 * k - 1));
    }
    s = s * t;
    for _ in 0..4 {
        let n = (s * c).mul_pow2(1);
        c = dw(1.0) - s.sqr().mul_pow2(1);
        s = n;
    }
    (s, c)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(x: Dw, hi: f64, lo: f64, tol: f64) {
        let d = (x - Dw::new(hi, lo)).hi.abs();
        assert!(d <= tol * hi.abs().max(1e-300), "{:?} {:?}: {d:e}", x.hi, x.lo);
    }

    #[test]
    fn powers_of_two() {
        for x in [1.0, -1.5, 1.7976931348623157e308, 2.2250738585072014e-308, 5e-324, 3e-310, 0.1] {
            let (m, e) = frexp(x);
            assert!((1.0..2.0).contains(&m.abs()) && ldexp(m, e) == x);
            assert_eq!(ldexp(ldexp(x, 3), -3), if x > 1e308 { f64::INFINITY } else { x });
        }
        assert_eq!((ldexp(1.0, 1023), ldexp(1.0, 1024), ldexp(-1.0, i64::MAX)), (8.98846567431158e307, f64::INFINITY, f64::NEG_INFINITY));
        assert_eq!((ldexp(1.0, -1074), ldexp(1.0, -1075), ldexp(1.5, -1075), ldexp(1.0, i64::MIN), ldexp(0.0, 5)), (5e-324, 0.0, 5e-324, 0.0, 0.0));
        // one rounding: 1 + 2^-52 + ... to a subnormal with 3 bits: 1.0101 -> ties and stickiness
        assert_eq!(ldexp(1.25 + 2f64.powi(-52), -1073), 1.5 * 2f64.powi(-1000) * 2f64.powi(-73));
        assert_eq!(ldexp(1.25, -1073), 2f64.powi(-1000) * 2f64.powi(-73));
        assert_eq!((pow2(-1022), pow2(-1023), pow2(1023)), (f64::MIN_POSITIVE, 0.0, 8.98846567431158e307));
    }

    #[test]
    fn functions() {
        // tools/data.py (mpmath): high and low parts
        close(ln(dw(1.0000001)), 9.999999505838704e-08, 1.5249709528441489e-24, 2e-31);
        close(ln(dw(0.7)), -0.35667494393873245, 4.82556379937662e-18, 2e-31);
        close(ln(dw(1.5)), 0.4054651081081644, -2.8811380259626426e-18, 2e-31);
        close(ln(dw(3.0)), 1.0986122886681098, -9.07129723500153e-17, 2e-31);
        close(ln(dw(1e+300)), 690.7755278982137, 2.3747660028800243e-14, 2e-31);
        close(ln(dw(1e-300)), -690.7755278982137, -2.3670096176709832e-14, 2e-31);
        close(ln_gamma(dw(1e-17)), 39.14394658089878, -1.1030649013530857e-15, 1e-29);
        close(ln_gamma(dw(0.5)), 0.5723649429247001, 5.132975581353913e-18, 1e-29);
        close(ln_gamma(dw(5.0)), 3.1780538303479458, -1.3216387039714197e-16, 1e-29);
        close(ln_gamma(dw(31.9)), 77.74737948528752, 1.620995135976557e-15, 1e-29);
        close(ln_gamma(dw(32.0)), 78.0922235533153, 3.559518675496083e-15, 1e-29);
        close(ln_gamma(dw(1234.5)), 7550.550901077895, -2.093880963942756e-13, 1e-29);
        close(ln_gamma(dw(10000000000.0)), 220258509288.81058, 4.07746379812346e-06, 1e-29);
        close(sin_cos(1e-10).0, 1e-10, -1.6666666666666669e-31, 3e-30);
        close(sin_cos(1e-10).1, 1.0, -5.0000000000000005e-21, 1e-28);
        close(sin_cos(0.3).0, 0.29552020666133955, 1.8315357276792536e-17, 3e-30);
        close(sin_cos(0.3).1, 0.955336489125606, 4.1935600297907467e-17, 1e-28);
        close(sin_cos(1.5).0, 0.9974949866040544, -1.4558643538840918e-17, 3e-30);
        close(sin_cos(1.5).1, 0.0707372016677029, 3.683512075225569e-18, 1e-28);
        close(sin_cos(1.6).0, 0.9995736030415051, 5.1870146867022216e-17, 3e-30);
        close(sin_cos(1.6).1, -0.029199522301288815, 4.155359463897964e-19, 1e-28);
        close(sin_cos(3.1415926534).0, 1.8979319261356027e-10, 7.04198029251145e-27, 3e-30);
        close(sin_cos(3.1415926534).1, -1.0, 1.8010727981223996e-20, 1e-28);
        close(exp(dw(0.1)).0.mul_pow2(exp(dw(0.1)).1 as i32), 1.1051709180756477, -8.149523913327619e-17, 1e-29);
        close(exp(dw(-0.3)).0.mul_pow2(exp(dw(-0.3)).1 as i32), 0.7408182206817179, -1.805530505953e-18, 1e-29);
        close(exp(dw(0.6931)).0.mul_pow2(exp(dw(0.6931)).1 as i32), 1.9999056411060796, 1.0779078535566764e-16, 1e-29);
        // exp and ln undo each other
        for x in [1e-9, -0.4, 3.0, -745.0, 1e6, -2.5e11] {
            let (m, k) = exp(dw(x));
            assert!((0.7..1.42).contains(&m.hi));
            let e = (ln(m) + LN2 * k as f64 - x).hi.abs();
            assert!(e <= 1e-29 * f64::max(1.0, x.abs() * 1e-2), "{x}: {e:e}");
        }
        // Gamma(x+1) = x Gamma(x), on both sides of the border 32
        for x in [1e-17, 0.25, 7.5, 31.25, 31.99, 40.0, 1e10] {
            let e = (ln_gamma(dw(x) + 1.0) - ln_gamma(dw(x)) - ln(dw(x))).hi.abs();
            assert!(e <= 4e-30 * ln_gamma(dw(x)).hi.abs().max(1.0), "{x}: {e:e}");
        }
    }
}
