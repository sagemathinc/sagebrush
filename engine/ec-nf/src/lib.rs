//! Elliptic curves over a number field K at its primes: Tate's algorithm (sagebrush-ec-local) at a prime ideal of
//! sagebrush-nf, and the same for many curves over one field at once.
//!
//! The valuation at P is seen with the uniformizer w = 1/tau, tau = beta/p of sagebrush-nf: v_P(tau) = -1 and tau is
//! integral at every other prime, so x/w^k = x tau^k is exact and a model stays integral at the other primes.
//!
//! What this crate can't do it says, with an error, and the caller takes the slower exact route, with the same
//! answers: primes above p >= 2^32, residue fields with 2^64 elements or more, and discriminants whose norm isn't
//! factored. It has no `unsafe`.
//!
//! The maximal order of sagebrush-nf may rest on factors of the field's discriminant that are only probable primes
//! (Baillie-PSW): Field::assumed_primes names them, usually none. Every answer here rests on them too, and a caller
//! that shows answers has to say so when that list isn't empty.

use sagebrush_bigint::BigInt;
use sagebrush_ec_local::{finite, Finite, Local, Model, Quad, Residue};
use sagebrush_fq::{Fq, ResidueField};
use sagebrush_nf::{Elt, Field, Prime};

pub use sagebrush_ec_local::tate::Minimal;
pub use sagebrush_ec_local::{Kodaira, LocalData};

/// A residue field of sagebrush-fq as a `Residue` of sagebrush-ec-local.
pub struct Res<'a>(pub &'a ResidueField);

impl Residue for Res<'_> {
    type F = Fq;

    fn characteristic(&self) -> u64 {
        self.0.p()
    }
    fn int(&self, n: i64) -> Fq {
        self.0.from_int(n)
    }
    fn add(&self, x: &Fq, y: &Fq) -> Fq {
        self.0.add(*x, *y)
    }
    fn sub(&self, x: &Fq, y: &Fq) -> Fq {
        self.0.sub(*x, *y)
    }
    fn mul(&self, x: &Fq, y: &Fq) -> Fq {
        self.0.mul(*x, *y)
    }
    fn inv(&self, x: &Fq) -> Fq {
        self.0.inv(*x).expect("the inverse of a nonzero element")
    }
    fn is_zero(&self, x: &Fq) -> bool {
        *x == 0
    }
    fn neg(&self, x: &Fq) -> Fq {
        self.0.neg(*x)
    }
    fn proot(&self, x: &Fq) -> Fq {
        self.0.frobenius_root(*x)
    }
    fn is_square(&self, x: &Fq) -> bool {
        self.0.is_square(*x)
    }
    fn quadratic(&self, a: &Fq, b: &Fq, c: &Fq) -> Quad<Fq> {
        finite::quadratic(self, a, b, c)
    }
    fn cubic_roots(&self, b: &Fq, c: &Fq, d: &Fq) -> u32 {
        finite::cubic_roots(self, b, c, d)
    }
}

impl Finite for Res<'_> {
    fn degree(&self) -> u32 {
        self.0.f()
    }
    fn frobenius(&self, x: &Fq) -> Fq {
        self.0.pow(*x, self.0.p())
    }
}

/// The valuation of K at a prime ideal P, with q = N(P) < 2^64.
pub struct At<'a> {
    pub k: &'a Field,
    pub p: &'a Prime,
    res: Res<'a>,
}

impl<'a> At<'a> {
    /// None when the residue field has 2^64 elements or more.
    pub fn new(k: &'a Field, p: &'a Prime) -> Option<At<'a>> {
        Some(At { k, p, res: Res(p.field()?) })
    }
}

impl<'a> Local for At<'a> {
    type R = Elt;
    type K = Res<'a>;

    fn field(&self) -> &Res<'a> {
        &self.res
    }
    fn int(&self, n: i64) -> Elt {
        self.k.int(n)
    }
    fn add(&self, x: &Elt, y: &Elt) -> Elt {
        self.k.add(x, y)
    }
    fn sub(&self, x: &Elt, y: &Elt) -> Elt {
        self.k.sub(x, y)
    }
    fn mul(&self, x: &Elt, y: &Elt) -> Elt {
        self.k.mul(x, y)
    }
    fn scale(&self, n: i64, x: &Elt) -> Elt {
        self.k.mul_int(x, &BigInt::from(n))
    }
    fn val(&self, x: &Elt) -> Option<u32> {
        self.p.valuation(self.k, x)
    }
    fn residue(&self, x: &Elt, k: u32) -> Fq {
        self.p.reduce_div(self.k, x, k).expect("v(x) >= k")
    }
    fn lift(&self, c: &Fq, k: u32) -> Elt {
        self.p.lift_at(self.k, *c, k).expect("q < 2^64")
    }
    fn shift(&self, x: &Elt, k: u32) -> Elt {
        self.p.div_tau(self.k, x, k).expect("v(x) >= k")
    }
}

/// a1, a2, a3, a4, a6, integral, as coordinates over the integral basis of sagebrush-nf.
pub type Curve = [Elt; 5];

/// The discriminant of a model.
pub fn discriminant(k: &Field, a: &Curve) -> Elt {
    let [a1, a2, a3, a4, a6] = a;
    let m = |x: &Elt, y: &Elt| k.mul(x, y);
    let n = |c: i64, x: &Elt| k.mul_int(x, &BigInt::from(c));
    let b2 = k.add(&m(a1, a1), &n(4, a2));
    let b4 = k.add(&n(2, a4), &m(a1, a3));
    let b6 = k.add(&m(a3, a3), &n(4, a6));
    let mut b8 = k.add(&m(&m(a1, a1), a6), &n(4, &m(a2, a6)));
    b8 = k.sub(&b8, &m(&m(a1, a3), a4));
    b8 = k.add(&b8, &m(a2, &m(a3, a3)));
    b8 = k.sub(&b8, &m(a4, a4));
    let b22 = m(&b2, &b2);
    // -b2^2 b8 - 8 b4^3 - 27 b6^2 + 9 b2 b4 b6
    let mut d = k.neg(&m(&b22, &b8));
    d = k.sub(&d, &n(8, &m(&m(&b4, &b4), &b4)));
    d = k.sub(&d, &n(27, &m(&b6, &b6)));
    k.add(&d, &n(9, &m(&m(&b2, &b4), &b6)))
}

/// Tate's algorithm at P for an integral model: None when it is singular.
pub fn tate_at(k: &Field, p: &Prime, a: &Curve) -> Result<Option<(LocalData, Minimal<Elt>)>, String> {
    let l = At::new(k, p).ok_or_else(|| too_big(p))?;
    Ok(sagebrush_ec_local::tate(&l, &Model(a.clone())))
}

/// The local data at P of an integral model (the quick way where it decides): None when it is singular.
pub fn local_data_at(k: &Field, p: &Prime, a: &Curve) -> Result<Option<LocalData>, String> {
    let l = At::new(k, p).ok_or_else(|| too_big(p))?;
    Ok(sagebrush_ec_local::local_data(&l, &Model(a.clone())))
}

fn too_big(p: &Prime) -> String {
    format!("a residue field above {} with {}^{} elements: not on the fast route", p.p, p.p, p.f)
}

/// The reduction at a prime P = pO + pi O of an equation's discriminant (good reduction too, where the equation
/// isn't minimal). index is its place among sagebrush-nf's primes above
/// p, which is fixed for one build but no name: another program should identify P by p and pi.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AtPrime {
    pub p: u64,
    pub index: usize,
    /// the residue degree, and the ramification index
    pub f: u32,
    pub e: u32,
    /// an element of valuation 1 at P
    pub pi: Elt,
    pub data: LocalData,
}

/// The local data at every prime of the discriminant of an integral model, by p, as Sage's local_data() lists them:
/// where the equation isn't minimal and the curve has good reduction too, with f = 0. That list belongs to the
/// equation; the conductor and the primes of bad reduction (f > 0) don't depend on it. None when the model is
/// singular. An error when the norm of the discriminant can't be factored, when it has a prime factor >= 2^32, or
/// when a residue field has 2^64 elements or more: the caller then takes the exact route. The prime ideals are those
/// of sagebrush-nf's shared cache (Field::primes), so many calls over one field, on any thread, prepare each once.
pub fn all_local_data(k: &Field, a: &Curve) -> Result<Option<Vec<AtPrime>>, String> {
    let d = discriminant(k, a);
    if d.is_zero() {
        return Ok(None);
    }
    let support = k.support(&d).map_err(|e| format!("{e:?}"))?;
    if let Some(p) = support.large.first() {
        return Err(format!("the prime factor {p} of the discriminant's norm is >= 2^32: not on the fast route"));
    }
    let mut out = vec![];
    for (q, _) in &support.primes {
        // (by the ideal's basis, not by the Arc: the cache can be emptied and filled again between the two calls)
        let index = k.primes(q.p).map_err(|e| format!("{e:?}"))?.iter().position(|x| x.basis() == q.basis()).ok_or("a prime ideal of the support isn't among the primes above its p")?;
        let data = local_data_at(k, q, a)?.expect("the discriminant isn't 0");
        out.push(AtPrime { p: q.p, index, f: q.f, e: q.e, pi: q.uniformizer().clone(), data });
    }
    Ok(Some(out))
}

/// The norm of the conductor: the product of N(P)^f.
pub fn conductor_norm(bad: &[AtPrime]) -> BigInt {
    bad.iter().fold(BigInt::from(1), |n, b| n * num_traits::pow(BigInt::from(b.p), (b.f * b.data.f) as usize))
}

/// The number of threads for a batch: `asked` if given (at least 1), else SAGEBRUSH_THREADS, else every processor;
/// always 1 in WebAssembly. An error in words for 0, or for a SAGEBRUSH_THREADS that isn't a positive integer.
pub fn batch_threads(asked: Option<usize>) -> Result<usize, String> {
    if asked == Some(0) {
        return Err("threads must be a positive integer, not 0".into());
    }
    if cfg!(target_arch = "wasm32") {
        return Ok(1);
    }
    if let Some(n) = asked {
        return Ok(n);
    }
    match std::env::var("SAGEBRUSH_THREADS") {
        Ok(v) => match v.trim().parse::<usize>() {
            Ok(n) if n > 0 => Ok(n),
            _ => Err(format!("SAGEBRUSH_THREADS must be a positive integer, not {v:?}")),
        },
        Err(_) => Ok(std::thread::available_parallelism().map_or(1, |n| n.get())),
    }
}

/// all_local_data for many curves over one field on `threads` threads (batch_threads), each row as if alone and in
/// the order given, the same for any number of threads (at most four for each processor are started, and never
/// more than there are curves). Rows are handed out a few at a time, so a slow curve holds up only its own thread.
///
/// Stoppable at every check, inside a curve too (a long factorization of a norm included): a process-wide Stop is
/// seen by every worker; a Stop of the calling session, which only the calling thread sees, is passed on by it to
/// a flag of the batch's own, under which every worker runs (sagebrush_interrupt::with_session_stop). The call then
/// ends with the Stop's unwinding, on the calling thread, after every worker has ended. The next call starts clean.
pub fn all_local_data_batch(k: &Field, curves: &[Curve], threads: usize) -> Vec<Result<Option<Vec<AtPrime>>, String>> {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
    // (more threads than curves, or than four for each processor, would only wait: the rows are the same)
    let most = 4 * std::thread::available_parallelism().map_or(1, |n| n.get());
    let threads = threads.max(1).min(curves.len().max(1)).min(most);
    if threads == 1 || cfg!(target_arch = "wasm32") {
        return curves
            .iter()
            .map(|a| {
                sagebrush_interrupt::check();
                all_local_data(k, a)
            })
            .collect();
    }
    // (rows handed out STEP at a time; at most a few hundred handouts a thread)
    const STEP: usize = 8;
    let next = AtomicUsize::new(0);
    // the batch's own session flag: the workers' checks see it, the calling thread sets it
    let stop = std::sync::Arc::new(AtomicBool::new(false));
    let finished = AtomicUsize::new(0);
    let worker = || {
        let mut got: Vec<(usize, Result<Option<Vec<AtPrime>>, String>)> = vec![];
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| sagebrush_interrupt::with_session_stop(stop.clone(), || loop {
            let start = next.fetch_add(STEP, Relaxed);
            if start >= curves.len() {
                break;
            }
            for (i, a) in curves.iter().enumerate().skip(start).take(STEP) {
                if stop.load(Relaxed) {
                    return;
                }
                sagebrush_interrupt::check();
                got.push((i, all_local_data(k, a)));
            }
        })));
        finished.fetch_add(1, Relaxed);
        r.map(|_| got)
    };
    let joined = sagebrush_par::thread_scope(|s| {
        let handles: Vec<_> = (0..threads).map(|_| s.spawn(&worker)).collect();
        // the calling thread watches its session's Stop while the workers run, and sets the batch's flag at every
        // look while it stands (with_session_stop clears the flag when a worker enters it, so a worker that starts
        // late can't lose it)
        while finished.load(Relaxed) < handles.len() {
            if sagebrush_interrupt::requested() {
                stop.store(true, Relaxed);
            }
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        handles.into_iter().map(|h| h.join()).collect::<Vec<_>>()
    });
    let mut rows: Vec<Option<Result<Option<Vec<AtPrime>>, String>>> = (0..curves.len()).map(|_| None).collect();
    let mut unwind = None;
    for j in joined {
        match j {
            Ok(Ok(got)) => {
                for (i, r) in got {
                    rows[i] = Some(r);
                }
            }
            Ok(Err(p)) | Err(p) => unwind = unwind.or(Some(p)),
        }
    }
    if let Some(p) = unwind {
        std::panic::resume_unwind(p);
    }
    sagebrush_interrupt::check();
    rows.into_iter().map(|r| r.expect("every row is done when nothing stopped")).collect()
}
