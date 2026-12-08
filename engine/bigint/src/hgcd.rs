//! Subquadratic gcd: the half-gcd ("HGCD", Schonhage; Thull-Yap; Moller),
//! on dashu's integers, O(M(n) log n) instead of dashu's quadratic Lehmer
//! gcd for large inputs.
//!
//! `half(a, b)` returns a 2 x 2 integer matrix M of determinant +-1 with
//! (a, b) = M (a', b'), where a' >= b' >= 0 have about half the bits of a.
//! It works on the top bits: the matrix that halves the top half of (a, b)
//! takes (a, b) a quarter of the way, and a second recursion on the top
//! bits of the result takes it to half.
//!
//! Correctness does not depend on how good the matrices are: any integer
//! matrix of determinant +-1 preserves the gcd, and the reduced pair is
//! computed exactly from it.  A matrix found from truncated numbers can
//! only reduce less well (its results' signs and order are fixed by
//! negating or swapping columns), and the outer loop then takes a plain
//! division step, so the result is always right and progress is assured.

use dashu_base::{BitTest, DivRem, Gcd, UnsignedAbs};
use dashu_int::{IBig, UBig};

/// Below this many bits, `half` takes Euclidean steps in u128 arithmetic.
const BASE_BITS: usize = 126;
/// From this many bits on (the smaller operand), `gcd` uses the half-gcd;
/// below, dashu's Lehmer gcd is faster (crossover measured with bench/bigint:
/// about 800K bits).
pub const GCD_THRESHOLD_BITS: usize = 1 << 20;

/// (a; b) = M (a'; b'), M = [[m11, m12], [m21, m22]], det M = +-1: -1
/// when `neg`, kept as the matrices are formed (a quotient step's is -1, a
/// column negated or the columns swapped flip it), never recomputed.
struct Mat {
    m: [IBig; 4],
    neg: bool,
}

impl Mat {
    fn identity() -> Mat {
        Mat { m: [IBig::ONE, IBig::ZERO, IBig::ZERO, IBig::ONE], neg: false }
    }

    fn mul(&self, o: &Mat) -> Mat {
        let [a, b, c, d] = &self.m;
        let [e, f, g, h] = &o.m;
        let mm = crate::dashu_impl::mul_ibig;
        Mat { m: [mm(a, e) + mm(b, g), mm(a, f) + mm(b, h), mm(c, e) + mm(d, g), mm(c, f) + mm(d, h)], neg: self.neg ^ o.neg }
    }

    /// self [[q, 1], [1, 0]]: two products, not the general product's eight.
    fn mul_step(&self, q: &IBig) -> Mat {
        let [m11, m12, m21, m22] = &self.m;
        let mm = crate::dashu_impl::mul_ibig;
        Mat { m: [mm(m11, q) + m12, m11.clone(), mm(m21, q) + m22, m21.clone()], neg: !self.neg }
    }

    fn det_is_one(&self) -> bool {
        !self.neg
    }

    /// (a', b') = M^-1 (a, b) = det [[m22, -m12], [-m21, m11]] (a, b).
    fn apply_inv(&self, a: &UBig, b: &UBig) -> (IBig, IBig) {
        let (a, b) = (IBig::from(a.clone()), IBig::from(b.clone()));
        let [m11, m12, m21, m22] = &self.m;
        let mm = crate::dashu_impl::mul_ibig;
        let x = mm(m22, &a) - mm(m12, &b);
        let y = mm(m11, &b) - mm(m21, &a);
        if self.det_is_one() {
            (x, y)
        } else {
            (-x, -y)
        }
    }

    /// Make (x, y) = M^-1 (a, b) satisfy x >= y >= 0, adjusting M's columns
    /// (negating a column negates that coordinate; swapping swaps them).
    fn normalize(&mut self, x: IBig, y: IBig) -> (UBig, UBig) {
        let (mut x, mut y) = (x, y);
        if x < IBig::ZERO {
            x = -x;
            self.m[0] = -std::mem::take(&mut self.m[0]);
            self.m[2] = -std::mem::take(&mut self.m[2]);
            self.neg = !self.neg;
        }
        if y < IBig::ZERO {
            y = -y;
            self.m[1] = -std::mem::take(&mut self.m[1]);
            self.m[3] = -std::mem::take(&mut self.m[3]);
            self.neg = !self.neg;
        }
        if x < y {
            std::mem::swap(&mut x, &mut y);
            self.m.swap(0, 1);
            self.m.swap(2, 3);
            self.neg = !self.neg;
        }
        (x.unsigned_abs(), y.unsigned_abs())
    }
}

fn bits(x: &UBig) -> usize {
    x.bit_len()
}

/// Euclidean steps on a >= b (both below 2^127) until b < 2^s, in machine
/// arithmetic: the matrix of the quotients.
fn euclid_small(a: &UBig, b: &UBig, s: usize) -> Mat {
    let (mut a, mut b) = (u128::try_from(a).unwrap(), u128::try_from(b).unwrap());
    // the entries stay below a's size, so they fit in i128
    let (mut m11, mut m12, mut m21, mut m22) = (1i128, 0i128, 0i128, 1i128);
    let mut neg = false;
    while 128 - b.leading_zeros() as usize > s {
        neg = !neg;
        let q = a / b;
        let r = a - q * b;
        let qi = q as i128;
        (m11, m12) = (qi * m11 + m12, m11);
        (m21, m22) = (qi * m21 + m22, m21);
        a = b;
        b = r;
    }
    Mat { m: [IBig::from(m11), IBig::from(m12), IBig::from(m21), IBig::from(m22)], neg }
}

/// M with (a, b) = M (a', b'), a' >= b' >= 0 of about half the bits of a
/// (a >= b).
fn half(a: &UBig, b: &UBig) -> Mat {
    let n = bits(a);
    let s = n / 2 + 1;
    if bits(b) <= s {
        return Mat::identity();
    }
    if n <= BASE_BITS {
        return euclid_small(a, b, s);
    }
    // the top half, halved, takes (a, b) to about 3n/4 bits
    let k1 = n / 2;
    let mut m1 = half(&(a >> k1), &(b >> k1));
    let (x, y) = m1.apply_inv(a, b);
    let (a1, b1) = m1.normalize(x, y);
    if bits(&b1) <= s {
        return m1;
    }
    // one division step, then the top of (b1, r), halved, takes it to n/2
    let (q, r) = (&a1).div_rem(&b1);
    let q = IBig::from(q);
    let mut m = m1.mul_step(&q);
    let (a2, b2) = (b1, r);
    if bits(&b2) <= s {
        return m;
    }
    let n2 = bits(&a2);
    let k2 = (2 * s).saturating_sub(n2).min(n2.saturating_sub(1));
    let m2 = half(&(&a2 >> k2), &(&b2 >> k2));
    m = m.mul(&m2);
    m
}

/// gcd(a, b) by half-gcd reductions down to GCD_THRESHOLD_BITS, then dashu's.
pub fn gcd(a: &UBig, b: &UBig) -> UBig {
    gcd_from(a, b, GCD_THRESHOLD_BITS)
}

/// gcd with half-gcd reductions while the smaller operand has `threshold`
/// bits or more (tests use small thresholds to exercise the reductions).
fn gcd_from(a: &UBig, b: &UBig, threshold: usize) -> UBig {
    let (mut a, mut b) = if a >= b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) };
    loop {
        if b.is_zero() {
            return a;
        }
        if bits(&b) < threshold {
            return (&a).gcd(&b);
        }
        let n = bits(&a);
        if n - bits(&b) > 64 {
            // a large quotient: one division
            let r = &a % &b;
            (a, b) = (b, r);
            continue;
        }
        let mut m = half(&a, &b);
        let (x, y) = m.apply_inv(&a, &b);
        let (x, y) = m.normalize(x, y);
        if bits(&y) > n - n / 8 {
            // too little progress (cannot happen for exact matrices; a
            // safeguard): one division.  Progress is the smaller number's:
            // a pair that reaches (g, 0) in a few steps, a large common
            // factor g, keeps a's size and is done
            let r = &a % &b;
            (a, b) = (b, r);
        } else {
            (a, b) = (x, y);
        }
        crate::check_interrupt();
    }
}

/// Divisions `xgcd` takes before each half-gcd round (see there).
const PRE_DIVISIONS: usize = 4;

/// From this many bits on (the smaller operand), `xgcd` uses the half-gcd;
/// below, dashu's Lehmer extended gcd.
pub const XGCD_THRESHOLD_BITS: usize = 1 << 20;

/// (g, x, y) with x a + y b = g = gcd(a, b), the cofactors those of the
/// Euclidean algorithm (|x| <= b / 2g and |y| <= a / 2g, as dashu's
/// gcd_ext gives them): half-gcd reductions down to XGCD_THRESHOLD_BITS,
/// keeping the product M of their matrices, then dashu's extended gcd on
/// the reduced pair, mapped back through M^-1.
pub fn xgcd(a: &UBig, b: &UBig) -> (UBig, IBig, IBig) {
    xgcd_from(a, b, XGCD_THRESHOLD_BITS)
}

/// `xgcd` with half-gcd reductions while the smaller operand has
/// `threshold` bits or more (tests use small thresholds).
fn xgcd_from(a: &UBig, b: &UBig, threshold: usize) -> (UBig, IBig, IBig) {
    use dashu_base::ExtendedGcd;
    if a < b {
        let (g, y, x) = xgcd_from(b, a, threshold);
        return (g, x, y);
    }
    if a == b {
        // (dashu's convention)
        return (a.clone(), IBig::ONE, IBig::ZERO);
    }
    // (a, b) = m (x, y)
    let (mut x, mut y) = (a.clone(), b.clone());
    let mut m = Mat::identity();
    loop {
        if y.is_zero() || bits(&y) < threshold {
            break;
        }
        // a few divisions first, each linear (its quotient is small): a pair
        // whose remainders collapse (a large common factor, as (5g, 2g) ->
        // (2g, g) -> (g, 0)) ends in these, where a half-gcd would recurse
        // over the whole size; on other pairs they are Euclidean steps of
        // the many, beside a half-gcd's O(M(n) log n)
        let mut done = false;
        for _ in 0..PRE_DIVISIONS {
            if bits(&x) - bits(&y) > 64 {
                break;
            }
            let (q, r) = (&x).div_rem(&y);
            m = m.mul_step(&IBig::from(q));
            (x, y) = (y, r);
            if y.is_zero() || bits(&y) < threshold {
                done = true;
                break;
            }
        }
        if done {
            break;
        }
        let n = bits(&x);
        let step = if n - bits(&y) > 64 {
            None
        } else {
            let mut h = half(&x, &y);
            let (p, q) = h.apply_inv(&x, &y);
            let (p, q) = h.normalize(p, q);
            // (too little progress cannot happen for exact matrices; a
            // safeguard, as in gcd_from: one division instead; progress is
            // the smaller number's, so (g, 0) reached in a few steps counts)
            if bits(&q) > n - n / 8 { None } else { Some((h, p, q)) }
        };
        match step {
            Some((h, p, q)) => {
                m = m.mul(&h);
                (x, y) = (p, q);
            }
            None => {
                // one division: (x, y) = [[q, 1], [1, 0]] (y, r), det -1
                let (q, r) = (&x).div_rem(&y);
                m = m.mul_step(&IBig::from(q));
                (x, y) = (y, r);
            }
        }
        crate::check_interrupt();
    }
    // u x + v y = g on the reduced pair, and (x, y) = m^-1 (a, b) with
    // m^-1 = det m [[m22, -m12], [-m21, m11]]
    let (g, u, v) = (&x).gcd_ext(&y);
    let [m11, m12, m21, m22] = &m.m;
    let mm = crate::dashu_impl::mul_ibig;
    let (mut cx, mut cy) = (mm(&u, m22) - mm(&v, m21), mm(&v, m11) - mm(&u, m12));
    if m.neg {
        (cx, cy) = (-cx, -cy);
    }
    // a / g and b / g from M and the reduced pair: (a, b) = M (x, y), and
    // x / g, y / g are small (below the cutoff) where a / g at full size
    // is a division of the whole numbers
    let gi = IBig::from(g.clone());
    // (ended at (g, 0), a collapse: x / g = 1 with no division at full size)
    let (xg, yg) = if y.is_zero() { (IBig::ONE, IBig::ZERO) } else { (IBig::from(x) / &gi, IBig::from(y) / &gi) };
    let (ag, bg) = (mm(m11, &xg) + mm(m12, &yg), mm(m21, &xg) + mm(m22, &yg));
    debug_assert!(mm(&ag, &gi) == IBig::from(a.clone()) && mm(&bg, &gi) == IBig::from(b.clone()));
    let (cx, cy) = euclid_form(cx, cy, &ag, &bg);
    (g, cx, cy)
}

/// The Euclidean cofactors of a >= b > 0 (dashu's gcd_ext's), given
/// a / g and b / g: from any x a + y b = g, x reduced into (-b/2g, b/2g]
/// and y moved with it.  The half-gcd's matrices are the Euclidean ones, so
/// this leaves its result as it is; it pins the form down should a
/// safeguard step (a plain division instead of a half-gcd matrix) ever
/// leave a different but valid pair.
fn euclid_form(x: IBig, y: IBig, ag: &IBig, bg: &IBig) -> (IBig, IBig) {
    if bg.is_zero() {
        return (x, y);
    }
    let mut r = &x % bg;
    if r < IBig::ZERO {
        r += bg;
    }
    if (&r << 1usize) > *bg {
        r -= bg;
    }
    let k = (&x - &r) / bg;
    (r, y + crate::dashu_impl::mul_ibig(&k, ag))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rand_ubig(bits: usize, seed: &mut u64) -> UBig {
        let words = bits.div_ceil(64);
        let mut bytes = Vec::with_capacity(words * 8);
        for _ in 0..words {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 7;
            *seed ^= *seed << 17;
            bytes.extend_from_slice(&seed.to_le_bytes());
        }
        UBig::from_le_bytes(&bytes) >> (words * 64 - bits)
    }

    /// Against dashu's gcd: random pairs, pairs with a large common factor,
    /// unequal sizes, consecutive Fibonacci numbers (all quotients 1); the
    /// half-gcd path from 200 bits on, and at the production threshold.
    #[test]
    fn half_gcd_agrees_with_lehmer() {
        let mut seed = 0x1234_5678_9abc_def1u64;
        for &bits in &[130usize, 200, 1000, 4097, 30_000, 100_003, GCD_THRESHOLD_BITS + 777] {
            for &t in &[128usize, 1000, GCD_THRESHOLD_BITS] {
                for _ in 0..3 {
                    let a = rand_ubig(bits, &mut seed);
                    let b = rand_ubig(bits - 3, &mut seed);
                    assert_eq!(gcd_from(&a, &b, t), (&a).gcd(&b), "random, {} bits, threshold {}", bits, t);
                    let g = rand_ubig(bits / 3 + 1, &mut seed);
                    let (ga, gb) = (&a * &g, &b * &g);
                    assert_eq!(gcd_from(&ga, &gb, t), (&ga).gcd(&gb), "common factor, {} bits", bits);
                    let c = rand_ubig(bits / 2 + 1, &mut seed);
                    assert_eq!(gcd_from(&a, &c, t), (&a).gcd(&c), "unequal, {} bits", bits);
                }
                if bits > 50_000 {
                    break;
                }
            }
        }
        // Fibonacci numbers F_k, F_{k+1}: gcd 1 after k steps of quotient 1
        let (mut f0, mut f1) = (UBig::ZERO, UBig::ONE);
        for _ in 0..200_000 {
            let f2 = &f0 + &f1;
            f0 = f1;
            f1 = f2;
        }
        assert_eq!(gcd_from(&f1, &f0, 128), UBig::ONE);
        let g = rand_ubig(5000, &mut seed);
        assert_eq!(gcd_from(&(&f1 * &g), &(&f0 * &g), 1000), g);
    }

    /// The half-gcd's extended gcd gives dashu's cofactors exactly (and
    /// x a + y b = g): random pairs, a large common factor, unequal sizes,
    /// b dividing a, b / g = 2 (the tie of the symmetric range), equal
    /// operands, consecutive Fibonacci numbers; with small thresholds so the
    /// reductions and their matrices run, and signed operands as the facade
    /// gives them.
    #[test]
    fn xgcd_gives_dashus_cofactors() {
        use dashu_base::ExtendedGcd;
        let mut seed = 0x7867_6364_6865_6c70u64;
        let mut cases: Vec<(UBig, UBig)> = Vec::new();
        for bits in [300usize, 1000, 3000, 9000] {
            for _ in 0..4 {
                let a = rand_ubig(bits, &mut seed);
                let b = rand_ubig(bits - 3, &mut seed);
                cases.push((a.clone(), b.clone()));
                let g = rand_ubig(bits / 3 + 1, &mut seed);
                cases.push((&a * &g, &b * &g));
                let c = rand_ubig(bits / 2 + 1, &mut seed);
                cases.push((a.clone(), c));
                cases.push((&b * &g, g.clone()));
                // b / g = 2, the symmetric range's tie: (5g, 2g) -> (g, 1, -2)
                cases.push((&g * UBig::from(5u8), &g * UBig::from(2u8)));
                cases.push((a.clone(), a.clone()));
            }
        }
        let (mut f0, mut f1) = (UBig::ONE, UBig::ONE);
        for _ in 0..3000 {
            (f0, f1) = (f1.clone(), f0 + f1);
        }
        cases.push((f1.clone(), f0.clone()));
        for (a, b) in &cases {
            let want = a.gcd_ext(b);
            for threshold in [130usize, 200, 700] {
                let (g, x, y) = xgcd_from(a, b, threshold);
                assert_eq!(IBig::from(a.clone()) * &x + IBig::from(b.clone()) * &y, IBig::from(g.clone()), "bits {} {}", a.bit_len(), b.bit_len());
                assert_eq!((g.clone(), x.clone(), y.clone()), want, "bits {} {}, threshold {threshold}", a.bit_len(), b.bit_len());
                // signed, as the facade applies the signs
                for (sa, sb) in [(1i8, -1i8), (-1, 1), (-1, -1)] {
                    let (ia, ib) = (IBig::from(a.clone()) * IBig::from(sa), IBig::from(b.clone()) * IBig::from(sb));
                    let (gs, xs, ys) = (&ia).gcd_ext(&ib);
                    let (xx, yy) = (&x * IBig::from(sa), &y * IBig::from(sb));
                    assert_eq!((gs, xs, ys), (g.clone(), xx, yy), "signs {sa} {sb}, bits {}", a.bit_len());
                }
            }
        }
    }

    /// `euclid_form` takes any valid pair x a + y b = g to dashu's: the
    /// Euclidean pair shifted by k (b/g, -a/g) for k of either sign and
    /// large, comes back to it.
    #[test]
    fn euclid_form_restores_the_euclidean_cofactors() {
        use dashu_base::ExtendedGcd;
        let mut seed = 0x6575_636c_6964_666fu64;
        for bits in [70usize, 300, 2000] {
            let a = rand_ubig(bits, &mut seed);
            let b = rand_ubig(bits - 5, &mut seed);
            let g0 = rand_ubig(20, &mut seed);
            for (a, b) in [(a.clone(), b.clone()), (&a * &g0, &b * &g0)] {
                let (g, x, y) = (&a).gcd_ext(&b);
                let gi = IBig::from(g.clone());
                let (bg, ag) = (IBig::from(b.clone()) / &gi, IBig::from(a.clone()) / &gi);
                for k in [1i64, -1, 7, -1000, 1 << 40] {
                    let k = IBig::from(k);
                    let (xs, ys) = (&x + &k * &bg, &y - &k * &ag);
                    assert_eq!(euclid_form(xs, ys, &ag, &bg), (x.clone(), y.clone()), "bits {bits}, k {k}");
                }
            }
        }
    }

    /// The tie of the symmetric range, exactly: (5g, 2g) gives (g, 1, -2)
    /// (dashu's and Sage's), through the half-gcd at a small threshold and
    /// with g of many bits; and the pair, done in two quotient steps, is not
    /// thrown back as too little progress (the result comes from the
    /// half-gcd's matrix, the reduced pair (g, 0)).
    #[test]
    fn xgcd_tie_and_large_common_factor() {
        let mut seed = 0x7469_6531_7469_6532u64;
        for bits in [300usize, 5000, 40_000] {
            let g = rand_ubig(bits, &mut seed) | (UBig::ONE << (bits - 1));
            let (a, b) = (&g * UBig::from(5u8), &g * UBig::from(2u8));
            for threshold in [130usize, 1000] {
                assert_eq!(xgcd_from(&a, &b, threshold), (g.clone(), IBig::ONE, IBig::from(-2)), "bits {bits}, threshold {threshold}");
            }
        }
    }

    /// The determinant's sign kept with each matrix is its determinant:
    /// half's matrices (quotient steps, normalized columns, products) and
    /// the quotient step's product, checked against m11 m22 - m12 m21.
    #[test]
    fn kept_determinant_sign_is_the_determinant() {
        let det = |m: &Mat| { let [a, b, c, d] = &m.m; a * d - b * c };
        let mut seed = 0x6465_7473_6967_6e31u64;
        for bits in [100usize, 400, 2000, 9000] {
            for _ in 0..6 {
                let a = rand_ubig(bits, &mut seed);
                let b = rand_ubig(bits - 2, &mut seed);
                let (a, b) = if a >= b { (a, b) } else { (b, a) };
                let mut h = half(&a, &b);
                assert_eq!(det(&h), if h.neg { IBig::NEG_ONE } else { IBig::ONE }, "half, bits {bits}");
                let (x, y) = h.apply_inv(&a, &b);
                let _ = h.normalize(x, y);
                assert_eq!(det(&h), if h.neg { IBig::NEG_ONE } else { IBig::ONE }, "normalized, bits {bits}");
                let s = h.mul_step(&IBig::from(rand_ubig(70, &mut seed)));
                assert_eq!(det(&s), if s.neg { IBig::NEG_ONE } else { IBig::ONE }, "step, bits {bits}");
                let p = s.mul(&h);
                assert_eq!(det(&p), if p.neg { IBig::NEG_ONE } else { IBig::ONE }, "product, bits {bits}");
            }
        }
    }
}
