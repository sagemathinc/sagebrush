//! Dimension formulas, independent of any modular symbols presentation:
//! S_k(N, eps) by Cohen-Oesterle, E_k(N, eps) by counting eps-regular cusps,
//! and the modular symbols space M_k(Gamma0(N), eps) (sign 0) via
//! Eichler-Shimura, dim = 2 dim S_k + dim E_k (k >= 2).
//!
//! These certify the dimensions found mod ell (which can only be too
//! large): equality proves that ell is good for the presentation.  For sign
//! +1 or -1 no split formula is needed: M = M^+ (+) M^-, so
//! dim_ell M^+ + dim_ell M^- = dim M certifies both.

use crate::exact::{factor, level_data};
use crate::general::Character;

fn parity_ok(eps: &Character, k: usize) -> bool {
    eps.is_even() == (k % 2 == 0)
}

/// Cohen-Oesterle's lambda(r_p, s_p, p).
fn lambda(r: u32, s: u32, p: u64) -> u64 {
    if 2 * s <= r {
        if r % 2 == 0 {
            p.pow(r / 2) + p.pow(r / 2 - 1)
        } else {
            2 * p.pow((r - 1) / 2)
        }
    } else {
        2 * p.pow(r - s)
    }
}

/// sum of eps(x) over x mod N with f(x) = 0 mod N, as a complex number.
fn character_sum(eps: &Character, f: impl Fn(u64) -> u64) -> (f64, f64) {
    let n = eps.n;
    let mut s = (0.0, 0.0);
    for x in 0..n {
        crate::dirichlet::poll(x);
        if f(x) % n == 0 {
            let e = eps.exponent(x as i64).expect("a root of x^2+1 or x^2+x+1 is a unit");
            let t = 2.0 * std::f64::consts::PI * e as f64 / eps.order as f64;
            s.0 += t.cos();
            s.1 += t.sin();
        }
    }
    s
}

/// dim S_k(Gamma0(N), eps) for k >= 2 (Cohen-Oesterle).
pub fn dim_cusp_forms(eps: &Character, k: usize) -> u64 {
    assert!(k >= 2);
    if !parity_ok(eps, k) {
        return 0;
    }
    let n = eps.n;
    let f = eps.conductor();
    let psi = level_data(n).0 as f64;
    let lam: u64 = factor(n).iter().map(|&(p, r)| {
        let s = factor(f).iter().find(|&&(q, _)| q == p).map_or(0, |&(_, s)| s);
        lambda(r, s, p)
    }).product();
    let g4 = match k % 4 { 2 => -0.25, 0 => 0.25, _ => 0.0 };
    let g3 = match k % 3 { 2 => -1.0 / 3.0, 0 => 1.0 / 3.0, _ => 0.0 };
    let nn = n as u128;
    let s4 = if g4 != 0.0 { character_sum(eps, |x| ((x as u128 * x as u128 + 1) % nn) as u64) } else { (0.0, 0.0) };
    let s3 = if g3 != 0.0 { character_sum(eps, |x| ((x as u128 * x as u128 + x as u128 + 1) % nn) as u64) } else { (0.0, 0.0) };
    // dim S_k - dim M_{2-k}; M_0 is the constants when eps = 1.
    let m2k = if k == 2 && eps.is_trivial() { 1.0 } else { 0.0 };
    let re = (k - 1) as f64 / 12.0 * psi - 0.5 * lam as f64 + g4 * s4.0 + g3 * s3.0 + m2k;
    let im = g4 * s4.1 + g3 * s3.1;
    let d = re.round();
    assert!((re - d).abs() < 1e-6 && im.abs() < 1e-6 && d >= 0.0, "Cohen-Oesterle gave {} + {} i", re, im);
    d as u64
}

/// dim E_k(Gamma0(N), eps) for k >= 2: the number of eps-regular cusps,
/// sum over c | N of phi(gcd(c, N/c)) with cond(eps) | N / gcd(c, N/c)
/// (a cusp with denominator c is fixed by d = 1 mod N / gcd(c, N/c)),
/// less one for k = 2 and eps = 1.  It factors over the primes of N.
pub fn dim_eisenstein(eps: &Character, k: usize) -> u64 {
    assert!(k >= 2);
    if !parity_ok(eps, k) {
        return 0;
    }
    let f = factor(eps.conductor());
    let count: u64 = factor(eps.n).iter().map(|&(p, r)| {
        let s = f.iter().find(|&&(q, _)| q == p).map_or(0, |&(_, s)| s);
        (0..=r).map(|a| {
            let g = a.min(r - a);
            if g <= r - s { if g == 0 { 1 } else { p.pow(g) - p.pow(g - 1) } } else { 0 }
        }).sum::<u64>()
    }).product();
    count - (k == 2 && eps.is_trivial()) as u64
}

/// The divisors of n, increasing, from its factorization (no scan of 1..=n).
pub fn divisors(n: u64) -> Vec<u64> {
    let mut ds = vec![1u64];
    for (p, r) in factor(n) {
        let len = ds.len();
        let mut q = 1u64;
        for _ in 0..r {
            q *= p;
            for i in 0..len {
                ds.push(ds[i] * q);
            }
        }
    }
    ds.sort_unstable();
    ds
}

/// dim S_k(Gamma0(N)) for the trivial character, from N's factorization
/// alone: Cohen-Oesterle with eps = 1, where the character sums count the
/// roots of x^2 + 1 and x^2 + x + 1 mod N (all units), as level_data counts
/// them.  Equal to dim_cusp_forms(&Character::trivial(n), k) without its
/// table of N exponents and its scans of 0..N, which made level-sized
/// requests allocate before any admission (EN11c C1).
pub fn dim_cusp_forms_trivial(n: u64, k: usize) -> u128 {
    assert!(k >= 2);
    if k % 2 == 1 {
        return 0;
    }
    let f = factor(n);
    let psi = f.iter().fold(n as i128, |acc, &(p, _)| acc / p as i128 * (p as i128 + 1));
    let lam: i128 = f.iter().map(|&(p, r)| lambda(r, 0, p) as i128).product();
    let nu2: i128 = if n % 4 == 0 { 0 } else { f.iter().map(|&(p, _)| 1 + crate::exact::kronecker_minus(-1, p) as i128).product() };
    let nu3: i128 = if n % 9 == 0 { 0 } else { f.iter().map(|&(p, _)| 1 + crate::exact::kronecker_minus(-3, p) as i128).product() };
    // 12 dim = (k - 1) psi - 6 lambda + 12 g4 nu2 + 12 g3 nu3 + 12 [k = 2]
    let g4 = match k % 4 { 2 => -3, 0 => 3, _ => 0 };
    let g3 = match k % 3 { 2 => -4, 0 => 4, _ => 0 };
    let d12 = (k as i128 - 1) * psi - 6 * lam + g4 * nu2 + g3 * nu3 + if k == 2 { 12 } else { 0 };
    assert!(d12 >= 0 && d12 % 12 == 0, "Cohen-Oesterle gave {}/12", d12);
    (d12 / 12) as u128
}

/// dim E_k(Gamma0(N)) for the trivial character, from N's factorization
/// alone (dim_eisenstein with conductor 1).
pub fn dim_eisenstein_trivial(n: u64, k: usize) -> u64 {
    assert!(k >= 2);
    if k % 2 == 1 {
        return 0;
    }
    let count: u64 = factor(n).iter().map(|&(p, r)| {
        (0..=r).map(|a| {
            let g = a.min(r - a);
            if g == 0 { 1 } else { p.pow(g) - p.pow(g - 1) }
        }).sum::<u64>()
    }).product();
    count - (k == 2) as u64
}

/// dim of the sign-0 modular symbols space M_k(Gamma0(N), eps).
pub fn dim_modsym(eps: &Character, k: usize) -> u64 {
    2 * dim_cusp_forms(eps, k) + dim_eisenstein(eps, k)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::general::GeneralSpace;

    #[test]
    fn level_one_and_classical() {
        let one = Character::trivial(1);
        let s: Vec<u64> = (2..=26).step_by(2).map(|k| dim_cusp_forms(&one, k)).collect();
        assert_eq!(s, vec![0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 2, 1]);
        // Genus of X0(N) = dim S_2(N).
        for n in 1..300 {
            assert_eq!(dim_cusp_forms(&Character::trivial(n), 2), level_data(n).1, "N = {}", n);
        }
    }

    // EN11c C1: the trivial character's formulas from N's factorization
    // agree with the table versions, and divisors with a scan
    #[test]
    fn trivial_formulas_match_the_tables() {
        for n in 1..=1000u64 {
            let eps = Character::trivial(n);
            for k in 2..=8 {
                assert_eq!(dim_cusp_forms_trivial(n, k), dim_cusp_forms(&eps, k) as u128, "S N = {} k = {}", n, k);
                assert_eq!(dim_eisenstein_trivial(n, k), dim_eisenstein(&eps, k), "E N = {} k = {}", n, k);
            }
            assert_eq!(divisors(n), (1..=n).filter(|m| n % m == 0).collect::<Vec<_>>());
        }
        // a level far past any table: X0(N) of genus 1 + N/12 - ... in O(log N)
        let n = 16_493_134_047_598u64;
        assert_eq!(dim_cusp_forms_trivial(n, 2), level_data_genus(n) as u128);
        // the largest prime below 2^64, 5 mod 12: (p - 5)/12 at weight 2 and
        // (p - 1)/4 at weight 4, nu2 = 2 and nu3 = 0
        let p = 18_446_744_073_709_551_557u64;
        assert_eq!(dim_cusp_forms_trivial(p, 2), 1_537_228_672_809_129_296);
        assert_eq!(dim_cusp_forms_trivial(p, 4), 4_611_686_018_427_387_889);
        // past 2^64 at a large weight (u128: a u64 wrapped): 12 dim =
        // (k - 1)(p + 1) - 12 + 2 g4 at k = 2^31 - 2, which is 2 mod 4, so
        // g4 = -3 (and nu3 = 0)
        let k = (1usize << 31) - 2;
        let want = ((k as u128 - 1) * (p as u128 + 1) - 18) / 12;
        assert!(want > u64::MAX as u128);
        assert_eq!(dim_cusp_forms_trivial(p, k), want);
        // N = 2^40 at k = 2^30, against Sage 10.10's
        // CuspForms(Gamma0(2^40), 2^30).dimension() and the Eisenstein one
        assert_eq!(dim_cusp_forms_trivial(1 << 40, 1 << 30), 147_573_952_452_236_673_024);
        assert_eq!(dim_eisenstein_trivial(1 << 40, 1 << 30), 1_572_864);
    }

    /// level_data's genus without its scan of 1..=N (the same formula)
    fn level_data_genus(n: u64) -> u64 {
        let f = factor(n);
        let psi = f.iter().fold(n as i128, |acc, &(p, _)| acc / p as i128 * (p as i128 + 1));
        let nu2: i128 = if n % 4 == 0 { 0 } else { f.iter().map(|&(p, _)| 1 + crate::exact::kronecker_minus(-1, p) as i128).product() };
        let nu3: i128 = if n % 9 == 0 { 0 } else { f.iter().map(|&(p, _)| 1 + crate::exact::kronecker_minus(-3, p) as i128).product() };
        let cusps: i128 = divisors(n).iter().map(|&d| {
            let g = crate::p1::gcd(d, n / d);
            factor(g).iter().fold(g, |acc, &(p, _)| acc / p * (p - 1)) as i128
        }).sum();
        ((12 + psi - 3 * nu2 - 4 * nu3 - 6 * cusps) / 12) as u64
    }

    #[test]
    fn trivial_character_matches_presentations() {
        // Sign 0 and sign +-1 against the mod-ell presentations.
        for n in 1..80 {
            let eps = Character::trivial(n);
            for k in [2, 4, 6] {
                let want = dim_modsym(&eps, k) as usize;
                let d0 = GeneralSpace::new(n, k, &eps, 0).unwrap().dimension();
                let dp = GeneralSpace::new(n, k, &eps, 1).unwrap().dimension();
                let dm = GeneralSpace::new(n, k, &eps, -1).unwrap().dimension();
                assert_eq!((d0, dp + dm), (want, want), "N = {} k = {}", n, k);
            }
        }
    }
}
