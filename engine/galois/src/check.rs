//! The independent checker of Galois group certificates (`cert.rs`).
//!
//! It re-derives every claim of a certificate from the polynomial f and the
//! tables of transitive groups, with exact arithmetic over Z, F_p, F_q and
//! Z_q / p^J only.  It shares no code with the solver (lib.rs: the descent,
//! its invariants, its coset search, its p-adic roots in fq.rs and zq.rs);
//! a test pins its imports.  What it trusts: the tables (generators, orders,
//! cycle types and maximal subgroups of the transitive groups, computed by
//! sagebrush-group), big-integer and word arithmetic (sagebrush-bigint),
//! stabilizer chains (sagebrush-group), and the exact irreducibility test of
//! sagebrush-poly when its own argument by factor degrees is inconclusive.
//!
//! The roots.  A certificate's numbering gives the roots r_i of the monic
//! integral form f~ of f modulo p, in F_q = F_p[t]/(mu).  The checker
//! verifies that mu is irreducible and that the r_i are n distinct roots, so
//! f~ splits into distinct linear factors over F_q and its roots lift
//! uniquely to Z_q (Hensel; the checker lifts them by Newton's iteration and
//! verifies f~(r_i) = 0 mod p^J).  An embedding of the splitting field into
//! Q_q maps the complex roots onto the r_i; through it Gal(f) is a
//! permutation group on {0..n-1}, and the Frobenius at p is the permutation
//! pi with r_i^p = r_pi(i) mod p.
//!
//! Upper bound (`Chain`): Gal(f) <= G_0 = S_n, or A_n when disc(f) is a
//! square; then each step G > K (K maximal in G: the tables) shows Gal(f) <=
//! K, given Gal(f) <= G:
//! - Orbit: B is the K-orbit of the k-set S_0, and some generator of G moves
//!   B, so Stab_G(B) = K.  With D = h' (G_k = Q_{n-k} = D):
//!   (I) h | U_i = D^2 f_i - sum_{a+b=i} G_a Q_b for i = 0..n, checked modulo
//!   word primes l with prod l > 2^L, L >= log2 |U_i(alpha)| for every
//!   complex root alpha of h: (U_i mod h) is then divisible by prod l, so for
//!   an irreducible factor h_1 of h the integer prod_{h_1(alpha)=0}
//!   U_i(alpha) is divisible by (prod l)^deg(h_1) and smaller in absolute
//!   value: it is 0, h_1 | U_i, and h | U_i since h is squarefree;
//!   (II) at precision p^J: for each S in B, theta_S = sum_{i in S} T(r_i)
//!   satisfies v(h(theta_S)) >= J > 2 e_S, e_S = v(h'(theta_S)), so h has a
//!   unique root alpha_S with v(alpha_S - theta_S) >= J - e_S (Hensel); the
//!   alpha_S are distinct (v(theta_S - theta_S') < J - max(e_S, e_S')), so
//!   they are the m roots of h, h is squarefree; and the roots of
//!   G(alpha_S, x) are the r_i, i in S: for i outside the root set,
//!   v(G(alpha_S, r_i)) = e_S (the r_i are distinct mod p), so i is in it iff
//!   v(G(theta_S, r_i)) >= J - e_S.  (This does not prove alpha_S =
//!   theta_S, nor that h = prod (y - theta_S), which would need far more
//!   precision: T only tells the roots of h apart, and any T with the same
//!   residues mod p^J does as well.  The inclusion needs no more.)
//!   Then for every root alpha of h, f~ = g_alpha q_alpha with g_alpha =
//!   G(alpha, x) / D(alpha) monic of degree k; sigma in Gal maps the roots of
//!   g_alpha to those of g_sigma(alpha), so Gal(f) permutes {S_alpha} = B and
//!   Gal(f) <= Stab_G(B) = K.
//! - Value: F (K-invariant) has F(T(r)) = v, an integer: at precision p^k >
//!   (2 B_F)^[G:K] (the product of F(T(rho)) - v over its at most [G:K]
//!   conjugates is a rational integer, divisible by p^k and below it in
//!   absolute value), and (t F)(T(r)) != v for the other cosets tK, so
//!   sigma in Gal, fixing v, lies in K.
//! Lower bound (witnesses, one per maximal subgroup M of nTk in the tables'
//! list): f is irreducible, so Gal(f) < nTk would lie in a conjugate of some
//! M.  Frobenius: the cycle type of f~ mod l (l not dividing disc) is that of
//! an element of Gal(f) (Dedekind) and M has no element of that type.
//! Parity: disc(f) is not a square and M <= A_n.  Values: for every coset tM
//! with t^-1 pi t in M, (t F)(T(r)) is not congruent mod p^k (p^k > 2^(B_F+1))
//! to an integer of absolute value < 2^B_F, as it would be if Gal(f) <= t M t^-1.
//! Elimination (`Unique`): nTk is the only transitive group with the parity
//! of disc(f) containing the cycle types of f~ modulo the given primes.

use crate::cert::{Certificate, Chain, Invariant, Kind, Numbering, OrbitProof, StepProof, ValueProof, Witness};
use crate::tables::{supported, transitive_groups, TGroup};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::nmod::{mul_shoup, Modulus, Primes};
use sagebrush_bigint::{BigInt, BigUint, Sign};
use sagebrush_group::{Group, Perm};
use std::collections::{HashMap, HashSet};

type R<T> = Result<T, String>;

macro_rules! ensure {
    ($c:expr, $($m:tt)*) => {
        if !$c {
            return Err(format!($($m)*));
        }
    };
}


/// Check `cert` against f (coefficients constant term first): Ok if it
/// proves Gal(f) = nTk, else the first claim that fails.
pub fn check(f: &[BigInt], cert: &Certificate) -> R<()> {
    let g = monic_form(f)?;
    let n = g.len() - 1;
    ensure!(n == cert.n, "the polynomial has degree {}, the certificate says {}", n, cert.n);
    ensure!(supported(n), "no tables of transitive groups of degree {}", n);
    let groups = transitive_groups(n);
    ensure!(cert.k >= 1 && cert.k <= groups.len(), "there is no transitive group {}T{}", n, cert.k);
    if n == 1 {
        return Ok(());
    }
    // whether disc(f) is a square, when a claim needs it (computed once)
    let parity = std::cell::OnceCell::new();
    let even = || -> R<bool> {
        parity
            .get_or_init(|| {
                let disc = discriminant(&g);
                if disc.is_zero() {
                    Err("the polynomial is not squarefree (its discriminant is 0)".to_string())
                } else {
                    Ok(is_square(&disc))
                }
            })
            .clone()
    };
    // squarefree first (else no prime would do for the cycle types below)
    if !squarefree_mod_some_prime(&g) {
        even()?;
    }
    irreducible(&g)?;
    match &cert.kind {
        Kind::Unique { primes } => check_unique(&g, groups, even()?, primes, cert.k),
        Kind::Chain(c) => check_chain(&g, groups, &even, c, cert.k),
    }
}

// ------------------------------------------------------------------ integers

fn bits(x: &BigInt) -> u64 {
    x.bits()
}

/// ceil(log2(x)) for x >= 1.
fn clog2(x: u64) -> u64 {
    if x <= 1 {
        0
    } else {
        64 - (x - 1).leading_zeros() as u64
    }
}

/// f with its content removed, made monic and integral: a^(n-1) f(x / a).
fn monic_form(f: &[BigInt]) -> R<Vec<BigInt>> {
    let mut f = f.to_vec();
    while f.last().map_or(false, |c| c.is_zero()) {
        f.pop();
    }
    ensure!(f.len() >= 2, "the polynomial must have positive degree");
    let n = f.len() - 1;
    let content = f.iter().fold(BigInt::zero(), |acc, c| acc.gcd(c));
    let f: Vec<BigInt> = f.iter().map(|c| c / &content).collect();
    let a = f[n].clone();
    Ok((0..=n).map(|i| if i == n { BigInt::one() } else { &f[i] * a.pow((n - 1 - i) as u32) }).collect())
}

/// The determinant of an integer matrix (fraction-free elimination).
fn determinant(mut a: Vec<Vec<BigInt>>) -> BigInt {
    let n = a.len();
    let mut sign = false;
    let mut prev = BigInt::one();
    for k in 0..n {
        if a[k][k].is_zero() {
            match (k + 1..n).find(|&i| !a[i][k].is_zero()) {
                Some(i) => {
                    a.swap(i, k);
                    sign = !sign;
                }
                None => return BigInt::zero(),
            }
        }
        // (each entry: two products and a division, at about the pivot's size)
        let w = crate::meter::limbs_of(a[k][k].bits());
        crate::meter::products(3 * ((n - k - 1) * (n - k - 1)) as u64, w, w);
        for i in k + 1..n {
            for j in k + 1..n {
                let v = &a[i][j] * &a[k][k] - &a[i][k] * &a[k][j];
                a[i][j] = v / &prev;
            }
        }
        prev = a[k][k].clone();
    }
    if sign {
        -a[n - 1][n - 1].clone()
    } else {
        a[n - 1][n - 1].clone()
    }
}

/// disc(g) = (-1)^(n(n-1)/2) Res(g, g') for monic g.
fn discriminant(g: &[BigInt]) -> BigInt {
    let n = g.len() - 1;
    if n == 1 {
        return BigInt::one();
    }
    let dg: Vec<BigInt> = (1..=n).map(|i| &g[i] * BigInt::from(i as u64)).collect();
    let size = 2 * n - 1;
    let mut s = vec![vec![BigInt::zero(); size]; size];
    for r in 0..n - 1 {
        for (i, c) in g.iter().rev().enumerate() {
            s[r][r + i] = c.clone();
        }
    }
    for r in 0..n {
        for (i, c) in dg.iter().rev().enumerate() {
            s[n - 1 + r][r + i] = c.clone();
        }
    }
    let res = determinant(s);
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

/// e with |z| < 2^e for every complex root z of the monic g (Fujiwara:
/// |z| <= 2 max_i |g_(n-i)|^(1/i), with |g_0 / 2|^(1/n) for i = n).
fn root_exponent(g: &[BigInt]) -> u64 {
    let n = g.len() - 1;
    let mut e = 0u64;
    for i in 1..=n {
        let b = bits(&g[n - i]);
        if b > 0 {
            e = e.max(b.div_ceil(i as u64));
        }
    }
    e + 1
}

/// e64 with |z| < 2^(e64/64) for every complex root z of the monic g
/// (Fujiwara, in 64ths of a bit, rounded up: |g_(n-i)|^(1/i) < 2^(bits/i)).
fn root_exponent64(g: &[BigInt]) -> u64 {
    let n = g.len() - 1;
    let mut e = 0u64;
    for i in 1..=n {
        let b = bits(&g[n - i]);
        if b > 0 {
            e = e.max((64 * b).div_ceil(i as u64));
        }
    }
    e + 64
}

/// e64 with |z| < 2^(e64/64) for every complex root z of the monic h: the
/// least of Fujiwara's bound for h and, for h(y + c) with c the rounded mean
/// of the roots (roots clustered away from 0), |c| + Fujiwara's bound for it.
fn root_exponent_shifted(h: &[BigInt]) -> u64 {
    let m = h.len() - 1;
    let plain = root_exponent64(h);
    if m < 2 {
        return plain;
    }
    // c = round(-h_(m-1) / m); h(y + c) by Horner's rule on the shift (Taylor)
    let c = (-&h[m - 1]).div_floor(&BigInt::from(m as u64));
    if c.is_zero() {
        return plain;
    }
    let mut s = h.to_vec();
    for i in 0..m {
        for j in (i..m).rev() {
            let t = &s[j + 1] * &c;
            s[j] += t;
        }
    }
    let e = root_exponent64(&s).div_ceil(64);
    // |z| <= |c| + 2^e < 2^(max(bits(c), e) + 1)
    plain.min(64 * (bits(&c).max(e) + 1))
}

/// log2 bound (in bits) for |T(z)| when |z| < 2^e.
fn tsch_bits(t: &[BigInt], e: u64) -> u64 {
    let terms = t.iter().filter(|c| !c.is_zero()).count() as u64;
    let m = t.iter().enumerate().filter(|(_, c)| !c.is_zero()).map(|(j, c)| bits(c) + j as u64 * e).max().unwrap_or(0);
    m + clog2(terms.max(1))
}

fn is_prime_u64(n: u64) -> bool {
    if n < 2 {
        return false;
    }
    for p in [2u64, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
        if n % p == 0 {
            return n == p;
        }
    }
    // Miller-Rabin with the first twelve primes: deterministic below 2^64
    let md = Modulus::new(n);
    let (mut d, mut s) = (n - 1, 0);
    while d % 2 == 0 {
        d /= 2;
        s += 1;
    }
    'witness: for a in [2u64, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
        let mut x = md.pow(a, d);
        if x == 1 || x == n - 1 {
            continue;
        }
        for _ in 1..s {
            x = md.mul(x, x);
            if x == n - 1 {
                continue 'witness;
            }
        }
        return false;
    }
    true
}

// ------------------------------------------------------------------ polynomials mod a word prime

/// Polynomials over F_l (constant term first, no trailing zeros).
struct Fl {
    md: Modulus,
}

impl Fl {
    fn new(l: u64) -> Fl {
        Fl { md: Modulus::new(l) }
    }
    fn l(&self) -> u64 {
        self.md.n
    }
    fn trim(mut v: Vec<u64>) -> Vec<u64> {
        while v.last() == Some(&0) {
            v.pop();
        }
        v
    }
    fn of_big(&self, x: &BigInt) -> u64 {
        reduce_big(x, &self.md)
    }
    fn mul(&self, a: &[u64], b: &[u64]) -> Vec<u64> {
        if a.is_empty() || b.is_empty() {
            return vec![];
        }
        crate::meter::words((a.len() * b.len()) as u64);
        let mut c = vec![0u64; a.len() + b.len() - 1];
        for (i, &x) in a.iter().enumerate() {
            if x == 0 {
                continue;
            }
            for (j, &y) in b.iter().enumerate() {
                c[i + j] = self.md.add(c[i + j], self.md.mul(x, y));
            }
        }
        Fl::trim(c)
    }
    fn sub(&self, a: &[u64], b: &[u64]) -> Vec<u64> {
        let mut c = vec![0u64; a.len().max(b.len())];
        for (i, &x) in a.iter().enumerate() {
            c[i] = x;
        }
        for (i, &y) in b.iter().enumerate() {
            c[i] = self.md.sub(c[i], y);
        }
        Fl::trim(c)
    }
    /// (quotient, remainder) of a by b != 0.
    fn divrem(&self, a: &[u64], b: &[u64]) -> (Vec<u64>, Vec<u64>) {
        let db = b.len() - 1;
        if a.len() < b.len() {
            return (vec![], a.to_vec());
        }
        let inv = self.md.inv(b[db]).unwrap();
        let mut r = a.to_vec();
        let mut q = vec![0u64; a.len() - db];
        for i in (db..a.len()).rev() {
            let c = self.md.mul(r[i], inv);
            q[i - db] = c;
            if c != 0 {
                for j in 0..=db {
                    r[i - db + j] = self.md.sub(r[i - db + j], self.md.mul(c, b[j]));
                }
            }
        }
        r.truncate(db);
        (Fl::trim(q), Fl::trim(r))
    }
    fn rem(&self, a: &[u64], b: &[u64]) -> Vec<u64> {
        self.divrem(a, b).1
    }
    fn gcd(&self, a: &[u64], b: &[u64]) -> Vec<u64> {
        let (mut a, mut b) = (Fl::trim(a.to_vec()), Fl::trim(b.to_vec()));
        while !b.is_empty() {
            let r = self.rem(&a, &b);
            a = b;
            b = r;
        }
        if let Some(&lc) = a.last() {
            let inv = self.md.inv(lc).unwrap();
            a.iter_mut().for_each(|c| *c = self.md.mul(*c, inv));
        }
        a
    }
    fn mulmod(&self, a: &[u64], b: &[u64], m: &[u64]) -> Vec<u64> {
        self.rem(&self.mul(a, b), m)
    }
    /// a^e mod m, e a big exponent.
    fn powmod(&self, a: &[u64], e: &BigUint, m: &[u64]) -> Vec<u64> {
        let mut r = self.rem(&[1], m);
        for i in (0..e.bits()).rev() {
            r = self.mulmod(&r, &r, m);
            if e.bit(i) {
                r = self.mulmod(&r, a, m);
            }
        }
        r
    }
    fn deriv(&self, a: &[u64]) -> Vec<u64> {
        Fl::trim((1..a.len()).map(|i| self.md.mul(a[i], i as u64 % self.l())).collect())
    }
}

/// x mod l.
fn reduce_big(x: &BigInt, md: &Modulus) -> u64 {
    let (sign, digits) = x.to_u64_digits();
    let mut r = 0u64;
    for &d in digits.iter().rev() {
        r = md.reduce_wide(r, d);
    }
    if sign == Sign::Minus {
        md.neg(r)
    } else {
        r
    }
}

/// The cycle type (degrees of the irreducible factors, largest first) of the
/// monic g modulo the prime l, if g is squarefree mod l.
fn cycle_type(g: &[BigInt], l: u64) -> Option<Vec<usize>> {
    let fl = Fl::new(l);
    let f: Vec<u64> = Fl::trim(g.iter().map(|c| fl.of_big(c)).collect());
    if f.len() != g.len() || fl.gcd(&f, &fl.deriv(&f)).len() != 1 {
        return None;
    }
    let lb = BigUint::from(l);
    let x = vec![0, 1];
    let mut rest = f;
    let mut h = fl.rem(&x, &rest);
    let mut out = vec![];
    let mut d = 0;
    while rest.len() > 1 {
        d += 1;
        let deg = rest.len() - 1;
        if 2 * d > deg {
            out.push(deg);
            break;
        }
        // h = x^(l^d) mod rest
        h = fl.powmod(&h, &lb, &rest);
        let gd = fl.gcd(&rest, &fl.sub(&h, &x));
        let dg = gd.len() - 1;
        if dg > 0 {
            out.extend(std::iter::repeat(d).take(dg / d));
            rest = fl.divrem(&rest, &gd).0;
            h = fl.rem(&h, &rest);
        }
    }
    out.sort_unstable_by(|a, b| b.cmp(a));
    Some(out)
}

/// mu irreducible over F_p (Rabin): x^(p^D) = x mod mu, and x^(p^(D/s)) - x
/// is prime to mu for each prime s dividing D.
fn irreducible_mod(mu: &[u64], p: u64) -> bool {
    let fl = Fl::new(p);
    let mu = Fl::trim(mu.to_vec());
    if mu.len() < 2 || mu[mu.len() - 1] != 1 {
        return false;
    }
    let d = mu.len() - 1;
    if d == 1 {
        return true;
    }
    let x = vec![0u64, 1];
    let frob = |k: usize| -> Vec<u64> {
        let mut h = fl.rem(&x, &mu);
        for _ in 0..k {
            h = fl.powmod(&h, &BigUint::from(p), &mu);
        }
        h
    };
    if fl.sub(&frob(d), &x).len() > 0 {
        return false;
    }
    let mut s = 2;
    let mut rest = d;
    while rest > 1 {
        if rest % s == 0 {
            if fl.gcd(&mu, &fl.sub(&frob(d / s), &x)).len() != 1 {
                return false;
            }
            while rest % s == 0 {
                rest /= s;
            }
        }
        s += 1;
    }
    true
}

/// Some prime l (among the first few hundred) with f~ squarefree mod l: then
/// f~ is squarefree (a square factor of the monic f~ stays one mod every l).
/// False decides nothing: the discriminant then decides.
fn squarefree_mod_some_prime(g: &[BigInt]) -> bool {
    let mut l = 2u64;
    for _ in 0..300 {
        l += 1;
        while !is_prime_u64(l) {
            l += 1;
        }
        let fl = Fl::new(l);
        let f: Vec<u64> = Fl::trim(g.iter().map(|c| fl.of_big(c)).collect());
        if f.len() == g.len() && fl.gcd(&f, &fl.deriv(&f)).len() == 1 {
            return true;
        }
    }
    false
}

/// f irreducible over Q: the factor degrees mod primes leave no proper
/// degree (a factor's degree is a sum of factor degrees mod every prime), or
/// else the exact test.
fn irreducible(g: &[BigInt]) -> R<()> {
    let n = g.len() - 1;
    // possible[d]: some factor of degree d is compatible with every prime so far
    let mut possible = vec![true; n + 1];
    let mut tried = 0;
    let mut l = 2u64;
    // (f is squarefree, so all but finitely many primes serve; the search
    // still ends, after 5000 primes, in the exact test)
    let mut looked = 0;
    while tried < 60 && looked < 5000 {
        l += 1;
        if !is_prime_u64(l) {
            continue;
        }
        looked += 1;
        sagebrush_interrupt::check();
        let Some(t) = cycle_type(g, l) else { continue };
        tried += 1;
        let mut sums = vec![false; n + 1];
        sums[0] = true;
        for &c in &t {
            for s in (c..=n).rev() {
                if sums[s - c] {
                    sums[s] = true;
                }
            }
        }
        for d in 0..=n {
            possible[d] &= sums[d];
        }
        if (1..n).all(|d| !possible[d]) {
            return Ok(());
        }
    }
    match sagebrush_poly::try_is_irreducible(g) {
        Ok(true) => Ok(()),
        Ok(false) => Err("the polynomial is reducible".into()),
        Err(e) => Err(format!("irreducibility could not be decided: {}", e)),
    }
}

// ------------------------------------------------------------------ Z_q / p^J

/// Arithmetic in Z / p^J.
trait Coef {
    type C: Clone + PartialEq + std::fmt::Debug;
    fn p(&self) -> u64;
    fn j(&self) -> u32;
    fn zero(&self) -> Self::C;
    fn of_u64(&self, x: u64) -> Self::C;
    fn of_big(&self, x: &BigInt) -> Self::C;
    fn add(&self, a: &Self::C, b: &Self::C) -> Self::C;
    fn sub(&self, a: &Self::C, b: &Self::C) -> Self::C;
    fn mul(&self, a: &Self::C, b: &Self::C) -> Self::C;
    fn is_zero(&self, a: &Self::C) -> bool;
    /// min(v_p(a), J)
    fn val(&self, a: &Self::C) -> u32;
    /// the residue in (-p^J/2, p^J/2]
    fn sym(&self, a: &Self::C) -> BigInt;
    /// Charges n products of coefficients to the engine's meter.
    fn charge(&self, n: u64);
    /// Charges a product in Z_q of degree d (with its reduction).
    fn charge_mul(&self, d: usize) {
        self.charge((d * d + d) as u64);
    }
    /// The same ring at precision p^j (residues mod p^i, i <= j, are elements).
    fn at(&self, j: u32) -> Self
    where
        Self: Sized;
    /// x y mod (mu, p^J) for elements of Z_q (D coordinates; mu monic of
    /// degree D, its lower coefficients given).
    fn mul_q(&self, x: &[Self::C], y: &[Self::C], mu: &[Self::C]) -> Vec<Self::C> {
        let d = mu.len();
        let mut c = vec![self.zero(); 2 * d - 1];
        for (i, u) in x.iter().enumerate() {
            if self.is_zero(u) {
                continue;
            }
            for (j, v) in y.iter().enumerate() {
                c[i + j] = self.add(&c[i + j], &self.mul(u, v));
            }
        }
        for i in (d..2 * d - 1).rev() {
            let t = c[i].clone();
            if self.is_zero(&t) {
                continue;
            }
            for jj in 0..d {
                c[i - d + jj] = self.sub(&c[i - d + jj], &self.mul(&t, &mu[jj]));
            }
        }
        c.truncate(d);
        c
    }
}

/// p^J < 2^62: words.
struct Word {
    p: u64,
    j: u32,
    md: Modulus,
}

impl Coef for Word {
    type C = u64;
    fn p(&self) -> u64 {
        self.p
    }
    fn j(&self) -> u32 {
        self.j
    }
    fn zero(&self) -> u64 {
        0
    }
    fn of_u64(&self, x: u64) -> u64 {
        self.md.reduce(x)
    }
    fn of_big(&self, x: &BigInt) -> u64 {
        reduce_big(x, &self.md)
    }
    fn add(&self, a: &u64, b: &u64) -> u64 {
        self.md.add(*a, *b)
    }
    fn sub(&self, a: &u64, b: &u64) -> u64 {
        self.md.sub(*a, *b)
    }
    fn mul(&self, a: &u64, b: &u64) -> u64 {
        self.md.mul(*a, *b)
    }
    fn is_zero(&self, a: &u64) -> bool {
        *a == 0
    }
    fn val(&self, a: &u64) -> u32 {
        let mut v = 0;
        let mut x = *a;
        if x == 0 {
            return self.j;
        }
        while x % self.p == 0 {
            x /= self.p;
            v += 1;
        }
        v.min(self.j)
    }
    fn sym(&self, a: &u64) -> BigInt {
        if *a > self.md.n / 2 {
            BigInt::from(*a) - BigInt::from(self.md.n)
        } else {
            BigInt::from(*a)
        }
    }
    fn charge(&self, n: u64) {
        crate::meter::words(n);
    }
    fn at(&self, j: u32) -> Word {
        word_ring(self.p, j).expect("a smaller precision fits in a word")
    }
}

/// p^J of any size.
struct Big {
    p: u64,
    j: u32,
    pk: BigInt,
}

impl Coef for Big {
    type C = BigInt;
    fn p(&self) -> u64 {
        self.p
    }
    fn j(&self) -> u32 {
        self.j
    }
    fn zero(&self) -> BigInt {
        BigInt::zero()
    }
    fn of_u64(&self, x: u64) -> BigInt {
        BigInt::from(x).mod_floor(&self.pk)
    }
    fn of_big(&self, x: &BigInt) -> BigInt {
        x.mod_floor(&self.pk)
    }
    fn add(&self, a: &BigInt, b: &BigInt) -> BigInt {
        let s = a + b;
        if s >= self.pk {
            s - &self.pk
        } else {
            s
        }
    }
    fn sub(&self, a: &BigInt, b: &BigInt) -> BigInt {
        let s = a - b;
        if s.is_negative() {
            s + &self.pk
        } else {
            s
        }
    }
    fn mul(&self, a: &BigInt, b: &BigInt) -> BigInt {
        (a * b).mod_floor(&self.pk)
    }
    fn is_zero(&self, a: &BigInt) -> bool {
        a.is_zero()
    }
    fn val(&self, a: &BigInt) -> u32 {
        if a.is_zero() {
            return self.j;
        }
        let p = BigInt::from(self.p);
        let mut x = a.clone();
        let mut v = 0;
        loop {
            let (q, r) = x.div_rem(&p);
            if !r.is_zero() || v >= self.j {
                break;
            }
            x = q;
            v += 1;
        }
        v.min(self.j)
    }
    fn sym(&self, a: &BigInt) -> BigInt {
        if a + a > self.pk {
            a - &self.pk
        } else {
            a.clone()
        }
    }
    fn charge(&self, n: u64) {
        let w = crate::meter::limbs_of(self.pk.bits());
        crate::meter::products(n, w, w);
    }
    fn charge_mul(&self, d: usize) {
        let bits = self.pk.bits();
        let w = crate::meter::limbs_of(bits);
        if d >= 6 && bits >= 256 {
            // (mul_q: one packed product, then the reduction by mu)
            let l = (d * (2 * w as usize + 1)) as u64;
            crate::meter::products(1, l, l);
            crate::meter::products((d * d) as u64, 2 * w, 1);
            crate::meter::products(d as u64, w, w);
        } else {
            crate::meter::products((d * d) as u64, w, w);
            crate::meter::products((d * d) as u64, 2 * w, 1);
            crate::meter::products(d as u64, w, w);
        }
    }
    fn at(&self, j: u32) -> Big {
        big_ring(self.p, j)
    }
    /// (large D and p^J: one product of packed integers, then mu with the
    /// coefficients unreduced, mu's coefficients being below p)
    fn mul_q(&self, x: &[BigInt], y: &[BigInt], mu: &[BigInt]) -> Vec<BigInt> {
        let d = mu.len();
        let bits = self.pk.bits();
        // (packed only when both are residues: in [0, p^J), no sign)
        let residues = |v: &[BigInt]| v.iter().all(|c| !c.is_negative() && *c < self.pk);
        let mut c: Vec<BigInt> = if d >= 6 && bits >= 256 && residues(x) && residues(y) {
            packed_product(x, y, bits)
        } else {
            let mut c = vec![BigInt::zero(); 2 * d - 1];
            for (i, u) in x.iter().enumerate() {
                if u.is_zero() {
                    continue;
                }
                for (j, v) in y.iter().enumerate() {
                    c[i + j] += u * v;
                }
            }
            c
        };
        for i in (d..2 * d - 1).rev() {
            let t = std::mem::take(&mut c[i]);
            if t.is_zero() {
                continue;
            }
            for jj in 0..d {
                if !mu[jj].is_zero() {
                    c[i - d + jj] -= &t * &mu[jj];
                }
            }
        }
        c.truncate(d);
        c.into_iter().map(|v| v.mod_floor(&self.pk)).collect()
    }
}

/// x y for vectors of nonnegative integers below 2^bits (as polynomials),
/// by Kronecker substitution into whole 64-bit words.  (Callers check: a sign
/// or a wider coefficient would be lost in the packing.)
fn packed_product(x: &[BigInt], y: &[BigInt], bits: u64) -> Vec<BigInt> {
    debug_assert!(x.iter().chain(y).all(|c| !c.is_negative() && c.bits() <= bits));
    let out = x.len() + y.len() - 1;
    let lenbits = 64 - (x.len().min(y.len()) as u64).leading_zeros() as u64;
    let slot = (2 * bits + lenbits + 1).div_ceil(64) as usize;
    let pack = |v: &[BigInt]| -> BigUint {
        let mut limbs = vec![0u64; v.len() * slot];
        for (i, c) in v.iter().enumerate() {
            let (_, d) = c.to_u64_digits();
            limbs[i * slot..i * slot + d.len()].copy_from_slice(&d);
        }
        BigUint::from_slice_u64(&limbs)
    };
    let d = (pack(x) * pack(y)).to_u64_digits();
    (0..out)
        .map(|i| {
            let lo = (i * slot).min(d.len());
            let hi = ((i + 1) * slot).min(d.len());
            BigInt::from_biguint(Sign::Plus, BigUint::from_slice_u64(&d[lo..hi]))
        })
        .collect()
}

/// Z_q / p^J = (Z/p^J)[t]/(mu), mu a monic lift of the modulus of F_q.
struct Zq<A: Coef> {
    a: A,
    d: usize,
    /// mu_0 .. mu_(D-1) (mu monic of degree D)
    mu: Vec<A::C>,
}

type El<A> = Vec<<A as Coef>::C>;

impl<A: Coef> Zq<A> {
    fn new(a: A, mu: &[u64]) -> Zq<A> {
        let d = mu.len() - 1;
        let m = mu[..d].iter().map(|&c| a.of_u64(c)).collect();
        Zq { a, d, mu: m }
    }
    fn zero(&self) -> El<A> {
        vec![self.a.zero(); self.d]
    }
    fn scalar(&self, c: A::C) -> El<A> {
        let mut v = self.zero();
        v[0] = c;
        v
    }
    fn of_fq(&self, x: &[u64]) -> El<A> {
        x.iter().map(|&c| self.a.of_u64(c)).collect()
    }
    fn add(&self, x: &El<A>, y: &El<A>) -> El<A> {
        x.iter().zip(y).map(|(u, v)| self.a.add(u, v)).collect()
    }
    fn sub(&self, x: &El<A>, y: &El<A>) -> El<A> {
        x.iter().zip(y).map(|(u, v)| self.a.sub(u, v)).collect()
    }
    fn mul(&self, x: &El<A>, y: &El<A>) -> El<A> {
        self.a.charge_mul(self.d);
        if self.d == 1 {
            return vec![self.a.mul(&x[0], &y[0])];
        }
        self.a.mul_q(x, y, &self.mu)
    }
    fn add_scalar(&self, x: &El<A>, c: &A::C) -> El<A> {
        let mut v = x.clone();
        v[0] = self.a.add(&v[0], c);
        v
    }
    /// P(x) for P with coefficients in Z / p^J (Horner).
    fn eval(&self, p: &[A::C], x: &El<A>) -> El<A> {
        let mut r = self.zero();
        for c in p.iter().rev() {
            r = self.mul(&r, x);
            r = self.add_scalar(&r, c);
        }
        r
    }
    /// P(x) given the powers x^0, x^1, .. (at least as many as P's coefficients).
    fn eval_pows(&self, p: &[A::C], pw: &[El<A>]) -> El<A> {
        self.a.charge((p.len() * self.d) as u64);
        let mut r = self.zero();
        for (c, x) in p.iter().zip(pw) {
            if self.a.is_zero(c) {
                continue;
            }
            for (ra, xa) in r.iter_mut().zip(x) {
                *ra = self.a.add(ra, &self.a.mul(c, xa));
            }
        }
        r
    }
    fn val(&self, x: &El<A>) -> u32 {
        x.iter().map(|c| self.a.val(c)).min().unwrap_or(self.a.j())
    }
    fn is_zero(&self, x: &El<A>) -> bool {
        x.iter().all(|c| self.a.is_zero(c))
    }
    fn coefs(&self, p: &[BigInt]) -> Vec<A::C> {
        p.iter().map(|c| self.a.of_big(c)).collect()
    }
}

/// F_q = F_p[t]/(mu) on words, for the numbering's checks.
struct Fq {
    fl: Fl,
    mu: Vec<u64>,
}

impl Fq {
    fn d(&self) -> usize {
        self.mu.len() - 1
    }
    fn norm(&self, x: &[u64]) -> Vec<u64> {
        let mut v = self.fl.rem(&Fl::trim(x.to_vec()), &self.mu);
        v.resize(self.d(), 0);
        v
    }
    fn mul(&self, x: &[u64], y: &[u64]) -> Vec<u64> {
        self.norm(&self.fl.mul(&Fl::trim(x.to_vec()), &Fl::trim(y.to_vec())))
    }
    fn eval(&self, g: &[BigInt], x: &[u64]) -> Vec<u64> {
        let mut r = vec![0u64; self.d()];
        for c in g.iter().rev() {
            r = self.mul(&r, x);
            r[0] = self.fl.md.add(r[0], self.fl.of_big(c));
        }
        r
    }
    fn pow(&self, x: &[u64], e: &BigUint) -> Vec<u64> {
        let xt = Fl::trim(x.to_vec());
        let mut v = self.fl.powmod(&xt, e, &self.mu);
        v.resize(self.d(), 0);
        v
    }
    /// 1/x (extended Euclid over F_p).
    fn inv(&self, x: &[u64]) -> Option<Vec<u64>> {
        let fl = &self.fl;
        let (mut r0, mut r1) = (self.mu.clone(), Fl::trim(x.to_vec()));
        let (mut s0, mut s1): (Vec<u64>, Vec<u64>) = (vec![], vec![1]);
        while !r1.is_empty() {
            let (q, r) = fl.divrem(&r0, &r1);
            let s = fl.sub(&s0, &fl.mul(&q, &s1));
            r0 = r1;
            r1 = r;
            s0 = s1;
            s1 = s;
        }
        if r0.len() != 1 {
            return None;
        }
        let inv = fl.md.inv(r0[0])?;
        let v: Vec<u64> = s0.iter().map(|&c| fl.md.mul(c, inv)).collect();
        Some(self.norm(&v))
    }
}

/// The verified numbering: the roots mod p, the Frobenius permutation, and
/// the roots lifted to Z_q / p^J on demand.
struct Roots<'a> {
    g: &'a [BigInt],
    num: &'a Numbering,
    fq: Fq,
    /// r_i^p = r_pi(i)
    pi: Perm,
}

impl<'a> Roots<'a> {
    fn new(g: &'a [BigInt], num: &'a Numbering) -> R<Roots<'a>> {
        let n = g.len() - 1;
        ensure!(is_prime_u64(num.p), "{} is not a prime", num.p);
        // (monic of exact degree D >= 1, as written: no trailing zeros, which
        // would make the roots' coordinates disagree with the degree)
        ensure!(num.modulus.len() >= 2, "the modulus of F_q has {} coefficients: no degree", num.modulus.len());
        let d = num.modulus.len() - 1;
        ensure!(num.modulus[d] == 1, "the modulus of F_q is not monic of degree {} (its leading coefficient is {})", d, num.modulus[d]);
        ensure!(num.modulus.iter().all(|&c| c < num.p), "the modulus is not reduced mod p");
        ensure!(irreducible_mod(&num.modulus, num.p), "the modulus of F_q is not irreducible mod {}", num.p);
        ensure!(num.roots.len() == n, "{} roots for degree {}", num.roots.len(), n);
        let fq = Fq { fl: Fl::new(num.p), mu: num.modulus.clone() };
        let mut index: HashMap<Vec<u64>, usize> = HashMap::new();
        for (i, r) in num.roots.iter().enumerate() {
            ensure!(r.len() == d && r.iter().all(|&c| c < num.p), "root {} is not an element of F_q", i);
            ensure!(fq.eval(g, r).iter().all(|&c| c == 0), "root {} is not a root of f mod p", i);
            if let Some(&e) = index.get(r) {
                return Err(format!("roots {} and {} are equal", e, i));
            }
            index.insert(r.clone(), i);
        }
        let pb = BigUint::from(num.p);
        let mut img = vec![0u32; n];
        for (i, r) in num.roots.iter().enumerate() {
            let rp = fq.pow(r, &pb);
            img[i] = *index.get(&rp).ok_or("the roots are not closed under the Frobenius")? as u32;
        }
        let pi = Perm::from_images(img)?;
        Ok(Roots { g, num, fq, pi })
    }

    /// The roots in Z_q / p^J: one Newton lift per cycle of the Frobenius,
    /// the others by the Frobenius automorphism phi (phi(r_i) = r_pi(i)).
    fn lift<A: Coef>(&self, zq: &Zq<A>) -> R<Vec<El<A>>> {
        let n = self.num.roots.len();
        let j = zq.a.j();
        let dg: Vec<BigInt> = (1..self.g.len()).map(|i| &self.g[i] * BigInt::from(i as u64)).collect();
        // the precisions of Newton's steps: J, J/2, ..., 1, doubling up to J
        let mut precs = vec![j];
        while *precs.last().unwrap() > 1 {
            let x = *precs.last().unwrap();
            precs.push(x.div_ceil(2));
        }
        precs.reverse();
        let levels: Vec<Zq<A>> = precs.iter().map(|&jj| Zq::new(zq.a.at(jj), &self.num.modulus)).collect();
        let newton = |x0: &[u64], fbig: &[BigInt], dfbig: &[BigInt], dfq: Vec<u64>| -> R<El<A>> {
            let w0 = self.fq.inv(&dfq).ok_or("a root is not simple mod p")?;
            let mut r = zq.of_fq(x0);
            let mut w = zq.of_fq(&w0);
            // (w is good to the previous precision: each step makes r good
            // to this one, and w with two corrections)
            for z in levels.iter().skip(1) {
                let f = z.coefs(fbig);
                let df = z.coefs(dfbig);
                let two = z.scalar(z.a.of_u64(2));
                r = z.sub(&r, &z.mul(&z.eval(&f, &r), &w));
                let dr = z.eval(&df, &r);
                for _ in 0..2 {
                    w = z.mul(&w, &z.sub(&two, &z.mul(&dr, &w)));
                }
            }
            ensure!(zq.is_zero(&zq.eval(&zq.coefs(fbig), &r)), "Newton's iteration failed");
            Ok(r)
        };
        // phi on Z_q: t -> the root of mu near t^p
        let d = zq.d;
        let phi_cols: Option<Vec<El<A>>> = if d > 1 && j > 1 {
            let mu_big: Vec<BigInt> = self.num.modulus.iter().map(|&c| BigInt::from(c)).collect();
            let dmu: Vec<BigInt> = (1..mu_big.len()).map(|i| &mu_big[i] * BigInt::from(i as u64)).collect();
            let mut t = vec![0u64; d];
            t[1] = 1;
            let tp = self.fq.pow(&t, &BigUint::from(self.num.p));
            let dq = self.fq.eval(&dmu, &tp);
            let phit = newton(&tp, &mu_big, &dmu, dq)?;
            let mut cols = vec![zq.scalar(zq.a.of_u64(1)), phit.clone()];
            for _ in 2..d {
                let x = zq.mul(cols.last().unwrap(), &phit);
                cols.push(x);
            }
            Some(cols)
        } else {
            None
        };
        let mut out: Vec<Option<El<A>>> = vec![None; n];
        for i in 0..n {
            if out[i].is_some() {
                continue;
            }
            sagebrush_interrupt::check();
            crate::meter::poll()?;
            let dgq = self.fq.eval(&dg, &self.num.roots[i]);
            let mut r = newton(&self.num.roots[i], self.g, &dg, dgq)?;
            let mut k = i;
            loop {
                out[k] = Some(r.clone());
                let next = self.pi.image(k as u32) as usize;
                if next == i {
                    break;
                }
                match &phi_cols {
                    Some(cols) => {
                        let mut y = zq.zero();
                        for (c, col) in r.iter().zip(cols) {
                            if !zq.a.is_zero(c) {
                                let s: El<A> = col.iter().map(|x| zq.a.mul(x, c)).collect();
                                y = zq.add(&y, &s);
                            }
                        }
                        r = y;
                    }
                    None => {
                        // D = 1 (pi = identity) or J = 1 (the roots mod p themselves)
                        r = zq.of_fq(&self.num.roots[next]);
                    }
                }
                k = next;
            }
        }
        let out: Vec<El<A>> = out.into_iter().map(|r| r.unwrap()).collect();
        // each lift reduces to its root mod p (and is a root mod p^J: Newton's
        // lifts were checked, and phi maps roots of f to roots of f)
        for (i, r) in out.iter().enumerate() {
            let low: Vec<u64> = r.iter().map(|c| reduce_mod_p(&zq.a, c)).collect();
            ensure!(low == self.num.roots[i], "the lift of root {} does not reduce to it", i);
        }
        Ok(out)
    }
}

fn reduce_mod_p<A: Coef>(a: &A, c: &A::C) -> u64 {
    let s = a.sym(c);
    s.mod_floor(&BigInt::from(a.p())).to_u64().unwrap()
}

/// Z / p^J on words, when p^J < 2^62.
fn word_ring(p: u64, j: u32) -> Option<Word> {
    let mut pk: u64 = 1;
    for _ in 0..j {
        pk = pk.checked_mul(p).filter(|&x| x < 1 << 62)?;
    }
    Some(Word { p, j, md: Modulus::new(pk) })
}

fn big_ring(p: u64, j: u32) -> Big {
    Big { p, j, pk: BigInt::from(p).pow(j) }
}

/// A J with p^J > 2^b (64 log2 p >= bits(p^64) - 1, so J = ceil(64 b / (bits(p^64) - 1)) will do).
fn digits_for_bits(p: u64, b: u64) -> R<u32> {
    let l64 = BigInt::from(p).pow(64).bits() - 1;
    let j = (64u128 * b as u128).div_ceil(l64 as u128) + 1;
    u32::try_from(j).map_err(|_| format!("a precision of {} bits cannot be represented", b))
}

/// Reserve the memory of the roots and the temporaries of Z_q / p^J (with
/// D coordinates) before working at that precision.
fn reserve_precision(n: usize, d: usize, p: u64, j: u32) -> R<sagebrush_ledger::Reservation> {
    reserve_elements(8 * (n as u64 + 8), d, p, j)
}

/// Reserve `count` elements of Z_q / p^J (D coordinates of bits(p) J bits).
fn reserve_elements(count: u64, d: usize, p: u64, j: u32) -> R<sagebrush_ledger::Reservation> {
    let bits = (64 - p.leading_zeros() as u64) * j as u64;
    let bytes = (count as u128 * d as u128 * (bits as u128 / 8 + 32)).min(u64::MAX as u128) as u64;
    sagebrush_ledger::reserve("the p-adic values of a Galois certificate", bytes).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ groups

/// a o b as functions: i -> a(b(i)).
fn comp(a: &Perm, b: &Perm) -> Perm {
    b.mul(a)
}

/// x^-1 o h o x.
fn conjf(h: &Perm, x: &Perm) -> Perm {
    comp(&x.inv(), &comp(h, x))
}

fn conj_gens(t: &TGroup, c: &Perm) -> Vec<Perm> {
    t.gens.iter().map(|x| conjf(x, c)).collect()
}

fn set_image(s: u64, g: &Perm) -> u64 {
    let mut r = 0u64;
    let mut x = s;
    while x != 0 {
        let i = x.trailing_zeros();
        r |= 1u64 << g.image(i);
        x &= x - 1;
    }
    r
}

/// The orbit of the set s under the group generated by gens, of at most
/// `most` sets (reserved before).
fn set_orbit(s: u64, gens: &[Perm], most: u128) -> R<Vec<u64>> {
    let bytes = most.saturating_mul(40).min(u64::MAX as u128) as u64;
    let _r = sagebrush_ledger::reserve("an orbit of sets in a Galois certificate", bytes).map_err(|e| e.to_string())?;
    let mut seen: HashSet<u64> = HashSet::new();
    seen.insert(s);
    let mut out = vec![s];
    let mut i = 0;
    while i < out.len() {
        if i % 1024 == 0 {
            sagebrush_interrupt::check();
            crate::meter::poll()?;
            crate::meter::words(1024 * gens.len() as u64);
        }
        for g in gens {
            let t = set_image(out[i], g);
            if seen.insert(t) {
                out.push(t);
            }
        }
        i += 1;
    }
    Ok(out)
}

/// The canonical representative of the coset s o K (least images of K's base).
fn canonical(s: &Perm, k: &Group) -> Perm {
    let mut s = s.clone();
    for lv in &k.chain.levels {
        let best = lv.orbit.iter().copied().min_by_key(|&p| s.image(p)).unwrap();
        let u = &lv.trans[best as usize].as_ref().unwrap().0;
        s = comp(&s, u);
    }
    s
}

/// Representatives of the cosets s o K of K in the group generated by gens
/// (the first one is K itself).
fn cosets(n: usize, gens: &[Perm], k: &Group, index: u128) -> R<Vec<Perm>> {
    let bytes = index.saturating_mul(8 * n as u128 + 64).min(u64::MAX as u128) as u64;
    let _r = sagebrush_ledger::reserve("the cosets of a Galois certificate", bytes).map_err(|e| e.to_string())?;
    let first = canonical(&Perm::identity(n), k);
    let mut seen: HashSet<Perm> = HashSet::new();
    seen.insert(first.clone());
    let mut reps = vec![first];
    let mut i = 0;
    while i < reps.len() {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        crate::meter::words((gens.len() * n * k.chain.levels.len().max(1)) as u64);
        for x in gens {
            let c = canonical(&comp(x, &reps[i]), k);
            if seen.insert(c.clone()) {
                reps.push(c);
            }
        }
        i += 1;
    }
    ensure!(reps.len() as u128 == index, "{} cosets found, the index is {}", reps.len(), index);
    Ok(reps)
}

// ------------------------------------------------------------------ invariants

enum Poly {
    Sum(Vec<Vec<(u8, u8)>>),
    Product(Vec<(Vec<u8>, Vec<u8>)>),
}

fn act_mono(m: &[(u8, u8)], g: &Perm) -> Vec<(u8, u8)> {
    let mut v: Vec<(u8, u8)> = m.iter().map(|&(i, e)| (g.image(i as u32) as u8, e)).collect();
    v.sort_unstable();
    v
}

fn act_set(u: &[u8], g: &Perm) -> Vec<u8> {
    let mut v: Vec<u8> = u.iter().map(|&x| g.image(x as u32) as u8).collect();
    v.sort_unstable();
    v
}

/// The form g(U, V) oriented with U < V, and whether it was reversed.
fn act_form(a: &(Vec<u8>, Vec<u8>), g: &Perm) -> ((Vec<u8>, Vec<u8>), bool) {
    let (x, y) = (act_set(&a.0, g), act_set(&a.1, g));
    if x < y {
        ((x, y), false)
    } else {
        ((y, x), true)
    }
}

/// A reservation for items of `per` bytes each, grown (doubling) before
/// they are allocated.
struct Held {
    what: &'static str,
    per: u64,
    items: u64,
    r: sagebrush_ledger::Reservation,
}

impl Held {
    fn new(what: &'static str, per: u64) -> R<Held> {
        let r = sagebrush_ledger::reserve(what, per.saturating_mul(1024)).map_err(|e| e.to_string())?;
        Ok(Held { what, per, items: 1024, r })
    }
    /// Room for `count` items.
    fn room(&mut self, count: u64) -> R<()> {
        if count > self.items {
            let more = self.items.max(count - self.items);
            self.r.grow(self.what, more.saturating_mul(self.per)).map_err(|e| e.to_string())?;
            self.items += more;
        }
        Ok(())
    }
}

/// The invariant described by `inv`, built under the group generated by
/// gens, and checked to be invariant under it.
fn build_invariant(n: usize, inv: &Invariant, gens: &[Perm]) -> R<Poly> {
    match inv {
        Invariant::Monomial(m) => {
            ensure!(!m.is_empty() && m.iter().all(|&(i, e)| (i as usize) < n && e > 0), "a bad monomial");
            let mut m0 = m.clone();
            m0.sort_unstable();
            ensure!(m0.windows(2).all(|w| w[0].0 != w[1].0), "a point repeats in the monomial");
            // (each term twice, in the list and the set: reserved as they come)
            let per = 2 * (48 + 2 * m0.len() as u64);
            let mut held = Held::new("the terms of an invariant in a Galois certificate", per)?;
            let mut seen: HashSet<Vec<(u8, u8)>> = HashSet::new();
            seen.insert(m0.clone());
            let mut out = vec![m0];
            let mut i = 0;
            while i < out.len() {
                if i % 1024 == 0 {
                    sagebrush_interrupt::check();
                }
                for g in gens {
                    let t = act_mono(&out[i], g);
                    if !seen.contains(&t) {
                        held.room(out.len() as u64 + 1)?;
                        seen.insert(t.clone());
                        out.push(t);
                    }
                }
                i += 1;
            }
            Ok(Poly::Sum(out))
        }
        Invariant::Product(seeds) => {
            ensure!(!seeds.is_empty(), "an empty product");
            let per = 2 * (96 + n as u64);
            let mut held = Held::new("the linear forms of an invariant in a Galois certificate", per)?;
            let mut seen: HashSet<(Vec<u8>, Vec<u8>)> = HashSet::new();
            let mut forms = vec![];
            for s in seeds {
                let mut a = (s.0.clone(), s.1.clone());
                a.0.sort_unstable();
                a.1.sort_unstable();
                ensure!(!a.0.is_empty() || !a.1.is_empty(), "an empty linear form");
                ensure!(a.0.iter().chain(&a.1).all(|&x| (x as usize) < n), "a point outside 0..n");
                ensure!(a.0.iter().all(|x| !a.1.contains(x)), "a form with a point on both sides");
                if a.0 > a.1 {
                    a = (a.1, a.0);
                }
                if !seen.insert(a.clone()) {
                    continue;
                }
                let start = forms.len();
                held.room(forms.len() as u64 + 1)?;
                forms.push(a);
                let mut i = start;
                while i < forms.len() {
                    if i % 1024 == 0 {
                        sagebrush_interrupt::check();
                    }
                    for g in gens {
                        let (t, _) = act_form(&forms[i], g);
                        if !seen.contains(&t) {
                            held.room(forms.len() as u64 + 1)?;
                            seen.insert(t.clone());
                            forms.push(t);
                        }
                    }
                    i += 1;
                }
            }
            // invariant, not only up to sign: each generator reverses an even number of forms
            held.room(2 * forms.len() as u64)?;
            let set: HashSet<&(Vec<u8>, Vec<u8>)> = forms.iter().collect();
            for g in gens {
                sagebrush_interrupt::check();
                let mut odd = false;
                for a in &forms {
                    let (t, rev) = act_form(a, g);
                    ensure!(set.contains(&t), "the product is not invariant");
                    odd ^= rev;
                }
                ensure!(!odd, "the product changes sign under the group");
            }
            Ok(Poly::Product(forms))
        }
    }
}

/// log2 bound for |F| when the values are below 2^b in absolute value.
fn poly_bits(f: &Poly, b: u64) -> u64 {
    match f {
        Poly::Sum(terms) => {
            let deg = terms[0].iter().map(|&(_, e)| e as u64).sum::<u64>();
            clog2(terms.len() as u64) + deg * b
        }
        Poly::Product(forms) => forms.iter().map(|(u, v)| b + clog2((u.len() + v.len()) as u64)).sum(),
    }
}

/// (t F)(x) = F(x_t(0), .., x_t(n-1)) at the values x.
fn eval_poly<A: Coef>(zq: &Zq<A>, f: &Poly, x: &[El<A>], t: &Perm) -> El<A> {
    match f {
        Poly::Sum(terms) => {
            // powers on demand
            let mut acc = zq.zero();
            let mut pows: HashMap<(u32, u8), El<A>> = HashMap::new();
            for m in terms {
                let mut prod: Option<El<A>> = None;
                for &(i, e) in m {
                    let pt = t.image(i as u32);
                    let v = pows
                        .entry((pt, e))
                        .or_insert_with(|| {
                            let mut r = x[pt as usize].clone();
                            for _ in 1..e {
                                r = zq.mul(&r, &x[pt as usize]);
                            }
                            r
                        })
                        .clone();
                    prod = Some(match prod {
                        None => v,
                        Some(p) => zq.mul(&p, &v),
                    });
                }
                acc = zq.add(&acc, &prod.unwrap());
            }
            acc
        }
        Poly::Product(forms) => {
            let mut acc = zq.scalar(zq.a.of_u64(1));
            for (u, v) in forms {
                let mut s = zq.zero();
                for &a in u {
                    s = zq.add(&s, &x[t.image(a as u32) as usize]);
                }
                for &b in v {
                    s = zq.sub(&s, &x[t.image(b as u32) as usize]);
                }
                acc = zq.mul(&acc, &s);
            }
            acc
        }
    }
}

// ------------------------------------------------------------------ the checks

fn check_unique(g: &[BigInt], groups: &[TGroup], even: bool, primes: &[u64], k: usize) -> R<()> {
    let mut types: Vec<Vec<usize>> = vec![];
    let mut seen: HashSet<u64> = HashSet::new();
    for &l in primes {
        if !seen.insert(l) {
            continue;
        }
        sagebrush_interrupt::check();
        ensure!(is_prime_u64(l), "{} is not a prime", l);
        let t = cycle_type(g, l).ok_or_else(|| format!("f is not squarefree mod {}", l))?;
        types.push(t);
    }
    let cands: Vec<usize> = (0..groups.len()).filter(|&i| groups[i].is_even() == even && types.iter().all(|t| groups[i].has_type(t))).collect();
    ensure!(cands == vec![k - 1], "the cycle types leave {:?}, not only {}", cands.iter().map(|i| groups[*i].label()).collect::<Vec<_>>(), groups[k - 1].label());
    Ok(())
}

fn check_chain(g: &[BigInt], groups: &[TGroup], even: &dyn Fn() -> R<bool>, c: &Chain, k: usize) -> R<()> {
    let n = g.len() - 1;
    ensure!(n <= 64, "degree above 64");
    let roots = Roots::new(g, &c.numbering)?;
    ensure!(!c.alternating || even()?, "the chain starts at A_n, but the discriminant is not a square");
    ensure!(!c.alternating || groups.len() >= 2, "no alternating group in degree {}", n);
    let top = if c.alternating { groups.len() - 2 } else { groups.len() - 1 };
    let nfact: u128 = (1..=n as u128).product();
    ensure!(groups[top].order == if c.alternating { nfact / 2 } else { nfact }, "the tables' top groups are not A_n and S_n");
    let mut cur = top;
    let mut conj = Perm::identity(n);
    for (si, step) in c.steps.iter().enumerate() {
        let h = &groups[cur];
        ensure!(step.maximal < h.maximal.len(), "step {}: {} has no maximal subgroup number {}", si, h.label(), step.maximal);
        let (j, y) = &h.maximal[step.maximal];
        let kc = comp(&y.inv(), &conj);
        let ggens = conj_gens(h, &conj);
        let kgens = conj_gens(&groups[j - 1], &kc);
        let index = h.order / groups[j - 1].order;
        match &step.proof {
            StepProof::Orbit(o) => check_orbit(&roots, &ggens, &kgens, o).map_err(|e| format!("step {} ({} > {}): {}", si, h.label(), groups[j - 1].label(), e))?,
            StepProof::Value(v) => check_value(&roots, &ggens, &kgens, index, v).map_err(|e| format!("step {} ({} > {}): {}", si, h.label(), groups[j - 1].label(), e))?,
        }
        cur = j - 1;
        conj = kc;
    }
    ensure!(cur == k - 1, "the chain ends at {}, not {}T{}", groups[cur].label(), n, k);
    let fin = &groups[cur];
    ensure!(c.witnesses.len() == fin.maximal.len(), "{} witnesses for the {} maximal subgroups of {}", c.witnesses.len(), fin.maximal.len(), fin.label());
    for (mi, w) in c.witnesses.iter().enumerate() {
        let (j, y) = &fin.maximal[mi];
        let m = &groups[j - 1];
        let r = match w {
            Witness::Frobenius { prime } => frobenius_witness(g, m, *prime),
            Witness::Parity => parity_witness(even, m),
            Witness::Values { invariant, tschirnhausen } => {
                let mgens = conj_gens(m, &comp(&y.inv(), &conj));
                let kgens = conj_gens(fin, &conj);
                check_values_witness(&roots, &kgens, &mgens, fin.order / m.order, invariant, tschirnhausen)
            }
        };
        r.map_err(|e| format!("maximal subgroup {} ({}): {}", mi, m.label(), e))?;
    }
    Ok(())
}

/// f mod l has a cycle type that M lacks.
fn frobenius_witness(g: &[BigInt], m: &TGroup, prime: u64) -> R<()> {
    ensure!(is_prime_u64(prime), "{} is not a prime", prime);
    let t = cycle_type(g, prime).ok_or_else(|| format!("f is not squarefree mod {}", prime))?;
    ensure!(!m.has_type(&t), "{} has an element of cycle type {:?} (f mod {})", m.label(), t, prime);
    Ok(())
}

/// disc(f) is not a square and M <= A_n.
fn parity_witness(even: &dyn Fn() -> R<bool>, m: &TGroup) -> R<()> {
    ensure!(!even()?, "the discriminant is a square");
    ensure!(m.is_even(), "{} is not in A_n", m.label());
    Ok(())
}

/// The step G > K by the factorization certificate (I) and (II).
fn check_orbit(roots: &Roots, ggens: &[Perm], kgens: &[Perm], o: &OrbitProof) -> R<()> {
    let g = roots.g;
    let n = g.len() - 1;
    let k = o.set.len();
    ensure!(k >= 1 && k < n, "a set of {} points", k);
    let mut s0 = 0u64;
    for &x in &o.set {
        ensure!((x as usize) < n && s0 >> x & 1 == 0, "a bad set");
        s0 |= 1u64 << x;
    }
    // (at most C(n, k) sets)
    let most = (0..k as u128).fold(1u128, |c, i| c * (n as u128 - i) / (i + 1));
    let b = set_orbit(s0, kgens, most)?;
    let m = b.len();
    let bset: HashSet<u64> = b.iter().copied().collect();
    ensure!(ggens.iter().any(|x| b.iter().any(|&s| !bset.contains(&set_image(s, x)))), "the orbit is invariant under the larger group");
    ensure!(o.h.len() == m + 1 && o.h[m].is_one(), "h is not monic of degree {} = |B|", m);
    ensure!(o.g.len() == k && o.q.len() == n - k, "the factors have the wrong degrees");
    ensure!(o.g.iter().chain(&o.q).all(|p| p.len() <= m), "a coefficient polynomial has degree >= m");
    let bytes = ((o.h.len() + o.g.iter().chain(&o.q).map(|p| p.len()).sum::<usize>()) as u64).saturating_mul(16);
    let _r = sagebrush_ledger::reserve("a Galois certificate's residues", bytes).map_err(|e| e.to_string())?;
    identify(roots, &b, o)?;
    identity(g, o)?;
    Ok(())
}

/// (II): the roots of h match B: each is the Hensel lift of one theta_S mod
/// p^J, with the right factor.
fn identify(roots: &Roots, b: &[u64], o: &OrbitProof) -> R<()> {
    ensure!(o.precision >= 1, "a bad precision");
    // the roots and their T and powers to x^k, the m theta_S, theta's m + 1
    // powers, and the values of h, h', G_t, as elements of Z_q / p^J
    let (n, m, k) = (roots.g.len() - 1, b.len(), o.g.len());
    let elements = (2 * n + n * (k + 2) + 2 * m + k + 16) as u64;
    let _r = reserve_elements(elements, roots.num.modulus.len() - 1, roots.num.p, o.precision)?;
    match word_ring(roots.num.p, o.precision) {
        Some(w) => identify_in(roots, &Zq::new(w, &roots.num.modulus), b, o),
        None => identify_in(roots, &Zq::new(big_ring(roots.num.p, o.precision), &roots.num.modulus), b, o),
    }
}

fn identify_in<A: Coef>(roots: &Roots, zq: &Zq<A>, b: &[u64], o: &OrbitProof) -> R<()> {
    let n = roots.g.len() - 1;
    let j = zq.a.j();
    let r = roots.lift(zq)?;
    let tc = zq.coefs(&o.tschirnhausen);
    let tr: Vec<El<A>> = r.iter().map(|x| zq.eval(&tc, x)).collect();
    let theta = |s: u64| -> El<A> {
        let mut acc = zq.zero();
        for i in 0..n {
            if s >> i & 1 == 1 {
                acc = zq.add(&acc, &tr[i]);
            }
        }
        acc
    };
    let hc = zq.coefs(&o.h);
    let dh: Vec<BigInt> = (1..o.h.len()).map(|i| &o.h[i] * BigInt::from(i as u64)).collect();
    let dc = zq.coefs(&dh);
    let gcs: Vec<Vec<A::C>> = o.g.iter().map(|p| zq.coefs(p)).collect();
    // powers r_i^t, t <= k
    let k = o.g.len();
    let rpow: Vec<Vec<El<A>>> = r
        .iter()
        .map(|x| {
            let mut v = vec![zq.scalar(zq.a.of_u64(1))];
            for _ in 0..k {
                let y = zq.mul(v.last().unwrap(), x);
                v.push(y);
            }
            v
        })
        .collect();
    let bindex: HashMap<u64, usize> = b.iter().enumerate().map(|(i, &s)| (s, i)).collect();
    let pi_stable = b.iter().all(|&s| bindex.contains_key(&set_image(s, &roots.pi)));
    let mut e: Vec<Option<u32>> = vec![None; b.len()];
    let thetas: Vec<El<A>> = b.iter().map(|&s| theta(s)).collect();
    for (bi, &s) in b.iter().enumerate() {
        if e[bi].is_some() {
            continue;
        }
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        let th = &thetas[bi];
        // theta^0 .. theta^m, shared by h, h' and the G_t
        let mut pw = vec![zq.scalar(zq.a.of_u64(1))];
        for _ in 0..hc.len() {
            let y = zq.mul(pw.last().unwrap(), th);
            pw.push(y);
        }
        let hv = zq.eval_pows(&hc, &pw);
        let dv = zq.eval_pows(&dc, &pw);
        let es = zq.val(&dv);
        ensure!(zq.is_zero(&hv), "h(theta_S) is not 0 mod p^{}", j);
        ensure!(j > 2 * es, "precision {} too low: v(h'(theta_S)) = {}", j, es);
        // the root set of G(alpha_S, x)
        let gt: Vec<El<A>> = gcs.iter().map(|p| zq.eval_pows(p, &pw)).chain(std::iter::once(dv.clone())).collect();
        let mut found = 0u64;
        for i in 0..n {
            let mut acc = zq.zero();
            for (t, c) in gt.iter().enumerate() {
                acc = zq.add(&acc, &zq.mul(c, &rpow[i][t]));
            }
            if zq.val(&acc) >= j - es {
                found |= 1u64 << i;
            }
        }
        ensure!(found == s, "the roots of the factor at theta_S are not S");
        // the same for the whole Frobenius orbit of S (phi(theta_S) = theta_pi(S))
        e[bi] = Some(es);
        if pi_stable {
            let mut t = set_image(s, &roots.pi);
            while t != s {
                e[bindex[&t]] = Some(es);
                t = set_image(t, &roots.pi);
            }
        }
    }
    // the alpha_S are distinct
    for x in 0..b.len() {
        if x % 64 == 0 {
            sagebrush_interrupt::check();
            crate::meter::poll()?;
        }
        zq.a.charge((b.len() * zq.d) as u64);
        for y in x + 1..b.len() {
            let v = zq.val(&zq.sub(&thetas[x], &thetas[y]));
            let ex = e[x].unwrap().max(e[y].unwrap());
            ensure!(v < j - ex, "two roots of h are not told apart at precision {}", j);
        }
    }
    Ok(())
}

/// (I): h divides D^2 f_i - sum G_a Q_b for every i, by a norm bound and
/// word primes.
fn identity(g: &[BigInt], o: &OrbitProof) -> R<()> {
    let n = g.len() - 1;
    let m = o.h.len() - 1;
    let k = o.g.len();
    let d: Vec<BigInt> = (1..=m).map(|i| &o.h[i] * BigInt::from(i as u64)).collect();
    let gf: Vec<&[BigInt]> = o.g.iter().map(|p| p.as_slice()).chain(std::iter::once(d.as_slice())).collect();
    let qf: Vec<&[BigInt]> = o.q.iter().map(|p| p.as_slice()).chain(std::iter::once(d.as_slice())).collect();
    // the bound: |alpha| < 2^er for the complex roots alpha of h
    let er = root_exponent_shifted(&o.h);
    let lam = |p: &[BigInt]| -> u64 { p.iter().enumerate().filter(|(_, c)| !c.is_zero()).map(|(j, c)| bits(c) + (j as u64 * er).div_ceil(64)).max().map_or(0, |x| x + clog2(p.len() as u64)) };
    let lg: Vec<u64> = gf.iter().map(|p| lam(p)).collect();
    let lq: Vec<u64> = qf.iter().map(|p| lam(p)).collect();
    let ld = lam(&d);
    let mut big_l = 0u64;
    for i in 0..=n {
        let mut b = 2 * ld + bits(&g[i]);
        let mut terms = 1u64;
        for a in 0..=k {
            if i >= a && i - a <= n - k {
                b = b.max(lg[a] + lq[i - a]);
                terms += 1;
            }
        }
        big_l = big_l.max(b + clog2(terms));
    }
    big_l += 1;
    // the coefficients as limbs, once
    let limbs = |p: &[BigInt]| -> Vec<(bool, Vec<u64>)> {
        p.iter()
            .map(|c| {
                let (s, v) = c.to_u64_digits();
                (s == Sign::Minus, v)
            })
            .collect()
    };
    let hl = limbs(&o.h);
    let dl = limbs(&d);
    let gl: Vec<_> = o.g.iter().map(|p| limbs(p)).collect();
    let ql: Vec<_> = o.q.iter().map(|p| limbs(p)).collect();
    let fl = limbs(g);
    let count = |v: &[(bool, Vec<u64>)]| v.iter().map(|(_, d)| d.len() as u64).sum::<u64>();
    let limbs_total = count(&hl) + count(&dl) + count(&fl) + gl.iter().map(|v| count(v)).sum::<u64>() + ql.iter().map(|v| count(v)).sum::<u64>();
    let len = (2 * m).saturating_sub(1).max(1);
    let size = len.next_power_of_two();
    let mut covered = 0u64;
    for l in Primes::ntt() {
        if covered > big_l {
            break;
        }
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        let md = Modulus::new(l);
        covered += 63 - l.leading_zeros() as u64;
        // (the residues of the coefficients, and the pointwise products)
        crate::meter::words(limbs_total + ((n + 1) * (k + 2) * size) as u64);
        let red = |v: &[(bool, Vec<u64>)]| -> Vec<u64> {
            v.iter()
                .map(|(neg, d)| {
                    let mut r = 0u64;
                    for &x in d.iter().rev() {
                        r = md.reduce_wide(r, x);
                    }
                    if *neg {
                        md.neg(r)
                    } else {
                        r
                    }
                })
                .collect()
        };
        let ntt = Ntt::new(md, size);
        let hm = red(&hl);
        let dm = red(&dl);
        let fm = red(&fl);
        let tr = |v: Vec<u64>| -> Vec<u64> { ntt.forward(&v) };
        let dt = tr(dm.clone());
        let gt: Vec<Vec<u64>> = gl.iter().map(|p| tr(red(p))).chain(std::iter::once(dt.clone())).collect();
        let qt: Vec<Vec<u64>> = ql.iter().map(|p| tr(red(p))).chain(std::iter::once(dt.clone())).collect();
        let red_h = Reducer::new(&ntt, &hm);
        let d2: Vec<u64> = dt.iter().map(|&x| md.mul(x, x)).collect();
        for i in 0..=n {
            let mut u: Vec<u64> = d2.iter().map(|&x| md.mul(x, fm[i])).collect();
            for a in 0..=k {
                if i >= a && i - a <= n - k {
                    let (x, y) = (&gt[a], &qt[i - a]);
                    for z in 0..size {
                        u[z] = md.sub(u[z], md.mul(x[z], y[z]));
                    }
                }
            }
            let ut = u.clone();
            ntt.inverse(&mut u);
            u.truncate(len);
            ensure!(red_h.divides(&ntt, &u, &ut), "h does not divide the coefficient of x^{} of D^2 f - G Q (mod {})", i, l);
        }
    }
    Ok(())
}

/// Number-theoretic transforms of a power-of-two size modulo a prime
/// l = 1 mod 2^32.
struct Ntt {
    md: Modulus,
    size: usize,
    /// w^j, j < size / 2, for a primitive size-th root w (and its inverse)
    w: Vec<u64>,
    wi: Vec<u64>,
    /// their Shoup quotients
    wp: Vec<u64>,
    wip: Vec<u64>,
    /// the bit-reversal permutation
    rev: Vec<u32>,
    inv_size: u64,
}

impl Ntt {
    fn new(md: Modulus, size: usize) -> Ntt {
        let l = md.n;
        let g = primitive_root(l);
        let w1 = md.pow(g, (l - 1) / size as u64);
        let wi1 = md.inv(w1).unwrap();
        let half = (size / 2).max(1);
        let mut w = Vec::with_capacity(half);
        let mut wi = Vec::with_capacity(half);
        let (mut x, mut y) = (1u64, 1u64);
        for _ in 0..half {
            w.push(x);
            wi.push(y);
            x = md.mul(x, w1);
            y = md.mul(y, wi1);
        }
        let bits = size.trailing_zeros();
        let rev: Vec<u32> = (0..size as u32).map(|i| if bits == 0 { 0 } else { i.reverse_bits() >> (32 - bits) }).collect();
        let wp = w.iter().map(|&x| md.shoup(x)).collect();
        let wip = wi.iter().map(|&x| md.shoup(x)).collect();
        Ntt { md, size, w, wi, wp, wip, rev, inv_size: md.inv(size as u64 % l).unwrap() }
    }
    fn run(&self, a: &mut [u64], w: &[u64], wp: &[u64]) {
        crate::meter::transforms((self.size as u64) * self.size.trailing_zeros() as u64 / 2);
        let l = self.md.n;
        let n = self.size;
        for i in 0..n {
            let j = self.rev[i] as usize;
            if i < j {
                a.swap(i, j);
            }
        }
        let mut len = 2;
        while len <= n {
            let step = n / len;
            let h = len / 2;
            for st in (0..n).step_by(len) {
                for q in 0..h {
                    let u = a[st + q];
                    let v = mul_shoup(a[st + q + h], w[q * step], wp[q * step], l);
                    a[st + q] = self.md.add(u, v);
                    a[st + q + h] = self.md.sub(u, v);
                }
            }
            len <<= 1;
        }
    }
    /// The transform of a (padded with zeros to the size).
    fn forward(&self, a: &[u64]) -> Vec<u64> {
        let mut x = a.to_vec();
        x.resize(self.size, 0);
        self.run(&mut x, &self.w, &self.wp);
        x
    }
    fn inverse(&self, a: &mut [u64]) {
        self.run(a, &self.wi, &self.wip);
        for x in a.iter_mut() {
            *x = self.md.mul(*x, self.inv_size);
        }
    }
    /// The first `out` coefficients of a * b, given b's transform.
    fn mul_by(&self, a: &[u64], bt: &[u64], out: usize) -> Vec<u64> {
        let mut x = self.forward(a);
        for (u, v) in x.iter_mut().zip(bt) {
            *u = self.md.mul(*u, *v);
        }
        self.inverse(&mut x);
        x.truncate(out);
        x
    }
}

/// A generator of (Z/l)^*: the l - 1 = 2^a c factors by trial division.
fn primitive_root(l: u64) -> u64 {
    let md = Modulus::new(l);
    let mut factors = vec![];
    let mut x = l - 1;
    let mut q = 2u64;
    while q * q <= x {
        if x % q == 0 {
            factors.push(q);
            while x % q == 0 {
                x /= q;
            }
        }
        q += 1;
    }
    if x > 1 {
        factors.push(x);
    }
    (2..l).find(|&g| factors.iter().all(|&q| md.pow(g, (l - 1) / q) != 1)).unwrap()
}

/// Division by a monic h modulo l: is a (of degree <= 2 deg h - 2) a
/// multiple of h?  (The quotient by a power series inverse, then q h = a.)
struct Reducer {
    h: Vec<u64>,
    m: usize,
    /// 1 / rev(h) mod y^(m-1), and the transforms of it and of h
    inv: Vec<u64>,
    inv_t: Vec<u64>,
    h_t: Vec<u64>,
}

impl Reducer {
    fn new(ntt: &Ntt, h: &[u64]) -> Reducer {
        let md = ntt.md;
        let m = h.len() - 1;
        let s = m.saturating_sub(1);
        let rev: Vec<u64> = h.iter().rev().copied().collect();
        let mut inv = vec![0u64; s];
        for i in 0..s {
            // rev[0] = 1
            let mut c = if i == 0 { 1 } else { 0 };
            for jj in 1..=i.min(m) {
                c = md.sub(c, md.mul(rev[jj], inv[i - jj]));
            }
            inv[i] = c;
        }
        let inv_t = ntt.forward(&inv);
        let h_t = ntt.forward(h);
        Reducer { h: h.to_vec(), m, inv, inv_t, h_t }
    }
    /// (a_t: a's transform; a and q h have degree below the transform's
    /// size, so a = q h iff their transforms agree)
    fn divides(&self, ntt: &Ntt, a: &[u64], a_t: &[u64]) -> bool {
        let m = self.m;
        let md = ntt.md;
        let mut a = a.to_vec();
        while a.last() == Some(&0) {
            a.pop();
        }
        if a.len() <= m {
            return a.is_empty();
        }
        let da = a.len() - 1;
        let dq = da - m;
        // rev(q) = rev(a) / rev(h) mod y^(dq+1)
        let ra: Vec<u64> = a.iter().rev().take(dq + 1).copied().collect();
        let small = m <= 32;
        let rq = if small {
            let mut v = vec![0u64; dq + 1];
            for i in 0..=dq {
                let mut c = 0u64;
                for jj in 0..=i {
                    c = md.add(c, md.mul(ra[i - jj], self.inv[jj]));
                }
                v[i] = c;
            }
            v
        } else {
            ntt.mul_by(&ra, &self.inv_t, dq + 1)
        };
        let q: Vec<u64> = rq.iter().rev().copied().collect();
        if !small {
            let q_t = ntt.forward(&q);
            return q_t.iter().zip(&self.h_t).zip(a_t).all(|((&x, &y), &z)| md.mul(x, y) == z);
        }
        let mut qh = if small {
            let mut v = vec![0u64; q.len() + self.h.len() - 1];
            for (i, &x) in q.iter().enumerate() {
                for (jj, &y) in self.h.iter().enumerate() {
                    v[i + jj] = md.add(v[i + jj], md.mul(x, y));
                }
            }
            v
        } else {
            ntt.mul_by(&q, &self.h_t, q.len() + self.h.len() - 1)
        };
        while qh.last() == Some(&0) {
            qh.pop();
        }
        qh == a
    }
}

/// The step G > K by integrality and separation.
fn check_value(roots: &Roots, ggens: &[Perm], kgens: &[Perm], index: u128, v: &ValueProof) -> R<()> {
    let n = roots.g.len() - 1;
    let f = build_invariant(n, &v.invariant, kgens)?;
    let b = tsch_bits(&v.tschirnhausen, root_exponent(roots.g));
    let bf = poly_bits(&f, b);
    ensure!(bits(&v.value) <= bf, "the value is larger than the invariant's bound");
    let need = u64::try_from(index).ok().and_then(|i| i.checked_mul(bf + 1)).ok_or("the precision needed cannot be represented")?;
    let j = digits_for_bits(roots.num.p, need)?;
    let _r = reserve_precision(n, roots.num.modulus.len() - 1, roots.num.p, j)?;
    let kg = Group::new(n, kgens.to_vec())?;
    let reps = cosets(n, ggens, &kg, index)?;
    match word_ring(roots.num.p, j) {
        Some(w) => value_in(roots, &Zq::new(w, &roots.num.modulus), &f, &reps, v),
        None => value_in(roots, &Zq::new(big_ring(roots.num.p, j), &roots.num.modulus), &f, &reps, v),
    }
}

fn value_in<A: Coef>(roots: &Roots, zq: &Zq<A>, f: &Poly, reps: &[Perm], v: &ValueProof) -> R<()> {
    let r = roots.lift(zq)?;
    let tc = zq.coefs(&v.tschirnhausen);
    let x: Vec<El<A>> = r.iter().map(|y| zq.eval(&tc, y)).collect();
    let want = zq.scalar(zq.a.of_big(&v.value));
    let n = x.len();
    let id = Perm::identity(n);
    ensure!(eval_poly(zq, f, &x, &id) == want, "F(T(r)) is not the value");
    // separation: low precision first (mod p, on words when p < 2^62)
    let Some(low) = word_ring(zq.a.p(), 1) else {
        for t in reps.iter().skip(1) {
            sagebrush_interrupt::check();
            crate::meter::poll()?;
            ensure!(eval_poly(zq, f, &x, t) != want, "the value at another coset equals it");
        }
        return Ok(());
    };
    let zl = Zq::new(low, &roots.num.modulus);
    let xl: Vec<El<Word>> = x.iter().map(|y| y.iter().map(|c| reduce_mod_p(&zq.a, c)).collect()).collect();
    let wl = zl.scalar(zl.a.of_big(&v.value));
    for t in reps.iter().skip(1) {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        if eval_poly(&zl, f, &xl, t) != wl {
            continue;
        }
        ensure!(eval_poly(zq, f, &x, t) != want, "the value at another coset equals it");
    }
    Ok(())
}

/// No conjugate t M t^-1 fixed by the Frobenius has an integral invariant value.
fn check_values_witness(roots: &Roots, kgens: &[Perm], mgens: &[Perm], index: u128, inv: &Invariant, tsch: &[BigInt]) -> R<()> {
    let n = roots.g.len() - 1;
    let f = build_invariant(n, inv, mgens)?;
    let b = tsch_bits(tsch, root_exponent(roots.g));
    let bf = poly_bits(&f, b);
    let j = digits_for_bits(roots.num.p, bf + 1)?;
    let _r = reserve_precision(n, roots.num.modulus.len() - 1, roots.num.p, j)?;
    let mg = Group::new(n, mgens.to_vec())?;
    let reps = cosets(n, kgens, &mg, index)?;
    let pi = &roots.pi;
    let fixed: Vec<&Perm> = reps.iter().filter(|t| mg.contains(&comp(&t.inv(), &comp(pi, t)))).collect();
    let bound = BigInt::one() << (bf as usize);
    match word_ring(roots.num.p, j) {
        Some(w) => values_in(roots, &Zq::new(w, &roots.num.modulus), &f, &fixed, tsch, &bound),
        None => values_in(roots, &Zq::new(big_ring(roots.num.p, j), &roots.num.modulus), &f, &fixed, tsch, &bound),
    }
}

fn values_in<A: Coef>(roots: &Roots, zq: &Zq<A>, f: &Poly, fixed: &[&Perm], tsch: &[BigInt], bound: &BigInt) -> R<()> {
    let r = roots.lift(zq)?;
    let tc = zq.coefs(tsch);
    let x: Vec<El<A>> = r.iter().map(|y| zq.eval(&tc, y)).collect();
    for t in fixed {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        let v = eval_poly(zq, f, &x, t);
        let integral = v[1..].iter().all(|c| zq.a.is_zero(c)) && zq.a.sym(&v[0]).abs() < *bound;
        ensure!(!integral, "a conjugate fixed by the Frobenius has an integral value");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The checker's products in Z_q / p^J against the definition, on random
    /// signed and unreduced operands, on the packed path (D = 7, 257 bits)
    /// and the schoolbook one: a sign or a wide value is never packed.
    #[test]
    fn products_keep_signs_on_the_packed_path() {
        let mut s = 0x9e37_79b9_7f4a_7c15u64;
        let mut rnd = |words: usize| -> BigInt {
            let mut x = BigInt::zero();
            for _ in 0..words {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                x = (x << 64u32) + BigInt::from(s);
            }
            if s & 2 == 2 {
                -x
            } else {
                x
            }
        };
        for (p, j, mu) in [(3u64, 162u32, vec![1i64, 0, 1, 2, 0, 0, 2]), (7, 20, vec![3, 1, 0])] {
            let a = big_ring(p, j);
            let mu: Vec<BigInt> = mu.iter().map(|&c| BigInt::from(c)).collect();
            let d = mu.len();
            let words = (a.pk.bits() / 64 + 2) as usize;
            for trial in 0..25 {
                let x: Vec<BigInt> = (0..d).map(|_| if trial % 3 == 0 { rnd(words).mod_floor(&a.pk) } else { rnd(words) % &a.pk }).collect();
                let y: Vec<BigInt> = (0..d).map(|_| if trial % 2 == 0 { rnd(words) } else { rnd(words).mod_floor(&a.pk) }).collect();
                let mut c = vec![BigInt::zero(); 2 * d - 1];
                for u in 0..d {
                    for v in 0..d {
                        c[u + v] += &x[u] * &y[v];
                    }
                }
                for i in (d..2 * d - 1).rev() {
                    let t = std::mem::take(&mut c[i]);
                    for jj in 0..d {
                        c[i - d + jj] -= &t * &mu[jj];
                    }
                }
                c.truncate(d);
                let want: Vec<BigInt> = c.into_iter().map(|v| v.mod_floor(&a.pk)).collect();
                assert_eq!(a.mul_q(&x, &y, &mu), want, "p {} trial {}", p, trial);
            }
        }
        // (the case found: -1 times 1)
        let a = big_ring(3, 162);
        let mu: Vec<BigInt> = [1i64, 0, 1, 2, 0, 0, 2].iter().map(|&c| BigInt::from(c)).collect();
        let mut x = vec![BigInt::zero(); 7];
        x[0] = BigInt::from(-1);
        let mut y = vec![BigInt::zero(); 7];
        y[0] = BigInt::one();
        assert_eq!(a.mul_q(&x, &y, &mu)[0], &a.pk - BigInt::one());
    }
}
