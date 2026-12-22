//! Certificates for Galois groups: plain data, emitted with a result and
//! checked by the independent checker in `check.rs`, which re-derives every
//! claim from the polynomial and the tables of transitive groups.
//!
//! A certificate for Gal(f) = nTk is either
//! - an elimination ([`Kind::Unique`]): nTk is the only transitive group of
//!   degree n with the parity of disc(f) containing the cycle types of f
//!   modulo the given primes (Dedekind); or
//! - a chain ([`Kind::Chain`]) in one numbering of the roots (the roots of f
//!   mod p in F_q, [`Numbering`]): an upper bound, Gal(f) <= G_r, through
//!   S_n or A_n = G_0 > G_1 > ... > G_r with G_{i+1} maximal in G_i (the
//!   tables' maximal subgroups), each step proven by a [`StepProof`]; and a
//!   lower bound, one [`Witness`] for each maximal transitive subgroup M of
//!   G_r = nTk (the tables' list, one per class), showing that Gal(f) lies in
//!   no conjugate of M.
//!
//! The upper-bound step for a huge index (A23 > M23: 1.3e15 cosets) is the
//! factorization certificate [`OrbitProof`]: for a K-orbit B of k-sets that
//! is not G-invariant, a monic h in Z[y] of degree |B| and the factorization
//! of f over Q[y]/(h) into a factor of degree k and its cofactor, all with
//! integer coefficients, whose roots alpha_S match the sets S in B: the
//! factor at alpha_S has the roots r_i, i in S.  Then Gal(f) permutes B, so
//! Gal(f) <= Stab_G(B) = K.  The generator builds h = prod_{S in B} (y -
//! theta_S), theta_S = sum_{i in S} T(r_i); the checker proves what the
//! inclusion needs and no more: each alpha_S is congruent to theta_S modulo
//! p^(J - e_S), not equal to it (T only tells the roots apart p-adically,
//! and a T with the same residues mod p^J passes too).  See `check.rs` for
//! the proof that the checker carries out.

use sagebrush_bigint::BigInt;

/// A certificate that Gal(f) is the transitive group nTk.
#[derive(Clone, Debug, PartialEq)]
pub struct Certificate {
    pub n: usize,
    pub k: usize,
    pub kind: Kind,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// nTk is the only candidate left by the cycle types of f modulo these
    /// primes and the parity of disc(f).
    Unique { primes: Vec<u64> },
    Chain(Chain),
}

/// An upper bound through a chain of maximal subgroups, and a lower bound.
#[derive(Clone, Debug, PartialEq)]
pub struct Chain {
    pub numbering: Numbering,
    /// G_0 = A_n (the discriminant is a square) or S_n
    pub alternating: bool,
    pub steps: Vec<Step>,
    /// one per maximal subgroup of nTk, in the order of the tables
    pub witnesses: Vec<Witness>,
}

/// The numbering of the roots: r_i is the i-th of `roots`, a root of f mod p
/// in F_q = F_p[t]/(modulus), lifted to the unramified extension Z_q of Z_p.
#[derive(Clone, Debug, PartialEq)]
pub struct Numbering {
    pub p: u64,
    /// monic, irreducible mod p, constant term first, degree D
    pub modulus: Vec<u64>,
    /// the roots, each D coordinates (constant first) in the basis 1, t, ..
    pub roots: Vec<Vec<u64>>,
}

/// G_i > G_{i+1}: G_{i+1} is the maximal subgroup number `maximal` (from 0,
/// in the tables' list for the group of G_i), conjugated as the tables say.
#[derive(Clone, Debug, PartialEq)]
pub struct Step {
    pub maximal: usize,
    pub proof: StepProof,
}

#[derive(Clone, Debug, PartialEq)]
pub enum StepProof {
    Orbit(OrbitProof),
    Value(ValueProof),
}

/// The factorization certificate of a step G > K (see the module docs).
/// With D = h' and G_k = Q_{n-k} = D implicit, the claim is that h divides
/// D^2 f_i - sum_{a+b=i} G_a Q_b for every i (exactly, over Z), and that
/// the roots of h are the Hensel lifts alpha_S of the theta_S mod p^J, one
/// for each S in B, with G(alpha_S, x) / D(alpha_S) = prod_{i in S} (x - r_i).
/// (Not that alpha_S = theta_S: see the module docs.)
#[derive(Clone, Debug, PartialEq)]
pub struct OrbitProof {
    /// S_0 (points from 0): B is its orbit under K
    pub set: Vec<u8>,
    /// T, constant term first
    pub tschirnhausen: Vec<BigInt>,
    /// monic of degree m = |B|, constant term first
    pub h: Vec<BigInt>,
    /// G_0 .. G_{k-1}, each of degree < m
    pub g: Vec<Vec<BigInt>>,
    /// Q_0 .. Q_{n-k-1}, each of degree < m
    pub q: Vec<Vec<BigInt>>,
    /// the p-adic precision J at which the roots of h are matched with B
    pub precision: u32,
}

/// Integrality and separation (a step of small index): F(T(r)) = value, an
/// integer, and (t F)(T(r)) differs from it for every coset tK != K of K in G.
#[derive(Clone, Debug, PartialEq)]
pub struct ValueProof {
    pub invariant: Invariant,
    pub tschirnhausen: Vec<BigInt>,
    pub value: BigInt,
}

/// A relative invariant, by a seed: the checker builds the polynomial as
/// the orbit of the seed under the subgroup it is to be invariant under.
#[derive(Clone, Debug, PartialEq)]
pub enum Invariant {
    /// the orbit sum of the monomial prod x_i^e, as (i, e), points from 0
    Monomial(Vec<(u8, u8)>),
    /// the product over the orbits of these linear forms sum_U x - sum_V x
    /// (U and V disjoint sets of points), each form oriented with U < V
    Product(Vec<(Vec<u8>, Vec<u8>)>),
}

/// Why Gal(f) lies in no conjugate of a maximal subgroup M of nTk.
#[derive(Clone, Debug, PartialEq)]
pub enum Witness {
    /// f mod this prime has a cycle type that M lacks
    Frobenius { prime: u64 },
    /// disc(f) is not a square and M <= A_n
    Parity,
    /// for every coset tM of M in nTk fixed by the Frobenius at p, the value
    /// (t F)(T(r)) of an M-invariant F is not a rational integer
    Values { invariant: Invariant, tschirnhausen: Vec<BigInt> },
}

impl Certificate {
    /// A one-line description: the kind of each step and witness.
    pub fn summary(&self) -> String {
        match &self.kind {
            Kind::Unique { primes } if primes.is_empty() && self.n <= 2 => format!("{}T{}: the only transitive group of degree {}", self.n, self.k, self.n),
            Kind::Unique { primes } if primes.is_empty() => format!("{}T{}: the only candidate left by the parity of the discriminant", self.n, self.k),
            Kind::Unique { primes } => format!("{}T{}: the only candidate left by the cycle types mod {} primes", self.n, self.k, primes.len()),
            Kind::Chain(c) => {
                let steps: Vec<String> = c
                    .steps
                    .iter()
                    .map(|s| match &s.proof {
                        StepProof::Orbit(o) => format!("orbit of {} {}-sets", o.h.len() - 1, o.set.len()),
                        StepProof::Value(_) => "integral value".to_string(),
                    })
                    .collect();
                let wit: Vec<&str> = c
                    .witnesses
                    .iter()
                    .map(|w| match w {
                        Witness::Frobenius { .. } => "Frobenius",
                        Witness::Parity => "parity",
                        Witness::Values { .. } => "values",
                    })
                    .collect();
                format!(
                    "{}T{}: p = {}, from {}: {}; maximal subgroups ruled out by {}",
                    self.n,
                    self.k,
                    c.numbering.p,
                    if c.alternating { "A_n" } else { "S_n" },
                    if steps.is_empty() { "no steps".to_string() } else { steps.join(", ") },
                    if wit.is_empty() { "none (no maximal transitive subgroups)".to_string() } else { wit.join(", ") }
                )
            }
        }
    }
}
