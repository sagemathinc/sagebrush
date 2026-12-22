//! Certificates (cert.rs) for the solver's results, built from its descent;
//! the independent checker (check.rs) then decides whether they prove the
//! result.  Nothing here needs to be right for soundness: a wrong
//! certificate is refused.
//!
//! - Elimination: for each other transitive group of the same parity, a prime
//!   whose cycle type it lacks.
//! - A step of small index: the descent's invariant, Tschirnhausen
//!   transformation and integral value (integrality and separation are
//!   re-derived by the checker).
//! - Any other step G > K: a K-orbit B of k-sets that G does not preserve
//!   (tables for degrees 13, 17, 19 and 23, else a search over all subsets),
//!   and the factorization certificate h, G, Q (cert.rs), computed p-adically
//!   and rounded: at a fraction of a proven bound on their coefficients, kept
//!   when they come out well below it (h first), else at the bound.  The
//!   work is
//!   organized by the orbits of the Frobenius pi on B: for an orbit O of
//!   size d with a set S, theta = theta_S lies in Z_(p^d) inside Z_q and
//!   h_O(y) = prod_(S' in O) (y - theta_S') has its power sums
//!   Tr(theta^l) / (D/d) in Z_p (Newton's identities); the part of G_t on O
//!   is A_(t,O)(y) = sum_(S' in O) c_t(S') h_O(y)/(y - theta_S'), whose
//!   coefficients are traces Tr(c_t(S) beta_l(theta)) / (D/d), beta_l the
//!   coefficients of h_O(y)/(y - theta).  Then h = prod_O h_O and G_t =
//!   sum_O (h/h_O) A_(t,O), by a product tree of Kronecker products over
//!   Z / p^K.  Divisions by p (by D/d, or by j in Newton's identities) lose
//!   digits: the roots are lifted that much further.
//! - Witnesses: a Frobenius cycle type from the descent's primes or further
//!   ones, the parity, or the descent's invariant for a maximal subgroup it
//!   rejected.

use super::*;
use crate::cert;
use crate::kron;
use num_traits::ToPrimitive;

/// A step of the descent, kept for its certificate (the invariant in the
/// final numbering of the roots).
pub(crate) struct StepRecord {
    pub cur: usize,
    pub mi: usize,
    pub inv: Invariant,
    pub tsch: Option<Vec<BigInt>>,
    pub value: BigInt,
    pub index: u128,
}

/// A maximal subgroup of the final group that the descent rejected: no
/// Frobenius-fixed coset had an integral value of this invariant.
pub(crate) struct Rejected {
    pub mi: usize,
    pub inv: Invariant,
    pub tsch: Option<Vec<BigInt>>,
}

pub(crate) struct ChainInput<'a> {
    pub g: &'a [BigInt],
    pub disc: &'a BigInt,
    pub even: bool,
    pub frob: &'a [(u64, Vec<usize>)],
    pub steps: &'a [StepRecord],
    pub fin: usize,
    pub rejected: &'a [Rejected],
    /// steps of at most this index are proven by their integral values,
    /// whatever their cost (a fallback; 0: by the cost rule below)
    pub value_up_to: u128,
}

thread_local! {
    static FORCE_ORBIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Tests only: prove every step with an orbit structure by the factorization
/// certificate, small indices included (on this thread).
#[doc(hidden)]
pub fn force_orbit_steps(on: bool) {
    FORCE_ORBIT.with(|f| f.set(on));
}

/// log2 of a bound for |T(r)| when |r| <= 2^lr.
fn tsch_log2(t: &[BigInt], lr: f64) -> f64 {
    let lr = lr.max(0.0) + 1e-6;
    let terms = t.iter().filter(|c| !c.is_zero()).count().max(1) as f64;
    t.iter().enumerate().filter(|(_, c)| !c.is_zero()).map(|(jj, c)| log2_bound(c) + jj as f64 * lr).fold(f64::NEG_INFINITY, f64::max) + terms.log2()
}

/// ... when their integral value is checked at a precision of at most this
/// many bits times D^2 (else the factorization certificate, if there is
/// one, is cheaper).
const VALUE_WORK: f64 = 400_000.0;

/// Steps of at most this index are proven by their integral value.
const VALUE_INDEX: u128 = 64;

/// The roots of f (no Tschirnhausen transformation) lifted to the highest
/// precision asked so far, reduced for lower ones.
struct Lifts<'a> {
    roots: &'a Roots,
    best: std::cell::RefCell<Option<(Zq, Vec<Elt>)>>,
}

impl<'a> Lifts<'a> {
    fn new(roots: &'a Roots) -> Lifts<'a> {
        Lifts { roots, best: std::cell::RefCell::new(None) }
    }
    fn at(&self, k: u32) -> (Zq, Vec<Elt>) {
        if let Some((z, r)) = self.best.borrow().as_ref() {
            if z.k >= k {
                let zk = Zq::new(&self.roots.fq, k);
                let rk = r.iter().map(|x| x.iter().map(|c| c.mod_floor(&zk.pk)).collect()).collect();
                return (zk, rk);
            }
        }
        let (z, r) = self.roots.lifted_with(k, None);
        *self.best.borrow_mut() = Some((z.clone(), r.clone()));
        (z, r)
    }
}

fn identity_t() -> Vec<BigInt> {
    vec![BigInt::zero(), BigInt::one()]
}

/// The value of the invariant as the checker builds it: a product's linear
/// forms each oriented with U < V (the solver's relabeled forms need not be).
fn checker_value(inv: &Invariant, v: &BigInt) -> BigInt {
    let flips = inv.diffs.iter().filter(|(u, w)| u > w).count();
    if flips % 2 == 1 {
        -v
    } else {
        v.clone()
    }
}

fn cert_invariant(inv: &Invariant) -> cert::Invariant {
    if inv.diffs.is_empty() {
        cert::Invariant::Monomial(inv.terms[0].clone())
    } else {
        cert::Invariant::Product(inv.seeds.clone())
    }
}

/// The elimination certificate for nTk, the only candidate.
pub(crate) fn unique(n: usize, k: usize, even: bool, frob: &[(u64, Vec<usize>)]) -> Result<cert::Certificate, String> {
    let groups = transitive_groups(n);
    let mut primes: Vec<u64> = vec![];
    for (i, h) in groups.iter().enumerate() {
        if i == k - 1 || h.is_even() != even {
            continue;
        }
        let ruled = |p: &u64| frob.iter().find(|(q, _)| q == p).map_or(false, |(_, t)| !h.has_type(t));
        if primes.iter().any(ruled) {
            continue;
        }
        let (p, _) = frob.iter().find(|(_, t)| !h.has_type(t)).ok_or_else(|| format!("no prime rules out {}", h.label()))?;
        primes.push(*p);
    }
    primes.sort_unstable();
    Ok(cert::Certificate { n, k, kind: cert::Kind::Unique { primes } })
}

/// The chain certificate: the steps of the descent and a witness for each
/// maximal subgroup of the final group, in the final numbering of `roots`.
pub(crate) fn chain(inp: &ChainInput, roots: &Roots) -> Result<cert::Certificate, String> {
    let n = inp.g.len() - 1;
    let groups = transitive_groups(n);
    let mut c = Perm::identity(n);
    let mut steps = vec![];
    let lifts = Lifts::new(roots);
    for rec in inp.steps {
        let h = &groups[rec.cur];
        let (j, y) = &h.maximal[rec.mi];
        let kc = comp(&y.inv(), &c);
        let ggens: Vec<Perm> = h.gens.iter().map(|x| conjf(x, &c)).collect();
        let kgens: Vec<Perm> = groups[j - 1].gens.iter().map(|x| conjf(x, &kc)).collect();
        let value = || cert::StepProof::Value(cert::ValueProof { invariant: cert_invariant(&rec.inv), tschirnhausen: rec.tsch.clone().unwrap_or_else(identity_t), value: checker_value(&rec.inv, &rec.value) });
        // (the integral value needs about index * log2|F| bits: cheap when small)
        let lt = tsch_log2(rec.tsch.as_deref().unwrap_or(&identity_t()), roots.log2_root);
        let value_bits = rec.index as f64 * (rec.inv.log2_bound(lt) + 1.0);
        // (its check lifts the roots to that precision in a ring of degree D)
        let dd = roots.fq.degree() as f64;
        let by_value = (rec.index <= VALUE_INDEX && value_bits * dd * dd <= VALUE_WORK && !FORCE_ORBIT.with(|f| f.get())) || rec.index <= inp.value_up_to;
        let proof = if by_value {
            value()
        } else {
            match orbit_proof(inp.g, &lifts, rec, &ggens, &kgens, &c) {
                Ok(o) => cert::StepProof::Orbit(o),
                // (over the budget: no fallback)
                Err(e) if crate::meter::over() => return Err(e),
                Err(e) => {
                    trace(|| format!("cert: {} > {}: {}; by the integral value", h.label(), groups[j - 1].label(), e));
                    value()
                }
            }
        };
        steps.push(cert::Step { maximal: rec.mi, proof });
        c = kc;
    }
    let fin = &groups[inp.fin];
    let mut witnesses = vec![];
    for (mi, (j, _)) in fin.maximal.iter().enumerate() {
        witnesses.push(witness(inp, mi, &groups[j - 1])?);
    }
    let numbering = cert::Numbering { p: roots.fq.p, modulus: roots.fq.m.clone(), roots: roots.r0.clone() };
    Ok(cert::Certificate { n, k: inp.fin + 1, kind: cert::Kind::Chain(cert::Chain { numbering, alternating: inp.even, steps, witnesses }) })
}

fn witness(inp: &ChainInput, mi: usize, m: &TGroup) -> Result<cert::Witness, String> {
    if let Some((p, _)) = inp.frob.iter().find(|(_, t)| !m.has_type(t)) {
        return Ok(cert::Witness::Frobenius { prime: *p });
    }
    if !inp.even && m.is_even() {
        return Ok(cert::Witness::Parity);
    }
    // the invariant of a subgroup the descent rejected, else more primes
    if let Some(r) = inp.rejected.iter().find(|r| r.mi == mi) {
        return Ok(cert::Witness::Values { invariant: cert_invariant(&r.inv), tschirnhausen: r.tsch.clone().unwrap_or_else(identity_t) });
    }
    let last = inp.frob.last().map_or(2, |x| x.0);
    for p in primes_from(last).take(2000) {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        crate::meter::words((inp.g.len() * inp.g.len()) as u64);
        if (inp.disc % BigInt::from(p)).is_zero() {
            continue;
        }
        let fac = sagebrush_poly::factor_mod(inp.g, p);
        let mut t: Vec<usize> = fac.iter().map(|(h, _)| h.len() - 1).collect();
        t.sort_unstable_by(|a, b| b.cmp(a));
        if !m.has_type(&t) {
            return Ok(cert::Witness::Frobenius { prime: p });
        }
    }
    Err(format!("no witness rules out {}", m.label()))
}

// ------------------------------------------------------------------ the orbit of sets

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

fn set_orbit(s: u64, gens: &[Perm]) -> Vec<u64> {
    let mut seen: HashSet<u64> = HashSet::new();
    seen.insert(s);
    let mut out = vec![s];
    let mut i = 0;
    while i < out.len() {
        if i % 1024 == 0 {
            sagebrush_interrupt::check();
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
    out
}

/// The k-set (k <= n/2) with the smallest K-orbit that G does not preserve
/// (the least k among the smallest), by a search over all subsets.
pub(crate) fn search_structure(n: usize, ggens: &[Perm], kgens: &[Perm]) -> Option<u64> {
    if n > 24 {
        return None;
    }
    let size = 1usize << n;
    let mut orbit_id = vec![u32::MAX; size];
    let mut best: Option<(usize, u64)> = None;
    let mut next_id = 0u32;
    for k in 1..=n / 2 {
        let mut s: u64 = (1u64 << k) - 1;
        while s < size as u64 {
            if orbit_id[s as usize] == u32::MAX {
                if next_id % 256 == 0 {
                    sagebrush_interrupt::check();
                }
                let id = next_id;
                next_id += 1;
                let mut orb = vec![s];
                orbit_id[s as usize] = id;
                let mut i = 0;
                while i < orb.len() {
                    for x in kgens {
                        let t = set_image(orb[i], x);
                        if orbit_id[t as usize] == u32::MAX {
                            orbit_id[t as usize] = id;
                            orb.push(t);
                        }
                    }
                    i += 1;
                }
                let m = orb.len();
                if best.map_or(true, |b| m < b.0) && orb.iter().any(|&u| ggens.iter().any(|x| orbit_id[set_image(u, x) as usize] != id)) {
                    best = Some((m, s));
                }
            }
            // the next k-set (Gosper)
            let c = s & s.wrapping_neg();
            let r = s + c;
            s = (((r ^ s) >> 2) / c) | r;
        }
    }
    best.map(|b| b.1)
}

/// The seed of the orbit structure for the maximal subgroup number `mi` (from
/// 0) of nTk in the tables' numbering, found from scratch (for writing the
/// tables): its points from 1.
pub fn find_structure_seed(n: usize, k: usize, mi: usize) -> Option<Vec<u8>> {
    let groups = transitive_groups(n);
    let (j, y) = &groups[k - 1].maximal[mi];
    let kgens: Vec<Perm> = groups[j - 1].gens.iter().map(|x| conjf(x, &y.inv())).collect();
    let s = search_structure(n, &groups[k - 1].gens, &kgens)?;
    Some((0..n as u8).filter(|&i| s >> i & 1 == 1).map(|i| i + 1).collect())
}

/// S_0 for the step from nT(cur+1) by its maximal subgroup mi, in the
/// numbering where G = (nT(cur+1))^c: from the tables, else searched.
fn structure(n: usize, cur: usize, mi: usize, c: &Perm, ggens: &[Perm], kgens: &[Perm]) -> Option<u64> {
    if let Some(seed) = tables::structure_seed(n, cur + 1, mi) {
        let ci = c.inv();
        let mut s = 0u64;
        for w in seed.split_whitespace() {
            let i: u32 = w.parse::<u32>().ok()?.checked_sub(1)?;
            s |= 1u64 << ci.image(i);
        }
        return Some(s);
    }
    if n <= 17 {
        search_structure(n, ggens, kgens)
    } else {
        None
    }
}

// ------------------------------------------------------------------ the factorization certificate

/// v_p of an element of Z_q / p^k (k if it is zero).
fn val(zq: &Zq, x: &Elt) -> u32 {
    let p = BigInt::from(zq.p);
    x.iter()
        .map(|c| {
            if c.is_zero() {
                return zq.k;
            }
            let mut v = 0;
            let mut y = c.clone();
            while v < zq.k {
                let (q, r) = y.div_rem(&p);
                if !r.is_zero() {
                    break;
                }
                y = q;
                v += 1;
            }
            v
        })
        .min()
        .unwrap_or(zq.k)
}

/// A Tschirnhausen transformation T and a precision J at which the checker
/// can tell the theta_S, S in B, apart: J = 1 if they differ mod p, else
/// J = 2 max_S e_S + 1 with e_S = sum_S' v(theta_S - theta_S') (the checker's
/// Hensel condition), the least such J over a few T.
fn choose_t(roots: &Roots, b: &[u64]) -> Result<(Vec<BigInt>, u32), String> {
    let fq = &roots.fq;
    let n = roots.r0.len();
    let mut rng: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut candidates: Vec<Vec<BigInt>> = vec![identity_t()];
    // degrees 2, 3, 5, ... (low degrees keep relations of structured roots)
    for a in 0..24usize {
        let deg = [2usize, 3, 5, 7, 11, 13][a % 6].min(n - 1).max(1);
        let mut t = vec![BigInt::zero()];
        for jj in 1..=deg {
            rng ^= rng << 13;
            rng ^= rng >> 7;
            rng ^= rng << 17;
            let c = (rng % 7) as i64 - 3;
            t.push(BigInt::from(if jj == deg && c == 0 { 1 } else { c }));
        }
        candidates.push(t);
    }
    for t in &candidates {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        // (the sums over the sets in F_q: a vector of D words for each point of each set)
        crate::meter::products((b.len() * n) as u64, fq.degree() as u64, 1);
        let tu: Vec<u64> = t.iter().map(|c| c.mod_floor(&BigInt::from(fq.p)).to_u64().unwrap()).collect();
        let tv: Vec<El> = roots
            .r0
            .iter()
            .map(|r| {
                let mut acc = fq.zero();
                for &c in tu.iter().rev() {
                    acc = fq.mul(&acc, r);
                    acc[0] = (acc[0] + c) % fq.p;
                }
                acc
            })
            .collect();
        let mut seen: HashSet<El> = HashSet::new();
        let distinct = b.iter().all(|&s| {
            let mut acc = fq.zero();
            for i in 0..n {
                if s >> i & 1 == 1 {
                    acc = fq.add(&acc, &tv[i]);
                }
            }
            seen.insert(acc)
        });
        if distinct {
            return Ok((t.clone(), 1));
        }
    }
    // p-adically: the T with the least J among the first few that separate
    let mut best: Option<(u32, Vec<BigInt>)> = None;
    for k0 in [16u32, 48] {
        let (zq, rts) = roots.lifted_with(k0, None);
        for t in candidates.iter().take(8) {
            let tr: Vec<Elt> = rts.iter().map(|r| zq.eval(t, r)).collect();
            let th: Vec<Elt> = b
                .iter()
                .map(|&s| {
                    let mut acc = zq.zero();
                    for i in 0..n {
                        if s >> i & 1 == 1 {
                            acc = zq.add(&acc, &tr[i]);
                        }
                    }
                    acc
                })
                .collect();
            let mut e = vec![0u32; b.len()];
            let mut ok = true;
            let w = crate::meter::limbs_of(zq.pk.bits());
            'pairs: for x in 0..b.len() {
                sagebrush_interrupt::check();
                crate::meter::poll()?;
                // (each pair: a difference, its reduction and its valuation, coefficient by coefficient)
                crate::meter::products((4 * (b.len() - x) * zq.degree()) as u64, w, 1);
                for y in x + 1..b.len() {
                    let v = val(&zq, &zq.sub(&th[x], &th[y]));
                    if v >= k0 {
                        ok = false;
                        break 'pairs;
                    }
                    e[x] += v;
                    e[y] += v;
                }
            }
            if ok {
                let j = 2 * *e.iter().max().unwrap_or(&0) + 1;
                if best.as_ref().map_or(true, |(bj, _)| j < *bj) {
                    best = Some((j, t.clone()));
                }
            }
        }
        if let Some((j, t)) = best {
            return Ok((t, j));
        }
    }
    Err("the sums over the sets could not be told apart".into())
}

/// The power sums of the roots of the monic mu: Tr(t^i), i < len (exact).
fn basis_traces(mu: &[u64], len: usize) -> Vec<BigInt> {
    let d = mu.len() - 1;
    // e_j = (-1)^j mu_(d-j)
    let e: Vec<BigInt> = (0..=d).map(|j| if j % 2 == 0 { BigInt::from(mu[d - j]) } else { -BigInt::from(mu[d - j]) }).collect();
    let mut s: Vec<BigInt> = vec![BigInt::from(d as u64)];
    for i in 1..len {
        let mut v = BigInt::zero();
        for j in 1..=(i - 1).min(d) {
            let term = &e[j] * &s[i - j];
            if j % 2 == 1 {
                v += term;
            } else {
                v -= term;
            }
        }
        if i <= d {
            let term = &e[i] * BigInt::from(i as u64);
            if i % 2 == 1 {
                v += term;
            } else {
                v -= term;
            }
        }
        s.push(v);
    }
    s
}

/// x / c mod p^k for x = 0 mod p^v(c): exact in the p-part, an inverse in the rest.
fn div_small(x: &BigInt, c: u64, p: u64, pk: &BigInt) -> BigInt {
    let mut c = c;
    let mut x = x.clone();
    let pb = BigInt::from(p);
    while c % p == 0 {
        c /= p;
        x = x.div_floor(&pb);
    }
    if c == 1 {
        return x.mod_floor(pk);
    }
    let inv = BigInt::from(c).modinv(pk).expect("a unit mod p^k");
    (x * inv).mod_floor(pk)
}

fn vp(mut x: u64, p: u64) -> u32 {
    let mut v = 0;
    while x > 0 && x % p == 0 {
        x /= p;
        v += 1;
    }
    v
}

/// prod (x - r) over the given roots: coefficients constant term first.
fn from_roots(zq: &Zq, rs: &[&Elt]) -> Vec<Elt> {
    let mut c: Vec<Elt> = vec![zq.scalar(&BigInt::one())];
    for r in rs {
        let mut nc = vec![zq.zero(); c.len() + 1];
        for (i, x) in c.iter().enumerate() {
            nc[i + 1] = zq.add(&nc[i + 1], x);
            nc[i] = zq.sub(&nc[i], &zq.mul(x, r));
        }
        c = nc;
    }
    c
}

fn padd(a: &[BigInt], b: &[BigInt], pk: &BigInt) -> Vec<BigInt> {
    let mut c = vec![BigInt::zero(); a.len().max(b.len())];
    for (i, x) in a.iter().enumerate() {
        c[i] += x;
    }
    for (i, x) in b.iter().enumerate() {
        c[i] += x;
    }
    c.into_iter().map(|x| x.mod_floor(pk)).collect()
}

/// (prod P, sum_O N_O prod_(O' != O) P_O') over the leaves (P_O, N_O), by a
/// balanced product tree.
fn combine(mut leaves: Vec<(Vec<BigInt>, Vec<Vec<BigInt>>)>, pk: &BigInt) -> Result<(Vec<BigInt>, Vec<Vec<BigInt>>), String> {
    while leaves.len() > 1 {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        let mut next = vec![];
        let mut it = leaves.into_iter();
        while let Some((p1, n1)) = it.next() {
            match it.next() {
                None => next.push((p1, n1)),
                Some((p2, n2)) => {
                    let p = kron::mul_mod(&p1, &p2, pk);
                    let nn: Vec<Vec<BigInt>> = n1.iter().zip(&n2).map(|(a, b)| padd(&kron::mul_mod(a, &p2, pk), &kron::mul_mod(b, &p1, pk), pk)).collect();
                    next.push((p, nn));
                }
            }
        }
        leaves = next;
    }
    Ok(leaves.pop().unwrap())
}

fn sym(x: &BigInt, pk: &BigInt) -> BigInt {
    let x = x.mod_floor(pk);
    if &x + &x > *pk {
        x - pk
    } else {
        x
    }
}

/// q = f / g over Z_q / p^k for monic f (integer coefficients) and g.
fn cofactor(zq: &Zq, f: &[BigInt], g: &[Elt]) -> Vec<Elt> {
    let n = f.len() - 1;
    let k = g.len() - 1;
    let mut q = vec![zq.zero(); n - k + 1];
    q[n - k] = zq.scalar(&BigInt::one());
    for j in (0..n - k).rev() {
        let mut acc = zq.scalar(&f[j + k]);
        for i in 1..=k.min(n - k - j) {
            acc = zq.sub(&acc, &zq.mul(&g[k - i], &q[j + i]));
        }
        q[j] = acc;
    }
    q
}

/// The factorization certificate of the step G > K.
fn orbit_proof(g: &[BigInt], lifts: &Lifts, rec: &StepRecord, ggens: &[Perm], kgens: &[Perm], c: &Perm) -> Result<cert::OrbitProof, String> {
    let roots = lifts.roots;
    let n = g.len() - 1;
    let s0 = structure(n, rec.cur, rec.mi, c, ggens, kgens).ok_or("no orbit of sets separates the groups")?;
    let k0 = s0.count_ones() as u128;
    let most = (0..k0).fold(1u128, |c, i| c * (n as u128 - i) / (i + 1));
    let _r = sagebrush_ledger::reserve("an orbit of sets", most.saturating_mul(40).min(u64::MAX as u128) as u64).map_err(|e| e.to_string())?;
    let b = set_orbit(s0, kgens);
    let m = b.len();
    let k = s0.count_ones() as usize;
    if !b.iter().any(|&s| ggens.iter().any(|x| !b.contains(&set_image(s, x)))) {
        return Err("the orbit of sets is invariant under the larger group".into());
    }
    let (t, j) = choose_t(roots, &b)?;
    // a bound for the coefficients of h, G and Q (with |r_i| <= 2^lr), in
    // log2: |theta_S| <= 2^ltheta, which can be far beyond a float's range
    let lr = roots.log2_root.max(0.0) + 1e-6;
    let lt = tsch_log2(&t, roots.log2_root);
    let ltheta = (k as f64).log2() + lt;
    let per = log2_one_plus_exp2(ltheta);
    let lcoef = (m as f64).log2() + n as f64 * (1.0 + lr) + (m as f64) * per;
    let full = bound_bits(lcoef)? + 64;
    // the coefficients are usually far below the bound: first at a fraction
    // of it, kept if they are small enough to be trusted (the checker
    // decides anyway)
    // (G and Q exceed h by about the elementary symmetric functions of the roots)
    // (|e_t| of j roots is at most 2^j max(1, prod |r|) <= 2^j ||f||_2, Landau)
    let norm2 = g.iter().map(|c| c * c).fold(BigInt::zero(), |a, b| a + b).bits() / 2 + 1;
    let et = (k.max(n - k) as f64 * (lr + 1.0)).min((n as u64 + norm2) as f64);
    let extra = bound_bits(et)? + 64 - (m as u64).leading_zeros() as u64 + 16;
    let mut kbits = (full * 45 / 100).max(256).min(full);
    // (the memory of the first trial, before lifting the roots for it: a
    // certificate that cannot fit is refused before that work)
    drop(sagebrush_ledger::reserve("a Galois certificate", orbit_bytes(roots, m, digits(roots, kbits).1)).map_err(|e| e.to_string())?);
    // (the roots once, to 55% of the bound: enough for most retries)
    lifts.at(digits(roots, (full * 55 / 100).max(kbits)).1);
    loop {
        let (h, mut nums) = match orbit_data(g, lifts, &b, &t, k, kbits, if kbits < full { Some(extra) } else { None })? {
            Data::Done(h, nums) => (h, nums),
            Data::Need(bits) if bits > kbits && bits < full => {
                kbits = bits;
                continue;
            }
            _ if kbits < full => {
                kbits = (full * 62 / 100).max(kbits * 5 / 4).max(kbits + 64).min(full);
                continue;
            }
            _ => return Err("internal: the factorization certificate does not fit its bound".into()),
        };
        let top = h.iter().chain(nums.iter().flatten()).map(|x| x.bits()).max().unwrap_or(0);
        if kbits < full && top + 48 > kbits {
            // (G or Q did not fit: their residues are noise, but h's, checked
            // on the trial, are not; at least a quarter more)
            let hb = h.iter().map(|x| x.bits()).max().unwrap_or(0);
            kbits = (hb + extra + 48).max(kbits * 5 / 4).max(kbits + 64).min(full);
            continue;
        }
        trace(|| format!("cert: m {} k {} D {} J {}: coefficient bits {} (precision {}, bound {})", m, k, roots.fq.degree(), j, top, kbits, full));
        let q = nums.split_off(k);
        let set: Vec<u8> = (0..n as u8).filter(|&i| s0 >> i & 1 == 1).collect();
        return Ok(cert::OrbitProof { set, tschirnhausen: t, h, g: nums, q, precision: j });
    }
}

/// log2(1 + 2^x), without overflow for large x (2^x past f64's range).
fn log2_one_plus_exp2(x: f64) -> f64 {
    if x > 0.0 {
        x + (-x).exp2().ln_1p() / std::f64::consts::LN_2
    } else {
        x.exp2().ln_1p() / std::f64::consts::LN_2
    }
}

/// The largest bound, in bits, that a factorization certificate is built
/// for (p^k of 2^31 bits is 256 MB a number: the memory refuses far below).
const MAX_BOUND_BITS: f64 = 2147483648.0;

/// ceil(x) for a bound in bits, or Err past MAX_BOUND_BITS (or not finite).
fn bound_bits(x: f64) -> Result<u64, String> {
    if x.is_finite() && x <= MAX_BOUND_BITS {
        Ok(x.max(0.0).ceil() as u64)
    } else {
        Err(format!("the coefficients of the factorization certificate could need 2^{:.0} bits", x.log2()))
    }
}

/// The p-adic digits for kbits bits of the result, and those to lift the
/// roots to: more, for the digits lost to divisions by p (by D/d, and by
/// j <= d in Newton's identities).
fn digits(roots: &Roots, kbits: u64) -> (u32, u32) {
    let p = roots.fq.p;
    let dd = roots.fq.degree();
    let kdig = (kbits as f64 / (p as f64).log2()).ceil() as u32 + 1;
    let fact_v: u32 = (1..=dd as u64).map(|x| vp(x, p)).sum();
    (kdig, kdig + 2 * vp(dd as u64, p) + fact_v + 1)
}

/// The memory of orbit_data for an orbit of m sets with the roots at p^kk:
/// the roots and the leaves at that precision, then the output.
fn orbit_bytes(roots: &Roots, m: usize, kk: u32) -> u64 {
    let n = roots.r0.len() as u64;
    let dd = roots.fq.degree() as u64;
    let word = (kk as f64 * (roots.fq.p as f64).log2() / 64.0).ceil() as u64 + 2;
    let m = m as u64;
    (n + 2).saturating_mul(m + 1).saturating_mul(8 * 3).saturating_mul(word).saturating_add(n.saturating_mul(dd).saturating_mul(8 * 4).saturating_mul(word))
}

enum Data {
    Done(Vec<BigInt>, Vec<Vec<BigInt>>),
    /// h fits, and G and Q need about this precision
    Need(u64),
    /// h does not fit
    Short,
}

/// h, and G_0..G_(k-1), Q_0..Q_(n-k-1), from the roots at kbits bits of
/// precision; on a trial (Some(extra): G and Q exceed h by about extra
/// bits), first h alone, and nothing more if h or that estimate for G and Q
/// come too close to the precision.
fn orbit_data(g: &[BigInt], lifts: &Lifts, b: &[u64], t: &[BigInt], k: usize, kbits: u64, trial: Option<u64>) -> Result<Data, String> {
    let roots = lifts.roots;
    let n = g.len() - 1;
    let m = b.len();
    let p = roots.fq.p;
    let dd = roots.fq.degree();
    let (kdig, kk) = digits(roots, kbits);
    let _r = sagebrush_ledger::reserve("a Galois certificate", orbit_bytes(roots, m, kk)).map_err(|e| e.to_string())?;
    let t0 = clock();
    let (zq, rts) = lifts.at(kk);
    trace(|| format!("cert: roots at p^{} in {:.3}s", kk, clock() - t0));
    let mut tsplit = [0f64; 2];
    let pk = zq.pk.clone();
    let trs: Vec<Elt> = rts.iter().map(|r| zq.eval(t, r)).collect();
    let tr: Vec<BigInt> = basis_traces(&roots.fq.m, 2 * dd).into_iter().map(|x| x.mod_floor(&pk)).collect();
    let trace_dot = |x: &Elt, u: &[BigInt]| -> BigInt {
        let mut acc = BigInt::zero();
        for (a, b) in x.iter().zip(u) {
            acc += a * b;
        }
        acc.mod_floor(&pk)
    };
    // the orbits of the Frobenius on B
    let bset: HashMap<u64, usize> = b.iter().enumerate().map(|(i, &s)| (s, i)).collect();
    let mut done = vec![false; m];
    let pkk = BigInt::from(p).pow(kdig);
    // first h = prod h_O, the polynomials of the orbits: (S, D/d, theta_S, h_O)
    let mut orbits: Vec<(u64, u64, Elt, Vec<BigInt>)> = vec![];
    for (bi, &s) in b.iter().enumerate() {
        if done[bi] {
            continue;
        }
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        let mut d = 0usize;
        let mut x = s;
        loop {
            let xi = *bset.get(&x).ok_or("the Frobenius does not preserve the orbit of sets")?;
            done[xi] = true;
            d += 1;
            x = set_image(x, &roots.pi);
            if x == s {
                break;
            }
        }
        if dd % d != 0 {
            return Err("an orbit of the Frobenius of unexpected length".into());
        }
        let ratio = (dd / d) as u64;
        let mut theta = zq.zero();
        for i in 0..n {
            if s >> i & 1 == 1 {
                theta = zq.add(&theta, &trs[i]);
            }
        }
        // power sums over the orbit, then h_O
        let mut pw = theta.clone();
        let mut sums = vec![BigInt::zero(); d + 1];
        let tr_d: Vec<BigInt> = tr[..dd].to_vec();
        for l in 1..=d {
            if l > 1 {
                pw = zq.mul(&pw, &theta);
            }
            sums[l] = div_small(&trace_dot(&pw, &tr_d), ratio, p, &pk);
        }
        let mut e = vec![BigInt::one()];
        for jj in 1..=d {
            let mut acc = BigInt::zero();
            for i in 1..=jj {
                let term = &e[jj - i] * &sums[i];
                if i % 2 == 1 {
                    acc += term;
                } else {
                    acc -= term;
                }
            }
            e.push(div_small(&acc.mod_floor(&pk), jj as u64, p, &pk));
        }
        let mut ho = vec![BigInt::zero(); d + 1];
        for (jj, ej) in e.iter().enumerate() {
            ho[d - jj] = if jj % 2 == 0 { ej.clone() } else { (-ej).mod_floor(&pk) };
        }
        orbits.push((s, ratio, theta, ho));
    }
    if let Some(extra) = trial {
        let (h, _) = combine(orbits.iter().map(|o| (o.3.clone(), vec![])).collect(), &pk)?;
        let top = h.iter().map(|x| sym(x, &pkk).bits()).max().unwrap_or(0);
        trace(|| format!("cert: h has {} bits at precision {}", top, kbits));
        if top + 48 > kbits {
            return Ok(Data::Short);
        }
        // (the estimate is generous: within 5% of the precision, try it)
        if (top + extra + 48) * 100 > kbits * 105 {
            return Ok(Data::Need(top + extra + 48));
        }
    }
    // then the factors G and Q, by the orbits' traces
    let mut leaves: Vec<(Vec<BigInt>, Vec<Vec<BigInt>>)> = vec![];
    for (s, ratio, theta, ho) in orbits {
        sagebrush_interrupt::check();
        crate::meter::poll()?;
        let d = ho.len() - 1;
        let ins: Vec<&Elt> = (0..n).filter(|&i| s >> i & 1 == 1).map(|i| &rts[i]).collect();
        let ta = clock();
        let gp = from_roots(&zq, &ins);
        let qp = cofactor(&zq, g, &gp);
        let cs: Vec<&Elt> = gp[..k].iter().chain(qp[..n - k].iter()).collect();
        tsplit[0] += clock() - ta;
        let ta = clock();
        // beta_l: the coefficients of h_O(y) / (y - theta)
        let mut beta: Vec<Elt> = vec![zq.zero(); d];
        beta[d - 1] = zq.scalar(&BigInt::one());
        for l in (0..d - 1).rev() {
            let x = zq.mul(&theta, &beta[l + 1]);
            beta[l] = zq.add(&x, &zq.scalar(&ho[l + 1]));
        }
        // u_l = M beta_l (M_ab = Tr(t^(a+b))), so Tr(c beta_l) = c . u_l
        let us: Vec<Vec<BigInt>> = beta
            .iter()
            .map(|bl| {
                (0..dd)
                    .map(|a| {
                        let mut acc = BigInt::zero();
                        for (bb, x) in bl.iter().enumerate() {
                            if !x.is_zero() {
                                acc += x * &tr[a + bb];
                            }
                        }
                        acc.mod_floor(&pk)
                    })
                    .collect()
            })
            .collect();
        let a: Vec<Vec<BigInt>> = cs.iter().map(|ct| us.iter().map(|u| div_small(&trace_dot(ct, u), ratio, p, &pk)).collect()).collect();
        // (the traces' products: D^2 per beta_l, D per (t, l))
        crate::meter::products((d * dd * dd + cs.len() * d * dd) as u64, crate::meter::limbs_of(pk.bits()), crate::meter::limbs_of(pk.bits()));
        tsplit[1] += clock() - ta;
        leaves.push((ho, a));
    }
    let ta = clock();
    let (h, nums) = combine(leaves, &pk)?;
    trace(|| format!("cert: factors {:.3}s, orbit data {:.3}s, tree {:.3}s", tsplit[0], tsplit[1], clock() - ta));
    // to the precision that survived the divisions, symmetric
    let h: Vec<BigInt> = h.iter().map(|x| sym(x, &pkk)).collect();
    if h.len() != m + 1 || !h[m].is_one() {
        return Err("internal: h is not monic of the orbit's size".into());
    }
    let mut nums: Vec<Vec<BigInt>> = nums.iter().map(|v| v.iter().map(|x| sym(x, &pkk)).collect()).collect();
    for v in nums.iter_mut() {
        while v.last().map_or(false, |x| x.is_zero()) {
            v.pop();
        }
    }
    Ok(Data::Done(h, nums))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// log2(1 + 2^x) stays finite where 2^x is not (x past 1024), and the
    /// bounds past MAX_BOUND_BITS are refused, not wrapped.
    #[test]
    fn bounds_in_log2_do_not_overflow() {
        assert!((log2_one_plus_exp2(0.0) - 1.0).abs() < 1e-12);
        assert!((log2_one_plus_exp2(5000.0) - 5000.0).abs() < 1e-9);
        assert!(log2_one_plus_exp2(-5000.0) >= 0.0 && log2_one_plus_exp2(-5000.0) < 1e-9);
        assert!((log2_one_plus_exp2(10.0) - (1025f64).log2()).abs() < 1e-12);
        assert_eq!(bound_bits(4144.2), Ok(4145));
        assert!(bound_bits(f64::INFINITY).is_err() && bound_bits(f64::NAN).is_err() && bound_bits(3e9).is_err());
    }
}
