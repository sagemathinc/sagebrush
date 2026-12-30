//! Stage A: the determinant in `f64` with a semi-static forward error bound that also covers underflow and
//! overflow (SPEC.md section 4).  `Some(sign)` is proved correct for every bit pattern of the input, NaN and
//! infinities included (for those the answer is always `None`).

use crate::kernel::{pow2, sign};

const EPS: f64 = pow2(-53);
/// Added to every sum of products of magnitudes: outweighs all underflow errors.
const G: f64 = pow2(-900);
// The factors are checked in exact rational arithmetic by check/constants.py.
const K_ORIENT2D: f64 = (3.0 + 16.0 * EPS) * EPS;
const K_ORIENT3D: f64 = (7.0 + 64.0 * EPS) * EPS;
const K_INCIRCLE: f64 = (10.0 + 128.0 * EPS) * EPS;
const K_INSPHERE: f64 = (15.0 + 256.0 * EPS) * EPS;

#[inline(always)]
fn decide(det: f64, bound: f64) -> Option<i8> {
    // false when the bound is NaN or infinite
    if det.abs() > bound {
        Some(sign(det))
    } else {
        None
    }
}

/// `x1*y2 - x2*y1` and its magnitude
#[inline(always)]
fn minor(x1: f64, y1: f64, x2: f64, y2: f64) -> (f64, f64) {
    let p = x1 * y2;
    let q = x2 * y1;
    (p - q, p.abs() + q.abs() + G)
}

#[inline(always)]
pub(crate) fn orient2d(a: &[f64; 2], b: &[f64; 2], c: &[f64; 2]) -> Option<i8> {
    let (det, m) = minor(a[0] - c[0], a[1] - c[1], b[0] - c[0], b[1] - c[1]);
    decide(det, K_ORIENT2D * m)
}

#[inline(always)]
pub(crate) fn orient3d(a: &[f64; 3], b: &[f64; 3], c: &[f64; 3], d: &[f64; 3]) -> Option<i8> {
    let (ax, ay, az) = (a[0] - d[0], a[1] - d[1], a[2] - d[2]);
    let (bx, by, bz) = (b[0] - d[0], b[1] - d[1], b[2] - d[2]);
    let (cx, cy, cz) = (c[0] - d[0], c[1] - d[1], c[2] - d[2]);
    let (bc, mbc) = minor(bx, by, cx, cy);
    let (ca, mca) = minor(cx, cy, ax, ay);
    let (ab, mab) = minor(ax, ay, bx, by);
    let det = (az * bc + bz * ca) + cz * ab;
    let m = (az.abs() * mbc + bz.abs() * mca) + cz.abs() * mab + G;
    decide(det, K_ORIENT3D * m)
}

#[inline(always)]
pub(crate) fn incircle(a: &[f64; 2], b: &[f64; 2], c: &[f64; 2], d: &[f64; 2]) -> Option<i8> {
    let (ax, ay) = (a[0] - d[0], a[1] - d[1]);
    let (bx, by) = (b[0] - d[0], b[1] - d[1]);
    let (cx, cy) = (c[0] - d[0], c[1] - d[1]);
    let (bc, mbc) = minor(bx, by, cx, cy);
    let (ca, mca) = minor(cx, cy, ax, ay);
    let (ab, mab) = minor(ax, ay, bx, by);
    let la = ax * ax + ay * ay;
    let lb = bx * bx + by * by;
    let lc = cx * cx + cy * cy;
    let det = (la * bc + lb * ca) + lc * ab;
    let m = ((la + G) * mbc + (lb + G) * mca) + (lc + G) * mab + G;
    decide(det, K_INCIRCLE * m)
}

#[inline(always)]
pub(crate) fn insphere(a: &[f64; 3], b: &[f64; 3], c: &[f64; 3], d: &[f64; 3], e: &[f64; 3]) -> Option<i8> {
    let (ax, ay, az) = (a[0] - e[0], a[1] - e[1], a[2] - e[2]);
    let (bx, by, bz) = (b[0] - e[0], b[1] - e[1], b[2] - e[2]);
    let (cx, cy, cz) = (c[0] - e[0], c[1] - e[1], c[2] - e[2]);
    let (dx, dy, dz) = (d[0] - e[0], d[1] - e[1], d[2] - e[2]);
    let (ab, mab) = minor(ax, ay, bx, by);
    let (ac, mac) = minor(ax, ay, cx, cy);
    let (ad, mad) = minor(ax, ay, dx, dy);
    let (bc, mbc) = minor(bx, by, cx, cy);
    let (bd, mbd) = minor(bx, by, dx, dy);
    let (cd, mcd) = minor(cx, cy, dx, dy);
    let (wa, wb, wc, wd) = (az.abs(), bz.abs(), cz.abs(), dz.abs());
    let abc = (az * bc - bz * ac) + cz * ab;
    let mabc = (wa * mbc + wb * mac) + wc * mab + G;
    let abd = (az * bd - bz * ad) + dz * ab;
    let mabd = (wa * mbd + wb * mad) + wd * mab + G;
    let acd = (az * cd - cz * ad) + dz * ac;
    let macd = (wa * mcd + wc * mad) + wd * mac + G;
    let bcd = (bz * cd - cz * bd) + dz * bc;
    let mbcd = (wb * mcd + wc * mbd) + wd * mbc + G;
    let la = (ax * ax + ay * ay) + az * az;
    let lb = (bx * bx + by * by) + bz * bz;
    let lc = (cx * cx + cy * cy) + cz * cz;
    let ld = (dx * dx + dy * dy) + dz * dz;
    let det = (lb * acd - la * bcd) + (ld * abc - lc * abd);
    let m = (((lb + G) * macd + (la + G) * mbcd) + ((ld + G) * mabc + (lc + G) * mabd)) + G;
    decide(det, K_INSPHERE * m)
}
