//! Cache-blocked dual-side line sieve for relation collection.
//!
//! For each fixed `c1 in 1..=c1max`, both the rational side `M = c1*V - c2*T`
//! and the algebraic norm `N(c1 + c2*omega)` are sieved over
//! `c2 in -c2max..=c2max` (indexed as `pos = c2 + c2max` in `0..2*c2max+1`)
//! using paired `u8` log accumulators processed in L1-cache-sized blocks.
//!
//! Thresholds are evaluated per 64-entry sub-chunk so zero crossings of `M`
//! lower the threshold only inside the 64-entry window containing the crossing.
//! Survivors reaching both thresholds are confirmed by
//! [`super::relations::build_relation`], matching [`super::relations::collect_relations`]
//! exactly over the same range and factor base.

use super::factorbase::FactorBase;
use super::held::{bytes, Held};
use super::modarith::{inv_mod_u64, mulmod_u64};
use super::relations::{build_relation_lp_into, combine_partials, Relation, ROW_MAX};
use super::setup::{Field, Setup};
use sagebrush_ledger::EngineError;
use std::collections::HashMap;

/// Sieve block exponent: combined dual-side buffers occupy `1 << DEFAULT_L1_CACHE_BITS`
/// bytes (`15` = 32 KiB total, 16 KiB per side), fitting L1d across Apple Silicon,
/// x86-64, ARM64, and WASM hosts.
pub const DEFAULT_L1_CACHE_BITS: u32 = 15;

/// The block exponents accepted.  A block of one side has `1 << (bits - 1)`
/// cells, and bucket entries keep the offset in a cell in their low 16 bits,
/// so 17 is the largest.
pub const L1_CACHE_BITS: std::ops::RangeInclusive<u32> = 15..=17;

/// Sub-chunk width for piecewise thresholds and 16-byte SIMD-friendly scans.
const SUB_CHUNK: usize = 64;

/// A linear sieve progression `pos ≡ root (mod modulus)`, where `root` advances
/// by `kappa (mod modulus)` each time `c1` increments by 1.
#[derive(Clone, Copy)]
struct Gen {
    modulus: u64,
    kappa: u64,
    weight: u8,
}

/// A factor-base prime `q` dividing `T`: `T = q^b * tprime`, `q` not dividing `tprime`.
#[derive(Clone, Copy)]
struct QtPrime {
    q: u64,
    b: u32,
    qb: u64,
    tprime: i128,
    weight: u8,
}

/// An algebraic prime-power root `rho_k mod q^k` where `q | rho_k` (only occurs
/// for the handful of primes dividing `f0` when `f1 = 1`, or ramified `q | r`).
/// Writing `rho_k = q^vr * rprime` (`q` not dividing `rprime`, or `rho_k == 0`):
/// * if `rho_k == 0`: hits all `c2` iff `q^k | c1`,
/// * else if `q^vr | c1`: `c2 ≡ -(c1 / q^vr) * rprime^{-1} (mod q^{k - vr})`.
#[derive(Clone, Copy)]
struct QaZeroRoot {
    /// Modulus `q^k` (for `rho_k == 0`), or `q^vr` (divisibility condition on `c1`).
    c1_div: u64,
    /// Shifted modulus `q^{k - vr}` (`0` when `rho_k == 0`, meaning uniform hit).
    shift_mod: u64,
    /// `-rprime^{-1} mod shift_mod` (valid when `shift_mod > 0`).
    neg_inv: u64,
    weight: u8,
}

/// Rounded scaled binary log of `q`, at least 1.
#[inline]
fn log2_weight(q: u64, scale: f64) -> u8 {
    ((q as f64).log2() * scale).round().clamp(1.0, 255.0) as u8
}

/// Lower bound on `log2(v)` for `v >= 1`, accurate within 0.09 bits, with zero
/// `libm` calls. Uses IEEE-754 exponent plus a 16-entry mantissa LUT.
#[inline]
fn fast_log2_lower(v: u128) -> f64 {
    const MANT_LUT: [f64; 16] = [
        0.0,
        0.0874628412503394,
        0.16992500144231237,
        0.247_927_513_443_585_5,
        0.32192809488736235,
        0.39231742277876027,
        0.45943161863729725,
        0.5235619560570128,
        0.5849625007211562,
        0.6438561897747247,
        0.7004397181410922,
        0.7548875021634687,
        0.8073549220576041,
        0.8579809951275721,
        0.9068905956085185,
        0.9541963103868752,
    ];
    if v <= 1 {
        return 0.0;
    }
    let bits = (v as f64).to_bits();
    let exp = ((bits >> 52) & 0x7FF) as i32 - 1023;
    let mant_idx = ((bits >> 48) & 0xF) as usize;
    exp as f64 + MANT_LUT[mant_idx]
}

/// Choose log scale and exact per-bit rounding under-approximation bound over
/// `primes`, maximizing `scale - max_under` while ensuring accumulated weights
/// never overflow `u8` for values up to `max_val`.
fn choose_scale_and_under(primes: &[u64], max_val: u128) -> (f64, f64) {
    let maxlog = (max_val.max(2) as f64).log2().max(1.0);
    let qmax_log = primes
        .last()
        .map(|&q| (q as f64).log2())
        .unwrap_or(1.0)
        .max(1.0);
    let max_scale = (242.0 / maxlog).min(242.0 / qmax_log).max(0.5);

    let eval = |scale: f64| -> (bool, f64, f64) {
        let mut max_over = 0.0f64;
        let mut max_under = 0.0f64;
        for &q in primes {
            let lq = (q as f64).log2();
            let w = log2_weight(q, scale) as f64;
            let diff = w - scale * lq;
            if diff > 0.0 {
                max_over = max_over.max(diff / lq);
            } else if diff < 0.0 {
                max_under = max_under.max((-diff) / lq);
            }
        }
        ((scale + max_over) * maxlog <= 253.0, max_over, max_under)
    };

    // Sample candidate scales near max_scale (favoring values just below integers
    // where q=2 has zero under-approximation) to maximize effective slope.
    let mut best_scale = 1.0f64;
    let mut best_under = 0.5f64;
    let mut best_eff = -1.0f64;
    let steps = 40usize;
    let lo = (max_scale - 1.2).max(0.5);
    for i in 0..=steps {
        let s = lo + (max_scale - lo) * (i as f64 / steps as f64);
        let (ok, _, under) = eval(s);
        if ok && (s - under) > best_eff {
            best_eff = s - under;
            best_scale = s;
            best_under = under;
        }
    }
    if best_eff > 0.0 {
        return (best_scale, best_under);
    }
    let (_, _, under) = eval(lo);
    (lo, under)
}

/// Modular addition `a + b mod m` for `a, b < m <= u64::MAX`, overflow-free.
#[inline]
fn add_mod_u64(a: u64, b: u64, m: u64) -> u64 {
    let gap = m - b;
    if a >= gap { a - gap } else { a + b }
}

/// Build rational-side sieve entries split into `small` (`m <= line_len`),
/// `huge` (`m > line_len`), and `q | T` special primes.
fn build_rat_entries(
    setup: &Setup,
    fb: &FactorBase,
    max_mod: u128,
    line_len: u64,
    scale: f64,
    held: &mut Held,
) -> Result<(Vec<Gen>, Vec<Gen>, Vec<QtPrime>), EngineError> {
    let t = setup.t_coef;
    let v = setup.v_coef;
    let max_mod = max_mod.min(1u128 << 62);
    let mut small = Vec::new();
    let mut huge = Vec::new();
    let mut qts = Vec::new();

    for &q in &fb.rational {
        let mut tt = t.unsigned_abs();
        let mut b = 0u32;
        let mut qb: u128 = 1;
        let qu = q as u128;
        while tt.is_multiple_of(qu) {
            tt /= qu;
            b += 1;
            qb *= qu;
        }
        let weight = log2_weight(q, scale);

        if b == 0 {
            let mut qk = qu;
            while qk <= max_mod {
                let m = qk as u64;
                let tr = t.rem_euclid(qk as i128) as u64;
                let vr = v.rem_euclid(qk as i128) as u64;
                let inv = inv_mod_u64(tr, m).expect("q does not divide T");
                let kappa = mulmod_u64(vr, inv, m);
                let g = Gen {
                    modulus: m,
                    kappa,
                    weight,
                };
                if m <= line_len {
                    held.push(&mut small, g)?;
                } else {
                    held.push(&mut huge, g)?;
                }
                qk = match qk.checked_mul(qu) {
                    Some(x) => x,
                    None => break,
                };
            }
        } else if qb <= (1u128 << 62) {
            held.push(&mut qts, QtPrime { q, b, qb: qb as u64, tprime: t / qb as i128, weight })?;
        }
    }
    Ok((small, huge, qts))
}

/// Hensel-lift a simple root `rho` of `f(x) = x^2 + f1*x + f0 ≡ 0 (mod q^k)` to
/// `mod q^{k+1}`. Caller guarantees `q` does not divide `2*rho + f1`.
fn hensel_lift_root(field: &Field, q: u64, qk: u64, qk1: u64, rho: u64) -> u64 {
    let r128 = rho as i128;
    let fval = r128 * r128 + (field.f1 as i128) * r128 + (field.f0 as i128);
    // fval is divisible by qk
    let q_rem = (fval / qk as i128).rem_euclid(q as i128) as u64;
    let deriv = (2 * r128 + field.f1 as i128).rem_euclid(q as i128) as u64;
    let inv_d = inv_mod_u64(deriv, q).expect("simple root has invertible derivative");
    let step = mulmod_u64((q - q_rem) % q, inv_d, q);
    (rho + step * qk) % qk1
}

/// Build algebraic-side sieve entries for `N(c1 + c2*omega)` split into `small`,
/// `huge`, and `rho ≡ 0 (mod q)` special roots.
fn build_alg_entries(
    setup: &Setup,
    fb: &FactorBase,
    max_mod: u128,
    line_len: u64,
    scale: f64,
    held: &mut Held,
) -> Result<(Vec<Gen>, Vec<Gen>, Vec<QaZeroRoot>), EngineError> {
    let field = &setup.field;
    let max_mod = max_mod.min(1u128 << 62);
    let mut small = Vec::new();
    let mut huge = Vec::new();
    let mut zeros = Vec::new();

    for ap in &fb.alg_primes {
        let q = ap.magic.q;
        let qu = q as u128;
        let weight = log2_weight(q, scale);
        let roots: &[u64] = if ap.n_roots == 2 {
            &[ap.rho0, ap.rho1]
        } else {
            &[ap.rho0]
        };
        let is_split = ap.n_roots == 2;

        for &rho1 in roots {
            let mut qk = qu;
            let mut rho = rho1;
            loop {
                if qk > max_mod {
                    break;
                }
                let m = qk as u64;
                if rho % q != 0 {
                    // c1 + c2*rho ≡ 0 (mod m) => c2 ≡ c1 * (-rho^{-1}) (mod m)
                    let inv = inv_mod_u64(rho, m).expect("q does not divide rho");
                    let kappa = if inv == 0 { 0 } else { m - inv };
                    let g = Gen {
                        modulus: m,
                        kappa,
                        weight,
                    };
                    if m <= line_len {
                        held.push(&mut small, g)?;
                    } else {
                        held.push(&mut huge, g)?;
                    }
                } else if rho == 0 {
                    held.push(&mut zeros, QaZeroRoot { c1_div: m, shift_mod: 0, neg_inv: 0, weight })?;
                } else {
                    // rho = q^vr * rprime with q not dividing rprime
                    let mut rr = rho;
                    let mut qvr = 1u64;
                    while rr.is_multiple_of(q) {
                        rr /= q;
                        qvr *= q;
                    }
                    let shift_mod = m / qvr;
                    let inv = inv_mod_u64(rr % shift_mod, shift_mod)
                        .expect("q does not divide rprime");
                    let neg_inv = if inv == 0 { 0 } else { shift_mod - inv };
                    held.push(&mut zeros, QaZeroRoot { c1_div: qvr, shift_mod, neg_inv, weight })?;
                }

                // Ramified primes have v_q(N) <= 1 for coprime (c1, c2).
                if !is_split {
                    break;
                }
                let next_qk = match qk.checked_mul(qu) {
                    Some(x) if x <= max_mod => x,
                    _ => break,
                };
                rho = hensel_lift_root(field, q, m, next_qk as u64, rho);
                qk = next_qk;
            }
        }
    }
    Ok((small, huge, zeros))
}

/// Add `weight` at every position in `region` starting at `offset` with stride
/// `modulus`, and return the starting offset in the next block (`offset - len`).
/// Zero modulo divisions across blocks.
#[inline]
fn sieve_one_inc(region: &mut [u8], modulus: u64, offset: u64, weight: u8) -> u64 {
    let len = region.len() as u64;
    if offset >= len {
        return offset - len;
    }
    let step = modulus as usize;
    let len_u = region.len();
    let mut idx = offset as usize;
    if step <= len_u / 4 {
        let step2 = step * 2;
        let step3 = step * 3;
        let step4 = step * 4;
        while idx + step4 <= len_u {
            region[idx] = region[idx].wrapping_add(weight);
            region[idx + step] = region[idx + step].wrapping_add(weight);
            region[idx + step2] = region[idx + step2].wrapping_add(weight);
            region[idx + step3] = region[idx + step3].wrapping_add(weight);
            idx += step4;
        }
    }
    while idx < len_u {
        region[idx] = region[idx].wrapping_add(weight);
        idx += step;
    }
    (idx as u64) - len
}

/// Fill `region` with a repeating 16-byte tile (SIMD-friendly on ARM64/x86/WASM).
#[inline]
fn fill_tile16(region: &mut [u8], tile: &[u8; 16]) {
    let (chunks, rem) = region.as_chunks_mut::<16>();
    for c in chunks {
        *c = *tile;
    }
    if !rem.is_empty() {
        rem.copy_from_slice(&tile[..rem.len()]);
    }
}

/// Add `weight` at every position in `region` (`blk_start..blk_start+region.len()`)
/// congruent to `root (mod modulus)` (used for rare `q | T` / `rho ≡ 0` progressions).
#[inline]
fn sieve_one(region: &mut [u8], blk_start: u64, modulus: u64, root: u64, weight: u8) {
    let m = modulus;
    let delta = if blk_start == 0 {
        root
    } else {
        let rem = blk_start % m;
        if root >= rem {
            root - rem
        } else {
            m - (rem - root)
        }
    };
    let _ = sieve_one_inc(region, m, delta, weight);
}

/// Minimum `|M|` on `[c2_lo, c2_hi]` for `M = c1v - c2 * t`.
#[inline]
fn min_abs_rat(c1v: i128, t: i128, c2_lo: i64, c2_hi: i64) -> u128 {
    let m_lo = c1v - (c2_lo as i128) * t;
    let m_hi = c1v - (c2_hi as i128) * t;
    if (m_lo < 0) != (m_hi < 0) || m_lo == 0 || m_hi == 0 {
        1
    } else {
        m_lo.unsigned_abs().min(m_hi.unsigned_abs()).max(1)
    }
}

/// Minimum `N(c1 + c2*omega)` on `[c2_lo, c2_hi]` for fixed `c1 >= 1`.
#[inline]
fn min_alg_norm(field: &Field, c1: u64, c2_lo: i64, c2_hi: i64) -> u128 {
    let c1i = c1 as i128;
    let mut best = field
        .norm(c1i, c2_lo as i128)
        .min(field.norm(c1i, c2_hi as i128));
    // Vertex of the convex quadratic in c2:
    // even_d: c2* = 0; !even_d: c2* = c1 / (2*f0).
    let vertex = if field.even_d {
        0i64
    } else {
        (c1 / (2 * field.f0 as u64)) as i64
    };
    for cand in [vertex, vertex + 1] {
        if cand > c2_lo && cand < c2_hi {
            best = best.min(field.norm(c1i, cand as i128));
        }
    }
    best.max(1) as u128
}

#[inline]
fn subchunk_threshold(
    min_val: u128,
    scale: f64,
    under_per_bit: f64,
    uniform: u32,
    slack: f64,
) -> u8 {
    let l2 = fast_log2_lower(min_val);
    let thr = (scale - under_per_bit) * l2 - slack - uniform as f64;
    if thr <= 0.0 {
        0
    } else if thr >= 255.0 {
        255
    } else {
        thr as u8
    }
}

/// Compact partial-relation pivot stored by coordinates (zero per-partial heap allocation).
struct PartialRec {
    c1: u64,
    c2: i64,
    weight: u16,
}

/// The relations kept, and the partial relations waiting for a second one
/// with the same large prime.
struct Found {
    rows: Vec<Relation>,
    partials: HashMap<u64, PartialRec>,
    cand_row: Relation,
    other_row: Relation,
    comb: Relation,
    /// the bytes charged for the rows kept
    kept: u64,
}

impl Found {
    fn keep(&mut self, row: &[(usize, i64)], held: &mut Held) -> Result<(), EngineError> {
        let row = held.copy(row)?;
        self.kept += bytes::<(usize, i64)>(row.capacity());
        held.push(&mut self.rows, row)
    }

    /// The pair `(c1, c2)` reached both thresholds: keep its relation if it
    /// is one, or combine it with the partial relation of its large prime.
    #[inline(never)]
    fn candidate(&mut self, setup: &Setup, fb: &FactorBase, c1: u64, c2: i64, lp_bound: u64, held: &mut Held) -> Result<(), EngineError> {
        match build_relation_lp_into(setup, fb, c1, c2, lp_bound, &mut self.cand_row) {
            None => {}
            Some(None) => {
                let row = std::mem::take(&mut self.cand_row);
                self.keep(&row, held)?;
                self.cand_row = row;
            }
            Some(Some(lp)) => {
                let w = self.cand_row.len().min(u16::MAX as usize) as u16;
                if let Some(first) = self.partials.get_mut(&lp) {
                    let (f1, f2) = (first.c1, first.c2);
                    if w < first.weight {
                        *first = PartialRec { c1, c2, weight: w };
                    }
                    if build_relation_lp_into(setup, fb, f1, f2, lp_bound, &mut self.other_row) == Some(Some(lp)) {
                        combine_partials(&self.cand_row, &self.other_row, &mut self.comb);
                        if !self.comb.is_empty() {
                            let row = std::mem::take(&mut self.comb);
                            self.keep(&row, held)?;
                            self.comb = row;
                        }
                    }
                } else {
                    held.map_room(&mut self.partials)?;
                    self.partials.insert(lp, PartialRec { c1, c2, weight: w });
                }
            }
        }
        Ok(())
    }
}

/// The three tiers of one side's progressions:
///  1) tile:   powers of 2 <= 16 (folded into 16-byte init tile)
///  2) med:    modulus < block_len (hits every block >= 1 time -> sieve_one_inc)
///  3) bucket: block_len <= modulus <= line_len (at most 1 hit/block -> per-block buckets)
fn tiers(all: Vec<Gen>, block_len: usize, num_blocks: usize, held: &mut Held) -> Result<(Vec<Gen>, Vec<Gen>, Vec<Gen>), EngineError> {
    let is_tile = |g: &Gen| g.modulus <= 16 && g.modulus.is_power_of_two();
    let is_small = |g: &Gen| g.modulus < block_len as u64 || num_blocks <= 1;
    let n_tile = all.iter().filter(|g| is_tile(g)).count();
    let n_small = all.iter().filter(|g| !is_tile(g) && is_small(g)).count();
    let (mut tile, mut small, mut buck) = (held.vec(n_tile)?, held.vec(n_small)?, held.vec(all.len() - n_tile - n_small)?);
    for &g in &all {
        if is_tile(&g) {
            tile.push(g);
        } else if is_small(&g) {
            small.push(g);
        } else {
            buck.push(g);
        }
    }
    held.drop_vec(all);
    Ok((tile, small, buck))
}

/// The progressions' running roots, shifted by +c2max so `pos = c2 + c2max in 0..line_len`.
fn start_roots(gens: &[Gen], c2max: u64, held: &mut Held) -> Result<Vec<u64>, EngineError> {
    let mut roots = held.vec(gens.len())?;
    roots.extend(gens.iter().map(|g| c2max % g.modulus));
    Ok(roots)
}

/// Fill and accumulate one L1-sized dual-side block (never inlined, for wasm tier-up).
#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn accumulate_block(
    reg_r: &mut [u8],
    reg_a: &mut [u8],
    r_tile: &[u8; 16],
    a_tile: &[u8; 16],
    blk_start: u64,
    blk_end: u64,
    small_rat: &[Gen],
    pos_sr: &mut [u64],
    rat_bucket: &[u32],
    qt_progs: &[(u64, u64, u8)],
    extra_rat: &[(u64, u8)],
    small_alg: &[Gen],
    pos_sa: &mut [u64],
    alg_bucket: &[u32],
    qa_progs: &[(u64, u64, u8)],
    extra_alg: &[(u64, u8)],
) {
    fill_tile16(reg_r, r_tile);
    fill_tile16(reg_a, a_tile);

    for (g, p) in small_rat.iter().zip(pos_sr.iter_mut()) {
        *p = sieve_one_inc(reg_r, g.modulus, *p, g.weight);
    }
    for &packed in rat_bucket {
        let idx = (packed & 0xFFFF) as usize;
        let w = (packed >> 16) as u8;
        reg_r[idx] = reg_r[idx].wrapping_add(w);
    }
    for &(m, root, w) in qt_progs {
        sieve_one(reg_r, blk_start, m, root, w);
    }
    for &(pos, w) in extra_rat {
        if pos >= blk_start && pos < blk_end {
            let idx = (pos - blk_start) as usize;
            reg_r[idx] = reg_r[idx].wrapping_add(w);
        }
    }

    for (g, p) in small_alg.iter().zip(pos_sa.iter_mut()) {
        *p = sieve_one_inc(reg_a, g.modulus, *p, g.weight);
    }
    for &packed in alg_bucket {
        let idx = (packed & 0xFFFF) as usize;
        let w = (packed >> 16) as u8;
        reg_a[idx] = reg_a[idx].wrapping_add(w);
    }
    for &(m, root, w) in qa_progs {
        sieve_one(reg_a, blk_start, m, root, w);
    }
    for &(pos, w) in extra_alg {
        if pos >= blk_start && pos < blk_end {
            let idx = (pos - blk_start) as usize;
            reg_a[idx] = reg_a[idx].wrapping_add(w);
        }
    }
}

/// Scan one dual-side block in 64-entry sub-chunks (never inlined, for wasm tier-up).
#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn scan_block(
    reg_r: &[u8],
    reg_a: &[u8],
    blk_start: u64,
    c1: u64,
    c1v: i128,
    t: i128,
    c2m: i64,
    scale_rat: f64,
    eff_under_rat: f64,
    uniform_rat: u32,
    slack_rat: f64,
    scale_alg: f64,
    eff_under_alg: f64,
    uniform_alg: u32,
    slack_alg: f64,
    setup: &Setup,
    fb: &FactorBase,
    lp_bound: u64,
    target: usize,
    found: &mut Found,
    held: &mut Held,
) -> Result<bool, EngineError> {
    let cur_len = reg_r.len();
    let mut sub_off = 0usize;
    while sub_off < cur_len {
        let sub_end = (sub_off + SUB_CHUNK).min(cur_len);
        let c2_lo = (blk_start + sub_off as u64) as i64 - c2m;
        let c2_hi = (blk_start + sub_end as u64 - 1) as i64 - c2m;

        let thr_r = subchunk_threshold(
            min_abs_rat(c1v, t, c2_lo, c2_hi),
            scale_rat,
            eff_under_rat,
            uniform_rat,
            slack_rat,
        );
        let thr_a = subchunk_threshold(
            min_alg_norm(&setup.field, c1, c2_lo, c2_hi),
            scale_alg,
            eff_under_alg,
            uniform_alg,
            slack_alg,
        );

        macro_rules! hit {
            ($pos:expr) => {
                let c2 = (blk_start + $pos as u64) as i64 - c2m;
                if c2 != 0 {
                    found.candidate(setup, fb, c1, c2, lp_bound, held)?;
                    if found.rows.len() >= target {
                        return Ok(true);
                    }
                }
            };
        }
        let mut i = sub_off;
        while i + 16 <= sub_end {
            let rc = &reg_r[i..i + 16];
            let ac = &reg_a[i..i + 16];
            let mut any = false;
            for k in 0..16 {
                any |= (rc[k] >= thr_r) & (ac[k] >= thr_a);
            }
            if any {
                for k in 0..16 {
                    if rc[k] >= thr_r && ac[k] >= thr_a {
                        hit!(i + k);
                    }
                }
            }
            i += 16;
        }
        while i < sub_end {
            if reg_r[i] >= thr_r && reg_a[i] >= thr_a {
                hit!(i);
            }
            i += 1;
        }
        sub_off = sub_end;
    }
    Ok(false)
}

/// Dual-side block-sieved relation collection with combined L1 buffer size `1 << b_bits`
/// bytes and optional rational 1-large-prime bound `lp_bound` (`0` = exact smooth).
#[allow(clippy::too_many_arguments)]
fn sieve_impl(
    setup: &Setup,
    fb: &FactorBase,
    c1max: u64,
    c2max: u64,
    target: usize,
    lp_bound: u64,
    b_bits: u32,
    held: &mut Held,
) -> Result<Vec<Relation>, EngineError> {
    if c1max == 0 || c2max == 0 || target == 0 {
        return Ok(Vec::new());
    }
    // (everything charged from here on but the rows kept is freed on return)
    let mark = held.used();
    let t = setup.t_coef;
    let v = setup.v_coef;
    let c2m = c2max as i64;
    let line_len = 2 * c2max + 1;

    // Upper bound on |M| over c1 in [1, c1max], c2 in [-c2max, c2max].
    let corner_m = |c1: i128, c2: i128| (c1 * v - c2 * t).unsigned_abs();
    let maxm = corner_m(1, -c2m as i128)
        .max(corner_m(1, c2m as i128))
        .max(corner_m(c1max as i128, -c2m as i128))
        .max(corner_m(c1max as i128, c2m as i128))
        .max(2);

    // Upper bound on N(c1 + c2*omega) over the same box.
    let corner_n = |c1: i128, c2: i128| setup.field.norm(c1, c2) as u128;
    let max_nalg = corner_n(1, -c2m as i128)
        .max(corner_n(1, c2m as i128))
        .max(corner_n(c1max as i128, -c2m as i128))
        .max(corner_n(c1max as i128, c2m as i128))
        .max(2);

    let (scale_rat, under_rat) = choose_scale_and_under(&fb.rational, maxm);
    let mut alg_q_list: Vec<u64> = held.vec(fb.alg_primes.len())?;
    alg_q_list.extend(fb.alg_primes.iter().map(|ap| ap.magic.q));
    let (scale_alg, under_alg) = choose_scale_and_under(&alg_q_list, max_nalg);
    held.drop_vec(alg_q_list);

    let lp_active = lp_bound > fb.b_rat;
    // Exact-smooth mode (`!lp_active`) applies the strict worst-case per-bit
    // rounding margin; 1-LP mode (`lp_active`) applies a tight ~3-bit rounding
    // margin to limit false-positive trial divisions.
    let (eff_under_rat, slack_rat, eff_under_alg, slack_alg) = if lp_active {
        (
            0.0,
            scale_rat * (lp_bound as f64).log2() + 3.0 * scale_rat + 2.5,
            0.0,
            2.5 * scale_alg + 2.5,
        )
    } else {
        (under_rat, 2.5, under_alg, 2.5)
    };
    let mut found = Found {
        rows: Vec::new(),
        partials: HashMap::new(),
        cand_row: Vec::with_capacity(ROW_MAX),
        other_row: Vec::with_capacity(ROW_MAX),
        comb: Vec::with_capacity(2 * ROW_MAX),
        kept: 0,
    };

    // In 1-LP mode, cap sieved prime powers at `line_len` (eliminates tens of
    // thousands of huge q^k progressions that almost never hit 0..line_len).
    // In exact-smooth mode (`lp_bound == 0`), keep all q^k <= maxm for exact
    // set equivalence with `collect_relations`.
    let rat_mod_cap = if lp_active { line_len as u128 } else { maxm };
    let alg_mod_cap = if lp_active { line_len as u128 } else { max_nalg };
    let (all_sr, huge_rat, qts) = build_rat_entries(setup, fb, rat_mod_cap, line_len, scale_rat, held)?;
    let (all_sa, huge_alg, qa_zeros) = build_alg_entries(setup, fb, alg_mod_cap, line_len, scale_alg, held)?;

    // Each side uses half the L1 budget so the pair stays L1-resident.
    // block_len is a power of two >= 16, so 16-byte tiles align on every block.
    let blk_shift: u32 = b_bits - 1;
    let block_len: usize = 1usize << blk_shift;
    let blk_mask: u64 = (block_len as u64) - 1;
    let num_blocks: usize = (line_len as usize).div_ceil(block_len);

    let (tile_rat, small_rat, buck_rat) = tiers(all_sr, block_len, num_blocks, held)?;
    let (tile_alg, small_alg, buck_alg) = tiers(all_sa, block_len, num_blocks, held)?;

    let mut acc_rat = held.filled(0u8, block_len)?;
    let mut acc_alg = held.filled(0u8, block_len)?;

    let mut roots_tr = start_roots(&tile_rat, c2max, held)?;
    let mut roots_ta = start_roots(&tile_alg, c2max, held)?;
    let mut roots_sr = start_roots(&small_rat, c2max, held)?;
    let mut roots_br = start_roots(&buck_rat, c2max, held)?;
    let mut roots_hr = start_roots(&huge_rat, c2max, held)?;
    let mut roots_sa = start_roots(&small_alg, c2max, held)?;
    let mut roots_ba = start_roots(&buck_alg, c2max, held)?;
    let mut roots_ha = start_roots(&huge_alg, c2max, held)?;

    // Per-block incremental offsets for `med` progressions (division-free across blocks).
    let mut pos_sr = held.filled(0u64, small_rat.len())?;
    let mut pos_sa = held.filled(0u64, small_alg.len())?;

    // Per-block packed hit buckets `(offset_u16 | (weight << 16))` for `bucket` progressions.
    let mut rat_buckets: Vec<Vec<u32>> = held.filled(Vec::new(), if buck_rat.is_empty() { 0 } else { num_blocks })?;
    let mut alg_buckets: Vec<Vec<u32>> = held.filled(Vec::new(), if buck_alg.is_empty() { 0 } else { num_blocks })?;

    let mut qt_progs: Vec<(u64, u64, u8)> = Vec::new();
    let mut qa_progs: Vec<(u64, u64, u8)> = Vec::new();
    let mut extra_rat: Vec<(u64, u8)> = Vec::new();
    let mut extra_alg: Vec<(u64, u8)> = Vec::new();

    let max_qt_mod = rat_mod_cap.min(1u128 << 62);

    'outer: for c1 in 1..=c1max {
        if num_blocks >= 16 || (num_blocks > 1 && c1 & 7 == 1) {
            sagebrush_interrupt::check_coarse();
        } else {
            sagebrush_interrupt::check();
        }
        // Advance tile progressions and build the 16-byte init tiles for this row.
        let mut r_tile = [0u8; 16];
        for (r, g) in roots_tr.iter_mut().zip(tile_rat.iter()) {
            let nr = add_mod_u64(*r, g.kappa, g.modulus);
            *r = nr;
            let step = g.modulus as usize;
            let mut idx = nr as usize;
            while idx < 16 {
                r_tile[idx] = r_tile[idx].wrapping_add(g.weight);
                idx += step;
            }
        }
        let mut a_tile = [0u8; 16];
        for (r, g) in roots_ta.iter_mut().zip(tile_alg.iter()) {
            let nr = add_mod_u64(*r, g.kappa, g.modulus);
            *r = nr;
            let step = g.modulus as usize;
            let mut idx = nr as usize;
            while idx < 16 {
                a_tile[idx] = a_tile[idx].wrapping_add(g.weight);
                idx += step;
            }
        }

        // Advance small progressions and copy initial block-0 offsets.
        for ((r, p), g) in roots_sr
            .iter_mut()
            .zip(pos_sr.iter_mut())
            .zip(small_rat.iter())
        {
            let nr = add_mod_u64(*r, g.kappa, g.modulus);
            *r = nr;
            *p = nr;
        }
        for ((r, p), g) in roots_sa
            .iter_mut()
            .zip(pos_sa.iter_mut())
            .zip(small_alg.iter())
        {
            let nr = add_mod_u64(*r, g.kappa, g.modulus);
            *r = nr;
            *p = nr;
        }

        // Advance bucketed progressions (m >= block_len) and scatter hits into per-block buckets.
        if !buck_rat.is_empty() {
            for b in &mut rat_buckets {
                b.clear();
            }
            for (r, g) in roots_br.iter_mut().zip(buck_rat.iter()) {
                let mut pos = add_mod_u64(*r, g.kappa, g.modulus);
                *r = pos;
                let w_hi = (g.weight as u32) << 16;
                while pos < line_len {
                    let bucket = &mut rat_buckets[(pos >> blk_shift) as usize];
                    held.room(bucket)?;
                    bucket.push(((pos & blk_mask) as u32) | w_hi);
                    pos += g.modulus;
                }
            }
        }
        if !buck_alg.is_empty() {
            for b in &mut alg_buckets {
                b.clear();
            }
            for (r, g) in roots_ba.iter_mut().zip(buck_alg.iter()) {
                let mut pos = add_mod_u64(*r, g.kappa, g.modulus);
                *r = pos;
                let w_hi = (g.weight as u32) << 16;
                while pos < line_len {
                    let bucket = &mut alg_buckets[(pos >> blk_shift) as usize];
                    held.room(bucket)?;
                    bucket.push(((pos & blk_mask) as u32) | w_hi);
                    pos += g.modulus;
                }
            }
        }

        // Advance huge progressions; record only the rare ones hitting 0..line_len.
        extra_rat.clear();
        for (r, g) in roots_hr.iter_mut().zip(huge_rat.iter()) {
            let nr = add_mod_u64(*r, g.kappa, g.modulus);
            *r = nr;
            if nr < line_len {
                held.push(&mut extra_rat, (nr, g.weight))?;
            }
        }
        extra_alg.clear();
        for (r, g) in roots_ha.iter_mut().zip(huge_alg.iter()) {
            let nr = add_mod_u64(*r, g.kappa, g.modulus);
            *r = nr;
            if nr < line_len {
                held.push(&mut extra_alg, (nr, g.weight))?;
            }
        }

        // q | T special primes on the rational side.
        let mut uniform_rat: u32 = 0;
        qt_progs.clear();
        for qt in &qts {
            let mut cc = c1;
            let mut a = 0u32;
            while cc.is_multiple_of(qt.q) {
                cc /= qt.q;
                a += 1;
            }
            uniform_rat += a.min(qt.b) * qt.weight as u32;
            if a >= qt.b {
                let c1_shift = (c1 / qt.qb) as i128;
                let mut qj: u128 = qt.q as u128;
                while qj <= max_qt_mod && qj.saturating_mul(qt.qb as u128) <= maxm {
                    let m = qj as u64;
                    let tr = qt.tprime.rem_euclid(qj as i128) as u64;
                    let cr = (c1_shift * v).rem_euclid(qj as i128) as u64;
                    if let Some(inv) = inv_mod_u64(tr, m) {
                        let c2_root = mulmod_u64(cr, inv, m);
                        let pos_root = add_mod_u64(c2_root, c2max % m, m);
                        if m <= line_len {
                            held.push(&mut qt_progs, (m, pos_root, qt.weight))?;
                        } else if pos_root < line_len {
                            held.push(&mut extra_rat, (pos_root, qt.weight))?;
                        }
                    }
                    qj = match qj.checked_mul(qt.q as u128) {
                        Some(x) => x,
                        None => break,
                    };
                }
            }
        }

        // rho ≡ 0 (mod q) special roots on the algebraic side.
        let mut uniform_alg: u32 = 0;
        qa_progs.clear();
        for qa in &qa_zeros {
            if !c1.is_multiple_of(qa.c1_div) {
                continue;
            }
            if qa.shift_mod == 0 {
                uniform_alg += qa.weight as u32;
            } else {
                let m = qa.shift_mod;
                let c1_shift = (c1 / qa.c1_div) % m;
                let c2_root = mulmod_u64(c1_shift, qa.neg_inv, m);
                let pos_root = add_mod_u64(c2_root, c2max % m, m);
                if m <= line_len {
                    held.push(&mut qa_progs, (m, pos_root, qa.weight))?;
                } else if pos_root < line_len {
                    held.push(&mut extra_alg, (pos_root, qa.weight))?;
                }
            }
        }

        let c1v = (c1 as i128) * v;
        let mut blk_start = 0u64;
        let mut blk_idx = 0usize;
        while blk_start < line_len {
            sagebrush_interrupt::check();
            let blk_end = (blk_start + block_len as u64).min(line_len);
            let cur_len = (blk_end - blk_start) as usize;
            let reg_r = &mut acc_rat[..cur_len];
            let reg_a = &mut acc_alg[..cur_len];
            let rb: &[u32] = rat_buckets.get(blk_idx).map_or(&[], Vec::as_slice);
            let ab: &[u32] = alg_buckets.get(blk_idx).map_or(&[], Vec::as_slice);
            accumulate_block(
                reg_r,
                reg_a,
                &r_tile,
                &a_tile,
                blk_start,
                blk_end,
                &small_rat,
                &mut pos_sr,
                rb,
                &qt_progs,
                &extra_rat,
                &small_alg,
                &mut pos_sa,
                ab,
                &qa_progs,
                &extra_alg,
            );
            if scan_block(
                reg_r,
                reg_a,
                blk_start,
                c1,
                c1v,
                t,
                c2m,
                scale_rat,
                eff_under_rat,
                uniform_rat,
                slack_rat,
                scale_alg,
                eff_under_alg,
                uniform_alg,
                slack_alg,
                setup,
                fb,
                lp_bound,
                target,
                &mut found,
                held,
            )? {
                break 'outer;
            }

            blk_start = blk_end;
            blk_idx += 1;
        }
    }
    let Found { rows, kept, .. } = found;
    held.settle(mark + kept + bytes::<Relation>(rows.capacity()));
    Ok(rows)
}

/// Collect up to `target` main relations by cache-blocked dual-side line sieving.
///
/// Output matches [`super::relations::collect_relations`] over the same
/// `c1max`, `c2max`, factor base, and `target`. `l1_cache_bits` selects the
/// combined buffer size (`1 << l1_cache_bits` bytes); values outside
/// [`L1_CACHE_BITS`] use [`DEFAULT_L1_CACHE_BITS`].
pub fn collect_relations_sieve(
    setup: &Setup,
    fb: &FactorBase,
    c1max: u64,
    c2max: u64,
    target: usize,
    l1_cache_bits: u32,
    held: &mut Held,
) -> Result<Vec<Relation>, EngineError> {
    collect_relations_sieve_lp(setup, fb, c1max, c2max, target, l1_cache_bits, 0, held)
}

/// Collect up to `target` full relations using dual-side line sieving with an
/// optional rational 1-large-prime variation (`lp_bound > fb.b_rat` enables
/// 1-LP; `0` matches [`collect_relations_sieve`]).  The rows kept stay
/// charged to `held`; Stop is checked at every line.
#[allow(clippy::too_many_arguments)]
pub fn collect_relations_sieve_lp(
    setup: &Setup,
    fb: &FactorBase,
    c1max: u64,
    c2max: u64,
    target: usize,
    l1_cache_bits: u32,
    lp_bound: u64,
    held: &mut Held,
) -> Result<Vec<Relation>, EngineError> {
    let b_bits = if L1_CACHE_BITS.contains(&l1_cache_bits) { l1_cache_bits } else { DEFAULT_L1_CACHE_BITS };
    sieve_impl(setup, fb, c1max, c2max, target, lp_bound, b_bits, held)
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::relations::collect_relations;
    use super::super::setup::build_setup;

    fn canon(rows: &[Relation]) -> std::collections::BTreeSet<Vec<(usize, i64)>> {
        rows.iter()
            .map(|r| {
                let mut v = r.clone();
                v.sort_unstable();
                v
            })
            .collect()
    }

    #[test]
    fn matches_naive_small() {
        let mut held = super::super::tests::held();
        let setup = build_setup(4294967387u64).unwrap();
        let fb = FactorBase::build(&setup.field, 400, 400, &mut held).unwrap();
        let naive = collect_relations(&setup, &fb, 120, 300, usize::MAX);
        let base = held.used();
        let sieved = collect_relations_sieve(&setup, &fb, 120, 300, usize::MAX, 15, &mut held).unwrap();
        assert!(!naive.is_empty());
        assert_eq!(canon(&naive), canon(&sieved));
        // what stays charged is the rows: each at its length, and their vector
        let rows: u64 = sieved.iter().map(|r| bytes::<(usize, i64)>(r.len())).sum();
        assert!(sieved.iter().all(|r| r.len() == r.capacity()));
        assert_eq!(held.used() - base, rows + bytes::<Relation>(sieved.capacity()));
        assert!(held.peak() > held.used());
    }

    #[test]
    fn matches_naive_all_discriminants() {
        // 32, 32, 65 and 48 bits, in three fields.
        let primes: &[u128] = &[4294967387, 4294967357, 18446744073709554719, 281474976711563];
        let mut fields = std::collections::BTreeSet::new();
        for &p in primes {
            let mut held = super::super::tests::held();
            let setup = build_setup(p).unwrap();
            fields.insert(setup.field.d);
            let fb = FactorBase::build(&setup.field, 300, 300, &mut held).unwrap();
            let naive = collect_relations(&setup, &fb, 40, 200, usize::MAX);
            // (every block size finds the same pairs)
            for bits in [15, 16, 17] {
                let sieved = collect_relations_sieve(&setup, &fb, 40, 200, usize::MAX, bits, &mut held).unwrap();
                assert_eq!(
                    canon(&naive),
                    canon(&sieved),
                    "mismatch for p={p} D={}",
                    setup.field.d
                );
            }
        }
        assert_eq!(fields.into_iter().collect::<Vec<_>>(), vec![-8, -7, -4]);
    }

    // A line of 140001 cells spans at least two blocks at every accepted
    // block size, and the factor base has primes past the largest block's
    // 65536 cells, so the bucketed progressions (moduli from a block's
    // length up) are compared with the naive search too.
    #[test]
    fn matches_naive_across_blocks() {
        let mut held = super::super::tests::held();
        let setup = build_setup(4294967387u64).unwrap();
        let fb = FactorBase::build(&setup.field, 80_000, 80_000, &mut held).unwrap();
        let naive = collect_relations(&setup, &fb, 2, 70_000, usize::MAX);
        assert!(!naive.is_empty());
        for bits in L1_CACHE_BITS {
            let sieved = collect_relations_sieve(&setup, &fb, 2, 70_000, usize::MAX, bits, &mut held).unwrap();
            assert_eq!(canon(&naive), canon(&sieved), "{bits} bits");
        }
    }
}
