//! Dense kernel: C -= L_rows D L_cols' on column-major blocks.

use crate::poll::Poll;

const R: usize = 4;
/// Rows packed at a time, so that the packed block stays in the second-level cache.
const BLOCK: usize = 256;

#[derive(Default)]
pub struct Pack {
    a: Vec<f64>,
    b: Vec<f64>,
}

#[inline(always)]
fn micro(a: &[f64], b: &[f64]) -> [[f64; R]; R] {
    let mut acc = [[0.0f64; R]; R];
    for (x, y) in a.chunks_exact(R).zip(b.chunks_exact(R)) {
        for (col, &w) in acc.iter_mut().zip(y) {
            for (c, &v) in col.iter_mut().zip(x) {
                *c += v * w;
            }
        }
    }
    acc
}

/// For i >= j, j < nc, i < nr: C[i,j] -= sum_k L[off+i, k] d[k] L[off+j, k].
/// `c` has leading dimension `ldc`, `l` has leading dimension `ldl` and d.len() columns.
/// Entries of C strictly above the diagonal can be overwritten with junk; nobody reads them. `true`: cancelled.
#[allow(clippy::too_many_arguments)]
pub fn update(c: &mut [f64], ldc: usize, nr: usize, nc: usize, l: &[f64], ldl: usize, off: usize, d: &[f64], pack: &mut Pack, stop: &Poll) -> bool {
    let k = d.len();
    if k == 0 || nc == 0 || nr == 0 {
        return false;
    }
    if k < 4 || nr < 8 {
        for j in 0..nc.min(nr) {
            if stop.tick(k * (nr - j)) {
                return true;
            }
            let col = &mut c[j * ldc + j..j * ldc + nr];
            for (p, &dp) in d.iter().enumerate() {
                let lp = &l[p * ldl + off..p * ldl + off + nr];
                let w = lp[j] * dp;
                if w != 0.0 {
                    for (x, &v) in col.iter_mut().zip(&lp[j..]) {
                        *x -= v * w;
                    }
                }
            }
        }
        return false;
    }
    let strips = nc.div_ceil(R);
    pack.b.clear();
    pack.b.resize(strips * R * k, 0.0);
    for (p, &dp) in d.iter().enumerate() {
        let lp = &l[p * ldl + off..p * ldl + off + nc];
        for (s, ch) in lp.chunks(R).enumerate() {
            let at = (s * k + p) * R;
            for (x, &v) in pack.b[at..at + ch.len()].iter_mut().zip(ch) {
                *x = v * dp;
            }
        }
    }
    let mut r0 = 0;
    while r0 < nr {
        let rows = BLOCK.min(nr - r0);
        let rs = rows.div_ceil(R);
        pack.a.clear();
        pack.a.resize(rs * R * k, 0.0);
        for p in 0..k {
            let lp = &l[p * ldl + off + r0..p * ldl + off + r0 + rows];
            for (s, ch) in lp.chunks(R).enumerate() {
                let at = (s * k + p) * R;
                pack.a[at..at + ch.len()].copy_from_slice(ch);
            }
        }
        for js in 0..strips {
            let j0 = js * R;
            if j0 >= r0 + rows {
                break;
            }
            if stop.tick(rows * k) {
                return true;
            }
            let jw = R.min(nc - j0);
            let b = &pack.b[js * R * k..(js + 1) * R * k];
            // r0 is a multiple of R, so the first strip that meets the lower triangle is this one
            let first = if j0 > r0 { (j0 - r0) / R } else { 0 };
            for is in first..rs {
                let i0 = r0 + is * R;
                let iw = R.min(nr - i0);
                let acc = micro(&pack.a[is * R * k..(is + 1) * R * k], b);
                for (jj, col) in acc.iter().enumerate().take(jw) {
                    let at = (j0 + jj) * ldc + i0;
                    for (x, &v) in c[at..at + iw].iter_mut().zip(col) {
                        *x -= v;
                    }
                }
            }
        }
        r0 += rows;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_the_definition() {
        let mut s = 1u64;
        let mut r = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 40) as f64 / 1e7 - 0.8
        };
        for &(nr, nc, k, off) in &[(1, 1, 1, 0), (9, 5, 7, 2), (8, 8, 4, 0), (300, 290, 33, 3), (517, 6, 48, 1), (13, 13, 2, 0), (260, 257, 5, 0)] {
            let ldl = off + nr + 1;
            let l: Vec<f64> = (0..ldl * k).map(|_| r()).collect();
            let d: Vec<f64> = (0..k).map(|_| r()).collect();
            let ldc = nr + 2;
            let c0: Vec<f64> = (0..ldc * nc).map(|_| r()).collect();
            let mut c = c0.clone();
            update(&mut c, ldc, nr, nc, &l, ldl, off, &d, &mut Pack::default(), &Poll::new(&|| false));
            for j in 0..nc {
                for i in j..nr {
                    let e: f64 = c0[j * ldc + i] - (0..k).map(|p| l[p * ldl + off + i] * d[p] * l[p * ldl + off + j]).sum::<f64>();
                    assert!((c[j * ldc + i] - e).abs() < 1e-11);
                }
                assert_eq!(c[j * ldc + nr..(j + 1) * ldc], c0[j * ldc + nr..(j + 1) * ldc]);
            }
        }
    }
}
