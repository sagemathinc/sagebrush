//! Weight-2 modular symbols for Gamma0(N), sign +1: Hecke operators and
//! their characteristic polynomials, over GF(p) and exactly over Z.
//!
//! * `presentation`: P^1(Z/NZ) (Sage's normalization, O(N d(N)) memory),
//!   2-term relations by a signed union-find, integer 3-term relations.
//! * `space`: the quotient over GF(p) by sparse elimination; T_q via
//!   Cremona's Heilbronn matrices, parallel over basis elements.
//! * `exact`: characteristic polynomials over Z by CRT over primes with a
//!   per-prime dimension check and a proven coefficient bound.
//! * `estimate`: predicted dimension, time and memory before running.
//! * `general`: any weight k >= 2, Dirichlet character and sign, over
//!   GF(ell) with ell = 1 mod ord(eps); validated against Sage.
//!
//! Invalid input (q not a prime, q | N, p out of range) is an `Err`, never a
//! panic, so a batch over many levels reports bad entries and keeps going.
//!
//! With the `parallel` feature, work runs on the current rayon pool.

mod par;

/// A Stop check at one heavy step of a computation (an elimination step, a
/// block of Hecke images): it asks a WebAssembly host itself
/// (check_coarse), where check() asks only every 1024th time, in a phase of
/// its own for the tests (EN11d S1).
#[inline]
pub(crate) fn heavy_step() {
    let _p = sagebrush_interrupt::enter("modsym step");
    sagebrush_interrupt::check_coarse();
}
pub mod estimate;
pub mod cusps;
pub mod cycles;
pub(crate) mod count;
pub mod dims;
pub mod dirichlet;
pub mod ec_map;
pub mod exact;
pub mod general;
pub mod general_exact;
pub mod hecke_q;
pub mod integral;
pub mod linalg;
pub mod newforms;
pub mod newspace;
pub mod orbits;
pub mod p1;
pub mod presentation;
pub mod space;
pub mod traces;

use presentation::Presentation;
use space::Space;

// std::time::Instant panics on wasm32-unknown-unknown; time from the host there.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn now() -> std::time::Instant {
    std::time::Instant::now()
}
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn elapsed_ms(a: std::time::Instant, b: std::time::Instant) -> f64 {
    (b - a).as_secs_f64() * 1000.0
}
#[cfg(target_arch = "wasm32")]
pub(crate) fn now() {}
#[cfg(target_arch = "wasm32")]
pub(crate) fn elapsed_ms(_: (), _: ()) -> f64 {
    0.0
}

#[derive(Debug, Clone)]
pub struct ModP {
    pub n: u64,
    pub q: u64,
    pub p: u64,
    pub symbols: usize,
    /// Free generators after the 2-term relations.
    pub gens: usize,
    pub dim: usize,
    pub charpoly: Vec<u64>,
    pub ms: [f64; 3],
}

impl ModP {
    /// The same hash modsym.py prints.
    pub fn hash(&self) -> u128 {
        self.charpoly.iter().fold(0u128, |h, &c| (h * 1000003 + c as u128) % 2305843009213693951)
    }
    pub fn eisenstein_root(&self) -> bool {
        let x = (self.q + 1) % self.p;
        self.charpoly.iter().rev().fold(0u64, |r, &c| (r * x + c) % self.p) == 0
    }
}

/// Checks the arguments shared by every entry point.
/// A level N >= 1.
pub fn check_level(n: u64) -> Result<(), String> {
    if n == 0 {
        return Err("the level must be a positive integer".into());
    }
    Ok(())
}

/// A weight 2 <= k < 2^31 (modular symbols; the bound keeps a weight the
/// same on 32-bit targets).
pub fn check_weight(k: usize) -> Result<(), String> {
    if !(2..1 << 31).contains(&k) {
        return Err("the weight must be an integer 2 <= k < 2^31".into());
    }
    Ok(())
}

pub fn validate(n: u64, q: u64, p: Option<u64>) -> Result<(), String> {
    if n == 0 || n > 1 << 31 {
        return Err(format!("level N = {} out of range", n));
    }
    if q >= linalg::MAX_HECKE_PRIME || !exact::is_prime(q) || n % q == 0 {
        return Err(format!("q = {} must be a prime below 2^30 not dividing N = {}", q, n));
    }
    if let Some(p) = p {
        if p < 3 || p >= 1 << 31 || !exact::is_prime(p) {
            return Err(format!("p = {} must be an odd prime below 2^31", p));
        }
    }
    Ok(())
}

/// Characteristic polynomial of T_q over GF(p) (p < 2^31).
pub fn hecke_charpoly(n: u64, q: u64, p: u64) -> Result<ModP, String> {
    validate(n, q, Some(p))?;
    let t0 = now();
    let pres = Presentation::new(n);
    let sp = Space::new(&pres, p);
    let t1 = now();
    let t = sp.hecke_matrix(&pres, q);
    let t2 = now();
    let f = linalg::charpoly(t, p);
    let t3 = now();
    Ok(ModP { n, q, p, symbols: pres.p1.len(), gens: pres.m, dim: sp.dimension(), charpoly: f, ms: [elapsed_ms(t0, t1), elapsed_ms(t1, t2), elapsed_ms(t2, t3)] })
}

/// T_q T_r == T_r T_q over GF(p): an independent consistency check.
pub fn hecke_commute(n: u64, q: u64, r: u64, p: u64) -> Result<bool, String> {
    validate(n, q, Some(p))?;
    validate(n, r, None)?;
    let pres = Presentation::new(n);
    let sp = Space::new(&pres, p);
    let (a, b) = (sp.hecke_matrix(&pres, q), sp.hecke_matrix(&pres, r));
    Ok(linalg::matmul(&a, &b, p) == linalg::matmul(&b, &a, p))
}

thread_local! {
    /// The last few modular symbol maps (ec_map.rs), by (N, a_q list).
    static EC_MAPS: std::cell::RefCell<Vec<((u64, Vec<(u64, i64)>), std::rc::Rc<ec_map::EcMap>)>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// The modular symbol map of the elliptic curve of conductor n with these
/// a_q (ec_map.rs): X(0:1), the generator of X(H_1(X_0(N), Z)) and
/// {0, a/b} for each cusp, in the map's primitive integral units.  The map
/// is cached for the last few curves.
#[allow(clippy::type_complexity)]
pub fn ec_modsym_values(n: u64, aps: &[(u64, i64)], cusps: &[(i64, i64)]) -> Result<(sagebrush_bigint::BigInt, sagebrush_bigint::BigInt, Vec<sagebrush_bigint::BigInt>), String> {
    check_level(n)?;
    for &(a, b) in cusps {
        if b == 0 || a.unsigned_abs() >= 1 << 62 || b.unsigned_abs() >= 1 << 62 {
            return Err("each cusp a/b needs b != 0 and |a|, |b| < 2^62".into());
        }
    }
    let key = (n, aps.to_vec());
    let cached = EC_MAPS.with(|c| c.borrow().iter().find(|(k, _)| *k == key).map(|(_, m)| m.clone()));
    let m = match cached {
        Some(m) => m,
        None => {
            let m = std::rc::Rc::new(ec_map::ec_map(n, aps)?);
            EC_MAPS.with(|c| {
                let mut c = c.borrow_mut();
                if c.len() >= 4 {
                    c.remove(0);
                }
                c.push((key, m.clone()));
            });
            m
        }
    };
    let vals = cusps.iter().map(|&(a, b)| {
        let (a, b) = if b < 0 { (-a, -b) } else { (a, b) };
        let g = p1::gcd(a.unsigned_abs(), b as u64) as i64;
        m.eval(a / g, b / g)
    }).collect();
    Ok((m.at_zero_symbol(), m.cycles.clone(), vals))
}
