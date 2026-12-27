//! Per-`ell` log table (normalization) and individual-log descent via
//! continued-fraction rational reconstruction and special-`q` lattice descent.

use super::factorbase::{DivMagic, FactorBase};
use super::factorization::{is_prime_u128, pollard_rho_bounded_u128};
use super::held::{bytes, Held};
use super::linalg::solve_kernel_u256;
use super::modarith::{inv_mod_u64, mulmod_u64, ModRing, Mont128, Mont64};
use super::relations::{trial_factor_rat, Relation};
use super::setup::Setup;
use super::u256::{Mont192, Mont256, U256};
use super::GsieveError;
use sagebrush_ledger::EngineError;
use std::collections::{HashMap, HashSet};

/// Deterministic PRNG (SplitMix64), keeping the core free of `std::time` and
/// threads.
pub struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    pub fn new(seed: u64) -> Self {
        SplitMix64 { state: seed }
    }
    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    pub fn next_u128(&mut self) -> u128 {
        ((self.next_u64() as u128) << 64) | self.next_u64() as u128
    }
}

/// Logs (base `g`) of rational-factor-base primes, degree-one ideals, and `V`,
/// modulo `ell`.
#[derive(Clone, Debug)]
pub struct LogTable {
    pub ell: U256,
    /// Indexed by rational prime column `0..fb.nr`.
    pub rat_logs: Vec<Option<U256>>,
    /// Indexed by ideal column offset `0..fb.ni`.
    pub ideal_logs: Vec<Option<U256>>,
    /// `log_g(V) mod ell`.
    pub log_v: Option<U256>,
}

/// Multiply `v` by small `e: u64` modulo `ell` using binary double-and-add for
/// tiny exponents, falling back to `mul_mod`.
#[inline]
fn mul_small_mod(v: U256, e: u64, ell: U256) -> U256 {
    match e {
        0 => U256::ZERO,
        1 => v,
        2 => v.add_mod(v, ell),
        3 => v.add_mod(v, ell).add_mod(v, ell),
        4 => {
            let d = v.add_mod(v, ell);
            d.add_mod(d, ell)
        }
        _ if e <= 64 => {
            let mut acc = U256::ZERO;
            let mut cur = v;
            let mut k = e;
            while k > 0 {
                if k & 1 == 1 {
                    acc = acc.add_mod(cur, ell);
                }
                k >>= 1;
                if k > 0 {
                    cur = cur.add_mod(cur, ell);
                }
            }
            acc
        }
        _ => U256::from_u64(e).mul_mod(v, ell),
    }
}

/// Trial-factor `x > 0` over `magics`, accumulating `sum(e_q * col_vals[col]) mod ell`.
/// Returns `Some((acc, cofactor))` if every dividing factor-base prime has an entry
/// in `col_vals`, or `None` if a dividing factor-base prime is absent from `col_vals`.
#[inline]
fn smooth_and_sum(
    x: u128,
    magics: &[DivMagic],
    col_vals: &[Option<U256>],
    ell: U256,
    scratch: &mut Vec<(usize, i64)>,
) -> Option<(U256, u128)> {
    scratch.clear();
    let cof = trial_factor_rat(x, magics, scratch);
    let mut acc = U256::ZERO;
    for &(col, e) in scratch.iter() {
        let v = col_vals[col]?;
        acc = acc.add_mod(mul_small_mod(v, e as u64, ell), ell);
    }
    Some((acc, cof))
}

/// Run Euclidean rational reconstruction on `(p, u)` and invoke `f(r_i, t_i)` on
/// each balanced convergent near `sqrt(p)` (`r_i ≡ ±t_i * u (mod p)`) whose
/// numerator and denominator fit in `u128`.
fn rational_convergents<T>(
    p: U256,
    u: U256,
    sqrt_p: U256,
    mut f: impl FnMut(u128, u128) -> Option<T>,
) -> Option<T> {
    let mut r0 = p;
    let mut r1 = u;
    let mut t0 = U256::ZERO;
    let mut t1 = U256::ONE;
    let hi = sqrt_p
        .mul_u64(16)
        .0
        .max(U256::from_u64(64));
    while !r1.is_zero() {
        if r1 <= hi && t1 <= hi {
            if let (Some(ri), Some(ti)) = (r1.to_u128(), t1.to_u128()) {
                if let Some(res) = f(ri, ti) {
                    return Some(res);
                }
            }
        }
        if t1 > hi {
            break;
        }
        let (q, r2) = r0.div_rem(r1);
        let t2 = match q.checked_mul(t1).and_then(|v| t0.checked_add(v)) {
            Some(v) => v,
            None => break,
        };
        r0 = r1;
        r1 = r2;
        t0 = t1;
        t1 = t2;
    }
    None
}

/// Walk `u_m = target * g^k mod p` in a Montgomery ring `R`, calling `visit(k, u)`
/// at each step until `visit` returns `Some(res)` or `max_tries` expires.
fn walk_mod_p<T>(
    target: U256,
    g: U256,
    p: U256,
    n: U256,
    max_tries: u64,
    seed: u64,
    visit: impl FnMut(U256, U256) -> Option<T>,
) -> Option<T> {
    let mut rng = SplitMix64::new(seed);
    let nm1 = n.wrapping_sub(U256::ONE);
    let k0 = nm1.random_below(&mut rng).wrapping_add(U256::ONE);
    let u0 = target.mul_mod(g.pow_mod(k0, p), p);
    // Use a pseudo-random stride for larger primes so consecutive steps yield
    // independent rational convergents.
    let step = if p > U256::from_u64(1 << 20) {
        let s = U256::from_u64((rng.next_u64() & 0xFFFF_FFFF) | 1).rem(n);
        if s.is_zero() { U256::ONE } else { s }
    } else {
        U256::ONE
    };
    let g_step = if step.is_one() {
        g.rem(p)
    } else {
        g.pow_mod(step, p)
    };

    #[inline(never)]
    #[allow(clippy::too_many_arguments)]
    fn run_ring<R: ModRing, T>(
        ring: R,
        mut u_m: R::Elem,
        g_m: R::Elem,
        mut k: U256,
        step: U256,
        n: U256,
        max_tries: u64,
        from_m: impl Fn(R::Elem) -> U256,
        mut visit: impl FnMut(U256, U256) -> Option<T>,
    ) -> Option<T> {
        for i in 0..max_tries {
            if i & 63 == 0 {
                sagebrush_interrupt::check();
            }
            let u = from_m(u_m);
            if !u.is_zero() {
                if let Some(res) = visit(k, u) {
                    return Some(res);
                }
            }
            u_m = ring.mul(u_m, g_m);
            k = k.add_mod(step, n);
        }
        None
    }

    if let Some(p64) = p.to_u64() {
        let mont = Mont64::new(p64);
        run_ring(
            mont,
            mont.to_mont(u0.0[0]),
            mont.to_mont(g_step.rem_u64(p64)),
            k0,
            step,
            n,
            max_tries,
            |e| U256::from_u64(mont.from_mont(e)),
            visit,
        )
    } else if let Some(p128) = p.to_u128() {
        let mont = Mont128::new(p128);
        run_ring(
            mont,
            mont.to_mont(u0.to_u128().unwrap()),
            mont.to_mont(g_step.to_u128().unwrap()),
            k0,
            step,
            n,
            max_tries,
            |e| U256::from_u128(mont.from_mont(e)),
            visit,
        )
    } else if p.fits_192() {
        let mont = Mont192::new(p);
        run_ring(
            mont,
            mont.to_mont(u0),
            mont.to_mont(g_step),
            k0,
            step,
            n,
            max_tries,
            |e| mont.from_mont(e),
            visit,
        )
    } else {
        let mont = Mont256::new(p);
        run_ring(
            mont,
            mont.to_mont(u0),
            mont.to_mont(g_step),
            k0,
            step,
            n,
            max_tries,
            |e| mont.from_mont(e),
            visit,
        )
    }
}

/// Try to find `k` and smooth ratio `r / t ≡ target * g^k (mod p)` over `col_vals`.
/// Returns `Some((k, sum_r - sum_t mod ell))`.
#[allow(clippy::too_many_arguments)]
fn find_smooth_ratio(
    target: U256,
    g: U256,
    p: U256,
    n: U256,
    ell: U256,
    fb: &FactorBase,
    col_vals: &[Option<U256>],
    max_tries: u64,
    require_nonzero_k_mod_ell: bool,
    seed: u64,
) -> Option<(U256, U256)> {
    let sqrt_p = p.isqrt().max(U256::ONE);
    let direct_hi = sqrt_p.mul_u64(4).0;
    let mut scratch = Vec::with_capacity(24);

    walk_mod_p(target, g, p, n, max_tries, seed, |k, u| {
        if require_nonzero_k_mod_ell && k.rem(ell).is_zero() {
            return None;
        }
        let uu = u.min(p.wrapping_sub(u));
        if uu <= direct_hi {
            if let Some(uu128) = uu.to_u128() {
                if let Some((sr, 1)) =
                    smooth_and_sum(uu128, &fb.rat_magic, col_vals, ell, &mut scratch)
                {
                    if !require_nonzero_k_mod_ell || !sr.is_zero() {
                        return Some((k, sr));
                    }
                }
            }
        }
        let hit = rational_convergents(p, u, sqrt_p, |ri, ti| {
            let (sr, cr) = smooth_and_sum(ri, &fb.rat_magic, col_vals, ell, &mut scratch)?;
            if cr != 1 {
                return None;
            }
            let (st, ct) = smooth_and_sum(ti, &fb.rat_magic, col_vals, ell, &mut scratch)?;
            if ct != 1 {
                return None;
            }
            let diff = sr.sub_mod(st, ell);
            if require_nonzero_k_mod_ell && diff.is_zero() {
                return None;
            }
            Some(diff)
        });
        hit.map(|diff| (k, diff))
    })
}

fn mix_seed(a: U256, b: U256, c: U256, d: U256) -> u64 {
    let mut s = a.0[0] ^ a.0[1].rotate_left(7) ^ a.0[2].rotate_left(13) ^ a.0[3].rotate_left(19);
    s ^= b.0[0].rotate_left(3) ^ b.0[1].rotate_left(11) ^ b.0[2].rotate_left(23);
    s ^= c.0[0].rotate_left(5) ^ c.0[1].rotate_left(17) ^ c.0[2].rotate_left(29);
    s ^= d.0[0].rotate_left(9) ^ d.0[1].rotate_left(31);
    s
}

/// Solve the system mod `ell`, normalize to base `g`, and verify the table in
/// the order-`ell` subgroup.
#[allow(clippy::too_many_arguments)]
pub fn build_log_table(
    relations: &[Relation],
    fb: &FactorBase,
    setup: &Setup,
    g: U256,
    p: U256,
    n: U256,
    ell: U256,
    held: &mut Held,
) -> Result<LogTable, GsieveError> {
    let mark = held.used();
    let kernel = solve_kernel_u256(relations, fb.ncol, ell, held)?;
    let kern_rat = &kernel[..fb.nr];

    // --- determine the global scalar lambda ---
    // Fast path: generator g itself fits in u128 and is smooth over fb.rational.
    let mut lambda: Option<U256> = None;
    let mut scratch = Vec::with_capacity(16);
    if let Some(g128) = g.rem(p).to_u128() {
        if let Some((s, 1)) = smooth_and_sum(g128, &fb.rat_magic, kern_rat, ell, &mut scratch) {
            if !s.is_zero() {
                lambda = s.inv_mod(ell);
            }
        }
    }
    // General path: rational-reconstruction smoothing of g^k mod p.
    if lambda.is_none() {
        let seed = mix_seed(p, g, ell, U256::from_u64(0xA5A5_5A5A));
        let budget = if p.bits() > 104 {
            8_000
        } else {
            200_000
        };
        if let Some((k, s)) =
            find_smooth_ratio(U256::ONE, g, p, n, ell, fb, kern_rat, budget, true, seed)
        {
            if let Some(inv_s) = s.inv_mod(ell) {
                lambda = Some(k.rem(ell).mul_mod(inv_s, ell));
            }
        }
    }
    // Special-q anchor path for non-smooth generators on very large primes (>= 105 bits):
    // build an unnormalized LogTable (lambda = 1) and descend g^k mod p via special-q.
    if lambda.is_none() {
        let unnorm = match make_table_from_kernel(&kernel, fb, ell, U256::ONE, held) {
            Ok(t) => t,
            Err(e) => {
                drop(kernel);
                held.settle(mark);
                return Err(GsieveError::Memory(e));
            }
        };
        let anchor = descend_ratio_special_q(U256::ONE, g, p, n, setup, &unnorm, fb, 50_000, true, held);
        held.drop_vec(unnorm.rat_logs);
        held.drop_vec(unnorm.ideal_logs);
        match anchor {
            Ok(Some((k, unnorm_gk))) => {
                if let Some(inv_s) = unnorm_gk.inv_mod(ell) {
                    lambda = Some(k.rem(ell).mul_mod(inv_s, ell));
                }
            }
            Ok(None) => {}
            Err(e) => {
                drop(kernel);
                held.settle(mark);
                return Err(e);
            }
        }
    }
    let Some(lambda) = lambda else {
        drop(kernel);
        held.settle(mark);
        return Err(GsieveError::RankDeficient);
    };

    let table = match make_table_from_kernel(&kernel, fb, ell, lambda, held) {
        Ok(t) => t,
        Err(e) => {
            drop(kernel);
            held.settle(mark);
            return Err(GsieveError::Memory(e));
        }
    };
    held.drop_vec(kernel);

    // --- subgroup consistency check ---
    let cof = n.div(ell);
    let g_cof = g.pow_mod(cof, p);
    for (q, lg) in fb
        .rational
        .iter()
        .copied()
        .zip(table.rat_logs.iter().copied())
        .filter_map(|(q, lg)| Some((q, lg?)))
        .take(25)
    {
        let lhs = g_cof.pow_mod(lg, p);
        let rhs = U256::from_u64(q).pow_mod(cof, p);
        if lhs != rhs {
            drop(table);
            held.settle(mark);
            return Err(GsieveError::RankDeficient);
        }
    }

    held.settle(
        mark + bytes::<Option<U256>>(table.rat_logs.capacity())
            + bytes::<Option<U256>>(table.ideal_logs.capacity()),
    );
    Ok(table)
}

fn make_table_from_kernel(
    kernel: &[Option<U256>],
    fb: &FactorBase,
    ell: U256,
    lambda: U256,
    held: &mut Held,
) -> Result<LogTable, EngineError> {
    let mut rat_logs = held.filled(None, fb.nr)?;
    for (col, slot) in rat_logs.iter_mut().enumerate() {
        if let Some(kv) = kernel.get(col).copied().flatten() {
            let lg = if lambda.is_one() {
                kv
            } else {
                lambda.mul_mod(kv, ell)
            };
            *slot = Some(lg);
        }
    }
    let mut ideal_logs = held.filled(None, fb.ni)?;
    for (i, slot) in ideal_logs.iter_mut().enumerate() {
        if let Some(kv) = kernel.get(fb.nr + i).copied().flatten() {
            let lg = if lambda.is_one() {
                kv
            } else {
                lambda.mul_mod(kv, ell)
            };
            *slot = Some(lg);
        }
    }
    // Recover conjugate split ideals eliminated via log(q, rho1) = log(q) - log(q, rho0).
    for ap in &fb.alg_primes {
        if ap.n_roots == 2 {
            let idx1 = ap.col1 - fb.nr;
            if ideal_logs[idx1].is_none() {
                if let (Some(rc), Some(l0)) = (ap.rat_col, ideal_logs[ap.col0 - fb.nr]) {
                    if let Some(lr) = rat_logs[rc] {
                        ideal_logs[idx1] = Some(lr.sub_mod(l0, ell));
                    }
                }
            }
        }
    }
    let log_v = kernel.get(fb.col_v).copied().flatten().map(|kv| {
        if lambda.is_one() {
            kv
        } else {
            lambda.mul_mod(kv, ell)
        }
    });
    Ok(LogTable {
        ell,
        rat_logs,
        ideal_logs,
        log_v,
    })
}

/// `log_g t (mod ell)` by rational-reconstruction smoothing of `t * g^k mod p`.
pub fn smooth_log_mod_ell(
    t: impl Into<U256>,
    g: impl Into<U256>,
    p: impl Into<U256>,
    n: impl Into<U256>,
    table: &LogTable,
    fb: &FactorBase,
    max_tries: u64,
) -> Result<U256, GsieveError> {
    let (t, g, p, n) = (t.into(), g.into(), p.into(), n.into());
    let ell = table.ell;
    let seed = mix_seed(p, t, ell, g);
    if let Some((k, sum_log)) = find_smooth_ratio(
        t,
        g,
        p,
        n,
        ell,
        fb,
        &table.rat_logs,
        max_tries,
        false,
        seed,
    ) {
        return Ok(sum_log.sub_mod(k.rem(ell), ell));
    }
    Err(GsieveError::InsufficientRelations)
}

// --- Special-q individual-log descent (scales past 192 bits) ---

/// Signed 256-bit integer for exact linear-form tracking during lattice reduction.
#[derive(Clone, Copy)]
struct I256 {
    neg: bool,
    mag: U256,
}

impl I256 {
    #[inline]
    fn from_i128(v: i128) -> Self {
        I256 {
            neg: v < 0,
            mag: U256::from_u128(v.unsigned_abs()),
        }
    }

    #[inline]
    fn negate(self) -> Self {
        if self.mag.is_zero() {
            self
        } else {
            I256 {
                neg: !self.neg,
                mag: self.mag,
            }
        }
    }

    fn add(self, rhs: Self) -> Option<Self> {
        if self.neg == rhs.neg {
            let mag = self.mag.checked_add(rhs.mag)?;
            Some(I256 {
                neg: !mag.is_zero() && self.neg,
                mag,
            })
        } else if self.mag >= rhs.mag {
            let mag = self.mag.wrapping_sub(rhs.mag);
            Some(I256 {
                neg: !mag.is_zero() && self.neg,
                mag,
            })
        } else {
            let mag = rhs.mag.wrapping_sub(self.mag);
            Some(I256 {
                neg: !mag.is_zero() && rhs.neg,
                mag,
            })
        }
    }

    #[inline]
    fn sub(self, rhs: Self) -> Option<Self> {
        self.add(rhs.negate())
    }

    fn mul_i128(self, k: i128) -> Option<Self> {
        if k == 0 || self.mag.is_zero() {
            return Some(I256 {
                neg: false,
                mag: U256::ZERO,
            });
        }
        let mag = self.mag.checked_mul(U256::from_u128(k.unsigned_abs()))?;
        Some(I256 {
            neg: self.neg ^ (k < 0),
            mag,
        })
    }

    fn div_exact_u64(self, q: u64) -> Option<Self> {
        let (quot, rem) = self.mag.div_rem_u64(q);
        if rem != 0 {
            return None;
        }
        Some(I256 {
            neg: !quot.is_zero() && self.neg,
            mag: quot,
        })
    }

    fn to_i128(self) -> Option<i128> {
        let m = self.mag.to_u128()?;
        if self.neg {
            if m > (i128::MAX as u128) + 1 {
                return None;
            }
            if m == (i128::MAX as u128) + 1 {
                Some(i128::MIN)
            } else {
                Some(-(m as i128))
            }
        } else if m <= i128::MAX as u128 {
            Some(m as i128)
        } else {
            None
        }
    }

    fn to_f64(self) -> f64 {
        const TWO64: f64 = 18446744073709551616.0;
        const TWO128: f64 = TWO64 * TWO64;
        const TWO192: f64 = TWO128 * TWO64;
        let mag = (self.mag.0[0] as f64)
            + (self.mag.0[1] as f64) * TWO64
            + (self.mag.0[2] as f64) * TWO128
            + (self.mag.0[3] as f64) * TWO192;
        if self.neg { -mag } else { mag }
    }
}

type ReducedBasis = ((i128, i128, i128), (i128, i128, i128));

/// Weighted 2D Gauss reduction balancing `c1^2 + (d_scale * c2)^2` against
/// `(m / scale_m)^2` while tracking the linear form `m` exactly in `I256`.
fn gauss_reduce_2d_weighted(
    mut v1: (i128, i128, I256),
    mut v2: (i128, i128, I256),
    d_scale: f64,
    scale_m: f64,
) -> Option<ReducedBasis> {
    let inv_s = 1.0 / scale_m.max(1.0);
    let embed = |v: (i128, i128, I256)| -> (f64, f64, f64) {
        (v.0 as f64, (v.1 as f64) * d_scale, v.2.to_f64() * inv_s)
    };
    let norm2 = |e: (f64, f64, f64)| e.0 * e.0 + e.1 * e.1 + e.2 * e.2;
    let dot = |a: (f64, f64, f64), b: (f64, f64, f64)| a.0 * b.0 + a.1 * b.1 + a.2 * b.2;

    for _ in 0..300 {
        let mut e1 = embed(v1);
        let mut e2 = embed(v2);
        if norm2(e1) > norm2(e2) {
            std::mem::swap(&mut v1, &mut v2);
            std::mem::swap(&mut e1, &mut e2);
        }
        let d = norm2(e1);
        if !d.is_finite() || d == 0.0 {
            break;
        }
        let mu_f = (dot(e1, e2) / d).round();
        if !mu_f.is_finite() || mu_f == 0.0 {
            break;
        }
        let mu = mu_f.clamp(-1e30, 1e30) as i128;
        if mu == 0 {
            break;
        }
        let nc1 = match v2.0.checked_sub(mu.checked_mul(v1.0)?) {
            Some(x) => x,
            None => break,
        };
        let nc2 = match v2.1.checked_sub(mu.checked_mul(v1.1)?) {
            Some(x) => x,
            None => break,
        };
        let nm = match v1.2.mul_i128(mu).and_then(|p| v2.2.sub(p)) {
            Some(x) => x,
            None => break,
        };
        let cand = (nc1, nc2, nm);
        if norm2(embed(cand)) >= norm2(e2) {
            break;
        }
        v2 = cand;
    }
    if norm2(embed(v1)) > norm2(embed(v2)) {
        std::mem::swap(&mut v1, &mut v2);
    }
    let m1 = v1.2.to_i128()?;
    let m2 = v2.2.to_i128()?;
    Some(((v1.0, v1.1, m1), (v2.0, v2.1, m2)))
}

/// Recursively split `n` using bounded Brent Pollard-rho; returns `false` if
/// any factor exceeds `max_p` or cannot be split within the step budget.
fn split_smooth_bounded(n: u128, max_p: u128, budget: u64, out: &mut Vec<u64>) -> bool {
    if n <= 1 {
        return true;
    }
    if is_prime_u128(n) {
        if n <= max_p {
            out.push(n as u64);
            return true;
        }
        return false;
    }
    let d = match pollard_rho_bounded_u128(n, budget) {
        Some(f) => f,
        None => return false,
    };
    split_smooth_bounded(d, max_p, budget, out) && split_smooth_bounded(n / d, max_p, budget, out)
}

/// Factor a leftover cofactor `cof` into primes if every prime factor is `<= max_p`.
/// Uses bounded Pollard-rho so large hard semiprimes are rejected quickly while
/// products up to 80 bits are factored cleanly.
fn factor_if_smooth_to(cof: u128, max_p: u64) -> Option<Vec<(u64, u32)>> {
    if cof == 1 {
        return Some(Vec::new());
    }
    let mp = max_p as u128;
    if cof <= mp && is_prime_u128(cof) {
        return Some(vec![(cof as u64, 1)]);
    }
    if cof > (1u128 << 80) {
        return None;
    }
    if is_prime_u128(cof) {
        return None;
    }
    let mut primes = Vec::with_capacity(4);
    let budget = if cof <= u64::MAX as u128 { 6_000 } else { 2_500 };
    if !split_smooth_bounded(cof, mp, budget, &mut primes) {
        return None;
    }
    primes.sort_unstable();
    let mut out: Vec<(u64, u32)> = Vec::with_capacity(primes.len());
    for p in primes {
        if let Some(last) = out.last_mut() {
            if last.0 == p {
                last.1 += 1;
                continue;
            }
        }
        out.push((p, 1));
    }
    Some(out)
}

fn factor_alg_known(
    nalg: u128,
    c1: u64,
    c2: i64,
    fb: &FactorBase,
    table: &LogTable,
) -> Option<(U256, u128)> {
    let ell = table.ell;
    let mut x = nalg;
    let mut acc = U256::ZERO;
    for (idx, ap) in fb.alg_primes.iter().enumerate() {
        if x == 1 {
            break;
        }
        let q = ap.magic.q;
        if x <= u64::MAX as u128 {
            let mut x64 = x as u64;
            if q.saturating_mul(q) > x64 {
                // Every prime dividing N for coprime (c1, c2) is split or ramified, so x64 is prime.
                if x64 <= fb.b_alg {
                    if let Ok(pos) = fb.alg_primes[idx..].binary_search_by_key(&x64, |p| p.magic.q)
                    {
                        let ap2 = &fb.alg_primes[idx + pos];
                        let col = if ap2.n_roots == 1 {
                            ap2.col0
                        } else {
                            let q2 = ap2.magic.q;
                            let c1m = c1 % q2;
                            let c2m = c2.rem_euclid(q2 as i64) as u64;
                            if (c1m + mulmod_u64(c2m, ap2.rho0, q2)).is_multiple_of(q2) {
                                ap2.col0
                            } else {
                                ap2.col1
                            }
                        };
                        let lg = table.ideal_logs[col - fb.nr]?;
                        acc = acc.add_mod(lg, ell);
                        return Some((acc, 1));
                    }
                }
                return Some((acc, x64 as u128));
            }
            let e: u64 = if q == 2 {
                let tz = x64.trailing_zeros();
                if tz == 0 {
                    continue;
                }
                x64 >>= tz;
                tz as u64
            } else {
                let prod = x64.wrapping_mul(ap.magic.inv64);
                if prod > ap.magic.max_quot64 {
                    continue;
                }
                x64 = prod;
                let mut cnt = 1u64;
                loop {
                    let p2 = x64.wrapping_mul(ap.magic.inv64);
                    if p2 <= ap.magic.max_quot64 {
                        x64 = p2;
                        cnt += 1;
                    } else {
                        break;
                    }
                }
                cnt
            };
            x = x64 as u128;
            let col = if ap.n_roots == 1 {
                ap.col0
            } else {
                let c1m = c1 % q;
                let c2m = c2.rem_euclid(q as i64) as u64;
                if (c1m + mulmod_u64(c2m, ap.rho0, q)).is_multiple_of(q) {
                    ap.col0
                } else {
                    ap.col1
                }
            };
            let lg = table.ideal_logs[col - fb.nr]?;
            acc = acc.add_mod(mul_small_mod(lg, e, ell), ell);
            continue;
        }
        let e: u64 = if q == 2 {
            let tz = x.trailing_zeros();
            if tz == 0 {
                continue;
            }
            x >>= tz;
            tz as u64
        } else {
            let prod = x.wrapping_mul(ap.magic.inv128);
            if prod > ap.magic.max_quot128 {
                continue;
            }
            x = prod;
            let mut cnt = 1u64;
            loop {
                let p2 = x.wrapping_mul(ap.magic.inv128);
                if p2 <= ap.magic.max_quot128 {
                    x = p2;
                    cnt += 1;
                } else {
                    break;
                }
            }
            cnt
        };
        let col = if ap.n_roots == 1 {
            ap.col0
        } else {
            let c1m = c1 % q;
            let c2m = c2.rem_euclid(q as i64) as u64;
            if (c1m + mulmod_u64(c2m, ap.rho0, q)).is_multiple_of(q) {
                ap.col0
            } else {
                ap.col1
            }
        };
        let lg = table.ideal_logs[col - fb.nr]?;
        acc = acc.add_mod(mul_small_mod(lg, e, ell), ell);
    }
    Some((acc, x))
}

struct FallbackCand {
    max_p: u64,
    n_children: usize,
    rat_acc: U256,
    alg_acc: U256,
    c1: u64,
    c2: i64,
    eq: u32,
    extra_m: Vec<(u64, u32)>,
    extra_n: Vec<(u64, u32)>,
}

/// Small-prime subset of the factor base used for 1D lattice line sieving
/// inside special-`q` descent.
struct MiniSieveFB {
    rat: Vec<(u16, u8)>,
    alg: Vec<(u16, u16, u8)>,
}

impl MiniSieveFB {
    fn build(fb: &FactorBase, held: &mut Held) -> Result<Self, EngineError> {
        const MINI_BOUND: u64 = 8192;
        let mut rat = Vec::new();
        for &q in &fb.rational {
            if q > MINI_BOUND {
                break;
            }
            let w = ((q as f64).log2() * 2.0 + 0.5) as u8;
            held.push(&mut rat, (q as u16, w))?;
        }
        let mut alg = Vec::new();
        for ap in &fb.alg_primes {
            let q = ap.magic.q;
            if q > MINI_BOUND {
                break;
            }
            let w = ((q as f64).log2() * 2.0 + 0.5) as u8;
            held.push(&mut alg, (q as u16, ap.rho0 as u16, w))?;
            if ap.n_roots == 2 {
                held.push(&mut alg, (q as u16, ap.rho1 as u16, w))?;
            }
        }
        Ok(MiniSieveFB { rat, alg })
    }
}

struct MiniProg {
    r: u16,
    step: u16,
    cur: u16,
    w: u8,
}

struct LineProgs {
    progs: Vec<MiniProg>,
    div_u: Vec<(u16, u8)>,
    const_base: u8,
}

impl LineProgs {
    fn build_rat(mini: &MiniSieveFB, m1: i128, m2: i128, skip_q: u64, vlim: usize) -> Self {
        let mut progs = Vec::with_capacity(mini.rat.len());
        let mut div_u = Vec::new();
        let mut const_base = 0u8;
        for &(r16, w) in &mini.rat {
            let r = r16 as u64;
            if r == skip_q {
                continue;
            }
            let ri = r as i128;
            let r1 = m1.rem_euclid(ri) as u64;
            let r2 = m2.rem_euclid(ri) as u64;
            if r2 != 0 {
                if let Some(inv) = inv_mod_u64(r2, r) {
                    let step = (((r - r1) % r) * inv % r) as u16;
                    let cur = (vlim as u64 % r) as u16;
                    progs.push(MiniProg { r: r16, step, cur, w });
                }
            } else if r1 == 0 {
                const_base = const_base.saturating_add(w);
            } else {
                div_u.push((r16, w));
            }
        }
        LineProgs { progs, div_u, const_base }
    }

    fn build_alg(
        mini: &MiniSieveFB,
        b1: (i128, i128),
        b2: (i128, i128),
        skip_q: u64,
        vlim: usize,
    ) -> Self {
        let mut progs = Vec::with_capacity(mini.alg.len());
        let mut div_u = Vec::new();
        let mut const_base = 0u8;
        for &(r16, rho16, w) in &mini.alg {
            let r = r16 as u64;
            if r == skip_q {
                continue;
            }
            let rho = rho16 as u64;
            let ri = r as i128;
            let b10 = b1.0.rem_euclid(ri) as u64;
            let b11 = b1.1.rem_euclid(ri) as u64;
            let b20 = b2.0.rem_euclid(ri) as u64;
            let b21 = b2.1.rem_euclid(ri) as u64;
            let a1 = (b10 + b11 * rho) % r;
            let a2 = (b20 + b21 * rho) % r;
            if a2 != 0 {
                if let Some(inv) = inv_mod_u64(a2, r) {
                    let step = (((r - a1) % r) * inv % r) as u16;
                    let cur = (vlim as u64 % r) as u16;
                    progs.push(MiniProg { r: r16, step, cur, w });
                }
            } else if a1 == 0 {
                const_base = const_base.saturating_add(w);
            } else {
                div_u.push((r16, w));
            }
        }
        LineProgs { progs, div_u, const_base }
    }

    #[inline(never)]
    fn sieve_line(&mut self, buf: &mut [u8], u: u64) {
        let mut base = self.const_base;
        for &(r16, w) in &self.div_u {
            if u.is_multiple_of(r16 as u64) {
                base = base.saturating_add(w);
            }
        }
        buf.fill(base);
        let len = buf.len();
        for p in &mut self.progs {
            let mut cur = p.cur + p.step;
            if cur >= p.r {
                cur -= p.r;
            }
            p.cur = cur;
            let mut idx = cur as usize;
            let step = p.r as usize;
            let w = p.w;
            while idx < len {
                buf[idx] = buf[idx].saturating_add(w);
                idx += step;
            }
        }
    }
}

#[inline]
fn bits_u128(x: u128) -> i32 {
    if x == 0 {
        0
    } else {
        (128 - x.leading_zeros()) as i32
    }
}

/// Pick the top `K` coprime `v` indices on line `u` maximizing combined sieve
/// score minus estimated bit lengths of `M` (tracked linearly via `m1, m2`) and `N`.
#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn pick_top_v<const K: usize>(
    sr: &[u8],
    sa: &[u8],
    u: i128,
    vlim: usize,
    setup: &Setup,
    b1: (i128, i128),
    b2: (i128, i128),
    m1: i128,
    m2: i128,
    q_bits_alg: i32,
) -> ([(i32, i64); K], usize) {
    let mut top = [(i32::MIN, 0i64); K];
    let mut count = 0usize;
    let mut min_score = i32::MIN;
    let mut min_pos = 0usize;
    let len = sr.len();
    let vlim_i = vlim as i64;
    let u_u64 = u as u64;
    let u_even = (u_u64 & 1) == 0;

    let m_at = |v: i128| -> Option<i128> { u.checked_mul(m1)?.checked_add(v.checked_mul(m2)?) };
    let n_at = |v: i128| -> u128 {
        let c1 = u * b1.0 + v * b2.0;
        let c2 = u * b1.1 + v * b2.1;
        if c1.unsigned_abs() >= (1u128 << 56) || c2.unsigned_abs() >= (1u128 << 56) {
            return u128::MAX;
        }
        setup.field.norm(c1, c2) as u128
    };

    const CHUNK: usize = 64;
    let mut start = 0usize;
    while start < len {
        let end = (start + CHUNK).min(len);
        let v_lo = (start as i64 - vlim_i) as i128;
        let v_hi = ((end - 1) as i64 - vlim_i) as i128;
        let v_mid = (v_lo + v_hi) / 2;

        let bm = match (m_at(v_lo), m_at(v_hi)) {
            (Some(ml), Some(mh)) => {
                let min_m = if (ml < 0) != (mh < 0) {
                    ml.unsigned_abs().min(mh.unsigned_abs()) / 4
                } else {
                    ml.unsigned_abs().min(mh.unsigned_abs())
                };
                bits_u128(min_m).max(1)
            }
            _ => 120,
        };
        let min_n = n_at(v_lo).min(n_at(v_mid)).min(n_at(v_hi));
        let bn = (bits_u128(min_n) - q_bits_alg).max(1);
        let penalty = (bm + bn) * 2;

        for idx in start..end {
            let v = idx as i64 - vlim_i;
            if v == 0 || (u_even && (v & 1) == 0) {
                continue;
            }
            let score = (sr[idx] as i32 + sa[idx] as i32) - penalty;
            if count < K || score > min_score {
                if num_integer::gcd(u_u64, v.unsigned_abs()) != 1 {
                    continue;
                }
                if count < K {
                    top[count] = (score, v);
                    count += 1;
                    if count == K {
                        min_score = top[0].0;
                        min_pos = 0;
                        for (j, &(sc, _)) in top.iter().enumerate().skip(1) {
                            if sc < min_score {
                                min_score = sc;
                                min_pos = j;
                            }
                        }
                    }
                } else {
                    top[min_pos] = (score, v);
                    min_score = top[0].0;
                    min_pos = 0;
                    for (j, &(sc, _)) in top.iter().enumerate().skip(1) {
                        if sc < min_score {
                            min_score = sc;
                            min_pos = j;
                        }
                    }
                }
            }
        }
        start = end;
    }
    top[..count].sort_unstable_by_key(|a| std::cmp::Reverse(a.0));
    (top, count)
}

struct DescentCtx<'a> {
    setup: &'a Setup,
    fb: &'a FactorBase,
    table: &'a LogTable,
    mini: MiniSieveFB,
    rat_cache: HashMap<u64, U256>,
    ideal_cache: HashMap<(u64, u64), U256>,
    failed_rat: HashSet<u64>,
    failed_ideal: HashSet<(u64, u64)>,
    held: &'a mut Held,
}

impl<'a> DescentCtx<'a> {
    fn get_rat_log(&self, q: u64) -> Option<U256> {
        if let Some(col) = self.fb.rational_col(q) {
            if let Some(v) = self.table.rat_logs[col] {
                return Some(v);
            }
        }
        self.rat_cache.get(&q).copied()
    }

    fn get_ideal_log(&self, q: u64, rho: u64) -> Option<U256> {
        if let Some(col) = self.fb.ideal_col(q, rho) {
            if let Some(v) = self.table.ideal_logs[col - self.fb.nr] {
                return Some(v);
            }
        }
        self.ideal_cache.get(&(q, rho)).copied()
    }

    fn push_cand(cands: &mut Vec<FallbackCand>, cand: FallbackCand) {
        const MAX_CANDS: usize = 6;
        cands.push(cand);
        cands.sort_unstable_by_key(|c| (c.max_p, c.n_children));
        if cands.len() > MAX_CANDS {
            cands.truncate(MAX_CANDS);
        }
    }

    fn descend_rat(&mut self, q: u64, depth: u32) -> Result<Option<U256>, EngineError> {
        if let Some(v) = self.get_rat_log(q) {
            return Ok(Some(v));
        }
        if depth == 0 || self.failed_rat.contains(&q) {
            return Ok(None);
        }
        let Some(log_v) = self.table.log_v else {
            return Ok(None);
        };
        let ell = self.table.ell;
        let qi = q as i128;
        let tr = self.setup.t_coef.rem_euclid(qi) as u64;
        let vr = self.setup.v_coef.rem_euclid(qi) as u64;

        let v_big = I256::from_i128(self.setup.v_coef);
        let t_big = I256::from_i128(self.setup.t_coef);
        let (init1, init2) = if tr != 0 {
            let Some(inv) = inv_mod_u64(tr, q) else { return Ok(None) };
            let r = mulmod_u64(vr, inv, q) as i128;
            let Some(m1_q) = t_big.mul_i128(r).and_then(|p| v_big.sub(p)).and_then(|d| d.div_exact_u64(q)) else {
                return Ok(None);
            };
            ((1i128, r, m1_q), (0i128, qi, t_big.negate()))
        } else if vr != 0 {
            let Some(m2_q) = t_big.negate().div_exact_u64(q) else {
                return Ok(None);
            };
            ((qi, 0i128, v_big), (0i128, 1i128, m2_q))
        } else {
            return Ok(None);
        };

        let t_mag = (self.setup.v_coef as f64)
            .hypot(self.setup.t_coef as f64)
            .max(1.0);
        let d_scale = (self.setup.field.d.unsigned_abs() as f64 / 4.0)
            .sqrt()
            .max(1.0);
        let opt_c = (self.fb.b_rat as f64).powf(0.70);
        let target_c = opt_c.max((q as f64).sqrt()).clamp(1.0, (1u64 << 34) as f64);
        let scale_m = (t_mag / (target_c * target_c)).max(1.0);
        let Some(((mut b10, mut b11, mut m1), (mut b20, mut b21, mut m2))) =
            gauss_reduce_2d_weighted(init1, init2, d_scale, scale_m)
        else {
            return Ok(None);
        };
        if m2.unsigned_abs() > m1.unsigned_abs() {
            std::mem::swap(&mut b10, &mut b20);
            std::mem::swap(&mut b11, &mut b21);
            std::mem::swap(&mut m1, &mut m2);
        }
        let b1 = (b10, b11);
        let b2 = (b20, b21);

        let max_child = if q > self.fb.b_rat.saturating_mul(4) {
            ((q as f64) * 0.80).max(self.fb.b_rat as f64) as u64
        } else {
            (q - 1).max(self.fb.b_rat)
        };
        let mc = max_child as u128;
        let max_cof_n = mc.saturating_mul(mc).min(1u128 << 64);
        let max_cof_m = mc
            .saturating_mul(mc)
            .saturating_mul(mc)
            .min(1u128 << 76);

        let pbits = self.setup.p.bits();
        let vlim: usize = if pbits >= 144 {
            1024
        } else if pbits >= 112 {
            256
        } else {
            64
        };
        let line_len = 2 * vlim + 1;
        let mut sr = [0u8; 2049];
        let mut sa = [0u8; 2049];
        let mut rat_progs = LineProgs::build_rat(&self.mini, m1, m2, q, vlim);
        let mut alg_progs = LineProgs::build_alg(&self.mini, b1, b2, 0, vlim);

        let ulim: u64 = if pbits >= 176 {
            512
        } else if pbits >= 144 {
            256
        } else {
            96
        };
        let near_fb = q <= self.fb.b_rat.saturating_mul(4);
        let mut scratch = Vec::with_capacity(24);
        let mut cands: Vec<FallbackCand> = Vec::new();

        for u in 1..=ulim {
            sagebrush_interrupt::check();
            rat_progs.sieve_line(&mut sr[..line_len], u);
            alg_progs.sieve_line(&mut sa[..line_len], u);
            let ui = u as i128;
            let (top, cnt) = pick_top_v::<24>(
                &sr[..line_len],
                &sa[..line_len],
                ui,
                vlim,
                self.setup,
                b1,
                b2,
                m1,
                m2,
                0,
            );
            for &(_, v) in &top[..cnt] {
                let vi = v as i128;
                let mut c1 = ui * b1.0 + vi * b2.0;
                let mut c2 = ui * b1.1 + vi * b2.1;
                if c1 == 0 || c2 == 0 {
                    continue;
                }
                if c1 < 0 {
                    c1 = -c1;
                    c2 = -c2;
                }
                if c1.unsigned_abs() >= (1u128 << 56) || c2.unsigned_abs() >= (1u128 << 56) {
                    continue;
                }
                let c1u = c1 as u64;
                let c2i = c2 as i64;
                if num_integer::gcd(c1u, c2i.unsigned_abs()) != 1 {
                    continue;
                }
                let nalg = self.setup.field.norm(c1, c2) as u128;
                let (alg_acc, cof_n) =
                    match factor_alg_known(nalg, c1u, c2i, self.fb, self.table) {
                        Some(x) => x,
                        None => continue,
                    };
                let extra_n = if cof_n == 1 {
                    Vec::new()
                } else {
                    if cof_n > max_cof_n || (near_fb && cands.len() >= 4) {
                        continue;
                    }
                    match factor_if_smooth_to(cof_n, max_child) {
                        Some(v) => v,
                        None => continue,
                    }
                };
                let m_div_q = match ui
                    .checked_mul(m1)
                    .and_then(|a| vi.checked_mul(m2).and_then(|b| a.checked_add(b)))
                {
                    Some(mv) if mv != 0 => mv,
                    _ => continue,
                };
                let mut m_abs = m_div_q.unsigned_abs();
                let qu = q as u128;
                let mut eq = 1u32;
                while m_abs.is_multiple_of(qu) {
                    m_abs /= qu;
                    eq += 1;
                }
                let (rat_acc, cof_m) = match smooth_and_sum(
                    m_abs,
                    &self.fb.rat_magic,
                    &self.table.rat_logs,
                    ell,
                    &mut scratch,
                ) {
                    Some(x) => x,
                    None => continue,
                };
                if cof_n == 1 && cof_m == 1 {
                    let rhs = log_v.add_mod(alg_acc, ell).sub_mod(rat_acc, ell);
                    let Some(inv_eq) = U256::from_u64(eq as u64).inv_mod(ell) else {
                        return Ok(None);
                    };
                    let lg = rhs.mul_mod(inv_eq, ell);
                    self.held.map_room(&mut self.rat_cache)?;
                    self.rat_cache.insert(q, lg);
                    return Ok(Some(lg));
                }
                if cof_m > max_cof_m || (near_fb && cands.len() >= 4) {
                    continue;
                }
                let extra_m = match factor_if_smooth_to(cof_m, max_child) {
                    Some(v) => v,
                    None => continue,
                };
                let max_p = extra_m
                    .iter()
                    .chain(extra_n.iter())
                    .map(|&(p, _)| p)
                    .max()
                    .unwrap_or(0);
                let n_children = extra_m.len() + extra_n.len();
                Self::push_cand(
                    &mut cands,
                    FallbackCand {
                        max_p,
                        n_children,
                        rat_acc,
                        alg_acc,
                        c1: c1u,
                        c2: c2i,
                        eq,
                        extra_m,
                        extra_n,
                    },
                );
            }
            if !near_fb {
                if !cands.is_empty()
                    && (cands.len() >= 4
                        || (u >= 3 && cands[0].max_p <= q / 2 && cands[0].n_children <= 2))
                {
                    break;
                }
            } else if u >= 256 && !cands.is_empty() {
                break;
            }
        }

        for cand in cands {
            let mut rat_acc = cand.rat_acc;
            let mut alg_acc = cand.alg_acc;
            let mut ok = true;
            for (pq, e) in cand.extra_m {
                if let Some(lg) = self.descend_rat(pq, depth - 1)? {
                    rat_acc = rat_acc.add_mod(mul_small_mod(lg, e as u64, ell), ell);
                } else {
                    ok = false;
                    break;
                }
            }
            if ok {
                for (pq, e) in cand.extra_n {
                    if let Some(inv_c2) = inv_mod_u64(cand.c2.rem_euclid(pq as i64) as u64, pq) {
                        let rho = mulmod_u64((pq - (cand.c1 % pq)) % pq, inv_c2, pq);
                        if let Some(lg) = self.descend_ideal(pq, rho, depth - 1)? {
                            alg_acc = alg_acc.add_mod(mul_small_mod(lg, e as u64, ell), ell);
                        } else {
                            ok = false;
                            break;
                        }
                    } else {
                        ok = false;
                        break;
                    }
                }
            }
            if ok {
                let rhs = log_v.add_mod(alg_acc, ell).sub_mod(rat_acc, ell);
                let Some(inv_eq) = U256::from_u64(cand.eq as u64).inv_mod(ell) else {
                    return Ok(None);
                };
                let lg = rhs.mul_mod(inv_eq, ell);
                self.held.map_room(&mut self.rat_cache)?;
                self.rat_cache.insert(q, lg);
                return Ok(Some(lg));
            }
        }
        self.held.set_room(&mut self.failed_rat)?;
        self.failed_rat.insert(q);
        Ok(None)
    }

    fn descend_ideal(&mut self, q: u64, rho: u64, depth: u32) -> Result<Option<U256>, EngineError> {
        if let Some(v) = self.get_ideal_log(q, rho) {
            return Ok(Some(v));
        }
        if depth == 0 || self.failed_ideal.contains(&(q, rho)) {
            return Ok(None);
        }
        let Some(log_v) = self.table.log_v else {
            return Ok(None);
        };
        let ell = self.table.ell;
        let qi = q as i128;

        let v_big = I256::from_i128(self.setup.v_coef);
        let t_big = I256::from_i128(self.setup.t_coef);
        let Some(m1_init) = v_big.mul_i128(-(rho as i128)).and_then(|p| p.sub(t_big)) else {
            return Ok(None);
        };
        let Some(m2_init) = v_big.mul_i128(qi) else {
            return Ok(None);
        };
        let t_mag = (self.setup.v_coef as f64)
            .hypot(self.setup.t_coef as f64)
            .max(1.0);
        let d_scale = (self.setup.field.d.unsigned_abs() as f64 / 4.0)
            .sqrt()
            .max(1.0);
        let qf = q as f64;
        let opt_c = (self.fb.b_rat as f64).powf(0.70);
        let target_c = (qf.sqrt() * opt_c).clamp(1.0, (1u64 << 42) as f64);
        let scale_m = (qf * t_mag / (target_c * target_c)).max(1.0);
        let Some(((mut b10, mut b11, mut m1), (mut b20, mut b21, mut m2))) =
            gauss_reduce_2d_weighted(
                (-(rho as i128), 1i128, m1_init),
                (qi, 0i128, m2_init),
                d_scale,
                scale_m,
            )
        else {
            return Ok(None);
        };
        if m2.unsigned_abs() > m1.unsigned_abs() {
            std::mem::swap(&mut b10, &mut b20);
            std::mem::swap(&mut b11, &mut b21);
            std::mem::swap(&mut m1, &mut m2);
        }
        let b1 = (b10, b11);
        let b2 = (b20, b21);

        let max_child = if q > self.fb.b_rat.saturating_mul(4) {
            ((q as f64) * 0.80).max(self.fb.b_rat as f64) as u64
        } else {
            (q - 1).max(self.fb.b_rat)
        };
        let mc = max_child as u128;
        let max_cof_n = mc.saturating_mul(mc).min(1u128 << 64);
        let max_cof_m = mc
            .saturating_mul(mc)
            .saturating_mul(mc)
            .min(1u128 << 76);

        let pbits = self.setup.p.bits();
        let vlim: usize = if pbits >= 144 {
            1024
        } else if pbits >= 112 {
            256
        } else {
            64
        };
        let line_len = 2 * vlim + 1;
        let mut sr = [0u8; 2049];
        let mut sa = [0u8; 2049];
        let mut rat_progs = LineProgs::build_rat(&self.mini, m1, m2, 0, vlim);
        let mut alg_progs = LineProgs::build_alg(&self.mini, b1, b2, q, vlim);

        let ulim: u64 = if pbits >= 176 {
            512
        } else if pbits >= 144 {
            256
        } else {
            96
        };
        let near_fb = q <= self.fb.b_rat.saturating_mul(4);
        let q_bits = (64 - q.leading_zeros()) as i32;
        let mut scratch = Vec::with_capacity(24);
        let mut cands: Vec<FallbackCand> = Vec::new();

        for u in 1..=ulim {
            sagebrush_interrupt::check();
            rat_progs.sieve_line(&mut sr[..line_len], u);
            alg_progs.sieve_line(&mut sa[..line_len], u);
            let ui = u as i128;
            let (top, cnt) = pick_top_v::<24>(
                &sr[..line_len],
                &sa[..line_len],
                ui,
                vlim,
                self.setup,
                b1,
                b2,
                m1,
                m2,
                q_bits,
            );
            for &(_, v) in &top[..cnt] {
                let vi = v as i128;
                let mut c1 = ui * b1.0 + vi * b2.0;
                let mut c2 = ui * b1.1 + vi * b2.1;
                if c1 == 0 || c2 == 0 {
                    continue;
                }
                if c1 < 0 {
                    c1 = -c1;
                    c2 = -c2;
                }
                if c1.unsigned_abs() >= (1u128 << 56) || c2.unsigned_abs() >= (1u128 << 56) {
                    continue;
                }
                let c1u = c1 as u64;
                let c2i = c2 as i64;
                if num_integer::gcd(c1u, c2i.unsigned_abs()) != 1 {
                    continue;
                }
                let nalg = self.setup.field.norm(c1, c2) as u128;
                let qu = q as u128;
                let mut eq = 0u32;
                let mut n_rem = nalg;
                while n_rem.is_multiple_of(qu) {
                    n_rem /= qu;
                    eq += 1;
                }
                if eq == 0 {
                    continue;
                }
                let (alg_acc, cof_n) =
                    match factor_alg_known(n_rem, c1u, c2i, self.fb, self.table) {
                        Some(x) => x,
                        None => continue,
                    };
                let extra_n = if cof_n == 1 {
                    Vec::new()
                } else {
                    if cof_n > max_cof_n || (near_fb && cands.len() >= 4) {
                        continue;
                    }
                    match factor_if_smooth_to(cof_n, max_child) {
                        Some(v) => v,
                        None => continue,
                    }
                };
                let m_val = match ui
                    .checked_mul(m1)
                    .and_then(|a| vi.checked_mul(m2).and_then(|b| a.checked_add(b)))
                {
                    Some(mv) if mv != 0 => mv,
                    _ => continue,
                };
                let (rat_acc, cof_m) = match smooth_and_sum(
                    m_val.unsigned_abs(),
                    &self.fb.rat_magic,
                    &self.table.rat_logs,
                    ell,
                    &mut scratch,
                ) {
                    Some(x) => x,
                    None => continue,
                };
                if cof_n == 1 && cof_m == 1 {
                    let rhs = rat_acc.sub_mod(log_v.add_mod(alg_acc, ell), ell);
                    let Some(inv_eq) = U256::from_u64(eq as u64).inv_mod(ell) else {
                        return Ok(None);
                    };
                    let lg = rhs.mul_mod(inv_eq, ell);
                    self.held.map_room(&mut self.ideal_cache)?;
                    self.ideal_cache.insert((q, rho), lg);
                    return Ok(Some(lg));
                }
                if cof_m > max_cof_m || (near_fb && cands.len() >= 4) {
                    continue;
                }
                let extra_m = match factor_if_smooth_to(cof_m, max_child) {
                    Some(v) => v,
                    None => continue,
                };
                let max_p = extra_m
                    .iter()
                    .chain(extra_n.iter())
                    .map(|&(p, _)| p)
                    .max()
                    .unwrap_or(0);
                let n_children = extra_m.len() + extra_n.len();
                Self::push_cand(
                    &mut cands,
                    FallbackCand {
                        max_p,
                        n_children,
                        rat_acc,
                        alg_acc,
                        c1: c1u,
                        c2: c2i,
                        eq,
                        extra_m,
                        extra_n,
                    },
                );
            }
            if !near_fb {
                if !cands.is_empty()
                    && (cands.len() >= 4
                        || (u >= 3 && cands[0].max_p <= q / 2 && cands[0].n_children <= 2))
                {
                    break;
                }
            } else if u >= 256 && !cands.is_empty() {
                break;
            }
        }

        for cand in cands {
            let mut rat_acc = cand.rat_acc;
            let mut alg_acc = cand.alg_acc;
            let mut ok = true;
            for (pq, e) in cand.extra_m {
                if let Some(lg) = self.descend_rat(pq, depth - 1)? {
                    rat_acc = rat_acc.add_mod(mul_small_mod(lg, e as u64, ell), ell);
                } else {
                    ok = false;
                    break;
                }
            }
            if ok {
                for (pq, e) in cand.extra_n {
                    if let Some(inv_c2) = inv_mod_u64(cand.c2.rem_euclid(pq as i64) as u64, pq) {
                        let r2 = mulmod_u64((pq - (cand.c1 % pq)) % pq, inv_c2, pq);
                        if let Some(lg) = self.descend_ideal(pq, r2, depth - 1)? {
                            alg_acc = alg_acc.add_mod(mul_small_mod(lg, e as u64, ell), ell);
                        } else {
                            ok = false;
                            break;
                        }
                    } else {
                        ok = false;
                        break;
                    }
                }
            }
            if ok {
                let rhs = rat_acc.sub_mod(log_v.add_mod(alg_acc, ell), ell);
                let Some(inv_eq) = U256::from_u64(cand.eq as u64).inv_mod(ell) else {
                    return Ok(None);
                };
                let lg = rhs.mul_mod(inv_eq, ell);
                self.held.map_room(&mut self.ideal_cache)?;
                self.ideal_cache.insert((q, rho), lg);
                return Ok(Some(lg));
            }
        }
        self.held.set_room(&mut self.failed_ideal)?;
        self.failed_ideal.insert((q, rho));
        Ok(None)
    }
}

/// Find `(k, log(target * g^k))` using medium-prime rational reconstruction +
/// special-`q` lattice descent.
#[allow(clippy::too_many_arguments)]
fn descend_ratio_special_q(
    target: U256,
    g: U256,
    p: U256,
    n: U256,
    setup: &Setup,
    table: &LogTable,
    fb: &FactorBase,
    max_tries: u64,
    require_nonzero_k_mod_ell: bool,
    held: &mut Held,
) -> Result<Option<(U256, U256)>, GsieveError> {
    if table.log_v.is_none() {
        return Ok(None);
    }
    let mark = held.used();
    let ell = table.ell;
    let sqrt_p = p.isqrt().max(U256::ONE);
    let med_bound = (fb.b_rat.saturating_mul(fb.b_rat)).clamp(1 << 20, 1 << 32);
    let max_cof: u128 = if p.bits() >= 176 { 1u128 << 76 } else { 1u128 << 64 };
    let seed = mix_seed(p, target, ell, g) ^ 0x5555_AAAA;
    let mut scratch = Vec::with_capacity(24);
    let mini = MiniSieveFB::build(fb, held)?;
    let mut mem_err: Option<EngineError> = None;
    let mut ctx = DescentCtx {
        setup,
        fb,
        table,
        mini,
        rat_cache: HashMap::new(),
        ideal_cache: HashMap::new(),
        failed_rat: HashSet::new(),
        failed_ideal: HashSet::new(),
        held,
    };

    let found = walk_mod_p(target, g, p, n, max_tries, seed, |k, u| {
        if require_nonzero_k_mod_ell && k.rem(ell).is_zero() {
            return None;
        }
        let candidate = rational_convergents(p, u, sqrt_p, |ri, ti| {
            let (sr, cr) = smooth_and_sum(ri, &fb.rat_magic, &table.rat_logs, ell, &mut scratch)?;
            if cr > max_cof {
                return None;
            }
            let (st, ct) = smooth_and_sum(ti, &fb.rat_magic, &table.rat_logs, ell, &mut scratch)?;
            if ct > max_cof {
                return None;
            }
            let (ex_r, ex_t) = if cr <= ct {
                let er = factor_if_smooth_to(cr, med_bound)?;
                let et = factor_if_smooth_to(ct, med_bound)?;
                (er, et)
            } else {
                let et = factor_if_smooth_to(ct, med_bound)?;
                let er = factor_if_smooth_to(cr, med_bound)?;
                (er, et)
            };
            Some((sr, st, ex_r, ex_t))
        });
        let (mut sr, mut st, ex_r, ex_t) = candidate?;
        sagebrush_interrupt::check_coarse();
        for (pq, e) in ex_r {
            match ctx.descend_rat(pq, 12) {
                Ok(Some(lg)) => sr = sr.add_mod(mul_small_mod(lg, e as u64, ell), ell),
                Ok(None) => return None,
                Err(err) => {
                    mem_err = Some(err);
                    return Some((U256::ZERO, U256::ZERO));
                }
            }
        }
        for (pq, e) in ex_t {
            match ctx.descend_rat(pq, 12) {
                Ok(Some(lg)) => st = st.add_mod(mul_small_mod(lg, e as u64, ell), ell),
                Ok(None) => return None,
                Err(err) => {
                    mem_err = Some(err);
                    return Some((U256::ZERO, U256::ZERO));
                }
            }
        }
        let sum_log = sr.sub_mod(st, ell);
        if require_nonzero_k_mod_ell && sum_log.is_zero() {
            return None;
        }
        Some((k, sum_log))
    });
    drop(ctx);
    held.settle(mark);
    if let Some(e) = mem_err {
        return Err(GsieveError::Memory(e));
    }
    Ok(found)
}

/// `log_g t (mod ell)` by fast continued-fraction rational reconstruction,
/// falling back to special-`q` lattice descent for larger primes.
#[allow(clippy::too_many_arguments)]
pub fn descend_log_mod_ell(
    t: impl Into<U256>,
    g: impl Into<U256>,
    p: impl Into<U256>,
    n: impl Into<U256>,
    setup: &Setup,
    table: &LogTable,
    fb: &FactorBase,
    max_tries: u64,
    held: &mut Held,
) -> Result<U256, GsieveError> {
    let (t, g, p, n) = (t.into(), g.into(), p.into(), n.into());
    let ell = table.ell;
    let seed = mix_seed(p, t, ell, g);

    // Stage 1: fast direct rational-reconstruction smoothing (ms up to ~115 bits).
    let direct_budget = if p.bits() > 136 {
        0
    } else if p.bits() > 116 {
        max_tries.min(1_000)
    } else {
        max_tries.min(12_000)
    };
    if direct_budget > 0 {
        if let Some((k, sum_log)) = find_smooth_ratio(
            t,
            g,
            p,
            n,
            ell,
            fb,
            &table.rat_logs,
            direct_budget,
            false,
            seed,
        ) {
            return Ok(sum_log.sub_mod(k.rem(ell), ell));
        }
    }

    // Stage 2: special-q lattice descent (handles 105..192+ bits).
    if let Some((k, sum_log)) =
        descend_ratio_special_q(t, g, p, n, setup, table, fb, max_tries.min(50_000), false, held)?
    {
        return Ok(sum_log.sub_mod(k.rem(ell), ell));
    }

    // Final fallback: extended direct smoothing.
    smooth_log_mod_ell(t, g, p, n, table, fb, max_tries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prng_distinct_seeds() {
        let mut r0 = SplitMix64::new(0);
        let mut r1 = SplitMix64::new(1);
        let mut r2 = SplitMix64::new(2);
        let mut r3 = SplitMix64::new(3);
        assert_ne!(r0.next_u64(), r1.next_u64());
        assert_ne!(r2.next_u64(), r3.next_u64());
    }
}
