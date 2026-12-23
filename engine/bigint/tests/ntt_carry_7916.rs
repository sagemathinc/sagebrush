//! dashu's own NTT keeps every carry (issue #7916): it once added the CRT words to the product with
//! `word.wrapping_add(carry)`, which wrapped to 0 when the word was `Word::MAX`, so products and squares with the
//! shorter side above 4000 dashu words came out low by a power of 2^w, mostly for operands whose words are small
//! signed values (0, 1, 2^w - 1, 2^w - 2, ...).  Each result here is checked by identities that don't use any
//! multiplier: residues modulo word-size primes (computed from the words by Horner's rule in u128), and for a
//! division x = q b + r with 0 <= r < b.  The shapes: the issue's operand and a seeded family of small signed words
//! just above dashu's threshold, through dashu directly (`UBig` `*` and `sqr`) and through this crate's operations
//! that go to dashu (`pow`, `div_rem`, an unbalanced `*` whose short side is below this crate's own NTT route, and
//! on wasm32 balanced `*` and `square` below `NTT_MUL_WORDS32`).  Sizes are in dashu words (`Word::BITS` = 64
//! natively, 32 on wasm32), so under wasm32-wasip1 the same tests cover the 32-bit band of 4001-4095 words.
//! (num-backend has no dashu.)
#![cfg(not(feature = "num-backend"))]

use dashu_int::{UBig, Word};
use num_integer::Integer;
use sagebrush_bigint::{for_each_u64_limb, from_limbs, square, BigInt};

/// Word-size primes: 2^64 - 59, 2^64 - 2^32 + 1, 2^61 - 1, 2^31 - 1, 998244353, 10^9 + 7.
const PRIMES: [u64; 6] = [0xffff_ffff_ffff_ffc5, 0xffff_ffff_0000_0001, (1 << 61) - 1, (1 << 31) - 1, 998_244_353, 1_000_000_007];

const W: u32 = Word::BITS;

/// The words, least significant first, mod p.
fn words_mod(w: &[Word], p: u64) -> u64 {
    w.iter().rev().fold(0u128, |r, &d| ((r << W) | d as u128) % p as u128) as u64
}

fn ubig_mod(x: &UBig, p: u64) -> u64 {
    words_mod(x.as_words(), p)
}

/// x mod p in [0, p), from x's 64-bit limbs.
fn big_mod(x: &BigInt, p: u64) -> u64 {
    let mut limbs = Vec::new();
    for_each_u64_limb(x, |d| limbs.push(d));
    let r = limbs.iter().rev().fold(0u128, |r, &d| ((r << 64) | d as u128) % p as u128) as u64;
    if x.sign() == sagebrush_bigint::Sign::Minus && r != 0 {
        p - r
    } else {
        r
    }
}

fn mulmod(a: u64, b: u64, p: u64) -> u64 {
    ((a as u128 * b as u128) % p as u128) as u64
}

#[cfg(target_pointer_width = "64")]
fn to_big(w: &[Word]) -> BigInt {
    from_limbs(false, w)
}

#[cfg(not(target_pointer_width = "64"))]
fn to_big(w: &[Word]) -> BigInt {
    let limbs: Vec<u64> = w.chunks(2).map(|c| c[0] as u64 | c.get(1).map_or(0, |&h| (h as u64) << 32)).collect();
    from_limbs(false, &limbs)
}

/// The issue's operand in n words: words 1 (at i = 0 mod 3) or 2^w - 1, at m <= i < 2m and i >= 3m, m = ceil(n/4).
fn issue_words(n: usize) -> Vec<Word> {
    let m = n.div_ceil(4);
    (0..n).map(|i| if (m..2 * m).contains(&i) || i >= 3 * m { if i % 3 == 0 { 1 } else { Word::MAX } } else { 0 }).collect()
}

/// sum s_i 2^(w i) over i < n, with s_i in {-1, 0, 1} from the seed, plus 2^(w n + 1): n + 1 words, mostly 0, 1,
/// 2^w - 1 and 2^w - 2 (the sign extensions of small signed values).
fn signed_words(n: usize, seed: u64) -> Vec<Word> {
    let mut s = 0x9e37_79b9_7f4a_7c15u64 ^ seed.wrapping_mul(0x0123_4567) ^ n as u64;
    let mut v: Vec<Word> = vec![0; n + 1];
    for i in 0..n {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        let (mut k, sub) = match s % 3 {
            0 => continue,
            1 => (i, false),
            _ => (i, true),
        };
        let mut c = true;
        while c && k <= n {
            (v[k], c) = if sub { v[k].overflowing_sub(1) } else { v[k].overflowing_add(1) };
            k += 1;
        }
    }
    v[n] = v[n].wrapping_add(2);
    while v.last() == Some(&0) {
        v.pop();
    }
    v
}

/// x == a b by residues (b = a for a square).
fn assert_product_ubig(x: &UBig, a: &[Word], b: &[Word], what: &str) {
    for p in PRIMES {
        assert_eq!(ubig_mod(x, p), mulmod(words_mod(a, p), words_mod(b, p), p), "{what} mod {p}");
    }
}

fn assert_product_big(x: &BigInt, factors: &[&BigInt], what: &str) {
    for p in PRIMES {
        let want = factors.iter().fold(1 % p, |r, f| mulmod(r, big_mod(f, p), p));
        assert_eq!(big_mod(x, p), want, "{what} mod {p}");
    }
}

/// The operand pairs at a size: the issue's operand with itself, and the seeded family with itself and with another.
fn pairs(n: usize) -> Vec<(String, Vec<Word>, Vec<Word>)> {
    let mut v = vec![(format!("issue n={n}"), issue_words(n), issue_words(n))];
    for seed in 0..3 {
        v.push((format!("signed n={n} seed={seed} squared"), signed_words(n, seed), signed_words(n, seed)));
        v.push((format!("signed n={n} seed={seed} x seed {}", seed + 100), signed_words(n, seed), signed_words(n, seed + 100)));
    }
    v
}

#[test]
fn dashu_products_and_squares_of_small_signed_words() {
    for n in [4001, 4096, 6000] {
        for (what, a, b) in pairs(n) {
            // (two separately built values: the general multiply, not the square's shortcut)
            let (x, y) = (UBig::from_words(&a), UBig::from_words(&b));
            assert_product_ubig(&(&x * &y), &a, &b, &format!("dashu {what}: x * y"));
            if a == b {
                assert_product_ubig(&x.sqr(), &a, &a, &format!("dashu {what}: x.sqr()"));
            }
        }
    }
}

/// `*` and `square` (natively this crate's NTT from 4001 words; on wasm32 dashu's below 4096 32-bit words).
#[test]
fn products_and_squares_of_small_signed_words() {
    for n in [4001, 4050, 4095, 4096, 6000] {
        for (what, a, b) in pairs(n) {
            let (x, y) = (to_big(&a), to_big(&b));
            assert_product_big(&(&x * &y), &[&x, &y], &format!("{what}: x * y"));
            if a == b {
                assert_product_big(&square(&x), &[&x, &x], &format!("{what}: square(x)"));
            }
        }
    }
}

#[test]
fn powers_of_small_signed_words() {
    for n in [4001, 4096] {
        for (what, a) in [(format!("issue n={n}"), issue_words(n)), (format!("signed n={n}"), signed_words(n, 7))] {
            let x = to_big(&a);
            assert_product_big(&x.pow(2), &[&x, &x], &format!("{what}: x.pow(2)"));
            assert_product_big(&x.pow(3), &[&x, &x, &x], &format!("{what}: x.pow(3)"));
        }
    }
}

/// x = a b + c (a b by this crate's own word NTT) divided by a 12000-word b, so that dashu's division multiplies
/// pieces above its NTT threshold: x = q b + r, 0 <= r < b (by residues), and then q = a, r = c.
#[test]
fn division_of_a_product_of_small_signed_words() {
    for (na, seed) in [12000, 24000].into_iter().flat_map(|na| (0..4).map(move |seed| (na, seed))) {
        let (a, b) = (to_big(&signed_words(na, seed)), to_big(&signed_words(12000, seed + 50)));
        let c = to_big(&signed_words(6000, seed + 90));
        let limbs = |x: &BigInt| {
            let mut v = Vec::new();
            for_each_u64_limb(x, |d| v.push(d));
            v
        };
        let x = from_limbs(false, &sagebrush_bigint::ntt::mul_words(&limbs(&a), &limbs(&b))) + &c;
        let (q, r) = x.div_rem(&b);
        assert!(r.sign() != sagebrush_bigint::Sign::Minus && r < b, "a {na} words, seed {seed}: 0 <= r < b");
        for p in PRIMES {
            let qb_r = (mulmod(big_mod(&q, p), big_mod(&b, p), p) as u128 + big_mod(&r, p) as u128) % p as u128;
            assert_eq!(big_mod(&x, p), qb_r as u64, "a {na} words, seed {seed}: x = q b + r mod {p}");
        }
        assert!(q == a && r == c, "a {na} words, seed {seed}: (a b + c) / b = a, remainder c");
        let x = -x;
        let (q2, r2) = x.div_rem(&b);
        assert!(q2 == -&q && r2 == -&r, "a {na} words, seed {seed}: the negated dividend truncates");
    }
}

/// A short side of 4001-4095 words against a long side of about 70000: this crate's NTT route declines that natively
/// (the padded transform too long for the short side), so dashu's NTT takes it, directly and through `*`.
#[test]
fn unbalanced_products_of_small_signed_words() {
    let long = signed_words(70000, 11);
    let y = to_big(&long);
    let dy = UBig::from_words(&long);
    for (i, n) in [4001, 4050, 4095].into_iter().enumerate() {
        let short = if i == 0 { issue_words(n) } else { signed_words(n, 20 + i as u64) };
        let x = to_big(&short);
        assert_product_big(&(&x * &y), &[&x, &y], &format!("short {n} x long 70001: x * y"));
        assert_product_big(&(&y * &x), &[&y, &x], &format!("long 70001 x short {n}: y * x"));
        assert_product_ubig(&(&UBig::from_words(&short) * &dy), &short, &long, &format!("dashu short {n} x long 70001"));
    }
}

/// The residue check itself sees an error of one 2^(w k) (the shape of the bug), at a few k.
#[test]
fn a_dropped_carry_changes_the_residues() {
    let (a, b) = (signed_words(64, 1), signed_words(64, 2));
    let good = UBig::from_words(&a) * UBig::from_words(&b);
    for k in [1, 17, 100] {
        let bad = &good - (UBig::ONE << (W as usize * k));
        assert!(PRIMES.iter().all(|&p| ubig_mod(&bad, p) != mulmod(words_mod(&a, p), words_mod(&b, p), p)), "k = {k}");
    }
}
