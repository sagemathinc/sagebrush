//! Field selection and the short lattice vector `(T, V)`.

use super::modarith::{mulmod_u64, tonelli_shanks};
use super::u256::{kronecker_i64_u256, tonelli_shanks_u256, U256};
use sagebrush_bigint::BigInt;
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};

/// An imaginary quadratic field of class number one, with its defining
/// polynomial `f(x) = x^2 + f1*x + f0` and norm form.
#[derive(Clone, Debug)]
pub struct Field {
    /// small negative integer `r`
    pub r: i64,
    /// discriminant `D < 0`
    pub d: i64,
    /// `|r|`
    pub absr: i64,
    /// constant coefficient of `f`
    pub f0: i64,
    /// linear coefficient of `f` (0 for `D ≡ 0 mod 4`, 1 for `D ≡ 1 mod 4`)
    pub f1: i64,
    /// whether `D ≡ 0 (mod 4)`
    pub even_d: bool,
}

impl Field {
    /// Norm `N(c1 + c2*omega)` as a nonnegative integer.
    pub fn norm(&self, c1: i128, c2: i128) -> i128 {
        if self.even_d {
            c1 * c1 + (self.absr as i128) * c2 * c2
        } else {
            c1 * c1 - c1 * c2 + (self.f0 as i128) * c2 * c2
        }
    }

    /// Roots of `f(x) ≡ 0 (mod q)` for prime `q`, sorted. At most two.
    pub fn roots_mod(&self, q: u64) -> Vec<u64> {
        if q == 2 {
            let f0 = (self.f0.rem_euclid(2)) as u64;
            let f1 = (self.f1.rem_euclid(2)) as u64;
            let mut rs = Vec::with_capacity(2);
            for x in 0..2u64 {
                if (x * x + f1 * x + f0).is_multiple_of(2) {
                    rs.push(x);
                }
            }
            return rs;
        }
        if self.even_d {
            // x^2 ≡ r (mod q)
            let r_mod = (self.r as i128).rem_euclid(q as i128) as u64;
            if r_mod == 0 {
                return vec![0];
            }
            match tonelli_shanks(r_mod, q) {
                Some(s) => {
                    let s2 = q - s;
                    if s < s2 {
                        vec![s, s2]
                    } else {
                        vec![s2, s]
                    }
                }
                None => Vec::new(),
            }
        } else {
            // x^2 + x + f0 ≡ 0  <=>  (2x + 1)^2 ≡ D (mod q)
            let d_mod = (self.d as i128).rem_euclid(q as i128) as u64;
            if d_mod == 0 {
                return vec![(q - 1) / 2];
            }
            match tonelli_shanks(d_mod, q) {
                Some(s) => {
                    let inv2 = q.div_ceil(2);
                    let x1 = mulmod_u64((q - 1 + s) % q, inv2, q);
                    let x2 = mulmod_u64((2 * q - 1 - s) % q, inv2, q);
                    if x1 < x2 {
                        vec![x1, x2]
                    } else {
                        vec![x2, x1]
                    }
                }
                None => Vec::new(),
            }
        }
    }
}

/// Class-number-one discriminants, ordered by ascending `|D|`
/// (`|D| = 3, 4, 7, 8, 11, 19, 43, 67, 163`).
pub const R_LIST: [i64; 9] = [-3, -1, -7, -2, -11, -19, -43, -67, -163];

/// Choose the field with smallest `|D|` such that `(D | p) = 1`.
///
/// Includes `r = -3` (`D = -3`, 6th roots of unity) and `r = -1` (`D = -4`,
/// 4th roots of unity): for any prime `ell > 3`, every root of unity satisfies
/// `w * log_g(u) ≡ 0 (mod p-1)` with `gcd(w, ell) = 1`, so `log_g(u) ≡ 0 (mod ell)`.
pub fn choose_field(p: impl Into<U256>) -> Option<Field> {
    let p = p.into();
    for &r in &R_LIST {
        let d: i64 = if r.rem_euclid(4) == 1 { r } else { 4 * r };
        if p.rem_u64(d.unsigned_abs()) == 0 {
            continue; // p | D, ramified in a way we skip
        }
        if kronecker_i64_u256(d, p) != 1 {
            continue;
        }
        let even_d = d.rem_euclid(4) == 0;
        let (f0, f1) = if even_d {
            (-r, 0) // f = x^2 + |r|
        } else {
            ((1 - d) / 4, 1) // f = x^2 + x + (1-D)/4
        };
        return Some(Field {
            r,
            d,
            absr: r.abs(),
            f0,
            f1,
            even_d,
        });
    }
    None
}

/// A completed setup: field, a root `m` of `f` mod p, and the short vector.
#[derive(Clone, Debug)]
pub struct Setup {
    pub p: U256,
    pub field: Field,
    /// root of `f` modulo `p`
    pub m: U256,
    /// `T` (may be negative)
    pub t_coef: i128,
    /// `V` (positive)
    pub v_coef: i128,
}

fn i64_mod_u256(v: i64, p: U256) -> U256 {
    if v >= 0 {
        U256::from_u64(v as u64).rem(p)
    } else {
        let a = U256::from_u64(v.unsigned_abs()).rem(p);
        if a.is_zero() {
            U256::ZERO
        } else {
            p.wrapping_sub(a)
        }
    }
}

/// Compute `m`, a root of `f` modulo `p`.
fn root_mod_p(field: &Field, p: U256) -> Option<U256> {
    if field.even_d {
        // m^2 ≡ r (mod p)
        let rp = i64_mod_u256(field.r, p);
        let m = tonelli_shanks_u256(rp, p)?;
        let f0 = i64_mod_u256(field.f0, p);
        if m.mul_mod(m, p).add_mod(f0, p).is_zero() {
            Some(m)
        } else {
            None
        }
    } else {
        // m = (-1 + sqrt(D)) * inv(2) mod p
        let dp = i64_mod_u256(field.d, p);
        let sq = tonelli_shanks_u256(dp, p)?;
        let inv2 = U256::from_u64(2).inv_mod(p)?;
        let pm1 = p.wrapping_sub(U256::ONE);
        let num = pm1.add_mod(sq, p);
        let m = num.mul_mod(inv2, p);
        let f0 = i64_mod_u256(field.f0, p);
        let f1 = i64_mod_u256(field.f1, p);
        let eval = m
            .mul_mod(m, p)
            .add_mod(f1.mul_mod(m, p), p)
            .add_mod(f0, p);
        if eval.is_zero() {
            Some(m)
        } else {
            None
        }
    }
}

fn round_div(num: &BigInt, den: &BigInt) -> BigInt {
    // den > 0; nearest integer to num/den
    let two = BigInt::from(2);
    if num.is_negative() {
        -((&(-num) * &two + den) / (den * &two))
    } else {
        (num * &two + den) / (den * &two)
    }
}

/// Lagrange/Gauss reduction of the lattice `{(T,V) : T + V*m ≡ 0 mod p}`,
/// generated by `(p, 0)` and `(-m, 1)`. Returns the shortest vector, with
/// `V > 0` and `gcd(T, V) = 1`.
pub fn short_vector(p: impl Into<U256>, m: impl Into<U256>) -> Option<(i128, i128)> {
    let p = p.into();
    let m = m.into();
    let dot = |a: &(BigInt, BigInt), b: &(BigInt, BigInt)| &a.0 * &b.0 + &a.1 * &b.1;
    let n2 = |a: &(BigInt, BigInt)| &a.0 * &a.0 + &a.1 * &a.1;

    let mut b1 = (BigInt::from(p.to_biguint()), BigInt::zero());
    let mut b2 = (-BigInt::from(m.to_biguint()), BigInt::one());
    for _ in 0..4000 {
        if n2(&b1) > n2(&b2) {
            std::mem::swap(&mut b1, &mut b2);
        }
        let den = n2(&b1);
        if den.is_zero() {
            break;
        }
        let mu = round_div(&dot(&b1, &b2), &den);
        if mu.is_zero() {
            break;
        }
        b2 = (&b2.0 - &mu * &b1.0, &b2.1 - &mu * &b1.1);
    }
    if n2(&b1) > n2(&b2) {
        std::mem::swap(&mut b1, &mut b2);
    }
    let (mut t, mut v) = b1;
    if v.is_zero() {
        return None;
    }
    if v.is_negative() {
        t = -t;
        v = -v;
    }
    let g = t.gcd(&v);
    if !g.is_zero() && !g.is_one() {
        t /= &g;
        v /= &g;
    }
    Some((t.to_i128()?, v.to_i128()?))
}

fn i128_mod_u256(v: i128, p: U256) -> U256 {
    if v >= 0 {
        U256::from_u128(v as u128).rem(p)
    } else {
        let a = U256::from_u128(v.unsigned_abs()).rem(p);
        if a.is_zero() {
            U256::ZERO
        } else {
            p.wrapping_sub(a)
        }
    }
}

/// Build the setup for prime `p`.
pub fn build_setup(p: impl Into<U256>) -> Result<Setup, super::GsieveError> {
    use super::GsieveError;
    let p = p.into();
    let field = choose_field(p).ok_or(GsieveError::NoFieldFound)?;
    let m = root_mod_p(&field, p).ok_or(GsieveError::NoFieldFound)?;
    let (t_coef, v_coef) =
        short_vector(p, m).ok_or_else(|| GsieveError::Internal("degenerate lattice".into()))?;
    // invariant: T + V*m ≡ 0 (mod p)
    let t_mod = i128_mod_u256(t_coef, p);
    let v_mod = i128_mod_u256(v_coef, p);
    let check = t_mod.add_mod(v_mod.mul_mod(m, p), p);
    if !check.is_zero() {
        return Err(GsieveError::Internal("T + V*m != 0 mod p".into()));
    }
    Ok(Setup {
        p,
        field,
        m,
        t_coef,
        v_coef,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn field_a() {
        let f = choose_field(4294967387u64).unwrap();
        // 4294967387 ≡ 2 mod 3, 3 mod 4, so D=-3,-4 are inert; D=-7 splits.
        assert_eq!(f.r, -7);
        assert_eq!(f.d, -7);
        assert!(!f.even_d);
        // Check D=-3 and D=-4 are chosen when they split.
        assert_eq!(choose_field(4294967311u64).unwrap().d, -3); // p ≡ 1 mod 3
        assert_eq!(choose_field(4294967357u64).unwrap().d, -4); // p ≡ 2 mod 3, 1 mod 4
    }

    #[test]
    fn setup_a() {
        let s = build_setup(4294967387u64).unwrap();
        let p = 4294967387i128;
        let m = s.m.to_u128().unwrap() as i128;
        // m is a root of f(x) = x^2 + f1*x + f0 mod p
        assert_eq!(
            (m * m + s.field.f1 as i128 * m + s.field.f0 as i128).rem_euclid(p),
            0
        );
        // T + V*m ≡ 0 mod p with V > 0
        assert!(s.v_coef > 0);
        assert_eq!((s.t_coef + s.v_coef * m).rem_euclid(p), 0);
    }

    #[test]
    fn roots_mod_matches_bruteforce() {
        let primes = super::super::factorbase::primes_up_to(500, &mut super::super::tests::held()).unwrap();
        for &r in &R_LIST {
            let d: i64 = if r.rem_euclid(4) == 1 { r } else { 4 * r };
            let even_d = d.rem_euclid(4) == 0;
            let (f0, f1) = if even_d { (-r, 0) } else { ((1 - d) / 4, 1) };
            let field = Field {
                r,
                d,
                absr: r.abs(),
                f0,
                f1,
                even_d,
            };
            for &q in &primes {
                let got = field.roots_mod(q);
                let mut want = Vec::new();
                let f0q = f0.rem_euclid(q as i64) as u64;
                let f1q = f1.rem_euclid(q as i64) as u64;
                for x in 0..q {
                    if (mulmod_u64(x, x, q) + mulmod_u64(f1q, x, q) + f0q).is_multiple_of(q) {
                        want.push(x);
                    }
                }
                assert_eq!(got, want, "r={r} d={d} q={q}");
            }
        }
    }
}
