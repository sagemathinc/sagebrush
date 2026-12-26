//! Orders 0 and 1: the ascending series on (0, 2], piecewise polynomials (tools/gen_tables.py) up to 25 for J and Y and
//! up to 32 for I and K, and the general kernels beyond, and next to the zeros, where a polynomial's absolute error is
//! too large.
use crate::elem::*;
use crate::kernel;
use crate::tables::*;

fn nu(one: bool) -> f64 {
    one as u8 as f64
}
#[inline(always)]
fn poly(c: &[f64], r: f64) -> D {
    let mut t = 0.0;
    for &q in c[6..].iter().rev() {
        t = t * r + q;
    }
    let s = D(c[4], c[5]).addf(t * r);
    let s = D(c[2], c[3]) + s.mulf(r);
    D(c[0], c[1]) + s.mulf(r)
}
/// The polynomial of JY01[f] at 2 <= x < 25
fn jy01(f: usize, x: f64) -> D {
    let j = ((x - 2.0) * 2.0) as usize;
    poly(&JY01[f][j.min(45)], x - (2.25 + 0.5 * j as f64))
}
/// The polynomial of IK01[f] at 2 <= x < 32
fn ik01(f: usize, x: f64) -> D {
    let b = x.to_bits();
    let i = ((b >> 50) as usize).wrapping_sub(1024 << 2).min(15);
    // (the middle of the piece: the two leading bits of the fraction kept, the next one set)
    let c = f64::from_bits(b >> 50 << 50 | 1 << 49);
    poly(&IK01[f][i], x - c)
}
/// sum c_k z^k, |z| <= 1
fn ser(c: &[(f64, f64)], z: D) -> D {
    let mut s = 0.0;
    for &q in c[6..].iter().rev() {
        s = s * z.0 + q.0;
    }
    let mut s = D(s, 0.0);
    for &q in c[..6].iter().rev() {
        s = s * z + d(q);
    }
    s
}
/// +-x^2/4
fn quarter_sq(x: f64, neg: bool) -> D {
    if x < 1e-100 {
        return D::ZERO;
    }
    D::prod(0.5 * x, if neg { -0.5 * x } else { 0.5 * x })
}
/// J (`alt`) or I on (0, 2]; order 1: divided by x/2
fn first(one: bool, x: f64, alt: bool) -> D {
    ser(if one { &SER1 } else { &SER0 }, quarter_sq(x, alt))
}
/// x/2 times v, rounded once also where it is subnormal
fn half(x: f64, v: D) -> f64 {
    if x > 1e-280 { v.mulf(0.5 * x).val() } else { X::of(x, v.scale(0.5)).to_f64() }
}
const CUT: f64 = 0.015625;

pub fn j01(one: bool, x: f64) -> f64 {
    if x < 2.0 {
        let v = first(one, x, true);
        return if one { half(x, v) } else { v.val() };
    }
    if x < 25.0 {
        let v = jy01(one as usize, x).val();
        if v.abs() > CUT {
            return v;
        }
    }
    kernel::jy(nu(one), x, true, false).0.to_f64()
}
/// ln(x/2)
fn lnh(x: f64) -> D {
    let (m, e) = frexp1(x);
    if e.abs() <= 1 { ln(D(0.5 * x, 0.0)) } else { ln(D(m, 0.0)) + d(LN2).mulf((e - 1) as f64) }
}
pub fn y01(one: bool, x: f64) -> f64 {
    if x < 2.0 {
        if one && x < 1e-20 {
            // (-2/(pi x), the next term being below 2^-120 of it)
            return X { m: -d(TWO_PI_INV), e: 0 }.over(x).to_f64();
        }
        let z = quarter_sq(x, true);
        let l = lnh(x);
        let v = if one {
            (l * ser(&SER1, z) - ser(&LOG1, z)).mulf(0.5 * x) - D(x, 0.0).recip()
        } else {
            l * ser(&SER0, z) - ser(&LOG0, z)
        } * d(TWO_PI_INV);
        if v.0.abs() > CUT {
            return v.val();
        }
    } else if x < 25.0 {
        let v = jy01(2 + one as usize, x).val();
        if v.abs() > CUT {
            return v;
        }
    }
    kernel::jy(nu(one), x, false, true).1.to_f64()
}
pub fn i01(one: bool, x: f64, scaled: bool) -> f64 {
    if x < 2.0 {
        let mut v = first(one, x, false);
        if scaled {
            v = v * expd(D(-x, 0.0));
        }
        return if one { half(x, v) } else { v.val() };
    }
    if x < 32.0 {
        let v = ik01(one as usize, x);
        return if scaled { v.val() } else { (v * expd(D(x, 0.0))).val() };
    }
    kernel::i(nu(one), x, scaled).0.to_f64()
}
pub fn k01(one: bool, x: f64, scaled: bool) -> f64 {
    if x < 2.0 {
        if one && x < 1e-20 {
            return X { m: D::ONE, e: 0 }.over(x).to_f64();
        }
        let z = quarter_sq(x, false);
        let l = lnh(x);
        let mut v = if one {
            (l * ser(&SER1, z) - ser(&LOG1, z)).mulf(0.5 * x) + D(x, 0.0).recip()
        } else {
            ser(&LOG0, z) - l * ser(&SER0, z)
        };
        if scaled {
            v = v * expd(D(x, 0.0));
        }
        return v.val();
    }
    if x < 32.0 {
        let v = ik01(2 + one as usize, x);
        return if scaled { v.val() } else { (v * expd(D(-x, 0.0))).val() };
    }
    kernel::k(nu(one), x, if scaled { 1.0 } else { 0.0 }).0.to_f64()
}
