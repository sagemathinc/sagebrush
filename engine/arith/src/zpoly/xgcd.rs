//! Extended gcds over Z and Q, multimodular with a proved bound.
//!
//! For f and g in Z[x] of degrees m, n >= 1 without a common factor,
//! [`xgcd`] is (r, s, t) with s f + t g = r = Res(f, g), deg s < n and
//! deg t < m.
//!
//! Existence, uniqueness and size.  Let M be the Sylvester matrix whose
//! rows are the coefficients of x^(n-1) f, ..., f, x^(m-1) g, ..., g, a
//! square matrix of order m + n with det M = Res(f, g) (the resultant's
//! sign convention).  A row vector v holds the coefficients of a pair
//! (s, t) with deg s < n and deg t < m, and v M those of s f + t g.  So
//! s f + t g = r means v M = r e, e the unit vector of the constant term,
//! whose only solution is v = r e M^(-1) = e adj(M).  The entries of v are
//! hence, up to sign, minors of M: integers, each the determinant of M
//! with one row and the constant column deleted.  Hadamard's inequality
//! bounds such a minor by the product of its rows' Euclidean norms, and
//! deleting a column does not increase a norm, so
//!
//!   |s_i| <= |f|^(n-1) |g|^m,  |t_j| <= |f|^n |g|^(m-1),
//!   |r| <= |f|^n |g|^m,
//!
//! and, as |f|, |g| >= 1, every number wanted is at most B = |f|^n |g|^m.
//!
//! Modular images.  Let p divide neither leading coefficient.  Then M mod
//! p is the Sylvester matrix of the images (no degree dropped), so its
//! determinant is r mod p.  If p does not divide r, the image system has
//! exactly one solution, so Euclid's cofactors scaled to the resultant r
//! mod p are s mod p and t mod p.  Primes dividing a leading coefficient
//! or r are unlucky and skipped: finitely many, for r != 0.  At the first
//! prime with r = 0 mod p, an exact gcd over Z decides whether r = 0.
//!
//! The images are combined only when the product P of the primes used has
//! P >= 2^(b+1), b an integer with B < 2^b: then P > 2B, and a residue
//! class mod P has at most one member of absolute value <= B.  Nothing
//! stops earlier, whatever the residues look like.
//!
//! See von zur Gathen and Gerhard, "Modern Computer Algebra", sections
//! 6.3 (the Sylvester matrix), 6.5 to 6.7 (modular algorithms), 10.3
//! (fast Chinese remaindering) and 16.1 (Hadamard's inequality).

use super::{const_pow, content, divexact, gcd, max_bits, reduce, trim, SmallReducer, ZPoly};
use crate::crt::MultiCrt;
use crate::nmod::{Modulus, Primes};
use crate::nmod_poly;
use crate::zmat::mod_u64;
use num_integer::Integer;
use num_traits::One;
use sagebrush_bigint::BigInt;

/// The size of a computation about to start: `count` integers below
/// 2^`bits` in absolute value (r, s and t).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct XgcdSize {
    pub count: usize,
    pub bits: u64,
}

impl XgcdSize {
    /// The bytes live during the computation, beyond the inputs: the
    /// residues (32 bits for each 30 of the bound) and the results by
    /// capacity (at most 9/8 of their size and 5 words each), under 3
    /// times the results' size in all; and, for one coefficient's size
    /// z, 160 z of prime products, CRT constants and product scratch,
    /// as for the resultant.  None on an overflow.
    pub fn bytes(&self) -> Option<u64> {
        let z = self.bits.div_ceil(8).checked_add(48)?;
        let all = z.checked_mul(self.count as u64)?;
        all.checked_mul(3)?.checked_add(z.checked_mul(160)?)?.checked_add(4096)
    }
}

/// An integer b with |f|^n |g|^m < 2^b (the header's B): |f|^2 < 2^e for e
/// the bit length of the exact sum of squares, so B^2 < 2^(n e + m e').
fn bound_bits(f: &[BigInt], g: &[BigInt]) -> Option<u64> {
    let e = |v: &[BigInt]| v.iter().map(|c| c * c).sum::<BigInt>().bits();
    let (m, n) = (f.len() as u64 - 1, g.len() as u64 - 1);
    Some(n.checked_mul(e(f))?.checked_add(m.checked_mul(e(g))?)?.div_ceil(2))
}

/// Residues of `width` values modulo each prime, in 32-bit words: one a
/// value for primes below 2^32, otherwise two.
struct Residues {
    width: usize,
    small: bool,
    words: Vec<u32>,
}

impl Residues {
    fn push(&mut self, x: u64) {
        self.words.push(x as u32);
        if !self.small {
            self.words.push((x >> 32) as u32);
        }
    }

    /// v's coefficients, then zeros up to `len`.
    fn push_poly(&mut self, v: &[u64], len: usize) {
        for i in 0..len {
            self.push(v.get(i).copied().unwrap_or(0));
        }
    }

    fn get(&self, prime: usize, i: usize) -> u64 {
        let k = prime * self.width + i;
        if self.small {
            self.words[k].into()
        } else {
            u64::from(self.words[2 * k]) | u64::from(self.words[2 * k + 1]) << 32
        }
    }
}

/// Primes per leaf of [`Crt`].
const LEAF: usize = 16;

/// Chinese remaindering of many values over one list of primes, by a
/// product tree over blocks of [`LEAF`] primes.  With P_c the product of
/// block c and P of all, x = sum_c x_c (P / P_c) mod P for any x_c = x
/// (P / P_c)^(-1) mod P_c.
struct Crt {
    blocks: Vec<MultiCrt>,
    /// (P / P_c)^(-1) mod p for each prime p of block c
    scale: Vec<Vec<u64>>,
    /// the products of the blocks, then of pairs of these, ..., then P
    levels: Vec<Vec<BigInt>>,
}

impl Crt {
    fn new(primes: &[u64]) -> Crt {
        let blocks: Vec<_> = primes.chunks(LEAF).map(MultiCrt::new).collect();
        let mut levels = vec![primes.chunks(LEAF).map(|c| c.iter().map(|&p| BigInt::from(p)).product()).collect::<Vec<BigInt>>()];
        while levels[levels.len() - 1].len() > 1 {
            sagebrush_interrupt::check_coarse();
            let last = &levels[levels.len() - 1];
            levels.push(last.chunks(2).map(|c| c.iter().product()).collect());
        }
        let mut crt = Crt { scale: vec![], blocks, levels };
        // D = sum_c P / P_c is P / P_c mod P_c: down the tree by remainders
        let mut rem = vec![crt.combine(vec![BigInt::one(); crt.blocks.len()])];
        for (depth, level) in crt.levels.iter().rev().enumerate() {
            sagebrush_interrupt::check_coarse();
            rem = level.iter().enumerate().map(|(i, m)| &rem[if depth == 0 { 0 } else { i / 2 }] % m).collect();
        }
        crt.scale = rem
            .iter()
            .zip(&crt.blocks)
            .map(|(d, b)| b.mods.iter().map(|m| m.inv(mod_u64(d, m)).expect("primes not distinct")).collect())
            .collect();
        crt
    }

    /// sum_c x_c (P / P_c), pairwise up the tree.
    fn combine(&self, mut x: Vec<BigInt>) -> BigInt {
        for level in &self.levels[..self.levels.len() - 1] {
            x = x
                .chunks(2)
                .zip(level.chunks(2))
                .map(|(x, m)| if let ([a, b], [ma, mb]) = (x, m) { a * mb + b * ma } else { x[0].clone() })
                .collect();
        }
        x.pop().unwrap()
    }

    /// The integer in (-P/2, P/2] with residue r(j) modulo the j-th prime.
    fn reconstruct(&self, r: impl Fn(usize) -> u64) -> BigInt {
        let mut y = [0u64; LEAF];
        let leaves = self.blocks.iter().zip(&self.scale).enumerate().map(|(c, (b, scale))| {
            for (i, (m, &w)) in b.mods.iter().zip(scale).enumerate() {
                y[i] = m.mul(r(c * LEAF + i), w);
            }
            b.reconstruct(&y[..scale.len()])
        });
        // (each |x_c| <= P_c / 2, so the sum is at most half the number of
        // blocks times P: a short quotient)
        let x = self.combine(leaves.collect());
        let p = &self.levels[self.levels.len() - 1][0];
        let x = x.mod_floor(p);
        if &x + &x > *p {
            x - p
        } else {
            x
        }
    }
}

enum Bezout {
    Coprime(BigInt, ZPoly, ZPoly),
    /// the gcd, of positive degree
    Common(ZPoly),
}

/// The header's computation, for trimmed f and g of positive degree.
/// `admit` is called with the size once the images are known to be
/// needed: r != 0, and nothing of the output's size allocated.  `small`:
/// 31-bit primes, else 62-bit ones.
fn bezout(f: &[BigInt], g: &[BigInt], small: bool, admit: &mut impl FnMut(XgcdSize) -> Result<(), String>) -> Result<Bezout, String> {
    let (m, n) = (f.len() - 1, g.len() - 1);
    let bits = bound_bits(f, g).ok_or("xgcd: a coefficient bound too large")?;
    let width = m + n + 1;
    let mut res = Residues { width, small, words: vec![] };
    let mut primes: Vec<u64> = vec![];
    let mut product = BigInt::one();
    let mut coprime = false;
    let mut red = SmallReducer::new(if small { max_bits(f).max(max_bits(g)) } else { 0 });
    let mut below = 1u64 << 31;
    let mut large = Primes::new();
    // (P.bits() > b + 1 is P >= 2^(b+1))
    while product.bits() <= bits + 1 {
        sagebrush_interrupt::check_coarse();
        let p = if small {
            below = crate::nmod::prev_prime(below);
            // (31-bit primes give over 2^30 bits: past any memory here)
            if below < 1 << 30 {
                return Err("xgcd: a coefficient bound too large".into());
            }
            below
        } else {
            large.next().unwrap()
        };
        let md = Modulus::new(p);
        let (fp, gp) = if small {
            red.set_prime(p);
            (red.reduce(f), red.reduce(g))
        } else {
            (reduce(f, &md), reduce(g, &md))
        };
        // unlucky: a degree drops
        if fp.len() <= m || gp.len() <= n || fp[m] == 0 || gp[n] == 0 {
            continue;
        }
        // unlucky: r = 0 mod p (unless r = 0)
        let Some((r, s, t)) = nmod_poly::xgcd_resultant(fp, gp, &md) else {
            if !coprime {
                let h = gcd(f, g);
                if h.len() > 1 {
                    return Ok(Bezout::Common(h));
                }
                coprime = true;
            }
            continue;
        };
        if primes.is_empty() {
            // r != 0 mod p proves r != 0
            coprime = true;
            admit(XgcdSize { count: width, bits })?;
            // (P >= 2^(b+1) after ceil((b+1) / log2 p) primes at the latest)
            let k = (bits + 1).div_ceil(if small { 30 } else { 61 }) as usize;
            res.words.reserve_exact(k * width * if small { 1 } else { 2 });
        }
        res.push(r);
        res.push_poly(&s, n);
        res.push_poly(&t, m);
        product *= BigInt::from(p);
        primes.push(p);
    }
    let _phase = sagebrush_interrupt::enter("crt");
    drop(product);
    let crt = Crt::new(&primes);
    let mut values = (0..width).map(|i| {
        sagebrush_interrupt::check_coarse();
        crt.reconstruct(|j| res.get(j, i))
    });
    let r = values.next().unwrap();
    let s = trim(values.by_ref().take(n).collect());
    let t = trim(values.collect());
    Ok(Bezout::Coprime(r, s, t))
}

/// 31-bit primes where wasm multiplies faster by them and the kernel is
/// Euclid's; 62-bit ones for the half-gcd and natively.
fn small_primes(f: &[BigInt], g: &[BigInt]) -> bool {
    cfg!(target_arch = "wasm32") && f.len().min(g.len()) <= nmod_poly::XGCD_CUTOFF
}

/// (r, s, t) with s f + t g = r = Res(f, g), deg s < deg g and deg t <
/// deg f, for f and g (constant term first) without a common factor over
/// Q, not both constant.  A constant c is covered by the same conditions:
/// the other cofactor is 0, and r = c^n, s = c^(n-1) for f = c, n = deg g.
/// None when the conditions have no solution or not just one: an argument
/// is zero, both are constant, or a common factor makes the resultant 0.
pub fn xgcd(f: &[BigInt], g: &[BigInt], admit: &mut impl FnMut(XgcdSize) -> Result<(), String>) -> Result<Option<(BigInt, ZPoly, ZPoly)>, String> {
    let (f, g) = (trim(f.to_vec()), trim(g.to_vec()));
    if f.is_empty() || g.is_empty() || f.len() + g.len() == 2 {
        return Ok(None);
    }
    let mut power = |c: &BigInt, e: usize| -> Result<(BigInt, BigInt), String> {
        let bits = c.bits().checked_mul(e as u64).ok_or("xgcd: a power too large")?;
        admit(XgcdSize { count: 2, bits })?;
        let s = const_pow(c, e - 1);
        Ok((&s * c, s))
    };
    if f.len() == 1 {
        let (r, s) = power(&f[0], g.len() - 1)?;
        return Ok(Some((r, vec![s], vec![])));
    }
    if g.len() == 1 {
        let (r, t) = power(&g[0], f.len() - 1)?;
        return Ok(Some((r, vec![], vec![t])));
    }
    Ok(match bezout(&f, &g, small_primes(&f, &g), admit)? {
        Bezout::Coprime(r, s, t) => Some((r, s, t)),
        Bezout::Common(_) => None,
    })
}

/// h / lc(h) = (s / ds) f + (t / dt) g, the monic gcd over Q.
pub struct XgcdMonic {
    pub h: ZPoly,
    pub s: ZPoly,
    pub ds: BigInt,
    pub t: ZPoly,
    pub dt: BigInt,
}

/// The monic gcd over Q of nonzero integer polynomials with its cofactors
/// of least degree: deg s < deg g - deg h and deg t < deg f - deg h, and
/// when h is one of the inputs up to a constant, (0, 1/lc(g)) if g divides
/// f, else (1/lc(f), 0): the pair Euclid's algorithm ends with.
///
/// With f = c f1 h and g = d g1 h, h the primitive gcd and c, d the
/// contents: f1 and g1 are primitive and coprime, and S f1 + T g1 = r gives
/// S / (c r l) f + T / (d r l) g = h / l, l = lc(h).  The pair is unique
/// by its degrees, so it does not depend on how S and T were found.
pub fn xgcd_monic(f: &[BigInt], g: &[BigInt], admit: &mut impl FnMut(XgcdSize) -> Result<(), String>) -> Result<XgcdMonic, String> {
    let (f, g) = (trim(f.to_vec()), trim(g.to_vec()));
    assert!(!f.is_empty() && !g.is_empty(), "a zero argument");
    let (c, d) = (content(&f), content(&g));
    let over = |v: ZPoly, c: &BigInt| -> ZPoly { if c.is_one() { v } else { v.into_iter().map(|x| x / c).collect() } };
    let (mut f, mut g) = (over(f, &c), over(g, &d));
    let mut h = vec![BigInt::one()];
    let (r, s, t) = loop {
        if g.len() == 1 {
            break (g.pop().unwrap(), vec![], vec![BigInt::one()]);
        }
        if f.len() == 1 {
            break (f.pop().unwrap(), vec![BigInt::one()], vec![]);
        }
        match bezout(&f, &g, small_primes(&f, &g), admit)? {
            Bezout::Coprime(r, s, t) => break (r, s, t),
            // (once: the quotients by the gcd are coprime)
            Bezout::Common(k) => {
                f = divexact(&f, &k).expect("the gcd divides");
                g = divexact(&g, &k).expect("the gcd divides");
                h = k;
            }
        }
    };
    let rl = r * h.last().unwrap();
    Ok(XgcdMonic { ds: c * &rl, dt: d * rl, h, s, t })
}

#[cfg(test)]
mod tests {
    use super::super::{add, mul, primitive_part, resultant};
    use super::*;
    use num_traits::Zero;

    fn rng(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    /// Exactly `len` coefficients below 2^bits, of both signs.
    fn rand_poly(len: usize, bits: usize, seed: &mut u64) -> ZPoly {
        let mut v: ZPoly = (0..len)
            .map(|_| {
                let mut x = BigInt::zero();
                for _ in 0..bits.div_ceil(63) {
                    x = (x << 63usize) + BigInt::from(rng(seed) >> 1);
                }
                x = x >> (bits.div_ceil(63) * 63 - bits);
                if rng(seed) & 1 == 1 { -x } else { x }
            })
            .collect();
        if v[len - 1].is_zero() {
            v[len - 1] = -BigInt::one();
        }
        v
    }

    fn ok(_: XgcdSize) -> Result<(), String> {
        Ok(())
    }

    fn ints(v: &[i64]) -> ZPoly {
        v.iter().map(|&x| BigInt::from(x)).collect()
    }

    fn coprime(f: &[BigInt], g: &[BigInt], small: bool) -> (BigInt, ZPoly, ZPoly) {
        match bezout(f, g, small, &mut ok).unwrap() {
            Bezout::Coprime(r, s, t) => (r, s, t),
            Bezout::Common(h) => panic!("a common factor {h:?}"),
        }
    }

    /// Everything that defines (r, s, t), over Z and modulo fresh primes.
    fn check(f: &[BigInt], g: &[BigInt]) {
        let (r, s, t) = coprime(f, g, false);
        assert_eq!(coprime(f, g, true), (r.clone(), s.clone(), t.clone()), "31-bit primes");
        assert_eq!(xgcd(f, g, &mut ok).unwrap(), Some((r.clone(), s.clone(), t.clone())));
        assert_eq!(add(&mul(&s, f), &mul(&t, g)), vec![r.clone()], "s f + t g = r");
        assert!(s.len() < g.len() && t.len() < f.len(), "degrees");
        assert_eq!(r, resultant(f, g));
        // the proved bounds, term by term
        let e = |v: &[BigInt]| v.iter().map(|c| c * c).sum::<BigInt>();
        let (m, n) = (f.len() as u32 - 1, g.len() as u32 - 1);
        let hadamard = |i: u32, j: u32| e(f).pow(i) * e(g).pow(j);
        assert!(&r * &r <= hadamard(n, m));
        assert!(s.iter().all(|c| c * c <= hadamard(n - 1, m)) && t.iter().all(|c| c * c <= hadamard(n, m - 1)));
        assert!(hadamard(n, m) < BigInt::one() << (2 * bound_bits(f, g).unwrap()) as usize);
        // (primes the computation does not use: below 2^30, or above 2^62)
        for p in [101, 65537, 998244353, 9223372036854775783] {
            let md = Modulus::new(p);
            let (fp, gp, rp) = (reduce(f, &md), reduce(g, &md), mod_u64(&r, &md));
            if fp.len() != f.len() || gp.len() != g.len() || rp == 0 {
                continue;
            }
            let (one, u, v) = nmod_poly::xgcd(&fp, &gp, &md);
            assert_eq!(one, [1]);
            assert_eq!(nmod_poly::scale(&u, rp, &md), reduce(&s, &md), "s mod {p}");
            assert_eq!(nmod_poly::scale(&v, rp, &md), reduce(&t, &md), "t mod {p}");
        }
    }

    #[test]
    fn bezout_identity() {
        let mut seed = 20261222;
        for (m, n, bf, bg) in [
            (1, 1, 1, 1), (1, 1, 200, 3), (2, 1, 5, 64), (1, 7, 63, 63), (5, 5, 1, 1), (6, 9, 8, 90), (12, 12, 64, 64), (16, 15, 1, 40),
            (3, 2, 5000, 4000), (2, 60, 10, 700), (150, 1, 40, 40), (120, 3, 3, 100), (3, 90, 300, 2), (40, 41, 30, 30), (64, 64, 64, 64),
        ] {
            for _ in 0..4 {
                let (f, g) = (rand_poly(m + 1, bf, &mut seed), rand_poly(n + 1, bg, &mut seed));
                if gcd(&f, &g).len() > 1 {
                    continue;
                }
                check(&f, &g);
            }
        }
        // sparse, with every coefficient's sign negative, and contents
        let neg = |v: &[BigInt]| v.iter().map(|c| -c).collect::<ZPoly>();
        let (mut f, mut g) = (vec![BigInt::zero(); 31], vec![BigInt::zero(); 24]);
        (f[0], f[30]) = (BigInt::from(-7), BigInt::from(6));
        (g[2], g[0], g[23]) = (BigInt::from(-9), BigInt::from(3) << 100usize, BigInt::from(12));
        for (f, g) in [(&f, &g), (&neg(&f), &g), (&f, &neg(&g)), (&neg(&g), &neg(&f))] {
            check(f, g);
        }
    }

    #[test]
    fn known_cofactors() {
        let x = |f: &[i64], g: &[i64]| xgcd(&ints(f), &ints(g), &mut ok).unwrap();
        // by hand: 3 y^2 + 3 = (3 y) y + 3, r = Res(y^2 + 1, 3 y) = 9
        assert_eq!(x(&[1, 0, 1], &[0, 3]), Some((BigInt::from(9), ints(&[9]), ints(&[0, -3]))));
        // x - 2 and x - 5: Res = 2 - 5
        assert_eq!(x(&[-2, 1], &[-5, 1]), Some((BigInt::from(-3), ints(&[-1]), ints(&[1]))));
        // a constant c: r = c^n, and the other cofactor 0
        assert_eq!(x(&[-3, 0], &[1, 2, 5, 1]), Some((BigInt::from(-27), ints(&[9]), vec![])));
        assert_eq!(x(&[7, 1], &[-4]), Some((BigInt::from(-4), vec![], ints(&[1]))));
        // no solution, or a resultant of 0
        let open: [(&[i64], &[i64]); 7] = [(&[], &[]), (&[], &[1, 1]), (&[1, 1], &[0]), (&[2], &[3]), (&[5], &[]), (&[-1, 1], &[-1, 0, 1]), (&[2, 4], &[1, 2])];
        for (f, g) in open {
            assert_eq!(x(f, g), None, "{f:?} {g:?}");
        }
    }

    #[test]
    fn unlucky_primes() {
        for small in [false, true] {
            let first: Vec<BigInt> = if small {
                let mut p = 1 << 31;
                (0..3).map(|_| { p = crate::nmod::prev_prime(p); BigInt::from(p) }).collect()
            } else {
                Primes::new().take(3).map(BigInt::from).collect()
            };
            let one = BigInt::one();
            let all = &first[0] * &first[1] * &first[2];
            for (f, g) in [
                // the first three primes divide the resultant: x - a, x - b, a - b = p1 p2 p3
                (vec![-&all, one.clone()], vec![BigInt::zero(), one.clone()]),
                (vec![-&all, BigInt::zero(), one.clone()], vec![BigInt::zero(), one.clone()]),
                // the leading coefficient of f, of g, of both, vanishes
                (vec![one.clone(), one.clone(), all.clone()], ints(&[3, 1, 4])),
                (ints(&[3, 1, 4]), vec![-one.clone(), one.clone(), one.clone(), first[1].clone()]),
                (vec![one.clone(), one.clone(), first[0].clone()], vec![BigInt::from(5), -one.clone(), first[0].clone()]),
            ] {
                let (r, s, t) = coprime(&f, &g, small);
                assert_eq!(add(&mul(&s, &f), &mul(&t, &g)), vec![r.clone()]);
                assert_eq!(r, resultant(&f, &g));
                check(&f, &g);
            }
        }
    }

    #[test]
    fn no_early_stop() {
        // Cofactors whose residues are stable long before the bound: with
        // f = x - A and g = x^2 + 1, s = -(x + A), t = 1, r = A^2 + 1, where
        // A = 1 + p1 ... p4 has the image of 1 at the first four primes.
        for small in [false, true] {
            let mut p = 1 << 31;
            let mut big = Primes::new();
            let a = (0..4).fold(BigInt::one(), |a, _| {
                p = crate::nmod::prev_prime(p);
                a * BigInt::from(if small { p } else { big.next().unwrap() })
            }) + 1;
            let f = vec![-&a, BigInt::one()];
            let want = (&a * &a + 1, vec![-&a, -BigInt::one()], ints(&[1]));
            assert_eq!(coprime(&f, &ints(&[1, 0, 1]), small), want);
        }
    }

    #[test]
    fn stops_at_the_bound() {
        // Res(x^m, x + c) = +-c^m, within a factor (1 + 1/c^2)^(m/2) of
        // Hadamard's bound: the modulus barely passes twice the value.
        let mut seed = 77;
        for bits in [30, 31, 61, 62, 63, 200, 1000] {
            let c: BigInt = rand_poly(1, bits - 1, &mut seed).pop().unwrap() * 2 + 1;
            for c in [c.clone(), -c, (BigInt::one() << bits) - 1, BigInt::one() - (BigInt::one() << bits)] {
                for m in [1, 2, 5] {
                    let mut f = vec![BigInt::zero(); m + 1];
                    f[m] = BigInt::one();
                    check(&f, &[c.clone(), BigInt::one()]);
                    check(&[c.clone(), BigInt::one()], &f);
                }
            }
        }
    }

    #[test]
    fn crt_tree() {
        let mut seed = 4242;
        for k in [1, 2, 15, 16, 17, 32, 33, 48, 49, 80, 81, 200] {
            let primes: Vec<u64> = if k % 2 == 0 { Primes::new().take(k).collect() } else {
                let mut p = 1 << 31;
                (0..k).map(|_| { p = crate::nmod::prev_prime(p); p }).collect()
            };
            let crt = Crt::new(&primes);
            let p: BigInt = primes.iter().map(|&p| BigInt::from(p)).product();
            let half: BigInt = (&p - 1) / 2;
            let mut xs = vec![BigInt::zero(), BigInt::one(), -BigInt::one(), half.clone(), -&half];
            for _ in 0..5 {
                xs.push(rand_poly(1, p.bits() as usize - 2, &mut seed).pop().unwrap());
            }
            for x in xs {
                assert_eq!(crt.reconstruct(|j| mod_u64(&x, &Modulus::new(primes[j]))), x, "{k} primes");
            }
        }
    }

    /// The monic gcd's identity over Q, cleared of denominators, and the
    /// degrees that make the cofactors unique.
    fn check_monic(f: &[BigInt], g: &[BigInt]) -> XgcdMonic {
        let x = xgcd_monic(f, g, &mut ok).unwrap();
        let scale = |v: &[BigInt], c: &BigInt| v.iter().map(|x| x * c).collect::<ZPoly>();
        let l = x.h.last().unwrap();
        let lhs = add(&scale(&mul(&x.s, f), &(&x.dt * l)), &scale(&mul(&x.t, g), &(&x.ds * l)));
        assert_eq!(lhs, scale(&x.h, &(&x.ds * &x.dt)));
        let gc = gcd(f, g);
        assert_eq!(primitive_part(&gc), x.h);
        if x.h.len() < f.len() && x.h.len() < g.len() {
            assert!(x.s.len() <= g.len() - x.h.len() && x.t.len() <= f.len() - x.h.len());
        } else {
            assert_eq!((x.s.len(), x.t.len()), if x.h.len() == g.len() { (0, 1) } else { (1, 0) });
        }
        x
    }

    #[test]
    fn monic_over_q() {
        let mut seed = 909;
        for (m, n, k) in [(0, 0, 0), (0, 3, 0), (4, 0, 0), (0, 0, 5), (0, 4, 3), (6, 0, 2), (3, 5, 2), (8, 7, 9), (20, 3, 1), (12, 13, 0)] {
            for bits in [2, 20, 150] {
                let h = rand_poly(k + 1, bits, &mut seed);
                let f = mul(&rand_poly(m + 1, bits, &mut seed), &h);
                let g = mul(&rand_poly(n + 1, 30, &mut seed), &h);
                check_monic(&f, &g);
            }
        }
    }

    #[test]
    fn admission() {
        // the size is announced once, before the work, and holds; a refusal ends the call
        let mut seed = 31337;
        let (f, g) = (rand_poly(21, 90, &mut seed), rand_poly(14, 33, &mut seed));
        let mut seen = vec![];
        let (r, s, t) = xgcd(&f, &g, &mut |z| { seen.push(z); Ok(()) }).unwrap().unwrap();
        assert_eq!(seen.len(), 1);
        assert_eq!(seen[0].count, 34);
        assert!(s.iter().chain(&t).chain([&r]).all(|c| c.bits() <= seen[0].bits));
        assert_eq!(xgcd(&f, &g, &mut |_| Err("no".into())), Err("no".into()));
        assert_eq!(xgcd(&f, &[BigInt::from(3)], &mut |_| Err("no".into())), Err("no".into()));
        // a common factor is found with nothing admitted
        let h = rand_poly(4, 9, &mut seed);
        assert_eq!(xgcd(&mul(&f, &h), &mul(&g, &h), &mut |_| Err("no".into())), Ok(None));
        assert_eq!(bound_bits(&[BigInt::zero(), BigInt::one()], &[BigInt::one(), BigInt::one()]), Some(2));
        assert_eq!(XgcdSize { count: usize::MAX, bits: u64::MAX }.bytes(), None);
    }
}
