//! Factor base: rational primes, degree-one prime ideals `(q, rho)`, and the
//! column layout for the linear system.

use super::held::Held;
use super::setup::Field;
use sagebrush_ledger::EngineError;
use std::collections::HashMap;

/// Sieve of Eratosthenes: all primes `<= bound`.
pub fn primes_up_to(bound: u64, held: &mut Held) -> Result<Vec<u64>, EngineError> {
    if bound < 2 {
        return Ok(Vec::new());
    }
    let n = bound as usize;
    let mut sieve = held.filled(true, n + 1)?;
    sieve[0] = false;
    sieve[1] = false;
    let mut i = 2usize;
    while i * i <= n {
        if sieve[i] {
            let mut j = i * i;
            while j <= n {
                sieve[j] = false;
                j += i;
            }
        }
        i += 1;
    }
    let mut primes = held.vec(sieve.iter().filter(|&&is| is).count())?;
    primes.extend((2..=n).filter(|&k| sieve[k]).map(|k| k as u64));
    held.drop_vec(sieve);
    Ok(primes)
}

/// Precomputed exact-divisibility constants (Granlund–Montgomery) for a prime `q`.
///
/// For odd `q` and any unsigned integer `x`, `q | x` iff `x.wrapping_mul(inv) <= max_quot`,
/// in which case that product equals `x / q` with zero hardware divisions.
#[derive(Clone, Copy, Debug)]
pub struct DivMagic {
    pub q: u64,
    pub inv64: u64,
    pub max_quot64: u64,
    pub inv128: u128,
    pub max_quot128: u128,
}

impl DivMagic {
    pub fn new(q: u64) -> Self {
        if q == 2 {
            return DivMagic {
                q: 2,
                inv64: 0,
                max_quot64: 0,
                inv128: 0,
                max_quot128: 0,
            };
        }
        let mut inv64 = 1u64;
        for _ in 0..6 {
            inv64 = inv64.wrapping_mul(2u64.wrapping_sub(q.wrapping_mul(inv64)));
        }
        let q128 = q as u128;
        let i0 = inv64 as u128;
        let inv128 = i0.wrapping_mul(2u128.wrapping_sub(q128.wrapping_mul(i0)));
        DivMagic {
            q,
            inv64,
            max_quot64: u64::MAX / q,
            inv128,
            max_quot128: u128::MAX / q128,
        }
    }
}

/// A prime `q` that splits or ramifies in the field, together with its root(s)
/// and column index(es) in the linear system.
#[derive(Clone, Copy, Debug)]
pub struct AlgPrime {
    pub magic: DivMagic,
    /// Rational column index of `q` (if `q <= b_rat`).
    pub rat_col: Option<usize>,
    /// Number of roots mod `q`: 1 (ramified) or 2 (split).
    pub n_roots: u8,
    pub rho0: u64,
    /// Column index of `(q, rho0)` (`>= nr`).
    pub col0: usize,
    pub rho1: u64,
    /// Column index of `(q, rho1)` (`>= nr`), valid when `n_roots == 2`.
    pub col1: usize,
}

/// Column layout and indices.
///
/// Columns: `[rational primes] [ideals] [V] [MinusOne]`.
#[derive(Clone, Debug)]
pub struct FactorBase {
    pub b_rat: u64,
    pub b_alg: u64,
    pub rational: Vec<u64>,
    pub rat_magic: Vec<DivMagic>,
    pub rat_index: HashMap<u64, usize>,
    /// `(q, rho)` pairs, `rho` a root of `f` mod `q`
    pub ideals: Vec<(u64, u64)>,
    pub ideal_index: HashMap<(u64, u64), usize>,
    /// Split and ramified primes `<= b_alg` with precomputed divisibility and columns.
    pub alg_primes: Vec<AlgPrime>,
    pub nr: usize,
    pub ni: usize,
    pub col_v: usize,
    pub col_minus_one: usize,
    pub ncol: usize,
}

impl FactorBase {
    pub fn build(field: &Field, b_rat: u64, b_alg: u64, held: &mut Held) -> Result<FactorBase, EngineError> {
        let rational = primes_up_to(b_rat, held)?;
        let nr = rational.len();
        let mut rat_magic: Vec<DivMagic> = held.vec(nr)?;
        rat_magic.extend(rational.iter().map(|&q| DivMagic::new(q)));
        let mut rat_index: HashMap<u64, usize> = held.map(nr)?;
        rat_index.extend(rational.iter().enumerate().map(|(i, &q)| (q, i)));

        // (the roots first, so that the ideals' vectors are made at their size)
        let alg_list = primes_up_to(b_alg, held)?;
        let mut roots: Vec<(u8, u64, u64)> = held.vec(alg_list.len())?;
        let (mut ni, mut na) = (0usize, 0usize);
        for &q in &alg_list {
            let r = field.roots_mod(q);
            roots.push((r.len() as u8, r.first().copied().unwrap_or(0), r.get(1).copied().unwrap_or(0)));
            ni += r.len();
            na += usize::from(!r.is_empty());
        }
        let mut ideals: Vec<(u64, u64)> = held.vec(ni)?;
        let mut ideal_index: HashMap<(u64, u64), usize> = held.map(ni)?;
        let mut alg_primes: Vec<AlgPrime> = held.vec(na)?;
        for (&q, &(n_roots, rho0, rho1)) in alg_list.iter().zip(&roots) {
            if n_roots == 0 {
                continue;
            }
            let rat_col = rat_index.get(&q).copied();
            let magic = rat_col.map(|c| rat_magic[c]).unwrap_or_else(|| DivMagic::new(q));
            let col0 = nr + ideals.len();
            ideal_index.insert((q, rho0), ideals.len());
            ideals.push((q, rho0));
            let col1 = if n_roots == 2 {
                ideal_index.insert((q, rho1), ideals.len());
                ideals.push((q, rho1));
                col0 + 1
            } else {
                0
            };
            alg_primes.push(AlgPrime { magic, rat_col, n_roots, rho0, col0, rho1, col1 });
        }
        held.drop_vec(roots);
        held.drop_vec(alg_list);
        let col_v = nr + ni;
        let col_minus_one = nr + ni + 1;
        let ncol = nr + ni + 2;
        Ok(FactorBase {
            b_rat,
            b_alg,
            rational,
            rat_magic,
            rat_index,
            ideals,
            ideal_index,
            alg_primes,
            nr,
            ni,
            col_v,
            col_minus_one,
            ncol,
        })
    }

    /// Column index of a rational prime (if in the base).
    pub fn rational_col(&self, q: u64) -> Option<usize> {
        self.rat_index.get(&q).copied()
    }

    /// Column index of an ideal `(q, rho)` (if in the base).
    pub fn ideal_col(&self, q: u64, rho: u64) -> Option<usize> {
        self.ideal_index.get(&(q, rho)).map(|&i| self.nr + i)
    }

    /// Number of independent unknowns after substituting split-prime triples
    /// `log(q, rho1) = log(q) - log(q, rho0)`.
    pub fn indep_cols(&self) -> usize {
        let n_split = self
            .alg_primes
            .iter()
            .filter(|ap| ap.n_roots == 2 && ap.rat_col.is_some())
            .count();
        self.ncol.saturating_sub(n_split + 1) // MinusOne column is unused mod odd ell
    }

    /// The rational prime a given column refers to, if it is a rational column.
    pub fn col_to_rational(&self, col: usize) -> Option<u64> {
        if col < self.nr {
            Some(self.rational[col])
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::setup::choose_field;

    #[test]
    fn primes() {
        let mut held = super::super::tests::held();
        assert_eq!(primes_up_to(10, &mut held).unwrap(), vec![2, 3, 5, 7]);
        assert_eq!(primes_up_to(1, &mut held).unwrap(), Vec::<u64>::new());
        assert_eq!(primes_up_to(2, &mut held).unwrap(), vec![2]);
    }

    #[test]
    fn base_build() {
        let mut held = super::super::tests::held();
        let f = choose_field(4294967387u64).unwrap(); // D=-7, f=x^2+x+2
        let fb = FactorBase::build(&f, 50, 50, &mut held).unwrap();
        // 2 splits in D=-7 (roots 0, 1); 7 is ramified (root 3); 3 is inert.
        assert_eq!(f.roots_mod(2), vec![0, 1]);
        assert_eq!(f.roots_mod(3), Vec::<u64>::new());
        assert_eq!(f.roots_mod(7), vec![3]);
        assert!(fb.rational_col(2).is_some());
        assert!(fb.ideal_col(2, 0).is_some());
        assert!(fb.ideal_col(2, 1).is_some());
        assert!(fb.ideal_col(7, 3).is_some());
        // the columns: the rational primes, the ideals, V and -1
        assert_eq!((fb.nr, fb.ncol), (15, 15 + fb.ni + 2));
        for ap in &fb.alg_primes {
            assert_eq!(fb.ideal_col(ap.magic.q, ap.rho0), Some(ap.col0));
            if ap.n_roots == 2 {
                assert_eq!(fb.ideal_col(ap.magic.q, ap.rho1), Some(ap.col1));
            }
        }
    }
}
