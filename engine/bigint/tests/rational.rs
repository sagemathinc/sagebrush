//! rational::{mul, add, add_assign, add_mul_assign_q, dot} give exactly num-rational's results (the same numerator
//! and denominator: reduced, positive denominator), on random fractions from one to four words, with shared and
//! coprime denominators, zeros, integers, signs, and sums that cancel to zero.

use num_traits::{One, Zero};
use sagebrush_bigint::rational::{add, add_assign, add_mul_assign_q, dot, mul};
use sagebrush_bigint::{from_limbs, BigInt, BigRational};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn int(&mut self, words: usize) -> BigInt {
        let w: Vec<u64> = (0..words)
            .map(|_| {
                let shift = self.next() % 64;
                self.next() >> shift
            })
            .collect();
        from_limbs(self.next() % 2 == 0, &w)
    }
    // (a fraction whose denominator is drawn from a few shared ones, or fresh: common factors both ways)
    fn rat(&mut self, shared: &[BigInt]) -> BigRational {
        let words = 1 + (self.next() % 4) as usize;
        let n = if self.next() % 9 == 0 { BigInt::zero() } else { self.int(words) };
        let d = match self.next() % 4 {
            0 => BigInt::one(),
            1 | 2 => shared[(self.next() % shared.len() as u64) as usize].clone(),
            _ => {
                let words = 1 + (self.next() % 3) as usize;
                let d = self.int(words);
                if d.is_zero() { BigInt::from(7) } else { d }
            }
        };
        BigRational::new(n, d)
    }
}

fn same(x: &BigRational, y: &BigRational, what: &str) {
    assert!(x.numer() == y.numer() && x.denom() == y.denom(), "{what}: {x} against num-rational's {y}");
}

#[test]
fn products_and_sums_equal_num_rational() {
    let mut rng = Rng(0x2545_f491_4f6c_dd1d);
    let shared: Vec<BigInt> = [6u64, 360, 1 << 40, 97 * 89 * 83, u64::MAX].iter().map(|&v| BigInt::from(v)).collect();
    for i in 0..4000 {
        let (a, b) = (rng.rat(&shared), rng.rat(&shared));
        same(&mul(&a, &b), &(&a * &b), &format!("case {i}: ({a}) * ({b})"));
        same(&add(&a, &b), &(&a + &b), &format!("case {i}: ({a}) + ({b})"));
        // (and its negation: the sum that cancels to zero)
        same(&add(&a, &-&a), &BigRational::zero(), &format!("case {i}: ({a}) - itself"));
        let c = rng.rat(&shared);
        let mut acc = c.clone();
        add_mul_assign_q(&mut acc, &a, &b);
        same(&acc, &(&c + &a * &b), &format!("case {i}: ({c}) + ({a})({b})"));
        let mut acc = c.clone();
        add_assign(&mut acc, &a);
        same(&acc, &(&c + &a), &format!("case {i}: ({c}) += ({a})"));
    }
}

#[test]
fn dot_products_equal_num_rational() {
    let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
    let shared: Vec<BigInt> = [12u64, 1 << 33, 1_000_000_007].iter().map(|&v| BigInt::from(v)).collect();
    for len in [0usize, 1, 2, 7, 64] {
        let a: Vec<BigRational> = (0..len).map(|_| rng.rat(&shared)).collect();
        let b: Vec<BigRational> = (0..len).map(|_| rng.rat(&shared)).collect();
        let mut expected = BigRational::zero();
        for (x, y) in a.iter().zip(&b) {
            expected += x * y;
        }
        same(&dot(&a, &b), &expected, &format!("a dot product of {len}"));
    }
}

#[test]
fn small_cases() {
    let q = |n: i64, d: i64| BigRational::new(BigInt::from(n), BigInt::from(d));
    same(&mul(&q(2, 3), &q(9, 4)), &q(3, 2), "2/3 * 9/4");
    same(&mul(&q(-2, 3), &q(3, -2)), &q(1, 1), "-2/3 * 3/-2");
    same(&mul(&q(0, 1), &q(5, 7)), &q(0, 1), "0 * 5/7");
    same(&add(&q(1, 6), &q(1, 3)), &q(1, 2), "1/6 + 1/3");
    same(&add(&q(1, 6), &q(-1, 6)), &q(0, 1), "1/6 - 1/6");
    same(&add(&q(5, 1), &q(-3, 1)), &q(2, 1), "5 - 3");
    same(&add(&q(1, 4), &q(1, 4)), &q(1, 2), "1/4 + 1/4");
    same(&add(&q(0, 1), &q(-5, 3)), &q(-5, 3), "0 + -5/3");
}

#[test]
#[should_panic(expected = "vectors of lengths 2 and 3")]
fn a_dot_product_of_different_lengths_is_refused() {
    let q = BigRational::from_integer(BigInt::from(1));
    let _ = dot(&[q.clone(), q.clone()], &[q.clone(), q.clone(), q]);
}
