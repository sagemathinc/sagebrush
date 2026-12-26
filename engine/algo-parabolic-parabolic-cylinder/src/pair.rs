//! Steps on pairs of doubles (xh, xl), xh = RN(xh + xl): written line by line from two papers, open while
//! writing.  u = 2^-53, RN: round to nearest.
//! [ORO] T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005).
//! [JMP] M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of
//!       double-word arithmetic, ACM TOMS 44 (2017), hal-01351529v3.
//! The bounds are relative errors without underflow; num.rs adds what underflow can do.

pub type Pair = (f64, f64);

/// [ORO] Algorithm 1.1, FastTwoSum: x + y = a + b exactly if |a| >= |b| or a = 0.
#[inline]
pub fn fast_two_sum(a: f64, b: f64) -> Pair {
    let x = a + b;
    let y = (a - x) + b;
    (x, y)
}

/// [ORO] Algorithm 3.1, TwoSum: x + y = a + b exactly.
#[inline]
pub fn two_sum(a: f64, b: f64) -> Pair {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}

/// [ORO] Algorithm 3.2, Split: a = x + y, at most 26 bits each.
#[inline]
fn split(a: f64) -> Pair {
    const FACTOR: f64 = ((1u64 << 27) + 1) as f64;
    let c = FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// [ORO] Algorithm 3.3, TwoProduct: x + y = a b exactly without underflow, else to 5 x 2^-1074.
/// (Not algorithm 3.5 with fma: that is slow in software where the machine has none.)
#[inline]
pub fn two_product(a: f64, b: f64) -> Pair {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    (x, y)
}

/// [JMP] Algorithm 4, DWPlusFP: 2 u^2 (theorem 2.2).
#[inline]
pub fn dw_plus_fp((xh, xl): Pair, y: f64) -> Pair {
    let (sh, sl) = two_sum(xh, y);
    let v = xl + sl;
    fast_two_sum(sh, v)
}

/// [JMP] Algorithm 6, AccurateDWPlusDW: 3 u^2 + 13 u^3 (theorem 3.1), whatever the signs.
#[inline]
pub fn dw_plus_dw((xh, xl): Pair, (yh, yl): Pair) -> Pair {
    let (sh, sl) = two_sum(xh, yh);
    let (th, tl) = two_sum(xl, yl);
    let c = sl + th;
    let (vh, vl) = fast_two_sum(sh, c);
    let w = tl + vl;
    fast_two_sum(vh, w)
}

/// [JMP] Algorithm 7, DWTimesFP1: 3/2 u^2 + 4 u^3 (theorem 4.1).
#[inline]
pub fn dw_times_fp((xh, xl): Pair, y: f64) -> Pair {
    let (ch, cl1) = two_product(xh, y);
    let cl2 = xl * y;
    let (th, tl1) = fast_two_sum(ch, cl2);
    let tl2 = tl1 + cl1;
    fast_two_sum(th, tl2)
}

/// [JMP] Algorithm 10, DWTimesDW1: 7 u^2 (theorem 5.1).
#[inline]
pub fn dw_times_dw((xh, xl): Pair, (yh, yl): Pair) -> Pair {
    let (ch, cl1) = two_product(xh, yh);
    let tl1 = xh * yl;
    let tl2 = xl * yh;
    let cl2 = tl1 + tl2;
    let cl3 = cl1 + cl2;
    fast_two_sum(ch, cl3)
}

/// [JMP] Algorithm 17, DWDivDW2: 15 u^2 + 56 u^3 (theorem 7.1).
#[inline]
pub fn dw_div_dw((xh, xl): Pair, (yh, yl): Pair) -> Pair {
    let th = xh / yh;
    let (rh, rl) = dw_times_fp((yh, yl), th);
    let ph = xh - rh;
    let dl = xl - rl;
    let d = ph + dl;
    let tl = d / yh;
    fast_two_sum(th, tl)
}
