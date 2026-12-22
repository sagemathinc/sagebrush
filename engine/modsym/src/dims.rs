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

/// The values eps(x) over the x mod N with f(x) = 0 mod N, exactly: as
/// counts by exponent e, eps(x) = zeta^e with zeta = exp(2 pi i / order)
/// and 0 <= e < order.  The scan over the level polls Stop.
fn character_values(eps: &Character, f: impl Fn(u64) -> u64) -> Vec<(u64, i128)> {
    let n = eps.n;
    let mut counts: std::collections::BTreeMap<u64, i128> = std::collections::BTreeMap::new();
    for x in 0..n {
        if x & 0xfff == 0 {
            sagebrush_interrupt::check();
        }
        if f(x) % n == 0 {
            let e = eps.exponent(x as i64).expect("a root of x^2+1 or x^2+x+1 is a unit");
            *counts.entry(e as u64 % eps.order).or_insert(0) += 1;
        }
    }
    counts.into_iter().collect()
}

// Why the character sums are exact integers (no floating point needed).
// S4 = sum of eps(x) over the roots of x^2 + 1 mod N enters only for k even
// (g4 = 0 for k odd), when eps is even (parity_ok): eps(x)^2 = eps(x^2) =
// eps(-1) = 1, so each eps(x) is +1 or -1 and S4 is an integer.  S3 = sum of
// eps(x) over the roots of x^2 + x + 1 mod N: x^3 - 1 = (x - 1)(x^2 + x + 1)
// = 0, so eps(x) is a cube root of unity; with x, its inverse x^2 = -1 - x is
// a root too, with the conjugate value (x = x^2 only for x = 1, value 1), so
// S3 is real, 1 for each value 1 and -1/2 for each primitive cube root:
// 2 S3 is an integer.  In 12 dim, 12 g4 S4 = (+-3 or 0) S4 and 12 g3 S3 =
// (+-2 or 0) 2 S3, so the whole formula is in integers and the division by
// 12 is exact.  The asserts below check these structural facts.

/// S4, the sum of eps(x) over the roots x of x^2 + 1 mod N, eps even.
fn sum_over_i(eps: &Character, vals: &[(u64, i128)]) -> i128 {
    let o = eps.order;
    vals.iter().map(|&(e, c)| {
        assert!(2 * e % o == 0, "eps(x)^2 = eps(-1) = 1 at a root of x^2 + 1");
        if e == 0 { c } else { -c }
    }).sum()
}

/// 2 S3, twice the sum of eps(x) over the roots x of x^2 + x + 1 mod N.
fn twice_sum_over_omega(eps: &Character, vals: &[(u64, i128)]) -> i128 {
    let o = eps.order;
    let (mut re2, mut im) = (0i128, 0i128);
    for &(e, c) in vals {
        assert!(3 * e % o == 0, "eps(x)^3 = 1 at a root of x^2 + x + 1");
        if e == 0 {
            re2 += 2 * c;
        } else {
            // zeta_3 (3 e = o) or zeta_3^2 (3 e = 2 o): real part -1/2
            re2 -= c;
            im += if 3 * e == o { c } else { -c };
        }
    }
    assert_eq!(im, 0, "the values at the roots of x^2 + x + 1 pair off into conjugates");
    re2
}

/// dim S_k(Gamma0(N), eps) for k >= 2 (Cohen-Oesterle).
pub fn dim_cusp_forms(eps: &Character, k: usize) -> u64 {
    assert!(k >= 2);
    if !parity_ok(eps, k) {
        return 0;
    }
    let n = eps.n;
    let f = eps.conductor();
    let psi = level_data(n).0 as i128;
    let lam: u64 = factor(n).iter().map(|&(p, r)| {
        let s = factor(f).iter().find(|&&(q, _)| q == p).map_or(0, |&(_, s)| s);
        lambda(r, s, p)
    }).product();
    // 12 g4 and 12 g3 / 2, so that 12 (g4 S4 + g3 S3) = t4 S4 + t3 (2 S3)
    let t4: i128 = match k % 4 { 2 => -3, 0 => 3, _ => 0 };
    let t3: i128 = match k % 3 { 2 => -2, 0 => 2, _ => 0 };
    let nn = n as u128;
    let s4 = if t4 != 0 { sum_over_i(eps, &character_values(eps, |x| ((x as u128 * x as u128 + 1) % nn) as u64)) } else { 0 };
    let s3 = if t3 != 0 { twice_sum_over_omega(eps, &character_values(eps, |x| ((x as u128 * x as u128 + x as u128 + 1) % nn) as u64)) } else { 0 };
    // dim S_k - dim M_{2-k}; M_0 is the constants when eps = 1.  Exactly,
    // 12 d = (k - 1) psi - 6 lam + t4 S4 + t3 (2 S3) + 12 m2k, all in
    // integers (see the comment above sum_over_i).
    let m2k: i128 = if k == 2 && eps.is_trivial() { 1 } else { 0 };
    let num = (k as i128 - 1) * psi + t4 * s4 + t3 * s3 - 6 * lam as i128 + 12 * m2k;
    assert!(num >= 0 && num % 12 == 0, "Cohen-Oesterle gave {}/12", num);
    (num / 12) as u64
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

/// dim of the sign-0 modular symbols space M_k(Gamma0(N), eps).
pub fn dim_modsym(eps: &Character, k: usize) -> u64 {
    2 * dim_cusp_forms(eps, k) + dim_eisenstein(eps, k)
}

#[cfg(test)]
mod tests {

    #[test]
    fn large_weight_is_exact() {
        // the main term past 2^53 / 12 (doubles lost its units and the
        // check panicked): Sage 10.10, Gamma0(49).dimension_cusp_forms(2^31 - 2)
        assert_eq!(dim_cusp_forms(&Character::trivial(49), 2147483646), 10021590340);
        assert_eq!(dim_cusp_forms(&Character::trivial(11), (1 << 31) - 1), 0);
    }
    use super::*;
    use crate::general::GeneralSpace;

    /// The floating-point Cohen-Oesterle that dim_cusp_forms replaced (the
    /// character sums as complex doubles, rounded), as a reference.
    fn dim_cusp_forms_f64(eps: &Character, k: usize) -> u64 {
        if !parity_ok(eps, k) {
            return 0;
        }
        let n = eps.n;
        let sum = |f: &dyn Fn(u64) -> u64| {
            let mut s = (0.0f64, 0.0f64);
            for x in 0..n {
                if f(x) % n == 0 {
                    let e = eps.exponent(x as i64).unwrap();
                    let t = 2.0 * std::f64::consts::PI * e as f64 / eps.order as f64;
                    s.0 += t.cos();
                    s.1 += t.sin();
                }
            }
            s
        };
        let f = eps.conductor();
        let psi = level_data(n).0 as i128;
        let lam: u64 = factor(n).iter().map(|&(p, r)| {
            let s = factor(f).iter().find(|&&(q, _)| q == p).map_or(0, |&(_, s)| s);
            lambda(r, s, p)
        }).product();
        let g4 = match k % 4 { 2 => -0.25, 0 => 0.25, _ => 0.0 };
        let g3 = match k % 3 { 2 => -1.0 / 3.0, 0 => 1.0 / 3.0, _ => 0.0 };
        let nn = n as u128;
        let s4 = sum(&|x| ((x as u128 * x as u128 + 1) % nn) as u64);
        let s3 = sum(&|x| ((x as u128 * x as u128 + x as u128 + 1) % nn) as u64);
        let m2k: i128 = if k == 2 && eps.is_trivial() { 1 } else { 0 };
        let small = 12.0 * (g4 * s4.0 + g3 * s3.0);
        let im = g4 * s4.1 + g3 * s3.1;
        let t = small.round();
        assert!((small - t).abs() < 1e-6 && im.abs() < 1e-6);
        let num = (k as i128 - 1) * psi + t as i128 - 6 * lam as i128 + 12 * m2k;
        assert!(num >= 0 && num % 12 == 0);
        (num / 12) as u64
    }

    /// Generators of (Z/N)^* with their orders, one per odd prime power
    /// (its least primitive root) and -1, 5 for 2^r, lifted by CRT to be
    /// 1 at the other primes (Sage's Integers(N).unit_gens() convention).
    fn unit_gens(n: u64) -> Vec<(u64, u64)> {
        let mut out = vec![];
        for (p, r) in factor(n) {
            let q = p.pow(r);
            let m = n / q;
            // x = a mod q, 1 mod m
            let lift = |a: u64| (0..q).map(|t| 1 + t * m).find(|&x| x % q == a % q).unwrap() % n.max(1);
            let ord = |a: u64| (1..=q).find(|&j| crate::general::powmod(a, j, q) == 1).unwrap();
            if p == 2 {
                if r >= 2 {
                    out.push((lift(q - 1), 2));
                }
                if r >= 3 {
                    out.push((lift(5), q / 4));
                }
            } else {
                let phi = q / p * (p - 1);
                let g = (2..q).find(|&a| a % p != 0 && ord(a) == phi).unwrap();
                out.push((lift(g), phi));
            }
        }
        out
    }

    /// The character with eps(g_i) = zeta_order^a[i] on the generators.
    fn char_on_gens(n: u64, gens: &[(u64, u64)], order: u64, a: &[u64]) -> Character {
        let mut exps = vec![u32::MAX; n as usize];
        let mut elts = vec![(1 % n, 0u64)];
        for (&(g, og), &ai) in gens.iter().zip(a) {
            let mut next = vec![];
            for &(x, e) in &elts {
                let (mut y, mut f) = (x, e);
                for _ in 0..og {
                    next.push((y, f));
                    y = y * g % n;
                    f = (f + ai) % order;
                }
            }
            elts = next;
        }
        for (x, e) in elts {
            exps[x as usize] = e as u32;
        }
        Character::from_exponents(n, order, exps).unwrap()
    }

    fn lcm(a: u64, b: u64) -> u64 {
        a / crate::p1::gcd(a, b) * b
    }

    /// Every Dirichlet character mod N, with values in the order-th roots of
    /// unity, order = the exponent of (Z/N)^* (often above the exact order).
    fn all_characters(n: u64) -> Vec<Character> {
        let gens = unit_gens(n);
        let order = gens.iter().fold(1, |l, &(_, o)| lcm(l, o));
        let mut tuples: Vec<Vec<u64>> = vec![vec![]];
        for &(_, og) in &gens {
            tuples = tuples.into_iter().flat_map(|t| (0..og).map(move |j| {
                let mut t = t.clone();
                t.push(j * (order / og));
                t
            })).collect();
        }
        tuples.iter().map(|a| char_on_gens(n, &gens, order, a)).collect()
    }

    /// The exact sums agree with the floating-point ones (exact at these
    /// sizes) on every character mod N <= 90 and weights 2..=17.
    #[test]
    fn exact_sums_match_floating_point() {
        let mut count = 0;
        for n in 1..=90 {
            let chars = all_characters(n);
            let phi = (1..=n).filter(|&m| crate::p1::gcd(m, n) == 1).count();
            assert_eq!(chars.len(), phi, "N = {}", n);
            for eps in &chars {
                for k in 2..=17 {
                    assert_eq!(dim_cusp_forms(eps, k), dim_cusp_forms_f64(eps, k), "N = {} k = {} eps = {:?}", n, k, eps);
                    count += 1;
                }
            }
        }
        assert!(count > 30000, "{}", count);
    }

    /// Sage 10.10: for eps in DirichletGroup(N, CyclotomicField(order)) with
    /// eps(g_i) = zeta^a_i on the generators g_i of unit_gens (listed),
    /// CuspForms(eps, k).dimension().
    const SAGE_CASES: [(u64, u64, &[u64], &[u64], &[(usize, u64)]); 6] = [
        (481, 36, &[223, 261], &[3, 1], &[(2, 42), (4, 131), (6, 220), (8, 308), (10, 397), (12, 486), (14, 574)]),
        (481, 36, &[223, 261], &[3, 0], &[(3, 86), (5, 176), (7, 264), (9, 352), (11, 442), (13, 530)]),
        (1729, 36, &[248, 1198, 1275], &[6, 3, 2], &[(3, 369), (5, 743), (7, 1116), (9, 1489)]),
        (1729, 36, &[248, 1198, 1275], &[6, 3, 4], &[(2, 183), (4, 556), (6, 929), (8, 1303)]),
        (1105, 48, &[222, 171, 326], &[12, 4, 6], &[(2, 122), (4, 374), (6, 626), (12, 1382)]),
        (1105, 48, &[222, 171, 326], &[12, 4, 3], &[(3, 248), (5, 500), (7, 752)]),
    ];

    /// Higher levels and character orders, with many roots of x^2 + 1 and
    /// x^2 + x + 1 (8 of each at the levels with three primes = 1 mod 4 or
    /// 1 mod 3): against Sage 10.10's CuspForms(eps, k).dimension() (eps
    /// matched by its values on the generators above) and against the
    /// modular symbols: dim M_k(eps) = 2 dim S_k + dim E_k.
    #[test]
    fn high_order_characters_exact() {
        for &(n, order, g, a, dims) in &SAGE_CASES {
            let gens = unit_gens(n);
            assert_eq!(gens.iter().map(|&(x, _)| x).collect::<Vec<_>>(), g.to_vec(), "N = {}", n);
            let eps = char_on_gens(n, &gens, order, a);
            for &(k, want) in dims {
                assert_eq!(dim_cusp_forms(&eps, k), want, "N = {} a = {:?} k = {}", n, a, k);
                assert_eq!(dim_cusp_forms_f64(&eps, k), want, "N = {} a = {:?} k = {}", n, a, k);
            }
        }
        // the modular symbols' count, at the smaller weights
        for &(n, order, _, a, dims) in &SAGE_CASES {
            let eps = char_on_gens(n, &unit_gens(n), order, a);
            for &(k, _) in dims.iter().filter(|&&(k, _)| k <= 4) {
                let d = GeneralSpace::new(n, k, &eps, 0).unwrap().dimension();
                assert_eq!(d as u64, dim_modsym(&eps, k), "N = {} a = {:?} k = {}", n, a, k);
            }
        }
    }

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
