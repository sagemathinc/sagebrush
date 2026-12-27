//! Hilbert modular forms of parallel weight 2 and level N over any real
//! quadratic field F, by the definite method (Dembélé-Voight, "Explicit
//! methods for Hilbert modular forms", 2013, sections 4 and 8): the
//! quaternionic space
//!
//! ```text
//! M_2^B(N) = sum over the classes I_1, ..., I_H of Cl O of C[Gamma_i \ P^1(O_F/N)],
//! ```
//!
//! with Gamma_i = O_L(I_i)^x acting on P^1(O_F/N) through a splitting of O
//! at N. Here O is the maximal order of quatalg.rs, and the classes are
//! those of classes.rs, chosen with reduced norms prime to N(N) (Kirschmer-
//! Voight, Proposition 7.3), so that each O_L(I_i) agrees with O at N.
//!
//! Hecke operators T_P for P not dividing N (DV, (4.2) and section 8), and
//! U_P for P dividing N (see `hecke_matrix`). A
//! point (I_i, x) has the N(P) + 1 P-neighbours J of I_i, each with the same
//! level structure x (P is prime to N). J lies in the class of some I_j: J =
//! a I_j, with a in I_i I_j^-1 and nrd(a) O_F = P nrd(I_i) nrd(I_j)^-1, and
//! (J, x) is equivalent to (I_j, a^-1 x). The elements a are found as short
//! vectors: with nu a totally positive generator of P nrd(I_i) nrd(I_j)^-1
//! (it exists only when the narrow classes match) and z in {1, eps}, they are
//! the x in I_i I_j^-1 with nrd(x) = nu z, the vectors with Tr_{F/Q}(nrd(x)/
//! (nu z)) = 2. Two of them give the same J exactly when they differ by a
//! unit of O_L(I_j) on the right, so each neighbour accounts for 2 w_j
//! elements (w_j the unit index), and the neighbours found are checked to
//! number N(P) + 1 for every i. a^-1 acts on P^1 as conj(a) = nrd(a) a^-1
//! does; n_j conj(a), with n_j = N(nrd I_j), lies in O, and its image under
//! the splitting acts.
//!
//! The matrix of T_P has row (i, x) equal to the image of the basis element
//! (i, x), as for the Q(sqrt 5) code (rows sum to N(P) + 1). The Eisenstein
//! part of M_2^B(N) is the functions that factor through nrd: Cl O_0(N) ->
//! Cl+(F) (D = 1), of dimension h+, on which T_P acts as N(P) + 1 times the
//! translation by [P]; so S_2(N) = S_2^B(N) has dimension dim - h+, and the
//! characteristic polynomial of T_P on it is that on M_2^B(N) divided by
//! (x^m - (N(P) + 1)^m)^(h+/m), m the order of [P] in Cl+(F).

use crate::classes::{central, product, short_vectors, Budget, ClassSet, MAX_NODES};
use crate::p1::Mat;
use crate::qresidue::QLocalRing;
use crate::quatalg::{BElt, MaximalOrder, OrderSplitting};
use crate::residue::Res;
use crate::rqf::{QElt, QFrac, QIdeal, QPrime, QuadField};
use crate::HeckeMatrix;
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_arith::zmat::{charpoly, ZMat};
use sagebrush_bigint::BigInt;
use std::collections::HashSet;
use std::sync::Arc;

/// The largest P^1(O_F/N) handled.
pub const MAX_P1: u64 = 1 << 20;
/// The largest number of points over all classes, H #P^1(O_F/N), whose
/// orbits are computed (checked before computing them).
pub const MAX_POINTS: u64 = 1 << 22;
/// The largest dimension whose Hecke matrices are formed and whose
/// characteristic polynomials are computed (as weightnew.rs).
pub const MAX_DIMENSION: usize = 4000;
/// The most divisors of a level (newspaces).
pub const MAX_DIVISORS: u128 = 256;
/// The most points of P^1(O_F/M) over all the divisors M of a level, and
/// times the number of classes (the hardening review HARD-3AE-4).
pub const MAX_TOTAL_P1: u128 = 1 << 21;
pub const MAX_TOTAL_POINTS: u128 = 1 << 23;
/// The most terms (an action on P^1 each) of one Hecke matrix: a row per
/// basis element with N(P) + 1 terms (or N(P)), checked before the
/// neighbour search; for newspaces, over all the divisor spaces together.
/// Measured at about 2 microseconds a term natively (S_2((210)) over
/// Q(sqrt 5), dimension 1252, and S_2((120)) over Q(sqrt 2), dimension
/// 1040), so a few seconds at the limit; the neighbour search has its own
/// node budget (classes.rs).
pub const MAX_HECKE_TERMS: u128 = 1 << 21;

/// #P^1(O_F/P^e) = q^e + q^(e - 1), q = N(P), e >= 1 (None on overflow).
pub fn p1_size(q: i128, e: u32) -> Option<u128> {
    let q = u128::try_from(q).ok()?;
    let a = q.checked_pow(e - 1)?;
    a.checked_mul(q)?.checked_add(a)
}

/// For the factorization of a level: its number of divisors, and the sum
/// over its divisors M of #P^1(O_F/M), the product over P^e of 1 + sum
/// over k = 1..e of #P^1(O_F/P^k) (#P^1 is multiplicative); an Err above
/// MAX_DIVISORS or MAX_TOTAL_P1, computed from the exponents alone, before
/// anything is built (the hardening review HARD-3AE-4).
pub fn divisor_census(fac: &[(QPrime, u32)]) -> Result<(u128, u128), String> {
    let (mut count, mut total) = (1u128, 1u128);
    for (p, e) in fac {
        count = count.checked_mul(*e as u128 + 1).filter(|&c| c <= MAX_DIVISORS).ok_or_else(|| format!("the level has more than {} divisors (unsupported)", MAX_DIVISORS))?;
        let mut s = 1u128;
        for k in 1..=*e {
            s = p1_size(p.norm, k).and_then(|x| s.checked_add(x)).filter(|&x| x <= MAX_TOTAL_P1).ok_or("P^1(O_F/M) over the divisors M of the level is too large (unsupported)")?;
        }
        total = total.checked_mul(s).filter(|&x| x <= MAX_TOTAL_P1).ok_or("P^1(O_F/M) over the divisors M of the level is too large (unsupported)")?;
    }
    Ok((count, total))
}

/// The projective line P^1(O_F/P^e), its points numbered 0, 1, ...,
/// size() - 1, with the action of 2 x 2 matrices. `ring` is read by
/// DefiniteSpace::degenerate_factor.
///
/// Own derivation (rewritten from the definition; no source consulted for
/// the numbering). R = O_F/P^e is local with maximal ideal P/P^e of
/// q^(e-1) elements, q = N(P). A point is a pair (x, y), x or y a unit, up
/// to multiplication by a unit. If y is a unit the class contains exactly
/// one pair (x', 1), x' = x y^-1; otherwise x is a unit and the class
/// contains exactly one (1, y'), y' = y x^-1 in P (scaling by a unit keeps
/// whether the second entry is a unit, and fixes a 1 only for the unit 1).
/// So the points are numbered: (x : 1) as the index i(x) = x0 + A x1 of x
/// in `QLocalRing::element` (0 <= i < #R = q^e), and (1 : y), y in P, as
/// q^e + (the rank of y among the elements of P): q^e + q^(e-1) points.
/// The image of a point is put into this normal form, so it does not depend
/// on the representative, and an invertible matrix permutes the points.
#[derive(Clone, Debug)]
struct LocalP1 {
    ring: QLocalRing,
    /// #R = q^e.
    card: u32,
    /// For each element of R (by index): the index of its inverse, or
    /// u32::MAX if it lies in P.
    inverse: Vec<u32>,
    /// For each element of R in P: its rank among the elements of P
    /// (u32::MAX for units).
    rank: Vec<u32>,
    /// The elements of P by rank (their indices).
    in_p: Vec<u32>,
}

impl LocalP1 {
    /// The projective line over the given ring. Its size is at most MAX_P1:
    /// checked by the caller (with_classes).
    fn new(ring: QLocalRing) -> LocalP1 {
        let card = ring.card();
        assert!(card < 1 << 31, "checked by with_classes");
        let mut inverse = vec![u32::MAX; card as usize];
        let mut rank = vec![u32::MAX; card as usize];
        let mut in_p = vec![];
        for i in 0..card {
            sagebrush_interrupt::check();
            let x = ring.element(i);
            match ring.inv(x) {
                Some(y) => inverse[i as usize] = Self::index_in(&ring, y),
                None => {
                    rank[i as usize] = in_p.len() as u32;
                    in_p.push(i as u32);
                }
            }
        }
        LocalP1 { ring, card: card as u32, inverse, rank, in_p }
    }
    /// The index of a canonical residue in `QLocalRing::element`.
    fn index_in(ring: &QLocalRing, x: Res) -> u32 {
        debug_assert!(x.0 < ring.a && x.1 < ring.c);
        (x.0 + ring.a * x.1) as u32
    }
    /// The number of points, N(P)^e + N(P)^(e - 1).
    fn size(&self) -> u64 {
        self.card as u64 + self.in_p.len() as u64
    }
    /// The number of the image of point i under m, m acting on column vectors
    /// of homogeneous coordinates; None if m times that vector is not
    /// unimodular (its entries both lie in P), so that it is no point.
    fn act(&self, m: &Mat, i: u32) -> Option<u32> {
        let r = &self.ring;
        let (x, y) = if i < self.card { (r.element(i as u64), r.one()) } else { (r.one(), r.element(self.in_p[(i - self.card) as usize] as u64)) };
        let x1 = r.add(r.mul(m[0], x), r.mul(m[1], y));
        let y1 = r.add(r.mul(m[2], x), r.mul(m[3], y));
        let (xi, yi) = (Self::index_in(r, x1), Self::index_in(r, y1));
        if self.inverse[yi as usize] != u32::MAX {
            // (x1 y1^-1 : 1)
            let yinv = r.element(self.inverse[yi as usize] as u64);
            Some(Self::index_in(r, r.mul(x1, yinv)))
        } else if self.inverse[xi as usize] != u32::MAX {
            // (1 : y1 x1^-1), y1 x1^-1 in P
            let xinv = r.element(self.inverse[xi as usize] as u64);
            let k = Self::index_in(r, r.mul(y1, xinv));
            Some(self.card + self.rank[k as usize])
        } else {
            None
        }
    }
}

/// M_2^B(N) over a real quadratic field, with its basis of orbits.
pub struct DefiniteSpace {
    classes: Arc<ClassSet>,
    level: QIdeal,
    locals: Vec<LocalP1>,
    splittings: Vec<OrderSplitting>,
    /// orbit[j][x] = the orbit of the global point x under Gamma_j.
    orbit: Vec<Vec<u32>>,
    /// reps[j][k] = the least global point of orbit k of Gamma_j.
    reps: Vec<Vec<u64>>,
    /// The index of the first basis element of class j.
    offset: Vec<usize>,
    dim: usize,
}

/// p(x) / q(x) for a monic q, if exact (coefficients constant term first).
/// Compared: Shoup, Theorem 7.10 (division with remainder by a polynomial
/// with unit leading coefficient, over any ring, here Z) and section 17.1
/// (the schoolbook algorithm); exact iff the remainder is 0.
fn divide_exact(p: &[BigInt], q: &[BigInt]) -> Option<Vec<BigInt>> {
    let (n, m) = (p.len(), q.len());
    if m == 0 || !q[m - 1].is_one() {
        return None;
    }
    if n < m {
        return if p.iter().all(|c| c.is_zero()) { Some(vec![]) } else { None };
    }
    let mut r = p.to_vec();
    let mut out = vec![BigInt::zero(); n - m + 1];
    for k in (0..=n - m).rev() {
        let c = r[k + m - 1].clone();
        if !c.is_zero() {
            for t in 0..m {
                r[k + t] -= &c * &q[t];
            }
        }
        out[k] = c;
    }
    if r.iter().all(|c| c.is_zero()) {
        Some(out)
    } else {
        None
    }
}

/// The product (schoolbook; Shoup, section 17.1).
fn poly_mul(a: &[BigInt], b: &[BigInt]) -> Vec<BigInt> {
    let mut out = vec![BigInt::zero(); a.len() + b.len() - 1];
    for (i, x) in a.iter().enumerate() {
        for (j, y) in b.iter().enumerate() {
            out[i + j] += x * y;
        }
    }
    out
}

impl DefiniteSpace {
    /// M_2^B(N) for the maximal order O over F and the level N.
    pub fn new(order: &MaximalOrder, level: &QIdeal) -> Result<DefiniteSpace, String> {
        let f = *order.alg().field();
        f.check(level)?;
        // representatives with reduced norms prime to N(N)
        let nn = f.principal(&QElt::int(level.norm().to_i64().ok_or("level too large")?))?;
        let classes = ClassSet::coprime_to(order, &nn)?;
        DefiniteSpace::with_classes(Arc::new(classes), level)
    }

    /// The space for given classes (their reduced norms must be prime to
    /// N(N)).
    pub fn with_classes(classes: Arc<ClassSet>, level: &QIdeal) -> Result<DefiniteSpace, String> {
        let order = classes.order().clone();
        let f = *order.alg().field();
        f.check(level)?;
        let nl = BigInt::from(level.norm());
        for c in classes.classes() {
            if !BigInt::from(c.ideal().nrd().norm()).gcd(&nl).is_one() {
                return Err("a class representative has reduced norm not prime to N(N)".into());
            }
        }
        // the sizes from the factorization, checked before any ring or
        // point is built (the hardening review HARD-3AE-3)
        let fac = f.factor(level)?;
        let mut size: u128 = 1;
        for (p, e) in &fac {
            size = p1_size(p.norm, *e).and_then(|s| size.checked_mul(s)).filter(|&s| s <= MAX_P1 as u128).ok_or("P^1(O_F/N) is too large (unsupported)")?;
        }
        if size * (classes.len() as u128) > MAX_POINTS as u128 {
            return Err("H #P^1(O_F/N) is too large (unsupported)".into());
        }
        let mut locals = vec![];
        let mut splittings = vec![];
        for (p, e) in fac {
            let ring = QLocalRing::new(&f, p, e)?;
            let l = LocalP1::new(ring);
            if Some(l.size() as u128) != p1_size(p.norm, e) {
                return Err("internal error: P^1(O_F/P^e) has the wrong size".into());
            }
            splittings.push(order.local_splitting(p, e)?);
            locals.push(l);
        }
        let mut sp = DefiniteSpace { classes, level: *level, locals, splittings, orbit: vec![], reps: vec![], offset: vec![], dim: 0 };
        for j in 0..sp.classes.len() {
            let c = &sp.classes.classes()[j];
            let n = BigInt::from(c.ideal().nrd().norm());
            let units: Vec<BElt> = c.units_one().iter().chain(c.units_eps()).cloned().collect();
            let gens = unit_generators(&sp.classes, &units)?;
            let mats: Vec<Vec<Mat>> = gens.iter().map(|u| sp.images(u, &n)).collect::<Result<_, _>>()?;
            let (orbit, reps) = sp.orbits(&mats)?;
            sp.offset.push(sp.dim);
            sp.dim += reps.len();
            sp.orbit.push(orbit);
            sp.reps.push(reps);
        }
        Ok(sp)
    }

    pub fn classes(&self) -> &ClassSet {
        &self.classes
    }

    /// For each basis element, the index (0..h+) of the narrow class of the
    /// reduced norm of its ideal class: the fibers of the map to Cl+(F)
    /// through which the Eisenstein series factor. Every narrow class occurs
    /// (nrd maps Cl O onto Cl+(F)); checked.
    pub fn narrow_fibers(&self) -> Result<Vec<usize>, String> {
        let cg = self.classes.class_group();
        let mut keys = vec![];
        for c in self.classes.classes() {
            keys.push(cg.narrow_class(&c.ideal().nrd())?);
        }
        let mut distinct = keys.clone();
        distinct.sort();
        distinct.dedup();
        if distinct.len() != cg.narrow_h() {
            return Err("internal error: the classes do not cover the narrow class group".into());
        }
        let mut out = vec![0usize; self.dim];
        for (i, k) in keys.iter().enumerate() {
            let idx = distinct.iter().position(|x| x == k).unwrap();
            for b in self.offset[i]..self.offset[i] + self.reps[i].len() {
                out[b] = idx;
            }
        }
        Ok(out)
    }
    pub fn level(&self) -> QIdeal {
        self.level
    }
    fn field(&self) -> QuadField {
        *self.classes.order().alg().field()
    }
    /// dim M_2^B(N), Eisenstein series included.
    pub fn dimension(&self) -> usize {
        self.dim
    }
    /// dim S_2(N) = dim M_2^B(N) - h+.
    pub fn cusp_dimension(&self) -> usize {
        self.dim - self.classes.class_group().narrow_h()
    }

    /// The images under the splittings at N of n x, which must lie in O
    /// (n an integer prime to N(N)); they act on P^1 as x does.
    pub(crate) fn images(&self, x: &BElt, n: &BigInt) -> Result<Vec<Mat>, String> {
        let o = self.classes.order();
        let alg = o.alg();
        let y = alg.mul(&central(&QElt { a: n.clone(), b: BigInt::zero() }), x);
        let c = o.coordinates(&y).ok_or("internal error: an element is not integral at N")?;
        Ok(self.splittings.iter().map(|s| s.image(&c)).collect())
    }

    fn size(&self) -> u64 {
        self.locals.iter().map(|l| l.size()).product()
    }

    fn digits(&self, mut x: u64) -> Vec<u32> {
        self.locals
            .iter()
            .map(|l| {
                let d = (x % l.size()) as u32;
                x /= l.size();
                d
            })
            .collect()
    }

    fn combine(&self, d: &[u32]) -> u64 {
        let mut x = 0u64;
        for (l, &di) in self.locals.iter().zip(d).rev() {
            x = x * l.size() + di as u64;
        }
        x
    }

    /// For each element (its images at N, one matrix per local factor), its
    /// permutation of each local P^1 (each local point acted on once).
    pub(crate) fn tables(&self, mats: &[Vec<Mat>]) -> Result<Vec<Vec<Vec<u32>>>, String> {
        let mut out = vec![];
        for m in mats {
            let mut pm = Vec::with_capacity(self.locals.len());
            for (l, mk) in self.locals.iter().zip(m) {
                let mut v = Vec::with_capacity(l.size() as usize);
                for i in 0..l.size() as u32 {
                    sagebrush_interrupt::check();
                    v.push(l.act(mk, i).ok_or("internal error: an element acted singularly on P^1")?);
                }
                pm.push(v);
            }
            out.push(pm);
        }
        Ok(out)
    }

    /// The place values of the local digits of a global point.
    pub(crate) fn radix(&self) -> Vec<u64> {
        let mut radix = vec![1u64; self.locals.len()];
        for i in 1..radix.len() {
            radix[i] = radix[i - 1] * self.locals[i - 1].size();
        }
        radix
    }

    /// The image of the global point x under an element given by its tables.
    pub(crate) fn apply(&self, table: &[Vec<u32>], radix: &[u64], x: u64) -> u64 {
        self.locals.iter().enumerate().map(|(i, l)| table[i][((x / radix[i]) % l.size()) as usize] as u64 * radix[i]).sum()
    }

    /// The image of x, or None if the matrix is singular on x at the factor
    /// `degenerate` (an Err at any other factor).
    pub(crate) fn act_or_degenerate(&self, m: &[Mat], x: u64, degenerate: Option<usize>) -> Result<Option<u64>, String> {
        let d = self.digits(x);
        let mut e = vec![0u32; d.len()];
        for k in 0..d.len() {
            match self.locals[k].act(&m[k], d[k]) {
                Some(y) => e[k] = y,
                None if Some(k) == degenerate => return Ok(None),
                None => return Err("internal error: an element acted singularly on P^1".into()),
            }
        }
        Ok(Some(self.combine(&e)))
    }

    /// #P^1(O_F/N).
    pub(crate) fn points(&self) -> u64 {
        self.size()
    }
    /// The orbit representatives of class j (global points).
    pub(crate) fn reps(&self, j: usize) -> &[u64] {
        &self.reps[j]
    }
    /// The index of the first basis element of class j.
    pub(crate) fn offset(&self, j: usize) -> usize {
        self.offset[j]
    }
    /// The orbit (within class j) of the global point y.
    pub(crate) fn orbit_of(&self, j: usize, y: u64) -> usize {
        self.orbit[j][y as usize] as usize
    }
    /// The representative point of basis element b.
    pub(crate) fn rep_point(&self, b: usize) -> u64 {
        let j = self.offset.partition_point(|&o| o <= b) - 1;
        self.reps[j][b - self.offset[j]]
    }
    /// The factor of P^1(O_F/N) at P, if P divides N (where U_P drops the
    /// degenerate terms).
    pub(crate) fn degenerate_factor(&self, p: &QPrime) -> Option<usize> {
        self.locals.iter().position(|l| l.ring.prime().ideal == p.ideal)
    }

    /// The orbits on P^1(O_F/N) of the group generated by the given
    /// elements (their images at N, one matrix per local factor): each
    /// generator's permutation of each local P^1 is computed once, and the
    /// search applies the generators through these tables (orbits under a
    /// group are orbits under its generators; unit_generators).
    fn orbits(&self, mats: &[Vec<Mat>]) -> Result<(Vec<u32>, Vec<u64>), String> {
        let n = self.size() as usize;
        let k = self.locals.len();
        let gens = self.tables(mats)?;
        let radix = self.radix();
        let mut orbit = vec![u32::MAX; n];
        let mut reps = vec![];
        let mut stack = vec![];
        let mut digits = vec![0usize; k];
        for start in 0..n {
            if orbit[start] != u32::MAX {
                continue;
            }
            let id = reps.len() as u32;
            reps.push(start as u64);
            orbit[start] = id;
            stack.push(start as u64);
            while let Some(x) = stack.pop() {
                sagebrush_interrupt::check();
                for (i, l) in self.locals.iter().enumerate() {
                    digits[i] = ((x / radix[i]) % l.size()) as usize;
                }
                for g in &gens {
                    let y = (0..k).map(|i| g[i][digits[i]] as u64 * radix[i]).sum::<u64>() as usize;
                    if orbit[y] == u32::MAX {
                        orbit[y] = id;
                        stack.push(y as u64);
                    } else if orbit[y] != id {
                        return Err("internal error: orbits overlap".into());
                    }
                }
            }
        }
        Ok((orbit, reps))
    }

    /// For each class i, the pairs (j, a): one a for each P-neighbour J = a
    /// I_j of I_i.
    pub fn neighbour_elements(&self, p: &QPrime) -> Result<Vec<Vec<(usize, BElt)>>, String> {
        let f = self.field();
        f.check(&p.ideal)?;
        let cs = &self.classes;
        let alg = cs.order().alg();
        let cg = cs.class_group();
        let h = cs.len();
        // the work budget of this operator (as for a class set)
        let budget = Budget::new(MAX_NODES);
        let mut out = vec![vec![]; h];
        for i in 0..h {
            let ci = &cs.classes()[i];
            let ni = BigInt::from(ci.ideal().nrd().norm());
            let pi = f.ideal_mul(&p.ideal, &ci.ideal().nrd())?;
            let target = cg.narrow_class(&pi)?;
            for j in 0..h {
                sagebrush_interrupt::check();
                let cj = &cs.classes()[j];
                if cg.narrow_class(&cj.ideal().nrd())? != target {
                    continue;
                }
                let nj = BigInt::from(cj.ideal().nrd().norm());
                // nu = beta / n_j, beta >> 0 generating P nrd(I_i) conj(nrd I_j)
                let b_ideal = f.ideal_mul(&pi, &f.ideal_conj(&cj.ideal().nrd())?)?;
                let beta = cg.totally_positive_generator(&b_ideal)?.ok_or("internal error: not narrowly principal")?;
                // I_i I_j^-1 contains I_i conj(I_j), so N(nrd I_i) N(nrd I_j) m0^2 Lambda
                let m0 = cs.order().lambda_multiple();
                let lat = product(alg, &ci.ideal().lattice().basis(), &cj.inverse, &(&ni * &nj * m0 * m0));
                let mut zs = vec![QElt::int(1)];
                if cg.eps_norm == 1 {
                    zs.push(cg.eps.clone());
                }
                let mut found: Vec<BElt> = vec![];
                for z in zs {
                    let bz = f.mul(&beta, &z);
                    let nu = QFrac::new(bz.a.clone(), bz.b.clone(), nj.clone());
                    let mu = f.finv(&nu);
                    found.extend(short_vectors(alg, &lat.basis(), &mu, 2, false, &budget, &mut |x| alg.nrd(x) == nu)?);
                }
                // group by right multiplication by the units of O_L(I_j)
                let units: Vec<BElt> = cj.units_one().iter().chain(cj.units_eps()).cloned().collect();
                let set: HashSet<BElt> = found.iter().cloned().collect();
                let mut seen: HashSet<BElt> = HashSet::new();
                for a in &found {
                    if seen.contains(a) {
                        continue;
                    }
                    for u in &units {
                        let au = alg.mul(a, u);
                        if !set.contains(&au) {
                            return Err("internal error: a neighbour element times a unit is missing".into());
                        }
                        seen.insert(au);
                    }
                    out[i].push((j, a.clone()));
                }
                if seen.len() != found.len() || found.len() % units.len() != 0 {
                    return Err("internal error: the neighbour elements do not split into unit orbits".into());
                }
            }
            if out[i].len() as i128 != p.norm + 1 {
                return Err(format!("internal error: {} neighbours found instead of N(P) + 1 = {}", out[i].len(), p.norm + 1));
            }
        }
        Ok(out)
    }

    /// The matrix of T_P for P not dividing N: row b is the image of the
    /// basis element b; rows sum to N(P) + 1.
    ///
    /// For P dividing N this is U_P, with rows summing to N(P) (as for the
    /// Q(sqrt 5) code). Of the N(P) + 1 elements a, those for which conj(a)
    /// is singular modulo P on the point x are left out. conj(a) a = nrd(a)
    /// lies in P, so conj(a) is singular modulo P with a rank-one kernel, the
    /// line of a, and the N(P) + 1 lines are distinct (the neighbours are), so
    /// exactly one a is left out for each x (checked): the sum runs over the
    /// N(P) single cosets of the double coset of diag(pi, 1) for the Eichler
    /// order of level P^e (Dembélé 2005, section 3: "one must restrict the
    /// summation to the u whose action is nondegenerate").
    pub fn hecke_matrix(&self, p: &QPrime) -> Result<HeckeMatrix, String> {
        self.check_hecke(p, 1)?;
        let theta = self.neighbour_elements(p)?;
        self.hecke_matrix_with(p, &theta)
    }

    /// Refuses T_P where the matrix (dimension at most MAX_DIMENSION), with
    /// `spaces` such matrices of this size, would exceed MAX_HECKE_TERMS
    /// terms: before the neighbour search.
    pub(crate) fn check_hecke(&self, p: &QPrime, spaces: u128) -> Result<(), String> {
        self.field().check(&p.ideal)?;
        if self.dim > MAX_DIMENSION {
            return Err(format!("dimension {} is above {} (unsupported)", self.dim, MAX_DIMENSION));
        }
        let terms = (self.dim as u128) * (p.norm as u128 + 1) * spaces;
        if terms > MAX_HECKE_TERMS {
            return Err(format!("T_P at a prime of norm {} on a space of dimension {} is too large a computation (unsupported)", p.norm, self.dim));
        }
        Ok(())
    }

    /// hecke_matrix with the neighbour elements of P given (they depend only
    /// on the classes and P).
    pub(crate) fn hecke_matrix_with(&self, p: &QPrime, theta: &[Vec<(usize, BElt)>]) -> Result<HeckeMatrix, String> {
        let f = self.field();
        f.check(&p.ideal)?;
        if theta.len() != self.classes.len() {
            return Err("internal error: neighbour elements of another class set".into());
        }
        // the factor of P^e in N, if P divides N
        let degenerate = self.degenerate_factor(p);
        let want = if degenerate.is_some() { p.norm } else { p.norm + 1 };
        if self.dim > MAX_DIMENSION {
            return Err(format!("dimension {} is above {} (unsupported)", self.dim, MAX_DIMENSION));
        }
        let alg = self.classes.order().alg();
        let mut rows = vec![vec![]; self.dim];
        for (i, list) in theta.iter().enumerate() {
            // the matrices of n_j conj(a)
            let mats: Vec<(usize, Vec<Mat>)> = list
                .iter()
                .map(|(j, a)| {
                    let nj = BigInt::from(self.classes.classes()[*j].ideal().nrd().norm());
                    Ok((*j, self.images(&alg.conj(a), &nj)?))
                })
                .collect::<Result<_, String>>()?;
            for (k, &x) in self.reps[i].iter().enumerate() {
                let mut cols: Vec<u32> = vec![];
                for (j, m) in &mats {
                    // a check per term: rows have N(P) + 1 terms
                    sagebrush_interrupt::check();
                    if let Some(y) = self.act_or_degenerate(m, x, degenerate)? {
                        cols.push((self.offset[*j] + self.orbit[*j][y as usize] as usize) as u32);
                    }
                }
                if cols.len() as i128 != want {
                    return Err(format!("internal error: {} terms in a row of the Hecke operator instead of {}", cols.len(), want));
                }
                cols.sort_unstable();
                let mut row: Vec<(u32, u32)> = vec![];
                for c in cols {
                    match row.last_mut() {
                        Some((d, n)) if *d == c => *n += 1,
                        _ => row.push((c, 1)),
                    }
                }
                rows[self.offset[i] + k] = row;
            }
        }
        Ok(HeckeMatrix { dim: self.dim, rows })
    }

    /// The characteristic polynomial of T_P on M_2^B(N) (constant term first).
    pub fn charpoly(&self, p: &QPrime) -> Result<Vec<BigInt>, String> {
        self.check_hecke(p, 1)?;
        self.charpoly_with(p, &self.neighbour_elements(p)?)
    }

    fn charpoly_with(&self, p: &QPrime, theta: &[Vec<(usize, BElt)>]) -> Result<Vec<BigInt>, String> {
        let t = self.hecke_matrix_with(p, theta)?;
        let rows: Vec<Vec<BigInt>> = t.dense().into_iter().map(|r| r.into_iter().map(BigInt::from).collect()).collect();
        Ok(charpoly(&ZMat::from_rows(rows)))
    }

    /// The characteristic polynomial of T_P on S_2(N): the Eisenstein factor
    /// (x^m - (N(P) + 1)^m)^(h+/m) divided out (checked to divide). For P
    /// dividing N (U_P) the factor is (x^m - N(P)^m)^(h+/m): the N(P) terms
    /// of a row all move the narrow class of nrd by [P].
    pub fn cusp_charpoly(&self, p: &QPrime) -> Result<Vec<BigInt>, String> {
        self.check_hecke(p, 1)?;
        self.cusp_charpoly_with(p, &self.neighbour_elements(p)?)
    }

    fn cusp_charpoly_with(&self, p: &QPrime, theta: &[Vec<(usize, BElt)>]) -> Result<Vec<BigInt>, String> {
        let full = self.charpoly_with(p, theta)?;
        let cg = self.classes.class_group();
        let m = cg.class_order(&p.ideal, true)?;
        let hp = cg.narrow_h();
        let divides = self.field().ideal_div(&self.level, &p.ideal)?.is_some();
        let a = BigInt::from(if divides { p.norm } else { p.norm + 1 }).pow(m as u32);
        let mut eis = vec![BigInt::zero(); m + 1];
        eis[0] = -a;
        eis[m] = BigInt::one();
        let mut q = vec![BigInt::one()];
        for _ in 0..hp / m {
            q = poly_mul(&q, &eis);
        }
        divide_exact(&full, &q).ok_or_else(|| "internal error: the Eisenstein factor does not divide".into())
    }
}

/// Generators of O_j^x / O_F^x among its units (of reduced norm 1 and
/// eps), chosen greedily: each unit not in the group generated so far is
/// added. Elements are compared up to sign, and a product of reduced norm
/// eps^2 is divided by the central eps (classes.rs: eps is totally positive
/// when N(eps) = 1). The group is finite, a subgroup of B^x / F^x inside
/// SO(3) at a real place, of order at most 60 (checked), so there are at
/// most 6 generators.
fn unit_generators(classes: &ClassSet, units: &[BElt]) -> Result<Vec<BElt>, String> {
    let alg = classes.order().alg();
    let f = *alg.field();
    let cg = classes.class_group();
    let eps2 = f.mul(&cg.eps, &cg.eps).frac();
    let eps_inv = central(&f.conj(&cg.eps));
    let canon = |x: BElt| -> BElt {
        let x = if cg.eps_norm == 1 && alg.nrd(&x) == eps2 { alg.mul(&x, &eps_inv) } else { x };
        match x.c.iter().find(|c| !c.is_zero()) {
            Some(c) if c.is_negative() => alg.neg(&x),
            _ => x,
        }
    };
    let mut gens: Vec<BElt> = vec![];
    let mut group: HashSet<BElt> = HashSet::new();
    group.insert(canon(BElt::one()));
    for u in units {
        if group.contains(&canon(u.clone())) {
            continue;
        }
        gens.push(u.clone());
        let mut elements = vec![canon(BElt::one())];
        group.clear();
        group.insert(elements[0].clone());
        let mut i = 0;
        while i < elements.len() {
            for g in &gens {
                sagebrush_interrupt::check();
                let c = canon(alg.mul(g, &elements[i]));
                if group.insert(c.clone()) {
                    elements.push(c);
                    if elements.len() > 60 {
                        return Err("internal error: a unit group has more than 60 elements modulo the center".into());
                    }
                }
            }
            i += 1;
        }
    }
    Ok(gens)
}

/// The divisors of the ideal N (from its factorization); an Err above
/// MAX_DIVISORS, before they are built.
/// Compared: Conrad, "Factoring in quadratic fields", Corollary 5.11 with
/// unique factorization (section 7): the divisors of prod P_i^e_i are the
/// prod P_i^k_i, 0 <= k_i <= e_i, each once.
pub fn divisors(f: &QuadField, n: &QIdeal) -> Result<Vec<QIdeal>, String> {
    let fac = f.factor(n)?;
    let mut count = 1u128;
    for (_, e) in &fac {
        count = count.checked_mul(*e as u128 + 1).filter(|&c| c <= MAX_DIVISORS).ok_or_else(|| format!("the level has more than {} divisors (unsupported)", MAX_DIVISORS))?;
    }
    let mut out = vec![f.unit_ideal()];
    for (p, e) in fac {
        let mut next = vec![];
        for d in &out {
            let mut x = *d;
            next.push(x);
            for _ in 0..e {
                x = f.ideal_mul(&x, &p.ideal)?;
                next.push(x);
            }
        }
        out = next;
    }
    Ok(out)
}

/// The characteristic polynomial of T_P on the new subspace S_2(N)^new
/// (monic, integer coefficients, constant term first; its degree is the
/// dimension of the new subspace). P does not divide N. An Err for an ideal
/// of another field and above the limits MAX_DIVISORS, MAX_TOTAL_P1,
/// MAX_TOTAL_POINTS, MAX_DIMENSION and MAX_HECKE_TERMS (INTERFACE.md).
///
/// Rewritten from public sources: Shemanske-Walling, "Twists of Hilbert
/// modular forms", section 3 (S^- on p. 7, Proposition 3.2, Theorems 3.5
/// and 3.6), through Dembélé-Voight 2013, Theorem 7.28 with D = 1 (S_2^B(N)
/// = S_2(N) as Hecke modules). For P prime to N, T_P commutes with every
/// shift B_a, a | N/M, and S_2(N) is the direct sum over M | N and a | N/M
/// of S_2(M)^new | B_a (independence for one newform: Prop. 3.2; distinct
/// newforms have distinct eigenvalue systems away from N: Thms 3.5, 3.6;
/// S^- is spanned by such forms: p. 7). So the characteristic polynomial of
/// T_P on S_2(N) is the product over M | N of that on S_2(M)^new to the
/// power d(N/M), the number of divisors of N/M, and the new polynomials are
/// found by exact division, from (1) upwards. This is right only for P
/// prime to N: for P | N the operator is U_P, which does not act on the
/// copies g | B_a as on g (Shemanske-Walling, Theorem 3.3 and the shift
/// operators of section 1), so such a P is refused.
pub fn new_charpoly(order: &MaximalOrder, level: &QIdeal, p: &QPrime) -> Result<Vec<BigInt>, String> {
    let f = *order.alg().field();
    f.check(level)?;
    f.check(&p.ideal)?;
    if f.ideal_div(level, &p.ideal)?.is_some() {
        return Err("new_charpoly: the prime must not divide the level (U_P does not respect the old copies)".into());
    }
    let fac = f.factor(level)?;
    // limits from the exponents alone, before the class set
    let (_, total_p1) = divisor_census(&fac)?;
    let nn = f.principal(&QElt::int(level.norm().to_i64().ok_or("level too large")?))?;
    let classes = Arc::new(ClassSet::coprime_to(order, &nn)?);
    if total_p1.saturating_mul(classes.len() as u128) > MAX_TOTAL_POINTS {
        return Err("H #P^1(O_F/M) over the divisors M of the level is too large (unsupported)".into());
    }
    let exps: Vec<u32> = fac.iter().map(|(_, e)| *e).collect();
    let divs = divisor_exponents(&exps);
    let ideal_of = |v: &[u32]| -> Result<QIdeal, String> {
        let mut x = f.unit_ideal();
        for ((q, _), &k) in fac.iter().zip(v) {
            for _ in 0..k {
                x = f.ideal_mul(&x, &q.ideal)?;
            }
        }
        Ok(x)
    };
    let mut spaces = vec![];
    let mut terms: u128 = 0;
    for v in &divs {
        sagebrush_interrupt::check_coarse();
        let sp = DefiniteSpace::with_classes(classes.clone(), &ideal_of(v)?)?;
        if sp.dimension() > MAX_DIMENSION {
            return Err(format!("dimension {} is above {} (unsupported)", sp.dimension(), MAX_DIMENSION));
        }
        terms += sp.dimension() as u128 * (p.norm as u128 + 1);
        spaces.push(sp);
    }
    if terms > MAX_HECKE_TERMS {
        return Err(format!("T_P at a prime of norm {} on the spaces of the divisors of the level is too large a computation (unsupported)", p.norm));
    }
    // the neighbour elements depend only on the classes and P
    let theta = spaces[divs.len() - 1].neighbour_elements(p)?;
    let mut new: Vec<Vec<BigInt>> = vec![];
    for (k, v) in divs.iter().enumerate() {
        sagebrush_interrupt::check_coarse();
        let mut q = spaces[k].cusp_charpoly_with(p, &theta)?;
        for (j, w) in divs[..k].iter().enumerate() {
            if let Some(m) = multiplicity(w, v) {
                for _ in 0..m {
                    q = divide_exact(&q, &new[j]).ok_or("internal error: an old factor does not divide the characteristic polynomial")?;
                }
            }
        }
        new.push(q);
    }
    Ok(new.pop().expect("(1) and N are divisors"))
}

/// Every exponent vector 0 <= v <= e (componentwise), sorted so that a
/// divisor comes before every multiple of it (by the sum of the exponents),
/// the last one being e itself.
pub(crate) fn divisor_exponents(e: &[u32]) -> Vec<Vec<u32>> {
    let mut out: Vec<Vec<u32>> = vec![vec![]];
    for &k in e {
        out = out.into_iter().flat_map(|v| (0..=k).map(move |i| {
            let mut w = v.clone();
            w.push(i);
            w
        })).collect();
    }
    out.sort_by_key(|v| (v.iter().sum::<u32>(), v.clone()));
    out
}

/// For divisors M' = w and M = v (exponent vectors): if M' properly
/// divides M, the number d(M/M') of divisors of M/M', the product of
/// v_i - w_i + 1; else None.
pub(crate) fn multiplicity(w: &[u32], v: &[u32]) -> Option<u64> {
    if w == v || w.iter().zip(v).any(|(a, b)| a > b) {
        return None;
    }
    Some(w.iter().zip(v).map(|(a, b)| (b - a + 1) as u64).product())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// LocalP1 against the definition, for split, inert and ramified primes
    /// and e = 1, 2, 3: the size, that act is the action on homogeneous
    /// coordinates (compared by cross products, which do not know the
    /// numbering), that points are distinct, that units permute, and that None
    /// comes exactly when both entries lie in P.
    #[test]
    fn local_p1_is_the_projective_line() {
        let f = QuadField::new(13).unwrap();
        let mut seen = 0;
        for (p, e) in [(2i64, 1u32), (2, 2), (3, 1), (3, 2), (3, 3), (5, 1), (13, 1), (13, 2)] {
            for pr in f.primes_above(p).unwrap() {
                let r = QLocalRing::new(&f, pr, e).unwrap();
                let l = LocalP1::new(r.clone());
                let n = l.size() as u32;
                assert_eq!(Some(n as u128), p1_size(pr.norm, e));
                // coordinates of point i, read off the action on (0 : 1) of
                // nothing but the documented normal form
                let pt = |i: u32| if i < l.card { (r.element(i as u64), r.one()) } else { (r.one(), r.element(l.in_p[(i - l.card) as usize] as u64)) };
                let same = |u: (Res, Res), v: (Res, Res)| r.mul(u.0, v.1) == r.mul(u.1, v.0);
                for i in 0..n {
                    let u = pt(i);
                    assert!(r.is_unit(u.0) || r.is_unit(u.1));
                    if n <= 200 {
                        assert!((0..i).all(|j| !same(u, pt(j))));
                    }
                }
                let c = r.card();
                for s in 0..40u64 {
                    let m: Mat = [r.element((s * 7 + 1) % c), r.element((s * s + 3) % c), r.element((5 * s + 2) % c), r.element((s * 11 + 4) % c)];
                    let det = r.sub(r.mul(m[0], m[3]), r.mul(m[1], m[2]));
                    let mut hit = vec![false; n as usize];
                    for i in 0..n {
                        let (x, y) = pt(i);
                        let v = (r.add(r.mul(m[0], x), r.mul(m[1], y)), r.add(r.mul(m[2], x), r.mul(m[3], y)));
                        match l.act(&m, i) {
                            None => assert!(r.in_p(v.0) && r.in_p(v.1)),
                            Some(k) => {
                                assert!(r.is_unit(v.0) || r.is_unit(v.1));
                                assert!(same(v, pt(k)));
                                hit[k as usize] = true;
                            }
                        }
                    }
                    if r.is_unit(det) {
                        assert!(hit.iter().all(|&h| h));
                        seen += 1;
                    }
                }
            }
        }
        assert!(seen > 100, "{} invertible matrices", seen);
    }

    #[test]
    fn divisors_and_multiplicities() {
        let v = divisor_exponents(&[2, 1]);
        assert_eq!((v.len(), v[0].clone(), v[5].clone()), (6, vec![0, 0], vec![2, 1]));
        for (k, a) in v.iter().enumerate() {
            // a divisor comes before its multiples
            assert!(v[k + 1..].iter().all(|b| multiplicity(b, a).is_none()));
        }
        // N/M = P^2 Q has 6 divisors
        assert_eq!(multiplicity(&[0, 0], &[2, 1]), Some(6));
        assert_eq!(multiplicity(&[1, 1], &[2, 1]), Some(2));
        assert_eq!(multiplicity(&[1, 1], &[1, 1]), None);
        assert_eq!(multiplicity(&[2, 0], &[1, 1]), None);
    }

    #[test]
    fn exact_division() {
        let b = |v: &[i64]| v.iter().map(|&x| BigInt::from(x)).collect::<Vec<_>>();
        // (x^2 - 1)(x + 3) = x^3 + 3x^2 - x - 3
        assert_eq!(divide_exact(&b(&[-3, -1, 3, 1]), &b(&[3, 1])), Some(b(&[-1, 0, 1])));
        assert_eq!(divide_exact(&b(&[-3, -1, 3, 1]), &b(&[2, 1])), None);
    }
}
