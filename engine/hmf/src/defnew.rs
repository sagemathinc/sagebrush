//! New subspaces, Galois orbits of newforms and their Hecke eigenvalues for
//! Hilbert modular forms of parallel weight 2 over any real quadratic field
//! (definite.rs).
//!
//! - The new subspaces (rewritten from public sources: Shemanske-Walling,
//!   "Twists of Hilbert modular forms", section 3: S^- and S^+ on p. 7,
//!   Proposition 3.2, Theorems 3.5 and 3.6; Dembélé-Voight 2013, Theorem
//!   7.28 and section 8, (8.3)-(8.5), for arbitrary narrow class number).
//!   With D = 1, Theorem 7.28 identifies S_2^B(M) with S_2(M) as Hecke
//!   modules for every M. M_2^B(M) is the sum of S_2(M) and the Eisenstein
//!   part, the functions that factor through nrd to Cl+(F) (DV section 7,
//!   before (7.13)). S_2(N) is the direct sum over M | N and a | N/M of
//!   S_2(M)^new | B_a: S^- is spanned by the g | B_a, g a newform of a
//!   proper level (S-W p. 7); for one g the d(N/M) copies are independent
//!   (Prop. 3.2); newforms of different levels or with different
//!   eigenvalues have different eigenvalues at almost all primes (Thms 3.5,
//!   3.6), so the copies of distinct newforms are independent too. S-W treat
//!   each central character Psi separately; M_2^B(N) is the direct sum over
//!   the class group characters, and the statements hold in each summand.
//!   For T prime to N, T commutes with B_a (it acts on the coefficients
//!   C(m, f) as in S-W (1.5), and C(m, f | B_a) = C(m a^-1, f)), so on
//!   S_2(N) its characteristic polynomial is the product over M | N of that
//!   on S_2(M)^new to the power d(N/M), the number of divisors of N/M. So
//!   dim S_2(M)^new and the new characteristic polynomials follow by
//!   recursion from (1) upwards, by exact division modulo primes (monic
//!   divisors, so the reductions are the reductions of the polynomials over
//!   Z), and over Z by the Chinese remainder theorem with a proven bound.
//!   This holds for operators whose primes do not divide N; others are
//!   refused (check_op).
//! - A T = sum c_i T_(P_i) whose characteristic polynomial on the new
//!   subspace is squarefree and prime to that on the rest of M_2^B(N)
//!   separates the newforms (decided modulo 2^61 - 1): the irreducible
//!   factors over Q of the first are the Galois orbits of newforms.
//! - The eigenvalue of T_P (U_P for P dividing N) on an orbit is c(theta) in
//!   K = Q[x]/(g), by the Krylov method of eigen.rs (shared code), each one
//!   proven by an identity checked in integers. (U_P eigenvalues where P
//!   exactly divides N need not be +-1 when P is not narrowly principal.)
//!
//! All results are proven, given the facts cited; nothing is heuristic.

use crate::definite::{divisor_census, divisor_exponents, multiplicity, DefiniteSpace, MAX_HECKE_TERMS, MAX_TOTAL_POINTS};
use crate::quatalg::BElt;
use crate::eigen::{orbit_eigenspace_core, Eigenvalue, ModData, OrbitEigenspace};
use crate::classes::ClassSet;
use crate::newspace::{ELL, MAX_OP_BOUND};
use crate::quatalg::MaximalOrder;
use crate::rqf::{QElt, QIdeal, QPrime, QuadField};
use crate::HeckeMatrix;
use sagebrush_arith::crt::MultiCrt;
use sagebrush_arith::nmod::{Modulus, Primes};
use sagebrush_arith::nmod_mat::Mat;
use sagebrush_arith::nmod_poly;
use sagebrush_arith::zmat::{charpoly, ZMat};
use sagebrush_bigint::BigInt;
use num_traits::{ToPrimitive, Zero};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// A Hecke operator sum c_i T_(P_i).
pub type Op = Vec<(QPrime, i64)>;

/// The most modular work of one request, in multiply-adds, as counted by
/// check_modular (measured at 1.6 ns each natively, so about 15 s at the
/// limit). Checked before the work, and cumulatively over the attempts of
/// the separating-operator search (the hardening review HARD-3AE-4).
pub const MAX_MODULAR_WORK: u128 = 1 << 33;

type OpKey = Vec<((i128, i128, i128), i64)>;

fn key(op: &Op) -> OpKey {
    op.iter().map(|(p, c)| (p.ideal.hnf(), *c)).collect()
}

/// A bound L for the eigenvalues and the matrix entries of op (the entries
/// of T_P are nonnegative and its rows sum to N(P) + 1): sum |c_i|
/// (N(P_i) + 1), at most 2^61.
pub fn eigenvalue_bound(op: &Op) -> Result<i64, String> {
    let mut l: u128 = 0;
    for (p, c) in op {
        l += c.unsigned_abs() as u128 * (p.norm as u128 + 1);
        if l > MAX_OP_BOUND {
            return Err("the Hecke operator's coefficients are too large: sum |c_P| (N(P) + 1) must be at most 2^61".into());
        }
    }
    Ok(l as i64)
}

/// c modulo md.
fn reduce(c: &BigInt, md: Modulus) -> u64 {
    use num_integer::Integer;
    c.mod_floor(&BigInt::from(md.n)).to_u64().unwrap()
}

/// The Galois orbits of newforms of a level.
#[derive(Clone, Debug)]
pub struct Orbits {
    /// The separating operator.
    pub op: Op,
    /// The irreducible factors over Q of its new characteristic polynomial
    /// (monic, constant term first), sorted by degree: one per orbit.
    pub orbits: Vec<Vec<BigInt>>,
}

impl Orbits {
    pub fn dimensions(&self) -> Vec<usize> {
        self.orbits.iter().map(|g| g.len() - 1).collect()
    }
}

/// The spaces of all the divisors of a level, and their newspaces.
pub struct Newspaces {
    pub level: QIdeal,
    field: QuadField,
    spaces: HashMap<QIdeal, DefiniteSpace>,
    /// The sum over the divisors M of N of (dim M_2^B(M))^3 (check_modular).
    cube_work: u128,
    /// The sum of the dimensions of the divisor spaces.
    total_dim: u128,
    /// The neighbour elements of each prime, shared by the divisor spaces.
    theta: Mutex<HashMap<QIdeal, Arc<Vec<Vec<(usize, BElt)>>>>>,
    hecke: Mutex<HashMap<(QIdeal, QIdeal), Arc<HeckeMatrix>>>,
    orbits: Mutex<Option<Orbits>>,
    charpoly_mod: Mutex<HashMap<(OpKey, u64), Arc<ModData>>>,
    /// The divisors M of N with their exponent vectors on the factorization
    /// of N, a divisor before its multiples (definite::divisor_exponents).
    divs: Vec<(QIdeal, Vec<u32>)>,
    /// dim S_2(M)^new for every divisor M.
    new_dims: HashMap<QIdeal, usize>,
}

/// The moduli that recover a monic polynomial over Z of degree d whose
/// roots are at most l in absolute value: the first primes of Primes
/// (just below 2^62) with a product above 2 B, B the largest C(d, k) l^k.
/// The coefficients are elementary symmetric functions, |e_k| <= C(d, k)
/// l^k <= B, so their symmetric residues modulo such a product are the
/// coefficients themselves. Own derivation; exact integers, and no prime
/// more than this bound needs.
fn moduli(d: usize, l: i64) -> Vec<u64> {
    let mut term = BigInt::from(1);
    let mut most = term.clone();
    for k in 1..=d {
        term = term * BigInt::from(l) * BigInt::from(d - k + 1) / BigInt::from(k);
        if term > most {
            most = term.clone();
        }
    }
    let most = most * BigInt::from(2);
    let mut product = BigInt::from(1);
    Primes::new()
        .take_while(|&p| {
            let more = product <= most;
            product *= BigInt::from(p);
            more
        })
        .collect()
}

impl Newspaces {
    /// The newspaces of level N for the maximal order O.
    ///
    /// An Err for an ideal of another field, and above the limits
    /// definite::MAX_DIVISORS, MAX_TOTAL_P1 and MAX_TOTAL_POINTS, which are
    /// checked before anything large is built (the hardening review HARD-3AE-4).
    pub fn new(order: &MaximalOrder, level: &QIdeal) -> Result<Newspaces, String> {
        let f = *order.alg().field();
        f.check(level)?;
        let fac = f.factor(level)?;
        // MAX_DIVISORS and MAX_TOTAL_P1 from the exponents, before the classes
        let (_, total_p1) = divisor_census(&fac)?;
        let nn = f.principal(&QElt::int(level.norm().to_i64().ok_or("level too large")?))?;
        let classes = Arc::new(ClassSet::coprime_to(order, &nn)?);
        if total_p1.saturating_mul(classes.len() as u128) > MAX_TOTAL_POINTS {
            return Err("H #P^1(O_F/M) over the divisors M of the level is too large (unsupported)".into());
        }
        let exps: Vec<u32> = fac.iter().map(|(_, e)| *e).collect();
        let mut divs = vec![];
        for v in divisor_exponents(&exps) {
            let mut m = f.unit_ideal();
            for ((q, _), &k) in fac.iter().zip(&v) {
                for _ in 0..k {
                    m = f.ideal_mul(&m, &q.ideal)?;
                }
            }
            divs.push((m, v));
        }
        let mut spaces = HashMap::new();
        let (mut cube_work, mut total_dim) = (0u128, 0u128);
        for (m, _) in &divs {
            sagebrush_interrupt::check_coarse();
            let sp = DefiniteSpace::with_classes(classes.clone(), m)?;
            let d = sp.dimension() as u128;
            cube_work += d * d * d;
            total_dim += d;
            spaces.insert(*m, sp);
        }
        // dim S_2(M)^new = dim S_2(M) - sum over proper divisors M' of M of
        // d(M/M') dim S_2(M')^new (module documentation)
        let mut new_dims: HashMap<QIdeal, usize> = HashMap::new();
        for (k, (m, v)) in divs.iter().enumerate() {
            let mut n = spaces[m].cusp_dimension() as i128;
            for (m2, w) in &divs[..k] {
                if let Some(mu) = multiplicity(w, v) {
                    n -= mu as i128 * new_dims[m2] as i128;
                }
            }
            if n < 0 {
                return Err("internal error: a negative new dimension".into());
            }
            new_dims.insert(*m, n as usize);
        }
        Ok(Newspaces {
            level: *level,
            field: f,
            spaces,
            cube_work,
            total_dim,
            theta: Mutex::new(HashMap::new()),
            hecke: Mutex::new(HashMap::new()),
            orbits: Mutex::new(None),
            charpoly_mod: Mutex::new(HashMap::new()),
            divs,
            new_dims,
        })
    }

    pub fn space(&self, m: &QIdeal) -> Result<&DefiniteSpace, String> {
        self.spaces.get(m).ok_or_else(|| "not a divisor of the level".into())
    }
    pub fn top(&self) -> &DefiniteSpace {
        &self.spaces[&self.level]
    }
    pub fn field(&self) -> &QuadField {
        &self.field
    }

    /// The matrix of T_P (U_P if P divides M) on M_2^B(M), computed once.
    /// The terms are counted over the spaces of all the divisors of N
    /// (MAX_HECKE_TERMS) before the neighbour search, which is done once for P
    /// (HARD-3AE-4).
    pub fn hecke(&self, m: &QIdeal, p: &QPrime) -> Result<Arc<HeckeMatrix>, String> {
        if let Some(t) = self.hecke.lock().unwrap().get(&(*m, p.ideal)) {
            return Ok(t.clone());
        }
        let sp = self.space(m)?;
        sp.check_hecke(p, 1)?;
        if self.total_dim * (p.norm as u128 + 1) > MAX_HECKE_TERMS {
            return Err(format!("T_P at a prime of norm {} on the spaces of the divisors of the level is too large a computation (unsupported)", p.norm));
        }
        let theta = match self.theta.lock().unwrap().get(&p.ideal) {
            Some(t) => Some(t.clone()),
            None => None,
        };
        let theta = match theta {
            Some(t) => t,
            None => {
                let t = Arc::new(sp.neighbour_elements(p)?);
                self.theta.lock().unwrap().insert(p.ideal, t.clone());
                t
            }
        };
        let t = Arc::new(sp.hecke_matrix_with(p, &theta)?);
        self.hecke.lock().unwrap().insert((*m, p.ideal), t.clone());
        Ok(t)
    }

    /// The dense matrix of op on M_2^B(M) (entries at most L: checked).
    pub fn op_matrix(&self, m: &QIdeal, op: &Op) -> Result<Vec<Vec<i64>>, String> {
        eigenvalue_bound(op)?;
        let d = self.space(m)?.dimension();
        // row by row, with checks: up to 4000^2 entries
        let mut out = Vec::with_capacity(d);
        for _ in 0..d {
            sagebrush_interrupt::check();
            out.push(vec![0i64; d]);
        }
        for (p, c) in op {
            let t = self.hecke(m, p)?;
            for (i, row) in t.rows.iter().enumerate() {
                sagebrush_interrupt::check();
                for &(j, n) in row {
                    let e = &mut out[i][j as usize];
                    *e = c.checked_mul(n as i64).and_then(|x| e.checked_add(x)).ok_or("a Hecke operator matrix entry overflows i64")?;
                }
            }
        }
        Ok(out)
    }

    /// The characteristic polynomial over Z (monic, constant term first) of op
    /// on the Eisenstein part of M_2^B(M); a is the matrix op_matrix(m, op).
    ///
    /// Own derivation. With row b the image of basis element b, a column
    /// vector phi is a function on the basis, and a phi is the transposed
    /// (dual) action, the action on functions. The Eisenstein part is the
    /// functions constant on the fibers of nrd (narrow_fibers), spanned by
    /// the indicators 1_c of the h+ fibers. a 1_c' has entry b equal to the
    /// sum of a[b][j] over j in fiber c'; this must depend only on the fiber
    /// of b (checked), say E[c][c'], and then E is the matrix of a on the
    /// Eisenstein part. Its characteristic polynomial divides that of a, and
    /// the quotient is the polynomial on M_2^B(M) / E = S_2(M).
    fn eisenstein_charpoly(&self, m: &QIdeal, a: &[Vec<i64>]) -> Result<Vec<BigInt>, String> {
        let sp = self.space(m)?;
        let fib = sp.narrow_fibers()?;
        let h = sp.classes().class_group().narrow_h();
        let mut e: Vec<Option<Vec<i128>>> = vec![None; h];
        for (b, row) in a.iter().enumerate() {
            sagebrush_interrupt::check();
            let mut s = vec![0i128; h];
            for (j, &x) in row.iter().enumerate() {
                s[fib[j]] += x as i128;
            }
            match &e[fib[b]] {
                None => e[fib[b]] = Some(s),
                Some(t) if *t == s => {}
                Some(_) => return Err("internal error: the operator does not preserve the Eisenstein part".into()),
            }
        }
        let rows: Vec<Vec<BigInt>> = e
            .into_iter()
            .map(|r| r.map(|r| r.into_iter().map(BigInt::from).collect()).ok_or_else(|| "internal error: an empty narrow fiber".to_string()))
            .collect::<Result<_, _>>()?;
        Ok(charpoly(&ZMat::from_rows(rows)))
    }

    /// Modulo md: the characteristic polynomials of op on S_2^new(M) for every
    /// divisor M of N; and that of op on the rest of M_2^B(N), a complement of
    /// S_2^new(N) stable under op (old forms and the Eisenstein part). All
    /// monic, constant term first, without leading zeros. eis is
    /// eisenstein_charpolys(op).
    ///
    /// The recursion of the module documentation (Shemanske-Walling,
    /// section 3, Prop. 3.2 with Thms 3.5 and 3.6): for each M | N, a
    /// divisor before its multiples, the characteristic polynomial of op on
    /// M_2^B(M) divided by the Eisenstein factor and by the new polynomial
    /// of every proper divisor M' to the power d(M/M'). Every division must
    /// be exact and every new degree must be the new dimension (checked).
    fn new_charpolys_mod(&self, op: &Op, eis: &HashMap<QIdeal, Vec<BigInt>>, md: Modulus) -> Result<(HashMap<QIdeal, Vec<u64>>, Vec<u64>), String> {
        let mut new: Vec<Vec<u64>> = vec![];
        let mut out = HashMap::new();
        let mut rest = vec![1u64];
        for (k, (m, v)) in self.divs.iter().enumerate() {
            sagebrush_interrupt::check_coarse();
            let a = self.op_matrix(m, op)?;
            let rows: Vec<Vec<u64>> = a.iter().map(|r| r.iter().map(|&x| md.from_i64(x)).collect()).collect();
            drop(a);
            let full = nmod_poly::trim(Mat::from_rows(&rows, md).charpoly());
            drop(rows);
            let mut old = nmod_poly::trim(eis.get(m).ok_or("internal error: no Eisenstein polynomial")?.iter().map(|c| reduce(c, md)).collect());
            for (j, (_, w)) in self.divs[..k].iter().enumerate() {
                if let Some(mu) = multiplicity(w, v) {
                    for _ in 0..mu {
                        old = nmod_poly::trim(nmod_poly::mul(&old, &new[j], &md));
                    }
                }
            }
            let (q, r) = nmod_poly::divrem(&full, &old, &md);
            let (q, r) = (nmod_poly::trim(q), nmod_poly::trim(r));
            if !r.is_empty() {
                return Err("internal error: the old and Eisenstein factors do not divide the characteristic polynomial".into());
            }
            if q.len() != self.new_dims[m] + 1 || q.last() != Some(&1) {
                return Err("internal error: a new characteristic polynomial has the wrong degree".into());
            }
            if *m == self.level {
                rest = old;
            }
            out.insert(*m, q.clone());
            new.push(q);
        }
        Ok((out, rest))
    }

    /// The characteristic polynomial over Z (monic, constant term first) of op
    /// on the Eisenstein part of M_2^B(M), for every divisor M of N.
    fn eisenstein_charpolys(&self, op: &Op) -> Result<HashMap<QIdeal, Vec<BigInt>>, String> {
        let mut out = HashMap::new();
        for (m, _) in &self.divs {
            sagebrush_interrupt::check_coarse();
            let a = self.op_matrix(m, op)?;
            out.insert(*m, self.eisenstein_charpoly(m, &a)?);
        }
        Ok(out)
    }

    fn check_op(&self, op: &Op) -> Result<(), String> {
        for (p, _) in op {
            self.field.check(&p.ideal)?;
            if self.field.ideal_div(&self.level, &p.ideal)?.is_some() {
                return Err("the Hecke operator must involve only primes not dividing the level".into());
            }
        }
        Ok(())
    }

    /// dim S_2^new(M) for every divisor M of N.
    pub fn new_dimensions(&self) -> Result<HashMap<QIdeal, usize>, String> {
        Ok(self.new_dims.clone())
    }

    /// dim S_2^new(N).
    pub fn new_dimension(&self) -> Result<usize, String> {
        self.new_dims.get(&self.level).copied().ok_or_else(|| "internal error: no new dimension of the level".into())
    }

    /// The characteristic polynomial over Z of op on S_2^new(N) (monic, constant
    /// term first). An Err if a prime of op divides N or is of another field,
    /// if eigenvalue_bound(op) is an Err, and above MAX_MODULAR_WORK, before
    /// that work.
    ///
    /// The eigenvalues of op are at most L = eigenvalue_bound(op) in
    /// absolute value (L bounds the absolute row sums of its matrix, and
    /// every eigenvalue of a matrix is bounded by its infinity norm), so
    /// the primes moduli(d, L) recover the polynomial: their number is fixed
    /// and checked against MAX_MODULAR_WORK first. The
    /// result is checked to be monic.
    pub fn new_charpoly(&self, op: &Op) -> Result<Vec<BigInt>, String> {
        self.check_op(op)?;
        let l = eigenvalue_bound(op)?;
        let d = self.new_dimension()?;
        if d == 0 {
            return Ok(vec![BigInt::from(1)]);
        }
        let primes = moduli(d, l);
        self.check_modular(primes.len() as u128)?;
        let eis = self.eisenstein_charpolys(op)?;
        let mut res: Vec<Vec<u64>> = vec![];
        for &p in &primes {
            let (new, _) = self.new_charpolys_mod(op, &eis, Modulus::new(p))?;
            res.push(new[&self.level].clone());
        }
        let crt = MultiCrt::new(&primes);
        let cp: Vec<BigInt> = (0..=d).map(|i| crt.reconstruct(&res.iter().map(|r| r[i]).collect::<Vec<_>>())).collect();
        if cp[d] != BigInt::from(1) {
            return Err("internal error: a new characteristic polynomial is not monic".into());
        }
        Ok(cp)
    }

    /// An Err if the work count * cube_work is above MAX_MODULAR_WORK.
    fn check_modular(&self, count: u128) -> Result<(), String> {
        if self.cube_work.saturating_mul(count) > MAX_MODULAR_WORK {
            return Err(format!("the characteristic polynomials of the newspaces of this level need about {} operations, above the limit of {} (unsupported)", self.cube_work.saturating_mul(count), MAX_MODULAR_WORK));
        }
        Ok(())
    }

    /// Whether op separates the newforms (modulo 2^61 - 1; monic, so this
    /// implies it over Q).
    fn separates_mod_ell(&self, op: &Op, eis: &HashMap<QIdeal, Vec<BigInt>>) -> Result<bool, String> {
        let md = Modulus::new(ELL);
        let (new, old) = self.new_charpolys_mod(op, eis, md)?;
        let g = &new[&self.level];
        if nmod_poly::degree(g) <= 0 {
            return Ok(true);
        }
        let rest = nmod_poly::mul(&old, &nmod_poly::derivative(g, &md), &md);
        Ok(nmod_poly::degree(&nmod_poly::gcd(g, &rest, &md)) == 0)
    }

    /// A Hecke operator separating the newforms of level N: T_P1, then pseudo-random
    /// combinations of more and more primes not dividing N.
    ///
    /// The argument (own, with the sources of the module documentation).
    /// Why the result separates: the T_P, P not dividing N, commute and act
    /// on S_2(N)^new with a basis of newforms (S-W p. 7), whose eigenvalue
    /// systems are pairwise distinct (S-W Thms 3.5, 3.6). If g, the
    /// characteristic polynomial of op on the new subspace, is squarefree,
    /// op has dim S_2(N)^new distinct eigenvalues there, one per newform, so
    /// its eigenlines are the newforms; op has rational coefficients, so
    /// Gal(Qbar/Q) permutes the newforms as it permutes the roots of g, and
    /// the irreducible factors of g over Q are the Galois orbits. If g is
    /// moreover prime to the polynomial of the rest of M_2^B(N) (old part and
    /// Eisenstein part), the kernel of a factor of g in the whole space lies
    /// in the new subspace, which eigen.rs relies on. Both are decided
    /// modulo l = 2^61 - 1 (separates_mod_ell): the polynomials are monic
    /// over Z, and g squarefree and prime to the rest modulo l implies that
    /// the discriminant and the resultant, integers, are nonzero modulo l,
    /// so nonzero. A failure modulo l only rejects a candidate, never
    /// accepts a wrong one. What is tried: attempt k (0 to 47) uses the
    /// first min(k + 1, 16) primes of norm <= 2000 not dividing N, T_P1 with
    /// coefficient 1 and the others with xorshift coefficients in ranges
    /// growing from |c| <= 4 to |c| <= 10000 (a zero coefficient drops its
    /// prime). Why one is expected: if the chosen primes separate the
    /// eigenvalue systems of the newforms from each other and from the old
    /// and Eisenstein ones, the condition "disc(g_c) res(g_c, rest_c) != 0"
    /// is a nonzero polynomial condition on the coefficient vector c, so most
    /// c satisfy it. That the first 16 primes separate is not proven here.
    /// When it ends: at the first candidate that passes, after at most 48
    /// candidates, or as soon as the work of the attempts so far exceeds
    /// MAX_MODULAR_WORK (check_modular). If none passes, the result is the
    /// Err "no separating Hecke operator found", never a wrong answer. The
    /// argument holds as written; the code is unchanged.
    pub fn separating_operator(&self) -> Result<(Op, Vec<BigInt>), String> {
        let primes: Vec<QPrime> = self.field.primes_of_bounded_norm(2000)?.into_iter().filter(|p| self.field.ideal_div(&self.level, &p.ideal).map_or(false, |q| q.is_none())).take(16).collect();
        let mut seed: u64 = 0x2545_f491_4f6c_dd1d;
        let mut next = move || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        for attempt in 0..48usize {
            // the attempts so far, and this one, within the modular budget
            self.check_modular(attempt as u128 + 1)?;
            let k = (1 + attempt).min(primes.len());
            let range = [9u64, 101, 1001, 20001][(attempt / 4).min(3)];
            let op: Op = (0..k)
                .map(|t| {
                    let c = if t == 0 { 1 } else { (next() % range) as i64 - (range / 2) as i64 };
                    (primes[t], c)
                })
                .filter(|&(_, c)| c != 0)
                .collect();
            let eis = self.eisenstein_charpolys(&op)?;
            if self.separates_mod_ell(&op, &eis)? {
                let cp = self.new_charpoly(&op)?;
                return Ok((op, cp));
            }
        }
        Err("no separating Hecke operator found".into())
    }

    /// The Galois orbits of newforms of level N, sorted by dimension.
    pub fn newform_orbits(&self) -> Result<Orbits, String> {
        if let Some(o) = self.orbits.lock().unwrap().as_ref() {
            return Ok(o.clone());
        }
        let (op, cp) = self.separating_operator()?;
        let mut orbits: Vec<Vec<BigInt>> = if cp.len() <= 1 { vec![] } else { sagebrush_poly::try_factor(&cp).map_err(|e| e.to_string())?.1.into_iter().map(|(g, e)| {
            debug_assert_eq!(e, 1);
            g
        }).collect() };
        orbits.sort_by(|a, b| a.len().cmp(&b.len()).then_with(|| a.cmp(b)));
        let o = Orbits { op, orbits };
        *self.orbits.lock().unwrap() = Some(o.clone());
        Ok(o)
    }

    /// The eigenspace of the k-th orbit (eigen.rs).
    pub fn orbit_eigenspace(&self, orbits: &Orbits, k: usize) -> Result<OrbitEigenspace, String> {
        let g = orbits.orbits.get(k).ok_or("no such orbit")?.clone();
        let t = self.op_matrix(&self.level, &orbits.op)?;
        orbit_eigenspace_core(&t, g, &key(&orbits.op), &self.charpoly_mod, 1 << 23)
    }

    /// a_P on an orbit, in its coefficient field (U_P for P dividing N),
    /// proven by eigen.rs's identity in integers. An Err ("U_P has a nonzero
    /// eigenvalue on a newform with P^2 dividing the level") if P^2 divides N
    /// and a_P is not 0. Nothing is checked at the other P.
    pub fn eigenvalue(&self, es: &OrbitEigenspace, p: &QPrime) -> Result<Eigenvalue, String> {
        let a = es.eigenvalue_from(&*self.hecke(&self.level, p)?)?;
        // Shemanske-Walling, Theorem 3.3 (3): for a newform of level N with
        // trivial numerical character (our forms have level Gamma_0(N) type,
        // psi = 1, which is defined modulo N P^-1), C(P, f) = 0 when P^2 | N;
        // the eigenvalue of U_P on f is C(P, f) (normalized, Theorem 3.3 (1)).
        // So a nonzero eigenvalue there is an inconsistency. Where P exactly
        // divides N nothing is required: Theorem 3.3 (3) gives C(P, f)^2 =
        // N(P)^(k0-2) without the value of the central character at P, and
        // with a nontrivial class character a_P need not be +-1.
        let pp = self.field.ideal_mul(&p.ideal, &p.ideal);
        let square_divides = match pp {
            Ok(pp) => self.field.ideal_div(&self.level, &pp)?.is_some(),
            Err(_) => false, // N(P)^2 >= 2^60 > N(N)
        };
        if square_divides {
            let cp = es.charpoly_of(&a)?;
            // a = 0 iff its characteristic polynomial is x^deg
            if cp[..cp.len() - 1].iter().any(|c| !c.is_zero()) {
                return Err("U_P has a nonzero eigenvalue on a newform with P^2 dividing the level".into());
            }
        }
        Ok(a)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::quatalg::QuatAlg;

    /// The moduli suffice (beside the largest coefficient of (x + l)^d,
    /// expanded), and one fewer wouldn't.
    #[test]
    fn the_moduli_are_as_few_as_the_bound_allows() {
        for d in [0usize, 1, 2, 7, 40, 402, 433] {
            for l in [0i64, 1, 3, 8, 18, 32, 1 << 20, 1 << 61] {
                let mut c = vec![BigInt::from(1)];
                for _ in 0..d {
                    c.push(BigInt::from(0));
                    for i in (1..c.len()).rev() {
                        c[i] = &c[i] + &c[i - 1] * BigInt::from(l);
                    }
                }
                let most = c.iter().max().unwrap() * BigInt::from(2);
                let ps = moduli(d, l);
                let product = |ps: &[u64]| ps.iter().fold(BigInt::from(1), |a, &p| a * BigInt::from(p));
                assert!(product(&ps) > most, "d = {}, l = {}", d, l);
                assert!(product(&ps[..ps.len() - 1]) <= most, "d = {}, l = {}", d, l);
            }
        }
    }

    /// The level (15727, 803 + sqrt 2) over Q(sqrt 2): its newspace has
    /// dimension 655, and the polynomial of T_P, P = (sqrt 2), is within the
    /// limit with the 22 moduli it needs, but not with 33. (The polynomial
    /// itself: tests/defnew.rs, polynomial_on_a_newspace_of_dimension_655.)
    #[test]
    fn a_newspace_of_dimension_655_is_admitted() {
        let f = QuadField::new(2).unwrap();
        let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
        let level = f.ideal(&[QElt::int(15727), QElt::new(803, 1)]).unwrap();
        let ns = Newspaces::new(&o, &level).unwrap();
        assert_eq!(ns.new_dimension().unwrap(), 655);
        let op: Op = vec![(f.primes_above(2).unwrap()[0], 1)];
        let need = moduli(655, eigenvalue_bound(&op).unwrap()).len() as u128;
        assert_eq!(need, 22);
        assert!(ns.check_modular(need).is_ok() && ns.check_modular(33).is_err());
    }

    /// The second answer of new_charpolys_mod, by its definition: times the
    /// new polynomial it is the characteristic polynomial of op on all of
    /// M_2^B(N). And what it is for: the operator 0 has the eigenvalue 0 on
    /// new and on old forms, so with one newform its new polynomial x is
    /// squarefree, but it does not separate that form from the rest.
    #[test]
    fn the_rest_is_the_complement() {
        let (mut old, mut one) = (0, 0);
        for d in [3i64, 5, 10] {
            let f = QuadField::new(d).unwrap();
            let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
            let two = f.principal(&QElt::int(2)).unwrap();
            for p in f.primes_of_bounded_norm(31).unwrap() {
                for n in [p.ideal, f.ideal_mul(&two, &p.ideal).unwrap()] {
                    let ns = Newspaces::new(&o, &n).unwrap();
                    let q = f.primes_of_bounded_norm(100).unwrap().into_iter().find(|q| f.ideal_div(&n, &q.ideal).unwrap().is_none()).unwrap();
                    let op: Op = vec![(q, 1)];
                    let md = Modulus::new(ELL);
                    let eis = ns.eisenstein_charpolys(&op).unwrap();
                    let (new, rest) = ns.new_charpolys_mod(&op, &eis, md).unwrap();
                    let rows: Vec<Vec<u64>> = ns.op_matrix(&n, &op).unwrap().iter().map(|r| r.iter().map(|&x| md.from_i64(x)).collect()).collect();
                    let full = nmod_poly::trim(Mat::from_rows(&rows, md).charpoly());
                    assert_eq!(nmod_poly::trim(nmod_poly::mul(&new[&n], &rest, &md)), full, "d = {}, level {:?}", d, n);
                    // more than the Eisenstein part, of dimension h+: old forms
                    old += (rest.len() - 1 > eis[&n].len() - 1) as usize;
                    if ns.new_dimension().unwrap() == 1 {
                        let zero: Op = vec![(q, 0)];
                        assert!(!ns.separates_mod_ell(&zero, &ns.eisenstein_charpolys(&zero).unwrap()).unwrap(), "d = {}, level {:?}", d, n);
                        one += 1;
                    }
                }
            }
        }
        assert!(old >= 3 && one >= 3, "{} {}", old, one);
    }

    /// The check in `eigenvalue`, reached with something that is no newform:
    /// the constant functions over Q(sqrt 5) (h+ = 1), on which T_Q is
    /// N(Q) + 1 and U_P is N(P), not 0. At the level P^2 this is refused; at
    /// the level P nothing is required.
    #[test]
    fn a_nonzero_eigenvalue_at_a_square_is_refused() {
        let f = QuadField::new(5).unwrap();
        let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
        let mut squares = 0;
        for p in f.primes_of_bounded_norm(11).unwrap() {
            let q = f.primes_of_bounded_norm(11).unwrap().into_iter().find(|q| q.ideal != p.ideal).unwrap();
            let constant = Orbits { op: vec![(q, 1)], orbits: vec![vec![BigInt::from(-(q.norm + 1)), BigInt::from(1)]] };
            let np = BigInt::from(p.norm);
            let pp = f.ideal_mul(&p.ideal, &p.ideal).unwrap();
            for (n, square) in [(p.ideal, false), (pp, true)] {
                let ns = Newspaces::new(&o, &n).unwrap();
                let es = ns.orbit_eigenspace(&constant, 0).unwrap();
                match ns.eigenvalue(&es, &p) {
                    Ok(a) => {
                        assert!(!square, "level {:?}", n);
                        assert_eq!(es.charpoly_of(&a).unwrap(), vec![-np.clone(), BigInt::from(1)]);
                    }
                    Err(e) => {
                        assert!(square && e.contains("nonzero eigenvalue on a newform with P^2"), "{}", e);
                        squares += 1;
                    }
                }
            }
        }
        assert!(squares >= 3);
    }

    /// For tests/wasm-stop.mjs (the Stop button in wasm): the newspaces of
    /// level (210) over Q(sqrt 5) and their newform
    /// orbits, which must notice Stop and trap.
    #[test]
    #[ignore]
    fn stop_newspaces() {
        let f = QuadField::new(5).unwrap();
        let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
        let ns = Newspaces::new(&o, &f.principal(&QElt::int(210)).unwrap()).unwrap();
        println!("not interrupted: {:?}", ns.newform_orbits().map(|o| o.dimensions()));
    }
}
