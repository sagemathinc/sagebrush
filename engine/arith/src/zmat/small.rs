//! Small integer matrices. Size tests only choose an algorithm. None
//! means to retry with the general path, including on overflow or when
//! a prime divides the determinant in a single-column solve.
use super::*;

pub(super) const ROWS: usize = 12;

/// Each row of A or a column replacement has norm < sqrt(n) 2^bits.
/// For n <= 12 we can round sqrt(n) up to 4 (1 for a scalar).
/// Each prime exceeds 2^61, so their product exceeds twice the bound
/// for the absolute determinant and every Cramer numerator.
fn prime_count(n: usize, bits: u64) -> usize {
    const { assert!(ROWS <= 16) }
    let bound = n * (bits as usize + if n == 1 { 0 } else { 2 });
    (bound + 1).div_ceil(61)
}

pub(super) fn solve(a: &ZMat, b: &ZMat) -> Option<(ZMat, BigInt)> {
    let n = a.rows;
    let bits = a.max_bits().max(b.max_bits());
    if bits > 62 {
        return None;
    }
    let count = prime_count(n, bits);
    let mut primes = Vec::with_capacity(count);
    let mut res = Vec::with_capacity(count);
    let mut acc = Local::new();
    for p in Primes::new().take(count) {
        if p <= 1 << 61 {
            return None;
        }
        let m = Modulus::new(p);
        let mut aug = a.reduce(&m).augment(&b.reduce(&m));
        let (piv, det) = aug.echelon(true, true);
        // A pivot in the augmented column is not a pivot of A!
        if piv.len() != n || piv[n - 1] != n - 1 {
            return None;
        }
        let mut col = Vec::with_capacity(n + 1);
        col.extend((0..n).map(|i| m.mul(det, aug.get(i, n))));
        col.push(det);
        res.push(col);
        primes.push(p);
        acc.n(Family::ModArith, n as u64);
        acc.flush();
        sagebrush_interrupt::check();
    }
    let mut d = crt_all(&primes, &res);
    let den = d.pop().unwrap();
    Some(lowest_terms(ZMat { rows: n, cols: 1, d }, den))
}

const COLS: usize = 16;

// A speed choice only. Even with 12-bit inputs the intermediate
// products need not fit, so check every step and retry on overflow.
pub(super) fn shape(a: &ZMat) -> bool {
    a.rows <= ROWS && a.cols <= COLS
}

pub(super) fn fits(a: &ZMat) -> bool {
    shape(a) && a.max_bits() <= 12
}

// Scratch on the stack. No extra heap matrices, and at most one short
// row sweep between Stop checks. Count products and divisions by limb.
type Work = [[i128; COLS]; ROWS];

/// Bareiss with row pivoting. The pivot at step k is the leading minor
/// on the k+1 chosen rows and columns (in pivot order). Skipping a zero
/// column just omits it from those minors. Sylvester's determinant
/// identity makes each division by the preceding pivot exact.
fn forward(a: &ZMat, w: &mut Work, piv: &mut [usize; ROWS]) -> Option<(usize, i128)> {
    let mut acc = Local::new();
    for (dst, row) in w.iter_mut().zip(a.d.chunks_exact(a.cols)) {
        for (x, y) in dst.iter_mut().zip(row) {
            *x = y.to_i128()?;
        }
    }
    acc.n(Family::Move, a.d.len() as u64);
    let mut odd = false;
    let mut prev = 1i128;
    let mut k = 0;
    for j in 0..a.cols {
        let Some(i) = (k..a.rows).find(|&i| w[i][j] != 0) else { continue };
        if i != k {
            w.swap(i, k);
            acc.n(Family::Move, (4 * COLS) as u64);
            odd = !odd;
        }
        piv[k] = j;
        let (top, bottom) = w[..a.rows].split_at_mut(k + 1);
        let pivot = &top[k];
        // Keep the final minor wide (often > 64 bits), but only
        // multiply signed words. Each product is in [-2^126+2^63,
        // 2^126], so their difference fits a signed double word.
        for row in bottom {
            let f = i64::try_from(row[j]).ok()?;
            let p = i64::try_from(pivot[j]).ok()?;
            let d = i64::try_from(prev).ok()?;
            for t in j + 1..a.cols {
                let x = i64::try_from(row[t]).ok()?;
                let y = i64::try_from(pivot[t]).ok()?;
                acc.n(Family::MulSchool, 2);
                let z = x as i128 * p as i128 - f as i128 * y as i128;
                row[t] = if let Ok(z) = i64::try_from(z) {
                    acc.n(Family::Div, 1);
                    z.checked_div(d)? as i128
                } else {
                    acc.n(Family::Div, 2);
                    z.checked_div(prev)?
                };
            }
            row[j] = 0;
        }
        prev = pivot[j];
        k += 1;
        acc.flush();
        sagebrush_interrupt::check();
        if k == a.rows {
            break;
        }
    }
    Some((k, if odd { prev.checked_neg()? } else { prev }))
}

pub(super) fn det(a: &ZMat) -> Option<BigInt> {
    let (k, det) = forward(a, &mut [[0; COLS]; ROWS], &mut [0; ROWS])?;
    Some(BigInt::from(if k == a.rows { det } else { 0 }))
}

pub(super) fn rref(a: &ZMat) -> Option<(ZMat, BigInt, Vec<usize>)> {
    let mut w = [[0; COLS]; ROWS];
    let mut piv = [0; ROWS];
    let (k, den) = forward(a, &mut w, &mut piv)?;
    // Solve U[:, P] N = den U in the free columns, bottom up. The
    // denominator is the signed pivot minor, so Cramer's rule proves
    // each quotient integral. Replace the pivot columns by den I.
    let mut acc = Local::new();
    for i in (0..k).rev() {
        let c = piv[i];
        let (top, bottom) = w[..k].split_at_mut(i + 1);
        let row = &mut top[i];
        for j in c + 1..a.cols {
            if piv[i + 1..k].contains(&j) {
                continue;
            }
            acc.n(Family::MulSchool, 4);
            let mut x = den.checked_mul(row[j])?;
            for (&p, r) in piv[i + 1..k].iter().zip(bottom.iter()) {
                acc.n(Family::MulSchool, 4);
                x = x.checked_sub(row[p].checked_mul(r[j])?)?;
            }
            acc.n(Family::Div, 2);
            row[j] = x.checked_div(row[c])?;
        }
        for &p in &piv[i + 1..k] {
            row[p] = 0;
        }
        row[c] = den;
        acc.flush();
        sagebrush_interrupt::check();
    }
    // Cancel the content before converting the entries to big integers.
    // Unsigned magnitudes also handle i128::MIN. The signed divisor
    // carries the sign of the denominator.
    let mut g = den.unsigned_abs();
    for &x in w[..k].iter().flat_map(|row| &row[..a.cols]) {
        if g == 1 {
            break;
        }
        if x != 0 {
            acc.add(biggcd_units(2, 2));
            // Most remaining entries are multiples once g settles.
            g = g.gcd(&(x.unsigned_abs() % g));
        }
    }
    // g fits a positive i128 after the conversion, so either sign fits.
    let divisor = den.signum() * i128::try_from(g).ok()?;
    let mut d = Vec::with_capacity(k * a.cols);
    for row in &w[..k] {
        for &x in &row[..a.cols] {
            acc.n(Family::Div, 2);
            d.push(BigInt::from(x.checked_div(divisor)?));
        }
    }
    acc.n(Family::Div, 2);
    acc.n(Family::Move, (2 * d.len() + k) as u64);
    let den = BigInt::from(den.checked_div(divisor)?);
    Some((ZMat { rows: k, cols: a.cols, d }, den, piv[..k].to_vec()))
}
