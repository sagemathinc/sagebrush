//! Galois groups of irreducible polynomials over Q, of degree 1..13, 17, 19 or 23, as
//! transitive groups nTk in the standard numbering (clean-room, MIT OR
//! Apache-2.0; PARI, Magma and GAP were used only as oracles for testing).
//!
//! The method (Stauduhar's descent with p-adic roots, as in Geissler and
//! Klueners, "Galois group computation for rational polynomials", J.
//! Symbolic Comput. 30 (2000), and Fieker and Klueners, "Computation of
//! Galois groups of rational polynomials", LMS J. Comput. Math. 17 (2014)):
//!
//! 1. The cycle types of Frobenius elements: for primes p not dividing the
//!    discriminant, the degrees of the factors of f mod p form the cycle
//!    type of an element of Gal(f) (Dedekind).  With the parity of Gal(f)
//!    (is the discriminant a square?) this leaves the candidates: the
//!    transitive groups having all those cycle types and that parity.
//!    Gal(f) is one of them; if only one is left, that is the answer.
//! 2. Otherwise descend from G = Sym(n) or Alt(n): the roots of f are
//!    computed p-adically, in the unramified extension of Q_p of degree D
//!    (the lcm of the factor degrees mod p), so that the Frobenius acts on
//!    them as a known permutation.  For each maximal transitive subgroup K
//!    of G (from our tables) whose type is a candidate, a polynomial F in n
//!    variables with stabilizer K in G (a K-orbit sum of a monomial) is
//!    evaluated at the roots permuted by representatives s of the cosets
//!    sK of K in G.  Gal(f) <= s K s^-1 forces the value to be a rational
//!    integer of known size, so a value that is not one rules out that
//!    conjugate, rigorously.  Only cosets fixed by the Frobenius can work
//!    ("short cosets").  If some value is an integer (and differs from the
//!    other values), Gal(f) <= s K s^-1: renumber the roots and continue
//!    with G = K.  If no maximal subgroup takes it, Gal(f) = G.
//!    Repeated values are separated by a Tschirnhausen transformation.
//!    For a huge index (A23 over M23: 1.3e15) the Frobenius-fixed cosets
//!    are found through a Sylow subgroup: if a power pi' of the Frobenius
//!    has prime order q and q^2 does not divide |K|, the cosets s K with
//!    s^-1 pi' s in K all come from one subgroup <k0> of order q of K.
//!    The prime is chosen for cheap arithmetic (small unramified degree D)
//!    in small degrees, and for a small short coset search in large ones.
//!
//! `proven` is true when the result is rigorous: when the cycle types alone
//! decide, when the descent took no step (each candidate subgroup ruled out
//! by non-integral values), or when a certificate (cert.rs) built from the
//! descent (prove.rs) is accepted by the independent checker (check.rs),
//! which re-derives every claim from f with exact arithmetic: for a step of
//! small index, that the value is an integer (a norm bound with the p-adic
//! precision raised accordingly) and differs from the values at all other
//! cosets.  With Proof::WhenCheap, also when the descent proved each of its
//! steps so itself, where that is cheap (as before certificates): the
//! fallback when the certificate is over its budget or fails.
//! A step of huge index (A23 over M23) is certified by an exact algebraic
//! object of small degree instead of a p-adic value: for a K-orbit B of
//! k-sets of roots that G does not preserve (the 253 heptads of S(4,7,23)),
//! a polynomial h in Z[y] of degree |B| (built as prod_{S in B} (y - sum_{i
//! in S} T(r_i))) and the factorization of f over Q[y]/(h) into a factor of
//! degree k and its cofactor, whose roots alpha_S the checker matches with
//! the sets S p-adically (the factor at alpha_S is prod_{i in S} (x - r_i));
//! then Gal(f) permutes B, so Gal(f) <= Stab_G(B) = K.
//! The lower bound rules out each maximal subgroup of the result by a
//! Frobenius cycle type, the discriminant, or non-integral invariant values.
//! With Proof::WhenCheap a certificate is built when the descent took a
//! step, within a work budget of WHEN_CHEAP_FACTOR times the descent's own
//! (meter.rs; if it is over the budget or fails, the descent's own proofs of
//! its steps, else unproven); Proof::Always always builds and checks one
//! (again with the steps' integral values if the first fails), or returns
//! an error; Proof::Never gives the descent's answer, unproven beyond the
//! cycle types (48 bits of p-adic precision beyond the bound for each step;
//! no probability bound is claimed), like Magma's GaloisGroup before
//! GaloisProof.

pub mod cert;
pub mod check;
pub mod fq;
mod kron;
mod meter;
mod prove;
pub mod tables;
pub mod zq;

pub use prove::{find_structure_seed, force_orbit_steps};

use fq::{El, Fq};
use num_integer::Integer;
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::{div_exact, sub_mul_assign, BigInt};
use sagebrush_group::{Group, Perm};
use std::collections::{HashMap, HashSet};
use tables::{transitive_groups, TGroup};
use zq::{Elt, Zq};

#[derive(Clone, Debug)]
pub struct GaloisGroup {
    pub degree: usize,
    /// k, for the transitive group nTk
    pub number: usize,
    pub order: u128,
    pub name: String,
    pub proven: bool,
    /// what was done, step by step
    pub log: Vec<String>,
    /// the certificate that proves the result (cert.rs), when one was built:
    /// with `Proof::Always`, and with `Proof::WhenCheap` when a step of the
    /// descent was not proven otherwise and the certificate was within its
    /// budget; it has been accepted by the independent checker (check.rs)
    pub certificate: Option<cert::Certificate>,
}

impl GaloisGroup {
    pub fn label(&self) -> String {
        format!("{}T{}", self.degree, self.number)
    }
}

// ------------------------------------------------------------ permutations as functions

/// a o b: i -> a(b(i))
fn comp(a: &Perm, b: &Perm) -> Perm {
    b.mul(a)
}

/// x^-1 o h o x
fn conjf(h: &Perm, x: &Perm) -> Perm {
    comp(&x.inv(), &comp(h, x))
}

/// For a permutation of cycle type t: the least |C(pi^(o/q))| (q - 1) over
/// the primes q dividing its order o, the size of the short coset search
/// through a power of prime order.
fn sylow_cost(t: &[usize]) -> f64 {
    let o = t.iter().fold(1usize, |a, &b| num_integer::Integer::lcm(&a, &b));
    let mut best = f64::INFINITY;
    for q in (2..=o).filter(|&q| o % q == 0 && (2..q).take_while(|x| x * x <= q).all(|x| q % x != 0)) {
        let e = o / q;
        // a cycle of length l splits into gcd(l, e) cycles of length l / gcd(l, e)
        let mut u: Vec<usize> = vec![];
        for &l in t {
            let g = num_integer::Integer::gcd(&l, &e);
            u.extend(std::iter::repeat(l / g).take(g));
        }
        best = best.min(centralizer_order(&u) * (q - 1) as f64);
    }
    best
}

fn centralizer_order(t: &[usize]) -> f64 {
    let mut mult: HashMap<usize, u32> = HashMap::new();
    for &l in t {
        *mult.entry(l).or_default() += 1;
    }
    mult.iter().map(|(&l, &m)| (l as f64).powi(m as i32) * (1..=m).map(|i| i as f64).product::<f64>()).product()
}

// ------------------------------------------------------------ integers

/// The determinant of an integer matrix (Bareiss).
fn det(mut a: Vec<Vec<BigInt>>) -> BigInt {
    let n = a.len();
    let mut sign = BigInt::one();
    let mut prev = BigInt::one();
    for k in 0..n {
        if a[k][k].is_zero() {
            match (k + 1..n).find(|&i| !a[i][k].is_zero()) {
                Some(i) => {
                    a.swap(i, k);
                    sign = -sign;
                }
                None => return BigInt::zero(),
            }
        }
        // (each entry: two products and a division, at about the pivot's size)
        let w = meter::limbs_of(a[k][k].bits());
        meter::products(3 * ((n - k - 1) * (n - k - 1)) as u64, w, w);
        for i in k + 1..n {
            for j in k + 1..n {
                // (the minor in one buffer, divided exactly by the last pivot into it)
                let mut v = &a[i][j] * &a[k][k];
                sub_mul_assign(&mut v, &a[i][k], &a[k][j]);
                a[i][j] = div_exact(v, &prev);
            }
        }
        prev = a[k][k].clone();
    }
    sign * &a[n - 1][n - 1]
}

/// The discriminant of a monic polynomial: (-1)^(n(n-1)/2) Res(f, f').
pub fn discriminant(f: &[BigInt]) -> BigInt {
    let n = f.len() - 1;
    if n < 1 {
        return BigInt::zero();
    }
    if n == 1 {
        return BigInt::one();
    }
    let df: Vec<BigInt> = f.iter().enumerate().skip(1).map(|(i, c)| c * BigInt::from(i as u64)).collect();
    let size = 2 * n - 1;
    let mut s = vec![vec![BigInt::zero(); size]; size];
    // rows: n-1 shifts of f, n shifts of f' (coefficients highest first)
    for r in 0..n - 1 {
        for (i, c) in f.iter().rev().enumerate() {
            s[r][r + i] = c.clone();
        }
    }
    for r in 0..n {
        for (i, c) in df.iter().rev().enumerate() {
            s[n - 1 + r][r + i] = c.clone();
        }
    }
    let res = det(s);
    if (n * (n - 1) / 2) % 2 == 1 {
        -res
    } else {
        res
    }
}

fn is_square(d: &BigInt) -> bool {
    if d.is_negative() {
        return false;
    }
    let r = d.sqrt();
    &(&r * &r) == d
}

/// log2 of an upper bound for |a|.
fn log2_bound(a: &BigInt) -> f64 {
    if a.is_zero() {
        f64::NEG_INFINITY
    } else {
        a.abs().bits() as f64
    }
}

/// log2 of Fujiwara's bound on the absolute values of the roots of a monic f.
fn root_bound_log2(f: &[BigInt]) -> f64 {
    let n = f.len() - 1;
    // Fujiwara: 2 max |a_{n-i}|^(1/i) (with |a_0 / 2|^(1/n))
    let mut m = f64::NEG_INFINITY;
    for i in 1..=n {
        let mut l = log2_bound(&f[n - i]);
        if i == n {
            l -= 1.0;
        }
        m = m.max(l / i as f64);
    }
    let fujiwara = 1.0 + m.max(0.0);
    // Cauchy: the positive root rho of x^n = sum |a_i| x^i (every root has
    // |z| <= rho), found by bisection on log2 x; often half of Fujiwara's.
    let la: Vec<f64> = f[..n].iter().map(|c| if c.is_zero() { f64::NEG_INFINITY } else { num_traits::ToPrimitive::to_f64(&c.abs()).unwrap_or(f64::MAX).log2() }).collect();
    // g(t) = sum |a_i| 2^((i - n) t) - 1, decreasing in t
    let g = |t: f64| la.iter().enumerate().map(|(i, &l)| (l + (i as f64 - n as f64) * t).exp2()).sum::<f64>() - 1.0;
    let (mut lo, mut hi) = (-60.0f64, fujiwara);
    if g(hi) > 0.0 {
        return fujiwara;
    }
    for _ in 0..80 {
        let mid = (lo + hi) / 2.0;
        if g(mid) > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    // a margin for the rounding of the f64 evaluation
    (hi + 1e-6).min(fujiwara).max(0.0)
}

fn primes_from(mut p: u64) -> impl Iterator<Item = u64> {
    std::iter::from_fn(move || {
        loop {
            p += 1;
            if p > 2 && (2..).take_while(|d| d * d <= p).all(|d| p % d != 0) {
                return Some(p);
            }
        }
    })
}

// ------------------------------------------------------------ invariants

/// F = the sum of a K-orbit of monomials prod x_i^e_i (terms), or, if
/// `diffs` is not empty, F = prod (sum_{a in U} x_a - sum_{b in V} x_b) over
/// its atoms (U, V): differences of roots or of block sums.
#[derive(Clone, Debug)]
struct Invariant {
    terms: Vec<Vec<(u8, u8)>>,
    degree: u32,
    max_exp: u8,
    diffs: Vec<Atom>,
    /// for a product: one atom of each K-orbit in it
    seeds: Vec<Atom>,
}

/// A linear form sum_U x - sum_V x, U and V disjoint sorted point sets.
type Atom = (Vec<u8>, Vec<u8>);

impl Invariant {
    /// A short description from which `rebuild` recovers the invariant:
    /// "m p^e p^e ..." (the K-orbit sum of a monomial) or "p U/V U/V ..."
    /// (the product over the K-orbits of these atoms), points 1-based.
    pub fn seed(&self) -> String {
        let pts = |u: &[u8]| u.iter().map(|x| (x + 1).to_string()).collect::<Vec<_>>().join(".");
        if self.diffs.is_empty() {
            format!("m {}", self.terms[0].iter().map(|(i, e)| format!("{}^{}", i + 1, e)).collect::<Vec<_>>().join(" "))
        } else {
            format!("p {}", self.seeds.iter().map(|(u, v)| format!("{}/{}", pts(u), pts(v))).collect::<Vec<_>>().join(" "))
        }
    }

    /// The invariant described by `seed` (see there) for the group K.
    fn rebuild(seed: &str, k: &Group) -> Option<Invariant> {
        let mut it = seed.split_whitespace();
        let kind = it.next()?;
        let pts = |s: &str| -> Option<Vec<u8>> { s.split('.').map(|x| x.parse::<u8>().ok().map(|v| v - 1)).collect() };
        match kind {
            "m" => {
                let mut m: Vec<(u8, u8)> = it
                    .map(|w| {
                        let (i, e) = w.split_once('^')?;
                        Some((i.parse::<u8>().ok()? - 1, e.parse::<u8>().ok()?))
                    })
                    .collect::<Option<_>>()?;
                m.sort_unstable();
                let degree = m.iter().map(|&(_, e)| e as u32).sum();
                let max_exp = m.iter().map(|&(_, e)| e).max()?;
                let terms = orbit(m, &k.gens, usize::MAX).unwrap_or_else(|e| e);
                Some(Invariant { terms, degree, max_exp, diffs: vec![], seeds: vec![] })
            }
            "p" => {
                let mut seeds: Vec<Atom> = vec![];
                let mut diffs: Vec<Atom> = vec![];
                for w in it {
                    let (u, v) = w.split_once('/')?;
                    let (u, v) = (pts(u)?, pts(v)?);
                    let a = if u < v { (u, v) } else { (v, u) };
                    let mut seen: HashSet<Atom> = HashSet::new();
                    seen.insert(a.clone());
                    let mut orb = vec![a.clone()];
                    let mut t = 0;
                    while t < orb.len() {
                        for x in &k.gens {
                            let (img, _) = act_atoms(&orb[t..t + 1], x);
                            if seen.insert(img[0].clone()) {
                                orb.push(img[0].clone());
                            }
                        }
                        t += 1;
                    }
                    seeds.push(a);
                    diffs.extend(orb);
                }
                Some(Invariant { terms: vec![], degree: diffs.len() as u32, max_exp: 1, diffs, seeds })
            }
            _ => None,
        }
    }

    /// The invariant for the conjugate groups: F(x) = F_t(x o c^-1), so the
    /// point i becomes c^-1(i).
    fn relabel(&self, c: &Perm) -> Invariant {
        let ci = c.inv();
        Invariant {
            terms: self.terms.iter().map(|m| act(m, &ci)).collect(),
            degree: self.degree,
            max_exp: self.max_exp,
            diffs: self.diffs.iter().map(|(u, v)| (map_set(u, &ci), map_set(v, &ci))).collect(),
            seeds: self.seeds.iter().map(|(u, v)| (map_set(u, &ci), map_set(v, &ci))).collect(),
        }
    }

    /// log2 of a bound for |F| when the roots are bounded by 2^log2_root
    fn log2_bound(&self, log2_root: f64) -> f64 {
        if self.diffs.is_empty() {
            (self.terms.len() as f64).log2() + self.degree as f64 * log2_root
        } else {
            self.diffs.iter().map(|(u, v)| log2_root + ((u.len() + v.len()) as f64).log2()).sum()
        }
    }
    /// a rough cost of one evaluation
    fn cost(&self, log2_root: f64) -> f64 {
        let words = 1.0 + self.log2_bound(log2_root) / 64.0;
        let mults = if self.diffs.is_empty() { (self.terms.len() * self.degree as usize) as f64 } else { self.diffs.iter().map(|(u, v)| 1 + u.len() + v.len()).sum::<usize>() as f64 / 2.0 };
        mults * words * words
    }
    /// F o s as a canonical form: (sorted terms, sign) or (sorted pairs, sign)
    fn image_key(&self, s: &Perm) -> (Vec<Vec<(u8, u8)>>, bool) {
        if self.diffs.is_empty() {
            let mut v: Vec<Vec<(u8, u8)>> = self.terms.iter().map(|m| act(m, s)).collect();
            v.sort();
            (v, false)
        } else {
            let (v, odd) = act_atoms(&self.diffs, s);
            (v.into_iter().map(|(a, b)| a.into_iter().map(|x| (x, 0)).chain(std::iter::once((255, 255))).chain(b.into_iter().map(|x| (x, 1))).collect()).collect(), odd)
        }
    }
}

fn act(m: &[(u8, u8)], g: &Perm) -> Vec<(u8, u8)> {
    let mut v: Vec<(u8, u8)> = m.iter().map(|&(i, e)| (g.image(i as u32) as u8, e)).collect();
    v.sort_unstable();
    v
}

/// The orbit of a monomial under the group generated by gens: Ok if it has
/// at most `cap` elements, else Err with the part found.
fn orbit(m: Vec<(u8, u8)>, gens: &[Perm], cap: usize) -> Result<Vec<Vec<(u8, u8)>>, Vec<Vec<(u8, u8)>>> {
    let mut seen: HashSet<Vec<(u8, u8)>> = HashSet::new();
    seen.insert(m.clone());
    let mut out = vec![m];
    let mut i = 0;
    while i < out.len() {
        for g in gens {
            let x = act(&out[i], g);
            if seen.insert(x.clone()) {
                if out.len() >= cap {
                    return Err(out);
                }
                out.push(x);
            }
        }
        i += 1;
    }
    Ok(out)
}

/// Monomials with the exponents `pattern` (largest first) placed on distinct
/// points, at most `limit` of them.
fn placements(n: usize, pattern: &[u8], limit: usize) -> Vec<Vec<(u8, u8)>> {
    let mut out = vec![];
    fn rec(n: usize, pattern: &[u8], cur: &mut Vec<(u8, u8)>, used: &mut Vec<bool>, out: &mut Vec<Vec<(u8, u8)>>, limit: usize) {
        if out.len() >= limit {
            return;
        }
        let i = cur.len();
        if i == pattern.len() {
            let mut v = cur.clone();
            v.sort_unstable();
            out.push(v);
            return;
        }
        // equal exponents: increasing points
        let start = if i > 0 && pattern[i] == pattern[i - 1] { cur[i - 1].0 as usize + 1 } else { 0 };
        for x in start..n {
            if !used[x] {
                used[x] = true;
                cur.push((x as u8, pattern[i]));
                rec(n, pattern, cur, used, out, limit);
                cur.pop();
                used[x] = false;
            }
        }
    }
    rec(n, pattern, &mut vec![], &mut vec![false; n], &mut out, limit);
    out
}

fn map_set(u: &[u8], g: &Perm) -> Vec<u8> {
    let mut v: Vec<u8> = u.iter().map(|&x| g.image(x as u32) as u8).collect();
    v.sort_unstable();
    v
}

/// The atoms mapped by g, each oriented with U < V, sorted, and whether an
/// odd number of them were reversed.
fn act_atoms(ps: &[Atom], g: &Perm) -> (Vec<Atom>, bool) {
    let mut odd = false;
    let mut v: Vec<Atom> = ps
        .iter()
        .map(|(u, w)| {
            let (x, y) = (map_set(u, g), map_set(w, g));
            if x < y {
                (x, y)
            } else {
                odd = !odd;
                (y, x)
            }
        })
        .collect();
    v.sort_unstable();
    (v, odd)
}

/// A product of linear forms prod (sum_U x - sum_V x) over the union of
/// one, two or three K-orbits of atoms (pairs of points, or pairs of blocks
/// of a block system of K), invariant under K but not under G: this
/// catches index-2 subgroups cut out by sign characters (the sign on the
/// points, on the blocks, or within the blocks), whose monomial invariants
/// are huge.
fn find_product_invariant(n: usize, g: &Group, k: &Group) -> Result<Option<(Vec<Atom>, Vec<Atom>)>, String> {
    // the atoms: pairs of points, pairs of blocks
    let mut systems: Vec<Vec<Vec<u8>>> = vec![(0..n as u8).map(|i| vec![i]).collect()];
    for b in k.blocks_containing(0)? {
        let sys: Vec<Vec<u8>> = k.block_system(&b).into_iter().map(|blk| blk.into_iter().map(|x| x as u8).collect()).collect();
        systems.push(sys);
    }
    let mut families: Vec<Vec<Atom>> = vec![];
    for sys in &systems {
        let m = sys.len();
        let mut seen: HashSet<Atom> = HashSet::new();
        for i in 0..m {
            for j in i + 1..m {
                let (u, v) = (sys[i].clone(), sys[j].clone());
                let a = if u < v { (u, v) } else { (v, u) };
                if seen.contains(&a) {
                    continue;
                }
                // the K-orbit of the (unoriented) atom, each oriented U < V
                let mut orb = vec![a.clone()];
                seen.insert(a);
                let mut t = 0;
                while t < orb.len() {
                    for x in &k.gens {
                        let (img, _) = act_atoms(&orb[t..t + 1], x);
                        if seen.insert(img[0].clone()) {
                            orb.push(img[0].clone());
                        }
                    }
                    t += 1;
                }
                families.push(orb);
            }
        }
    }
    // the sign of each family under each generator of K (None: not preserved)
    let sign = |fam: &[Atom], x: &Perm| -> Option<bool> {
        let mut sorted = fam.to_vec();
        sorted.sort_unstable();
        let (v, odd) = act_atoms(&sorted, x);
        if v == sorted {
            Some(odd)
        } else {
            None
        }
    };
    let ksig: Vec<Vec<bool>> = families.iter().map(|f| k.gens.iter().map(|x| sign(f, x).unwrap()).collect()).collect();
    let moved_by_g = |p: &[Atom]| -> bool {
        let mut sorted = p.to_vec();
        sorted.sort_unstable();
        g.gens.iter().any(|x| {
            let (v, odd) = act_atoms(&sorted, x);
            v != sorted || odd
        })
    };
    let degree = |idx: &[usize]| idx.iter().map(|&i| families[i].len()).sum::<usize>();
    let mut best: Option<Vec<usize>> = None;
    let nf = families.len();
    let xor = |a: &[bool], b: &[bool]| a.iter().zip(b).map(|(x, y)| x ^ y).collect::<Vec<bool>>();
    let zero = vec![false; k.gens.len()];
    let mut consider = |idx: Vec<usize>| {
        if best.as_ref().map_or(false, |b| degree(b) <= degree(&idx)) {
            return;
        }
        let p: Vec<Atom> = idx.iter().flat_map(|&i| families[i].iter().cloned()).collect();
        if moved_by_g(&p) {
            best = Some(idx);
        }
    };
    for i in 0..nf {
        if ksig[i] == zero {
            consider(vec![i]);
        }
        for j in i + 1..nf {
            let s2 = xor(&ksig[i], &ksig[j]);
            if s2 == zero {
                consider(vec![i, j]);
            }
            if nf <= 120 {
                for l in j + 1..nf {
                    if xor(&s2, &ksig[l]) == zero {
                        consider(vec![i, j, l]);
                    }
                }
            }
        }
    }
    Ok(best.map(|idx| (idx.iter().flat_map(|&i| families[i].iter().cloned()).collect(), idx.iter().map(|&i| families[i][0].clone()).collect())))
}

/// An invariant F with Stab_G(F) = K, for K maximal in G: an orbit sum
/// of monomials or a product of differences that G does not preserve, the
/// cheapest we find.
fn find_invariant(n: usize, g: &Group, k: &Group, log2_root: f64) -> Result<Invariant, String> {
    let mut patterns: Vec<Vec<u8>> = vec![];
    for s in 2..n {
        patterns.push(vec![1; s]);
        let mut p = vec![1u8; s];
        p[0] = 2;
        patterns.push(p);
    }
    for s in 3..n {
        patterns.push((1..=s as u8).rev().collect());
    }
    patterns.sort_by_key(|p| (p.iter().map(|&e| e as u32).sum::<u32>(), p.len()));
    let mut best: Option<Invariant> = find_product_invariant(n, g, k)?.map(|(d, seeds)| Invariant { terms: vec![], degree: d.len() as u32, max_exp: 1, diffs: d, seeds });
    let cap = 20_000;
    // monomials: up to two degrees past the first that works (and degree 6
    // if a product of differences works already)
    let mut first: Option<u32> = if best.is_some() { Some(4) } else { None };
    for pat in &patterns {
        let degree: u32 = pat.iter().map(|&e| e as u32).sum();
        if first.map_or(false, |d| degree > d + 2) {
            break;
        }
        let mut seen: HashSet<Vec<(u8, u8)>> = HashSet::new();
        for m in placements(n, pat, 20_000) {
            if seen.contains(&m) {
                continue;
            }
            let o = match orbit(m, &k.gens, cap) {
                Ok(o) => o,
                Err(part) => {
                    // too big: skip the rest of this orbit too
                    seen.extend(part);
                    continue;
                }
            };
            seen.extend(o.iter().cloned());
            let set: HashSet<&Vec<(u8, u8)>> = o.iter().collect();
            let invariant_under_g = g.gens.iter().all(|x| o.iter().all(|t| set.contains(&act(t, x))));
            if !invariant_under_g {
                first = Some(first.map_or(degree, |d| d.min(degree)));
                let c = Invariant { terms: o, degree, max_exp: pat[0], diffs: vec![], seeds: vec![] };
                if best.as_ref().map_or(true, |b| c.cost(log2_root) < b.cost(log2_root)) {
                    best = Some(c);
                }
            }
        }
    }
    if let Some(b) = best {
        return Ok(b);
    }
    // the generic one: x_1^(n-1) x_2^(n-2) ... has trivial stabilizer
    let m: Vec<(u8, u8)> = (0..n - 1).map(|i| (i as u8, (n - 1 - i) as u8)).collect();
    let terms = orbit(m, &k.gens, usize::MAX).unwrap_or_else(|e| e);
    Ok(Invariant { terms, degree: (n * (n - 1) / 2) as u32, max_exp: (n - 1) as u8, diffs: vec![], seeds: vec![] })
}

/// The invariant for the maximal subgroup number `mi` of nT(cur+1), for
/// the groups as tabulated (seeds in engine/galois/tables, else found now
/// and kept for the session).
fn table_invariant(n: usize, cur: usize, mi: usize) -> Result<Invariant, String> {
    use std::sync::{Mutex, OnceLock};
    static CACHE: OnceLock<Mutex<HashMap<(usize, usize, usize), Invariant>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(inv) = cache.lock().unwrap().get(&(n, cur, mi)) {
        return Ok(inv.clone());
    }
    let groups = transitive_groups(n);
    let (j, y) = &groups[cur].maximal[mi];
    let g = Group::new(n, groups[cur].gens.clone())?;
    let k = Group::new(n, groups[j - 1].gens.iter().map(|x| conjf(x, &y.inv())).collect())?;
    let inv = match tables::invariant_seed(n, cur + 1, mi).and_then(|s| Invariant::rebuild(s, &k)) {
        Some(inv) => inv,
        None => find_invariant(n, &g, &k, 8.0)?,
    };
    cache.lock().unwrap().insert((n, cur, mi), inv.clone());
    Ok(inv)
}

/// The seed of the invariant for the maximal subgroup number `mi` (from 0)
/// of nTk, found from scratch (for writing the seed tables).
pub fn find_invariant_seed(n: usize, k: usize, mi: usize) -> Result<String, String> {
    let groups = transitive_groups(n);
    let (j, y) = &groups[k - 1].maximal[mi];
    let g = Group::new(n, groups[k - 1].gens.clone())?;
    let kk = Group::new(n, groups[j - 1].gens.iter().map(|x| conjf(x, &y.inv())).collect())?;
    Ok(find_invariant(n, &g, &kk, 8.0)?.seed())
}

// ------------------------------------------------------------ cosets

/// The canonical representative of the coset s o K (minimal images of K's base).
fn canonical(s: &Perm, k: &Group) -> Perm {
    let mut s = s.clone();
    for lv in &k.chain.levels {
        let best = lv.orbit.iter().copied().min_by_key(|&p| s.image(p)).unwrap();
        let u = &lv.trans[best as usize].as_ref().unwrap().0;
        s = comp(&s, u);
    }
    s
}

/// Representatives of all cosets s o K in G, if there are at most `limit`.
fn transversal(g: &Group, k: &Group, limit: usize) -> Option<Vec<Perm>> {
    let id = Perm::identity(g.n);
    let first = canonical(&id, k);
    let mut seen: HashSet<Perm> = HashSet::new();
    seen.insert(first.clone());
    let mut reps = vec![first];
    let mut i = 0;
    while i < reps.len() {
        sagebrush_interrupt::check();
        for x in &g.gens {
            let c = canonical(&comp(x, &reps[i]), k);
            if seen.insert(c.clone()) {
                if reps.len() >= limit {
                    return None;
                }
                reps.push(c);
            }
        }
        i += 1;
    }
    Some(reps)
}

/// For G = Sym(n) or Alt(n): representatives of the cosets s o K fixed by
/// the permutation pi (s^-1 pi s in K), through the elements of K
/// conjugate to pi in Sym(n).
fn fixed_cosets_sym(g: &Group, alt: bool, k: &Group, pi: &Perm) -> Result<Vec<Perm>, String> {
    let n = g.n;
    let ty = pi.cycle_type();
    // enumerate with pi, or with a power of pi of prime order q when the
    // Sylow q-subgroups of K have order q (then filter by pi itself)
    let (piq, reps) = match sylow_reps(k, pi) {
        Some(r) => (pi.clone(), r),
        None => {
            let ord: u64 = num_traits::ToPrimitive::to_u64(&pi.order()).unwrap_or(0);
            let mut best: Option<(f64, Perm, Vec<Perm>)> = None;
            for q in (2..=ord).filter(|&q| ord % q == 0 && (2..q).take_while(|d| d * d <= q).all(|d| q % d != 0)) {
                let pq = pi.pow((ord / q) as i64);
                if let Some(r) = sylow_reps(k, &pq) {
                    let cost = centralizer_order(&pq.cycle_type()) * r.len() as f64;
                    if best.as_ref().map_or(true, |b| cost < b.0) {
                        best = Some((cost, pq, r));
                    }
                }
            }
            match best {
                Some((_, pq, r)) => (pq, r),
                None => (pi.clone(), class_reps_of_type(k, &ty)?),
            }
        }
    };
    let pcycles = cycles_with_fixed(&piq);
    let mut keys: HashSet<Perm> = HashSet::new();
    let mut out = vec![];
    for kk in reps {
        // all s with s o kk = pi o s: map the cycles of kk onto those of pi
        let kc = cycles_with_fixed(&kk);
        let mut s = vec![u32::MAX; n];
        let mut used = vec![false; pcycles.len()];
        fn rec(i: usize, kc: &[Vec<u32>], pc: &[Vec<u32>], used: &mut Vec<bool>, s: &mut Vec<u32>, found: &mut dyn FnMut(&Perm)) {
            if i == kc.len() {
                found(&Perm(s.clone()));
                return;
            }
            let l = kc[i].len();
            for j in 0..pc.len() {
                if used[j] || pc[j].len() != l {
                    continue;
                }
                used[j] = true;
                for off in 0..l {
                    for (t, &c) in kc[i].iter().enumerate() {
                        s[c as usize] = pc[j][(off + t) % l];
                    }
                    rec(i + 1, kc, pc, used, s, found);
                }
                used[j] = false;
            }
        }
        rec(0, &kc, &pcycles, &mut used, &mut s, &mut |s: &Perm| {
            if alt && s.sign() != 1 {
                return;
            }
            if piq != *pi && !k.contains(&conjf(pi, s)) {
                return;
            }
            let c = canonical(s, k);
            if keys.insert(c.clone()) {
                out.push(c);
            }
        });
    }
    Ok(out)
}

/// The elements of K of pi's cycle type, one in each class of K at least.
fn class_reps_of_type(k: &Group, ty: &[usize]) -> Result<Vec<Perm>, String> {
    let els = k.elements(5_000_000).ok_or("the subgroup is too large for the short coset search")?;
    let mut seen: HashSet<Perm> = HashSet::new();
    let mut reps: Vec<Perm> = vec![];
    for e in els.iter().filter(|e| e.cycle_type() == ty) {
        if seen.contains(e) {
            continue;
        }
        reps.push(e.clone());
        let mut orb = vec![e.clone()];
        seen.insert(e.clone());
        let mut i = 0;
        while i < orb.len() {
            for x in &k.gens {
                let c = conjf(&orb[i], x);
                if seen.insert(c.clone()) {
                    orb.push(c);
                }
            }
            i += 1;
        }
    }
    Ok(reps)
}

/// When pi has prime order q and q^2 does not divide |K|, the subgroups of
/// order q of K are its Sylow q-subgroups, all conjugate in K: so the
/// nontrivial elements of one of them, <k0> with k0 of pi's cycle type,
/// meet every class of K that pi's conjugates can lie in.  (This avoids
/// listing a large K, e.g. M23 in A23 with a 23-cycle.)
fn sylow_reps(k: &Group, pi: &Perm) -> Option<Vec<Perm>> {
    let ty = pi.cycle_type();
    let q = ty[0];
    if q < 2 || !ty.iter().all(|&l| l == q || l == 1) || !(2..q).take_while(|d| d * d <= q).all(|d| q % d != 0) {
        return None;
    }
    let order = k.order();
    let qb = BigInt::from(q as u64);
    if !(&order % &qb).is_zero() || (&(&order / &qb) % &qb).is_zero() {
        return None;
    }
    // an element of K of pi's cycle type: a power of a random element of order divisible by q
    let mut rng = sagebrush_group::Rng::new(0x5171);
    for _ in 0..200_000 {
        let g = k.random(&mut rng);
        let o = g.order();
        if !(&o % &qb).is_zero() {
            continue;
        }
        let e: i64 = num_traits::ToPrimitive::to_i64(&(&o / &qb))?;
        let k0 = g.pow(e);
        if k0.cycle_type() == ty {
            return Some((1..q as i64).map(|j| k0.pow(j)).collect());
        }
    }
    None
}

/// Cycles including fixed points, each in order x, p(x), p(p(x)), ...
fn cycles_with_fixed(p: &Perm) -> Vec<Vec<u32>> {
    let n = p.degree();
    let mut seen = vec![false; n];
    let mut out = vec![];
    for s in 0..n as u32 {
        if seen[s as usize] {
            continue;
        }
        let mut c = vec![];
        let mut x = s;
        while !seen[x as usize] {
            seen[x as usize] = true;
            c.push(x);
            x = p.image(x);
        }
        out.push(c);
    }
    out
}

// ------------------------------------------------------------ the roots

struct Roots {
    f: Vec<BigInt>,
    fq: Fq,
    /// the roots mod p, in the current numbering
    r0: Vec<El>,
    /// Tschirnhausen transformation applied to the roots (None: identity)
    tsch: Option<Vec<BigInt>>,
    log2_root: f64,
    zq: Zq,
    lifted: Vec<Elt>,
    /// the Frobenius in the current numbering: Frob(r_i) = r_pi(i)
    pi: Perm,
}

impl Roots {
    fn log2_bound(&self) -> f64 {
        match &self.tsch {
            None => self.log2_root,
            Some(t) => {
                let b = self.log2_root;
                // log2 sum |c_j| B^j
                let mut m = f64::NEG_INFINITY;
                let terms: Vec<f64> = t.iter().enumerate().filter(|(_, c)| !c.is_zero()).map(|(j, c)| log2_bound(c) + j as f64 * b).collect();
                for &x in &terms {
                    m = m.max(x);
                }
                m + (terms.len() as f64).log2() + 1.0
            }
        }
    }

    /// The roots to precision k (at least), transformed.
    fn at(&mut self, k: u32) -> &Vec<Elt> {
        if self.lifted.is_empty() || self.zq.k < k {
            let (zq, rs) = self.lifted(k);
            self.zq = zq;
            self.lifted = rs;
        }
        &self.lifted
    }

    /// The roots to precision k, without keeping them: Newton's iteration
    /// for one root in each cycle of the Frobenius, and the Frobenius
    /// automorphism of Z_q (t -> phi(t), the root of M near t^p) for the
    /// others: r_pi(i) = phi(r_i).
    fn lifted(&self, k: u32) -> (Zq, Vec<Elt>) {
        self.lifted_with(k, self.tsch.as_ref())
    }

    /// The same with the Tschirnhausen transformation `tsch` (None: the roots themselves).
    fn lifted_with(&self, k: u32, tsch: Option<&Vec<BigInt>>) -> (Zq, Vec<Elt>) {
        let zq = Zq::new(&self.fq, k);
        let n = self.r0.len();
        let d = self.fq.degree();
        let mut rs: Vec<Option<Elt>> = vec![None; n];
        // phi(t) and its powers, when there are cycles to follow
        let phi_pows: Option<Vec<Elt>> = if d > 1 {
            let tp = self.fq.pow_u(&self.fq.t(), self.fq.p);
            let phit = zq.lift_root(&self.fq, &zq.m, &tp);
            let mut v = vec![zq.scalar(&BigInt::one()), phit.clone()];
            for _ in 2..d {
                let x = zq.mul(v.last().unwrap(), &phit);
                v.push(x);
            }
            Some(v)
        } else {
            None
        };
        let apply_phi = |a: &Elt| -> Elt {
            let v = phi_pows.as_ref().unwrap();
            let w = meter::limbs_of(zq.pk.bits());
            meter::products((d * d + d) as u64, w, w);
            let mut out = vec![BigInt::zero(); d];
            for (j, c) in a.iter().enumerate() {
                if c.is_zero() {
                    continue;
                }
                for (i, x) in v[j].iter().enumerate() {
                    out[i] += c * x;
                }
            }
            out.into_iter().map(|x| x.mod_floor(&zq.pk)).collect()
        };
        for i in 0..n {
            if rs[i].is_some() {
                continue;
            }
            let mut r = zq.lift_root(&self.fq, &self.f, &self.r0[i]);
            if let Some(t) = tsch {
                r = zq.eval(t, &r);
            }
            let mut j = i;
            loop {
                let next = self.pi.image(j as u32) as usize;
                rs[j] = Some(r.clone());
                if next == i || phi_pows.is_none() {
                    break;
                }
                r = apply_phi(&r);
                j = next;
            }
        }
        (zq, rs.into_iter().map(|r| r.unwrap()).collect())
    }

    fn renumber(&mut self, s: &Perm) {
        let n = self.r0.len();
        self.r0 = (0..n).map(|i| self.r0[s.image(i as u32) as usize].clone()).collect();
        if !self.lifted.is_empty() {
            self.lifted = (0..n).map(|i| self.lifted[s.image(i as u32) as usize].clone()).collect();
        }
        self.pi = conjf(&self.pi, s);
    }

    fn set_tschirnhausen(&mut self, t: Option<Vec<BigInt>>) {
        self.tsch = t;
        self.lifted.clear();
    }
}

/// The same in machine words.
fn evaluate_small(z: &zq::Small, pows: &[Vec<zq::SElt>], inv: &Invariant, s: &Perm) -> zq::SElt {
    let d = z.m.len() - 1;
    if !inv.diffs.is_empty() {
        let mut acc = vec![0u64; d];
        acc[0] = 1;
        for (u, v) in &inv.diffs {
            let mut x = vec![0u64; d];
            for &a in u {
                x = z.add(&x, &pows[s.image(a as u32) as usize][1]);
            }
            for &b in v {
                x = z.sub(&x, &pows[s.image(b as u32) as usize][1]);
            }
            acc = z.mul(&acc, &x);
        }
        return acc;
    }
    let mut acc = vec![0u64; d];
    for t in &inv.terms {
        let mut prod: Option<zq::SElt> = None;
        for &(i, e) in t {
            let x = &pows[s.image(i as u32) as usize][e as usize];
            prod = Some(match prod {
                None => x.clone(),
                Some(p) => z.mul(&p, x),
            });
        }
        acc = z.add(&acc, &prod.unwrap());
    }
    acc
}

/// F at r o s for each s (in machine words when the precision allows).
fn evaluate_all(zq: &Zq, pows: &[Vec<Elt>], inv: &Invariant, ss: &[Perm]) -> Vec<Elt> {
    if let Some(z) = zq::Small::new(zq) {
        let sp: Vec<Vec<zq::SElt>> = pows.iter().map(|v| v.iter().map(|x| z.from(x)).collect()).collect();
        return ss.iter().map(|s| z.to_big(&evaluate_small(&z, &sp, inv, s))).collect();
    }
    ss.iter().map(|s| evaluate(zq, pows, inv, s)).collect()
}

/// F(r o s) = sum over the terms of prod r_s(i)^e (or the product of differences).
fn evaluate(zq: &Zq, pows: &[Vec<Elt>], inv: &Invariant, s: &Perm) -> Elt {
    if !inv.diffs.is_empty() {
        let mut acc = zq.scalar(&BigInt::one());
        for (u, v) in &inv.diffs {
            let mut d = zq.zero();
            for &a in u {
                d = zq.add(&d, &pows[s.image(a as u32) as usize][1]);
            }
            for &b in v {
                d = zq.sub(&d, &pows[s.image(b as u32) as usize][1]);
            }
            acc = zq.mul(&acc, &d);
        }
        return acc;
    }
    let mut acc = zq.zero();
    for t in &inv.terms {
        let mut prod: Option<Elt> = None;
        for &(i, e) in t {
            let x = &pows[s.image(i as u32) as usize][e as usize];
            prod = Some(match prod {
                None => x.clone(),
                Some(p) => zq.mul(&p, x),
            });
        }
        acc = zq.add(&acc, &prod.unwrap());
    }
    acc
}

fn powers(zq: &Zq, roots: &[Elt], max_exp: u8) -> Vec<Vec<Elt>> {
    roots
        .iter()
        .map(|r| {
            let mut v = vec![zq.scalar(&BigInt::one()), r.clone()];
            for e in 2..=max_exp as usize {
                let x = zq.mul(&v[e - 1], r);
                v.push(x);
            }
            v
        })
        .collect()
}

// ------------------------------------------------------------ the descent

const PROOF_INDEX: usize = 20_000;
const PROOF_BITS: f64 = 150_000.0;
const SAFETY_BITS: f64 = 48.0;
/// The steps the descent enumerated every coset of (its transversal's
/// limit): a certificate that failed is built again with these steps proven
/// by their integral values (the checker's form of the per-step proof).
const VALUE_FALLBACK_INDEX: u128 = 200_000;

/// Seconds since some fixed time, for traces (0 in WebAssembly, which has no clock).
fn clock() -> f64 {
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::sync::OnceLock;
        static T0: OnceLock<std::time::Instant> = OnceLock::new();
        T0.get_or_init(std::time::Instant::now).elapsed().as_secs_f64()
    }
    #[cfg(target_arch = "wasm32")]
    {
        0.0
    }
}

/// Cumulative time per phase (seconds * 1e9), for profiling.
static PROFILE: [std::sync::atomic::AtomicU64; 8] = [const { std::sync::atomic::AtomicU64::new(0) }; 8];
const PHASES: [&str; 8] = ["primes", "roots mod p", "cosets", "lifting", "values", "all values", "proofs", "other"];

fn prof(i: usize, t0: f64) {
    PROFILE[i].fetch_add(((clock() - t0) * 1e9) as u64, std::sync::atomic::Ordering::Relaxed);
}

/// The time spent in each phase so far.
pub fn profile_report() -> String {
    PHASES.iter().zip(&PROFILE).map(|(n, t)| format!("{} {:.2}s", n, t.load(std::sync::atomic::Ordering::Relaxed) as f64 / 1e9)).collect::<Vec<_>>().join(", ")
}

fn trace(msg: impl FnOnce() -> String) {
    if std::env::var_os("SAGEBRUSH_GALOIS_TRACE").is_some() {
        eprintln!("[galois] {}", msg());
    }
}

fn poly_string(t: &[BigInt]) -> String {
    let mut s = String::new();
    for (j, c) in t.iter().enumerate().rev() {
        if c.is_zero() {
            continue;
        }
        let a = c.abs();
        s += match (c.is_negative(), s.is_empty()) {
            (true, true) => "-",
            (true, false) => " - ",
            (false, true) => "",
            (false, false) => " + ",
        };
        let coef = if a.is_one() && j > 0 { String::new() } else { a.to_string() };
        s += &match j {
            0 => coef,
            1 => format!("{}x", coef),
            _ => format!("{}x^{}", coef, j),
        };
    }
    s
}

/// Proof::WhenCheap's certificate may take this many times the descent's
/// own work, both in the engine's meter units (meter.rs; no clock, so the
/// same on every target) ...
const WHEN_CHEAP_FACTOR: u64 = 4;
/// ... and at least this many (about 0.1 s on a 2026 x86-64 core): after a
/// descent of a few milliseconds, a certificate's fixed costs (its prime
/// searches, the tables' subgroups) would otherwise decide.
const WHEN_CHEAP_FLOOR: u64 = 100_000_000;

thread_local! {
    static WHEN_CHEAP_BUDGET: std::cell::Cell<bool> = const { std::cell::Cell::new(true) };
}

/// Tests only: give Proof::WhenCheap's certificate no budget (on this thread).
#[doc(hidden)]
pub fn when_cheap_budget(on: bool) {
    WHEN_CHEAP_BUDGET.with(|b| b.set(on));
}

/// How hard to work on proofs of the descent steps.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Proof {
    /// certify the result when the descent took a step, if the certificate
    /// fits in WHEN_CHEAP_FACTOR times the descent's work (in meter units,
    /// at least WHEN_CHEAP_FLOOR); if it does not ("certificate skipped:
    /// over the WhenCheap budget" in the log), cannot be built or is
    /// refused, proven by the descent's own proofs of its steps when it
    /// made them (each cheap step's value an integer at its precision),
    /// else unproven (the default)
    WhenCheap,
    /// build and check a certificate (cert.rs), however long it takes, or
    /// return an error: every result has one, 1T1 included
    Always,
    /// never (the answer is the same heuristic one, not proven)
    Never,
}

/// The Galois group of an irreducible polynomial over Z (coefficients
/// constant term first) of degree at most 13.
pub fn galois_group(f: &[BigInt]) -> Result<GaloisGroup, String> {
    galois_group_with(f, Proof::WhenCheap)
}

/// The same, choosing how much to prove.
pub fn galois_group_with(f: &[BigInt], proof: Proof) -> Result<GaloisGroup, String> {
    // (the descent's own work, in meter units: WhenCheap's certificate gets a multiple)
    let units_at_start = meter::total();
    let t_start = clock();
    let mut f: Vec<BigInt> = f.to_vec();
    while f.last().map_or(false, |c| c.is_zero()) {
        f.pop();
    }
    if f.len() < 2 {
        return Err("the polynomial must have positive degree".into());
    }
    let n = f.len() - 1;
    if !tables::supported(n) {
        return Err(format!("Galois groups are implemented for degrees 1 to 13, 17, 19 and 23 so far, not {}", n));
    }
    // over Q: a nonzero constant multiple has the same roots
    let content = f.iter().fold(BigInt::zero(), |acc, c| acc.gcd(c));
    let f: Vec<BigInt> = f.iter().map(|c| c / &content).collect();
    if !sagebrush_poly::try_is_irreducible(&f).map_err(|e| e.to_string())? {
        return Err("the polynomial must be irreducible".into());
    }
    let mut log = vec![];
    let groups = transitive_groups(n);
    let result = |t: &TGroup, proven: bool, log: Vec<String>| GaloisGroup { degree: n, number: t.k, order: t.order, name: t.name.clone(), proven, log, certificate: None };
    if n == 1 {
        let mut r = result(&groups[0], true, log);
        if proof == Proof::Always {
            // (degree 1: 1T1, the trivial certificate, checked like any other)
            let c = cert::Certificate { n: 1, k: 1, kind: cert::Kind::Unique { primes: vec![] } };
            check::check(&f, &c).map_err(|e| format!("proof=True: the certificate was refused: {}", e))?;
            r.log.push(format!("certificate checked: {}", c.summary()));
            r.certificate = Some(c);
        }
        return Ok(r);
    }
    // monic: a^(n-1) f(x/a)
    let a = f[n].clone();
    // g_i = f_i a^(n-1-i)
    let g: Vec<BigInt> = (0..=n).map(|i| if i == n { BigInt::one() } else { &f[i] * a.pow((n - 1 - i) as u32) }).collect();
    let disc = discriminant(&g);
    let even = is_square(&disc);
    log.push(format!("discriminant {} a square", if even { "is" } else { "is not" }));

    // 1. Frobenius cycle types
    let mut frob: Vec<(u64, Vec<(Vec<u64>, u32)>)> = vec![];
    let mut types: HashSet<Vec<usize>> = HashSet::new();
    // (prime, cycle type), for certificates
    let mut frob_types: Vec<(u64, Vec<usize>)> = vec![];
    let t_primes = clock();
    for p in primes_from(2) {
        if frob.len() >= 120 {
            break;
        }
        if (&disc % BigInt::from(p)).is_zero() {
            continue;
        }
        let fac = sagebrush_poly::factor_mod(&g, p);
        let mut t: Vec<usize> = fac.iter().map(|(h, _)| h.len() - 1).collect();
        t.sort_unstable_by(|a, b| b.cmp(a));
        frob_types.push((p, t.clone()));
        types.insert(t);
        frob.push((p, fac));
    }
    prof(0, t_primes);
    trace(|| format!("{} primes factored at {:.3}s", frob.len(), clock()));
    let candidates: Vec<usize> = (0..groups.len()).filter(|&i| groups[i].is_even() == even && types.iter().all(|t| groups[i].has_type(t))).collect();
    log.push(format!(
        "{} Frobenius cycle types from {} primes leave {} candidate{}: {}",
        types.len(),
        frob.len(),
        candidates.len(),
        if candidates.len() == 1 { "" } else { "s" },
        candidates.iter().map(|&i| groups[i].label()).collect::<Vec<_>>().join(", ")
    ));
    if candidates.is_empty() {
        return Err("internal error: no transitive group fits the Frobenius cycle types".into());
    }
    if candidates.len() == 1 {
        let mut r = result(&groups[candidates[0]], true, log);
        if proof == Proof::Always {
            // the elimination, re-derived by the checker
            let c = prove::unique(n, candidates[0] + 1, even, &frob_types)?;
            check::check(&f, &c).map_err(|e| format!("proof=True: the certificate was refused: {}", e))?;
            r.log.push(format!("certificate checked: {}", c.summary()));
            r.certificate = Some(c);
        }
        return Ok(r);
    }
    let cand: HashSet<usize> = candidates.iter().copied().collect();

    // 2. p-adic roots, at a prime whose Frobenius has a small centralizer
    let score = |fac: &Vec<(Vec<u64>, u32)>| {
        let t: Vec<usize> = fac.iter().map(|(h, _)| h.len() - 1).collect();
        let d = t.iter().fold(1usize, |a, &b| a.lcm(&b));
        let penalty = if d > 24 { 1e12 } else { 1.0 };
        // the arithmetic costs about D^2 per operation and the number of
        // fixed cosets grows with the centralizer: for small degrees (small
        // indices) small D matters most, for large ones few cosets do
        let e: i32 = if n <= 12 { 8 } else { 2 };
        // (large degrees: the short coset search needs a power of prime order q
        // with q^2 not dividing |K|, which q >= 5 makes likely)
        let ord = t.iter().fold(1usize, |a, &b| a.lcm(&b));
        let big_prime = (5..=ord).any(|q| ord % q == 0 && (2..q).take_while(|x| x * x <= q).all(|x| q % x != 0));
        let usable = if n >= 13 && !big_prime { 1e9 } else { 1.0 };
        let cost = if n >= 13 { sylow_cost(&t) } else { centralizer_order(&t) };
        cost * (d as f64).powi(e) * penalty * usable
    };
    let (p, fac) = frob.iter().min_by(|a, b| score(&a.1).partial_cmp(&score(&b.1)).unwrap()).unwrap().clone();
    let degs: Vec<usize> = fac.iter().map(|(h, _)| h.len() - 1).collect();
    let dd = degs.iter().fold(1usize, |a, &b| a.lcm(&b));
    let m = match fac.iter().find(|(h, _)| h.len() - 1 == dd) {
        Some((h, _)) => h.clone(),
        None => fq::irreducible(dd, p, 1),
    };
    let fqf = Fq { p, m };
    let mut r0: Vec<El> = vec![];
    let mut pi_img: Vec<u32> = vec![];
    for (i, (h, _)) in fac.iter().enumerate() {
        let off = r0.len() as u32;
        let rs = fq::roots_of_irreducible(&fqf, h, i as u64);
        let d = rs.len() as u32;
        r0.extend(rs);
        pi_img.extend((0..d).map(|j| off + (j + 1) % d));
    }
    let pi = Perm(pi_img);
    log.push(format!("p-adic roots: p = {}, unramified degree {}, Frobenius cycle type {:?}", p, dd, pi.cycle_type()));
    trace(|| format!("roots mod p at {:.3}s", clock()));
    let mut roots = Roots { f: g.clone(), zq: Zq::new(&fqf, 1), fq: fqf, r0, tsch: None, log2_root: root_bound_log2(&g), lifted: vec![], pi };

    // the descent
    let top = if even { groups.len() - 2 } else { groups.len() - 1 };
    let mut cur = top; // index of the type of G
    let mut c = Perm::identity(n); // G = conjf(H_cur, c)
    let mut proven = true;
    // (Proof::WhenCheap: every step proven by the descent itself, as before
    // certificates: its value integral at a precision of index times its
    // bits, when that is cheap; the fallback when the certificate is not)
    let mut per_step = true;
    let mut rng_state: u64 = 0x1234_5678;
    // for the certificate: the steps, and the maximal subgroups of the
    // current group rejected by their invariants
    let mut steps_rec: Vec<prove::StepRecord> = vec![];
    let mut rejected: Vec<prove::Rejected> = vec![];
    'descent: loop {
        rejected.clear();
        let h = &groups[cur];
        trace(|| format!("at {} ({:.3}s)", h.label(), clock()));
        let gg = Group::new(n, h.gens.iter().map(|x| conjf(x, &c)).collect())?;
        debug_assert!(gg.contains(&roots.pi));
        let is_symalt = cur >= groups.len() - 2;
        let maxes: Vec<(usize, &(usize, Perm))> = h.maximal.iter().enumerate().filter(|(_, (j, _))| cand.contains(&(j - 1))).collect();
        if maxes.is_empty() {
            log.push(format!("{}: no maximal subgroup is a candidate", h.label()));
            break;
        }
        // the maximal subgroups, in order of size (largest first)
        for &(mi, (j, y)) in &maxes {
            let j = *j;
            let kt = &groups[j - 1];
            // K = conjf(H_j, y^-1 o c)
            let kc = comp(&y.inv(), &c);
            let kk = Group::new(n, kt.gens.iter().map(|x| conjf(x, &kc)).collect())?;
            let index_big: u128 = h.order / kt.order;
            let index = index_big.min(usize::MAX as u128) as usize;
            assert!(kk.gens.iter().all(|x| gg.contains(x)), "{} is not in {}", kt.label(), h.label());
            let t_inv = clock();
            let inv = table_invariant(n, cur, mi)?.relabel(&c);
            trace(|| format!("{} in {}: invariant of degree {} with {} terms{} in {:.2}s", kt.label(), h.label(), inv.degree, inv.terms.len(), if inv.diffs.is_empty() { "".to_string() } else { format!(" (product of {} linear forms)", inv.diffs.len()) }, clock() - t_inv));
            // cosets fixed by the Frobenius
            let t_cos = clock();
            let all = if index <= 200_000 { transversal(&gg, &kk, 200_000) } else { None };
            let fixed: Vec<Perm> = match &all {
                Some(t) => t.iter().filter(|s| kk.contains(&conjf(&roots.pi, s))).cloned().collect(),
                None if is_symalt => fixed_cosets_sym(&gg, cur == groups.len() - 2, &kk, &roots.pi)?,
                None => return Err("coset enumeration: index too large".into()),
            };
            prof(2, t_cos);
            trace(|| format!("  {} Frobenius-fixed cosets in {:.2}s", fixed.len(), clock() - t_cos));
            let mut attempts = 0;
            loop {
                attempts += 1;
                if std::env::var_os("SAGEBRUSH_GALOIS_CHECK").is_some() {
                    if let Some(t) = &all {
                        // F o s differs for different cosets (Stab_G(F) = K)
                        let mut seen: HashSet<(Vec<Vec<(u8, u8)>>, bool)> = HashSet::new();
                        for s in t {
                            // (F o s)(x) = F(x o s): the term with points i becomes points s(i)
                            assert!(seen.insert(inv.image_key(s)), "F o s repeats: {} cosets, {} in {}", t.len(), kt.label(), h.label());
                        }
                        assert_eq!(t.len(), index);
                    }
                }
                let bound = inv.log2_bound(roots.log2_bound());
                let k = ((bound + 1.0 + SAFETY_BITS) / (p as f64).log2()).ceil() as u32;
                let t_l = clock();
                let rts = roots.at(k).clone();
                prof(3, t_l);
                trace(|| format!("  roots at p^{} in {:.3}s", k, clock() - t_l));
                let zq = roots.zq.clone();
                let pows = powers(&zq, &rts, inv.max_exp);
                let t_v = clock();
                let vals: Vec<Elt> = evaluate_all(&zq, &pows, &inv, &fixed);
                prof(4, t_v);
                let ints: Vec<usize> = (0..vals.len()).filter(|&i| zq.small_integer(&vals[i], bound.ceil() as u64 + 1).is_some()).collect();
                trace(|| format!("  index {}, {} fixed cosets, {} integral {:?}, precision p^{}", index_big, fixed.len(), ints.len(), ints.iter().map(|&i| zq.small_integer(&vals[i], 4096).unwrap().to_string()).collect::<Vec<_>>(), k));
                if ints.is_empty() {
                    // Gal(f) is in no conjugate of K
                    rejected.push(prove::Rejected { mi, inv: inv.clone(), tsch: roots.tsch.clone() });
                    break;
                }
                // the values at all cosets, when there are few: an integral value
                // must differ from all of them (a simple root of the resolvent)
                // (at low precision: about 40 bits are plenty to tell values apart)
                let kl = ((40.0 / (zq.degree() as f64 * (p as f64).log2())).ceil() as u32).clamp(1, k);
                let zl = Zq::new(&roots.fq, kl);
                let low = |x: &Elt| -> Elt { x.iter().map(|c| c.mod_floor(&zl.pk)).collect() };
                let pows_low: Vec<Vec<Elt>> = pows.iter().map(|v| v.iter().map(&low).collect()).collect();
                let t_o = clock();
                let others: Vec<Elt> = match &all {
                    Some(t) if index <= PROOF_INDEX => evaluate_all(&zl, &pows_low, &inv, t),
                    _ => vals.iter().map(&low).collect(),
                };
                trace(|| format!("  values at {} cosets to p^{} at {:.3}s", others.len(), kl, clock()));
                prof(5, t_o);
                let simple = |i: usize| {
                    let v = low(&vals[i]);
                    others.iter().filter(|w| **w == v).count() == 1
                };
                let good: Vec<usize> = ints.iter().copied().filter(|&i| simple(i)).collect();
                if good.is_empty() {
                    if attempts > 16 {
                        return Err("could not separate the resolvent values".into());
                    }
                    // a random Tschirnhausen transformation, of degree 2, 3, ... up to
                    // n - 1 (low degrees keep the bounds small, but can keep the
                    // structure of compositions g(h(x)))
                    // (degrees 2, 5, 10, 17, ...: structured roots such as the a^(1/n) zeta^i
                    // of x^n - a keep their relations under low degrees)
                    let deg = (1 + (attempts as usize) * (attempts as usize)).min(n - 1).max(2.min(n - 1));
                    let mut t = vec![BigInt::zero()];
                    for j in 1..=deg {
                        rng_state ^= rng_state << 13;
                        rng_state ^= rng_state >> 7;
                        rng_state ^= rng_state << 17;
                        let c = (rng_state % 5) as i64 - 2;
                        t.push(BigInt::from(if j == deg && c == 0 { 1 } else { c }));
                    }
                    log.push(format!("{} in {}: repeated values, Tschirnhausen transformation {}", kt.label(), h.label(), poly_string(&t)));
                    roots.set_tschirnhausen(Some(t));
                    continue;
                }
                let i = good[0];
                let s = fixed[i].clone();
                let value = zq.small_integer(&vals[i], bound.ceil() as u64 + 1).unwrap();
                // (a step is proven by the certificate built after the descent:
                // the checker re-derives its integrality and separation, or
                // the factorization certificate of an orbit of sets)
                proven = false;
                // and with Proof::WhenCheap by the descent too, when that is
                // cheap: the value differs from those at all other cosets
                // (compared above), and is an integer.  The resolvent R has
                // integral coefficients and roots of absolute value at most
                // B, so if theta = value is not a root, 0 < |R(theta)| <=
                // (B + |theta|)^index, while p^k1 divides R(theta): k1 bits
                // beyond that prove R(theta) = 0.  (|theta| may exceed B:
                // recognition allows a few more bits.)
                let mut step_proven = false;
                if proof == Proof::WhenCheap && all.is_some() && index <= PROOF_INDEX {
                    let dd = roots.fq.degree() as f64;
                    if index as f64 * (bound + 1.0) * dd.powf(1.5) < PROOF_BITS {
                        let t_proof = clock();
                        let per = bound.max(value.abs().bits() as f64) + 1.0;
                        let k1 = ((index as f64 * per + 2.0) / (p as f64).log2()).ceil() as u32;
                        let (zq1, rts1) = roots.lifted(k1.max(k));
                        let pows1 = powers(&zq1, &rts1, inv.max_exp);
                        let v1 = evaluate(&zq1, &pows1, &inv, &s);
                        step_proven = zq1.small_integer(&v1, bound.ceil() as u64 + 1) == Some(value.clone());
                        prof(6, t_proof);
                        trace(|| format!("  proof at precision p^{}: {} in {:.2}s", k1, step_proven, clock() - t_proof));
                    }
                }
                per_step &= step_proven;
                steps_rec.push(prove::StepRecord { cur, mi, inv: inv.clone(), tsch: roots.tsch.clone(), value: value.clone(), index: index_big });
                log.push(format!(
                    "{} -> {} (index {}, {} of {} Frobenius-fixed cosets integral, invariant of degree {} with {} terms, value {}){}",
                    h.label(),
                    kt.label(),
                    index_big,
                    ints.len(),
                    fixed.len(),
                    inv.degree,
                    inv.terms.len(),
                    value,
                    if step_proven { ", proven" } else { "" }
                ));
                // in the numbering r o s, Gal(f) <= K itself
                roots.renumber(&s);
                c = kc;
                cur = j - 1;
                continue 'descent;
            }
        }
        log.push(format!("{}: in no maximal transitive subgroup", h.label()));
        break;
    }
    let mut r = result(&groups[cur], proven, log);
    if proof == Proof::Always || (proof == Proof::WhenCheap && !proven) {
        // the certificate, and the independent checker's verdict on it: with
        // Proof::WhenCheap within WHEN_CHEAP_FACTOR times the descent's units
        // (at least WHEN_CHEAP_FLOOR), else skipped
        let descent = meter::total().wrapping_sub(units_at_start);
        let t_descent = clock() - t_start;
        let budget = (proof == Proof::WhenCheap && WHEN_CHEAP_BUDGET.with(|b| b.get())).then(|| descent.saturating_mul(WHEN_CHEAP_FACTOR).max(WHEN_CHEAP_FLOOR));
        let t_cert = clock();
        let u_cert = meter::total();
        let (checked, over) = meter::with_budget(budget, || {
            let attempt = |value_up_to: u128| {
                let inp = prove::ChainInput { g: &g, disc: &disc, even, frob: &frob_types, steps: &steps_rec, fin: cur, rejected: &rejected, value_up_to };
                let t_build = clock();
                let u_build = meter::total();
                let built = prove::chain(&inp, &roots);
                let u_built = meter::total();
                trace(|| format!("certificate built in {:.3}s, {} units", clock() - t_build, u_built.wrapping_sub(u_build)));
                let t_check = clock();
                let checked = built.and_then(|c| check::check(&f, &c).map(|_| c).map_err(|e| format!("the certificate was refused: {}", e)));
                trace(|| format!("certificate checked in {:.3}s, {} units", clock() - t_check, meter::total().wrapping_sub(u_built)));
                checked
            };
            match attempt(0) {
                // (it failed: again with every step whose cosets the descent
                // enumerated proven by its integral value, as the descent's
                // own proofs did before certificates)
                Err(e) if !meter::over() && steps_rec.iter().any(|s| s.index <= VALUE_FALLBACK_INDEX) => {
                    trace(|| format!("certificate: {}; again with the steps' integral values", e));
                    attempt(VALUE_FALLBACK_INDEX).map_err(|e2| format!("{}; with the steps' integral values: {}", e, e2))
                }
                other => other,
            }
        });
        trace(|| format!("units: descent {} in {:.3}s, certificate {} in {:.3}s, budget {:?}", descent, t_descent, meter::total().wrapping_sub(u_cert), clock() - t_cert, budget));
        match checked {
            Ok(c) => {
                r.proven = true;
                r.log.push(format!("certificate checked: {}", c.summary()));
                r.certificate = Some(c);
            }
            Err(e) if proof == Proof::Always => return Err(format!("proof=True: {}", e)),
            Err(e) => {
                r.log.push(if over { format!("{} ({} units: {} times the descent's {}, at least {})", meter::OVER, budget.unwrap_or(0), WHEN_CHEAP_FACTOR, descent, WHEN_CHEAP_FLOOR) } else { format!("no certificate: {}", e) });
                // (Proof::WhenCheap: the descent's own proofs, when it had them)
                r.proven = per_step;
                if per_step {
                    r.log.push("proven by the descent: each step's value an integer at its precision, and unlike those at the other cosets".into());
                }
            }
        }
    }
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn z(v: &[i64]) -> Vec<BigInt> {
        v.iter().map(|&x| BigInt::from(x)).collect()
    }

    #[test]
    fn discriminants() {
        // x^2 + 1: -4; x^3 - 2: -108
        assert_eq!(discriminant(&z(&[1, 0, 1])), BigInt::from(-4));
        assert_eq!(discriminant(&z(&[-2, 0, 0, 1])), BigInt::from(-108));
        assert_eq!(discriminant(&z(&[1, 1, 1])), BigInt::from(-3));
    }

    #[test]
    fn small_groups() {
        let cases: &[(&[i64], &str)] = &[
            (&[1, 0, 1], "2T1"),
            (&[-2, 0, 0, 1], "3T2"),
            (&[1, -3, 0, 1], "3T1"), // x^3 - 3x + 1, cyclic
            (&[-2, 0, 0, 0, 1], "4T3"),
            (&[1, 0, 0, 0, 1], "4T2"),
            (&[1, 1, 1, 1, 1], "4T1"),
            (&[-2, 0, 0, 0, 0, 1], "5T3"),
            (&[-1, -1, 0, 0, 0, 1], "5T5"),
            (&[1, 1, 1, 1, 1, 1, 1], "6T1"),
            (&[-2, 0, 0, 0, 0, 0, 1], "6T3"),
        ];
        for (f, want) in cases {
            let g = galois_group(&z(f)).unwrap();
            assert_eq!(&g.label(), want, "{:?}: {:?}", f, g.log);
        }
    }
}

