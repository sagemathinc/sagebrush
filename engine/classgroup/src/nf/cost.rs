//! The cost model of integer factorization, for estimates (plan
//! estimates-agent-api-impl r3, PR 2; design-estimates-progress r4 §4 and
//! §5.1).  Information only: nothing here limits, grants or refuses work.
//!
//! The work unit is one 64 x 64-bit word product, or an operation no more
//! costly than one (a byte stored or scanned by the sieve).  The closed
//! forms are those of the paused budget branch (plan-factor-budget r5
//! §2.1), each an upper bound of its phase's work; the estimate labels them
//! "known" where the step's size is fixed before it runs (an attempt, a
//! curve, a level) and "bound" where it is not (trial division from n's size
//! alone).  Time is not computed here: the host multiplies the units by its
//! calibrated rate for the phase and the limb count (E4 §7).
//!
//! Every count is exact: u128 integers with checked arithmetic.  A count
//! beyond u128 is None, reported as "unknown", never clamped (the correctness review
//! of PR 2a, EST-BOUND).
//!
//! The estimator reads only n's size in bits (no division of n), and its
//! own cost is a few thousand floating-point operations.

use super::ecm::{fixed_b2, DOUBLING_B1, DOUBLING_B2_MAX, DOUBLING_CURVES, DOUBLING_TABLE_MAX, MAXL, SCHEDULE, STAGE2_D};
use super::factor::{ecm_before_siqs, ECM_BEFORE_SIQS, RHO_ITERS, SPLIT_BITS_MAX, TRIAL_BOUND};
use super::siqs;
use std::sync::OnceLock;

// ---- the closed forms (plan-factor-budget r5 §2.1; units, None beyond u128)

/// Limbs of an integer of `bits` bits (at least 1).
pub fn limbs(bits: u64) -> u64 {
    bits.div_ceil(64).max(1)
}

/// One Montgomery product modulo k limbs: the CIOS word products and a
/// per-call constant.
pub fn c_mont(k: u64) -> Option<u128> {
    let k = k as u128;
    k.checked_mul(k)?.checked_mul(2)?.checked_add(k)?.checked_add(8)
}

/// One schoolbook BigInt product of k-limb operands and its reduction.
pub fn m_big(k: u64) -> Option<u128> {
    let k = k as u128;
    k.checked_mul(k)?.checked_mul(4)?.checked_add(k.checked_mul(8)?)
}

/// One gcd of k-limb integers (binary gcd: at most 2 * 64 k shift and
/// subtract passes over k words).
pub fn gcd_cost(k: u64) -> Option<u128> {
    let k = k as u128;
    k.checked_mul(k)?.checked_mul(128)?.checked_add(k.checked_mul(64)?)
}

/// One remainder of a k-limb integer by a word.
pub fn div_word_cost(k: u64) -> Option<u128> {
    (k as u128).checked_mul(64)
}

fn ceil_log2(x: u64) -> u64 {
    if x <= 1 {
        0
    } else {
        64 - (x - 1).leading_zeros() as u64
    }
}

/// The Baillie-PSW probable-prime test of an integer of `bits` bits:
/// setup, then 20 Miller-Rabin and 6 Lucas products per bit.
pub fn prp_cost(bits: u64) -> Option<u128> {
    (bits as u128 + 1).checked_mul(26)?.checked_add(4)?.checked_mul(m_big(limbs(bits))?)
}

/// The perfect-power roots of an integer of `bits` bits, exponents 2 to
/// bits / 16 (factor::split's loop): Newton iterations of products and
/// divisions, (ceil log2 bits + 4) (2 ceil log2 e + 2) products for exponent
/// e, summed in closed form over the runs of e with one ceil log2 e.
pub fn roots_cost(bits: u64) -> Option<u128> {
    let e_max = (bits / 16) as u128;
    let mut per_bit: u128 = 0; // the sum over e of 2 ceil log2 e + 2
    for c in 1..=64u32 {
        // e in (2^(c - 1), 2^c], from 2 to e_max
        let lo = ((1u128 << (c - 1)) + 1).max(2);
        let hi = (1u128 << c).min(e_max);
        if lo <= hi {
            per_bit = per_bit.checked_add((hi - lo + 1).checked_mul(2 * c as u128 + 2)?)?;
        }
    }
    ((ceil_log2(bits) + 4) as u128).checked_mul(per_bit)?.checked_mul(m_big(limbs(bits))?)
}

/// Pollard-Brent rho for `iters` iterations modulo k limbs: at most 2 iters
/// steps of 3 products, a gcd every 128 and a backtrack of at most 128.
pub fn rho_cost(k: u64, iters: u64) -> Option<u128> {
    let blocks = (2 * iters as u128) / 128 + 64;
    let (c, g) = (c_mont(k)?, gcd_cost(k)?);
    (iters as u128)
        .checked_mul(6)?
        .checked_mul(c)?
        .checked_add(blocks.checked_mul(g)?)?
        .checked_add(c.checked_add(g)?.checked_mul(128)?)
}

/// An upper bound on the number of primes up to x (Rosser and Schoenfeld:
/// pi(x) < 1.25506 x / ln x for x > 1).
pub fn pi_plus(x: u64) -> u64 {
    if x < 17 {
        return 7;
    }
    let xf = x as f64;
    (1.25506 * xf / xf.ln()).ceil() as u64 + 1
}

/// One ECM curve with bounds B1, B2 modulo k limbs:
/// - setup: a few BigInt products and an extended gcd;
/// - stage 1: a ladder (11 products a bit) over every prime power up to
///   B1, at most log2 lcm(1..B1) + pi(B1) < 1.4988 B1 + pi(B1) bits
///   (psi(x) < 1.03883 x);
/// - stage 2: 240 baby steps, three ladders of at most 64 bits, a giant
///   step (6 products) per 2310 and 3 products per prime up to B2;
/// - two gcds.
pub fn curve_cost(k: u64, b1: u64, b2: u64) -> Option<u128> {
    let stage1 = ((1.4988 * b1 as f64).ceil() as u128 + pi_plus(b1) as u128) * 11;
    let stage2 = 3500 + 3 * 11 * 64 + 6 * (b2.div_ceil(STAGE2_D) as u128 + 2) + 3 * pi_plus(b2) as u128;
    (stage1 + stage2)
        .checked_mul(c_mont(k)?)?
        .checked_add(gcd_cost(k)?.checked_mul(2)?)?
        .checked_add(m_big(k)?.checked_mul(64)?)
}

/// The sieve of Eratosthenes up to x (arith::primes_up_to): one byte per
/// integer, marked about ln ln x times, and scanned once.
pub fn sieve_cost(x: u64) -> u128 {
    let lnln = (x.max(16) as f64).ln().ln();
    (x as f64 * (lnln + 2.0)).ceil() as u128
}

/// An upper bound on the peak bytes of arith::primes_up_to(x): its byte
/// array of x + 1 flags, and the primes found (u64 each).  Their vector
/// grows by doubling, and while it moves the old and new blocks are both
/// live: together they hold fewer than three times the primes found.
pub fn table_peak(x: u64) -> u128 {
    (x as u128 + 1) + 24 * pi_plus(x) as u128 + 64
}

/// Stage 2's buffers: the 240 baby-step points (x and z, MAXL limbs each).
pub fn stage2_buffers() -> u128 {
    let babies = (1..STAGE2_D / 2).step_by(2).filter(|&j| gcd_u64(j, STAGE2_D) == 1).count() as u128;
    babies * 2 * MAXL as u128 * 8
}

/// Rho's live state: about 32 MAXL-limb residues.
const RHO_MEMORY: u128 = 32 * 8 * MAXL as u128;

fn gcd_u64(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

// ---- Dickman's rho, and ECM's success model (a heuristic model)

const RHO_STEPS: usize = 256; // per unit of u
const RHO_UMAX: usize = 64;

/// Dickman's rho on [0, RHO_UMAX] at steps of 1/RHO_STEPS: rho = 1 on
/// [0, 1], rho'(u) = -rho(u - 1) / u, integrated by the trapezoid rule.
fn rho_table() -> &'static [f64] {
    static T: OnceLock<Vec<f64>> = OnceLock::new();
    T.get_or_init(|| {
        let n = RHO_UMAX * RHO_STEPS;
        let h = 1.0 / RHO_STEPS as f64;
        let mut t = vec![1.0f64; n + 1];
        for i in RHO_STEPS + 1..=n {
            let (u0, u1) = ((i - 1) as f64 * h, i as f64 * h);
            let d0 = t[i - 1 - RHO_STEPS] / u0;
            let d1 = t[i - RHO_STEPS] / u1;
            t[i] = (t[i - 1] - h * (d0 + d1) / 2.0).max(0.0);
        }
        t
    })
}

/// Dickman's rho(u), interpolated linearly (0 beyond the table).
pub fn dickman_rho(u: f64) -> f64 {
    if !(u > 1.0) {
        return 1.0;
    }
    let t = rho_table();
    let x = u * RHO_STEPS as f64;
    let i = x.floor() as usize;
    if i + 1 >= t.len() {
        return 0.0;
    }
    let f = x - i as f64;
    t[i] * (1.0 - f) + t[i + 1] * f
}

/// The modelled chance that a random integer of size `order` (natural log
/// `ln_order`) is B1-smooth but for at most one prime in (B1, B2]:
/// rho(1/a) + the integral over t in (a, b] of rho((1 - t)/a) dt / t, with
/// a = ln B1 / ln order and b = min(ln B2 / ln order, 1).
pub fn smooth_chance(ln_order: f64, b1: u64, b2: u64) -> f64 {
    if !(ln_order > 0.0) {
        return 1.0;
    }
    let a = (b1 as f64).ln() / ln_order;
    if a >= 1.0 {
        return 1.0;
    }
    let b = ((b2.max(b1) as f64).ln() / ln_order).min(1.0);
    let mut p = dickman_rho(1.0 / a);
    if b > a {
        let n = 200;
        let h = (b - a) / n as f64;
        let f = |t: f64| dickman_rho((1.0 - t) / a) / t;
        let mut s = (f(a) + f(b)) / 2.0;
        for i in 1..n {
            s += f(a + i as f64 * h);
        }
        p += s * h;
    }
    p.clamp(0.0, 1.0)
}

// ---- the estimate

/// One level of ECM's schedule, as run by ecm::ecm then ecm::ecm_until_found.
#[derive(Clone, Debug)]
pub struct Level {
    pub b1: u64,
    pub b2: u64,
    pub curves: u64,
    /// the prime table's bound for this level
    pub table: u64,
    /// fixed (ecm::ecm) or doubling (ecm::ecm_until_found)
    pub fixed: bool,
}

/// The levels modelled: the fixed schedule, then the doubling levels while
/// B1 <= last_b1 (the engine keeps doubling until it finds a factor; the
/// model stops there).
pub fn levels(last_b1: u64) -> Vec<Level> {
    let mut out: Vec<Level> = SCHEDULE.iter().map(|&(b1, c)| {
        let b2 = fixed_b2(b1);
        Level { b1, b2, curves: c as u64, table: b2 + STAGE2_D, fixed: true }
    }).collect();
    let mut b1 = DOUBLING_B1;
    while b1 <= last_b1 {
        let b2 = (50 * b1).min(DOUBLING_B2_MAX).min(DOUBLING_TABLE_MAX);
        out.push(Level { b1, b2, curves: DOUBLING_CURVES as u64, table: b2 + STAGE2_D, fixed: false });
        b1 = b1.saturating_mul(2);
    }
    out
}

/// The largest B1 modelled after the fixed schedule (2e6 doubled 9 times).
/// Its prime table already has the doubling levels' largest bound
/// (DOUBLING_TABLE_MAX), so the levels' memory bound covers the later ones.
pub const MODEL_LAST_B1: u64 = DOUBLING_B1 << 9;

#[derive(Clone, Debug, PartialEq)]
pub enum Label {
    Known,
    Bound,
    /// beyond the model: no figure is given
    Unknown,
}

impl Label {
    pub fn as_str(&self) -> &'static str {
        match self {
            Label::Known => "known",
            Label::Bound => "bound",
            Label::Unknown => "unknown",
        }
    }
}

/// A stage of the estimate: its work in units (for the host's rate of
/// `phase` at `limbs` limbs) and its memory, both with labels.  None is
/// unknown, labelled so.
#[derive(Clone, Debug)]
pub struct Stage {
    pub name: String,
    pub phase: &'static str,
    pub limbs: u64,
    pub units: Option<u128>,
    pub label: Label,
    /// total live bytes above the input while this stage runs
    pub memory: Option<u128>,
    pub memory_label: Label,
    pub condition: Option<String>,
}

/// The chance milestones reported for each target size (the estimates
/// ruling of Oct 27: p_typical = p_high = q, each with its own work).
pub const MILESTONES: [f64; 2] = [0.5, 0.95];

/// ECM's modelled chances for a factor of at most `digits` digits (a
/// heuristic model: each curve's group order is taken as a random integer
/// near the factor p, with no credit for the parametrization's torsion; the
/// curves are independent): the cumulative chance by the end of each level,
/// and the work (units) at which the cumulative chance first reaches each of
/// MILESTONES, or None where the modelled schedule ends first.  The
/// milestones overlap (the 95% work includes the 50% work): never sum them.
#[derive(Clone, Debug)]
pub struct EcmTarget {
    pub digits: u32,
    pub cumulative: Vec<f64>,
    pub milestone_units: Vec<(f64, Option<u128>)>,
    /// the chance by the end of the modelled schedule, and its work
    pub end_chance: f64,
    pub units_total: u128,
}

#[derive(Clone, Debug)]
pub struct FactorEstimate {
    pub bits: u64,
    pub stages: Vec<Stage>,
    pub levels: Vec<Level>,
    pub ecm: Vec<EcmTarget>,
    /// rho's modelled chance (one attempt) for a factor of 10, 12 and 14 digits
    pub rho_chances: Vec<(u32, f64)>,
    /// the total time is known (n is small enough that trial division alone
    /// factors it); otherwise unknown
    pub total_known: bool,
    pub notes: Vec<String>,
}

/// The work (units) at which the cumulative chance first reaches q, walking
/// the levels curve by curve (each level's per-curve chance p_l): Some(None)
/// where the levels end first, None if the count is beyond u128.
fn units_to(levels: &[Level], per_curve: &[f64], unit_cost: &[u128], q: f64) -> Option<Option<u128>> {
    let mut miss = 1.0f64; // the chance that every curve so far missed
    let mut units: u128 = 0;
    for ((lv, &p), &c) in levels.iter().zip(per_curve).zip(unit_cost) {
        if p > 0.0 {
            let after = miss * (1.0 - p).powf(lv.curves as f64);
            if 1.0 - after >= q {
                // curves needed in this level: (1 - p)^m <= (1 - q) / miss
                // (at most the level's curves)
                let m = if p >= 1.0 { 1.0 } else { (((1.0 - q) / miss).ln() / (1.0 - p).ln()).ceil().max(1.0) };
                let m = (m as u128).min(lv.curves as u128);
                return Some(Some(units.checked_add(m.checked_mul(c)?)?));
            }
            miss = after;
        }
        units = units.checked_add((lv.curves as u128).checked_mul(c)?)?;
    }
    Some(None)
}

/// The estimate of factoring a positive integer of `bits` bits by
/// factor::factor (engine), from its size alone.
pub fn factor_estimate(bits: u64) -> FactorEstimate {
    let bits = bits.max(1);
    let k = limbs(bits);
    let mut stages = vec![];
    let mut notes = vec![];
    // trial division by the primes below 2^16 (stopping once p^2 > n): the
    // sieve, then at most pi(min(2^16, sqrt n)) remainders
    let sqrt_bound = if bits / 2 + 1 >= 64 { u64::MAX } else { 1u64 << (bits / 2 + 1) };
    let trial_primes = pi_plus(TRIAL_BOUND.min(sqrt_bound)) as u128;
    stages.push(Stage {
        name: "trial division below 2^16".into(),
        phase: "trial",
        limbs: k,
        units: (|| sieve_cost(TRIAL_BOUND).checked_add(trial_primes.checked_mul(div_word_cost(k)?)?.checked_mul(2)?))(),
        label: Label::Bound,
        memory: Some(table_peak(TRIAL_BOUND)),
        memory_label: Label::Bound,
        condition: None,
    });
    let total_known = bits <= 32;
    if total_known {
        notes.push("n is below 2^32: trial division by the primes below 2^16 factors it completely".into());
    }
    // the cofactor's tests, at most at n's size (known at the stage's start,
    // from the cofactor's actual size; a bound before then)
    stages.push(Stage {
        name: "probable-prime test (Baillie-PSW) of the cofactor".into(),
        phase: "prp",
        limbs: k,
        units: prp_cost(bits),
        label: Label::Bound,
        memory: (k as u128).checked_mul(16 * 8),
        memory_label: Label::Bound,
        condition: Some("if a cofactor remains after trial division".into()),
    });
    let mut ecm = vec![];
    let mut levels_out = vec![];
    let mut rho_chances = vec![];
    if !total_known {
        // factor::split tests perfect powers first, at any size
        stages.push(Stage {
            name: "perfect-power test".into(),
            phase: "roots",
            limbs: k,
            units: roots_cost(bits),
            label: Label::Bound,
            memory: (k as u128).checked_mul(16 * 8),
            memory_label: Label::Bound,
            condition: Some("if the cofactor is composite".into()),
        });
    }
    let buffers = stage2_buffers();
    if bits > SPLIT_BITS_MAX {
        // rho and ECM split only a cofactor of at most SPLIT_BITS_MAX bits:
        // what trial division leaves, or a perfect power's root.  Its size
        // isn't given by n's size, so their work and chances are unknown;
        // their memory doesn't depend on it (MAXL-limb buffers, the tables)
        let lv = levels(MODEL_LAST_B1);
        let memory = lv.iter().map(|l| table_peak(l.table) + buffers).max().unwrap_or(0).max(RHO_MEMORY).max(siqs::memory_bound(siqs::MAX_BITS));
        stages.push(Stage {
            name: format!("Pollard-Brent rho, ECM and the quadratic sieve on a cofactor of at most {} bits", SPLIT_BITS_MAX),
            phase: "ecm",
            limbs: limbs(SPLIT_BITS_MAX),
            units: None,
            label: Label::Unknown,
            memory: Some(memory),
            memory_label: Label::Bound,
            condition: Some(format!(
                "if trial division leaves a composite of at most {} bits that is not a perfect power, or a perfect power's root is one",
                SPLIT_BITS_MAX
            )),
        });
        notes.push(format!(
            "above {} bits, a composite cofactor is split only if it is a perfect power (its root is then factored in turn); \
             one that is not ends the factorization with an error. Which happens depends on n, not on its size: unknown here",
            SPLIT_BITS_MAX
        ));
        notes.push(format!(
            "trial division can leave a cofactor of at most {} bits, and a perfect power's root is smaller than n: rho, ECM \
             and the quadratic sieve (a cofactor of {} to {} bits) then work at that size, which n's size alone does not \
             give, so their work and chances are unknown here",
            SPLIT_BITS_MAX,
            siqs::MIN_BITS,
            siqs::MAX_BITS
        ));
    } else if !total_known {
        stages.push(Stage {
            name: format!("Pollard-Brent rho, one attempt of 2^{} iterations", RHO_ITERS.trailing_zeros()),
            phase: "rho",
            limbs: k,
            units: rho_cost(k, RHO_ITERS),
            label: Label::Known,
            memory: Some(RHO_MEMORY),
            memory_label: Label::Known,
            condition: Some("if the cofactor is composite and not a perfect power".into()),
        });
        for d in [10u32, 12, 14] {
            let p = 10f64.powi(d as i32);
            let t = RHO_ITERS as f64;
            rho_chances.push((d, 1.0 - (-(t * t) / (2.0 * p)).exp()));
        }
        // factor::split runs a cofactor of siqs::MIN_BITS to MAX_BITS bits
        // through the first curves of ECM's schedule (ECM_BEFORE_SIQS), then
        // the sieve; the schedule from its start runs only if the sieve
        // finds no factor
        let sieved = bits >= siqs::MIN_BITS;
        let ecm_condition = if sieved {
            "if rho found no factor, no earlier level did, and the quadratic sieve has not split the cofactor"
        } else {
            "if rho found no factor, and no earlier level did"
        };
        if sieved {
            let range = format!("the cofactor has {} to {} bits", siqs::MIN_BITS, siqs::MAX_BITS);
            // the curves and their modulus grow with the cofactor's size:
            // the largest sieved cofactor of n bounds both
            let top = bits.min(siqs::MAX_BITS);
            let before = ecm_before_siqs(top);
            let mut earlier = "rho";
            for (i, (&(b1, _), &curves)) in SCHEDULE.iter().zip(&before).enumerate() {
                if curves == 0 {
                    break;
                }
                let b2 = fixed_b2(b1);
                // (the level's curves run from the first row that has any)
                let from = ECM_BEFORE_SIQS.iter().find(|&&(_, row)| row[i] > 0).map_or(siqs::MIN_BITS, |&(b, _)| b);
                stages.push(Stage {
                    name: format!(
                        "ECM before the quadratic sieve, B1 = {}, B2 = {}: at most {} curve{}",
                        b1,
                        b2,
                        curves,
                        if curves == 1 { "" } else { "s" }
                    ),
                    phase: "ecm",
                    limbs: limbs(top),
                    // the level's prime table, then the curves
                    units: curve_cost(limbs(top), b1, b2)
                        .and_then(|c| c.checked_mul(curves as u128))
                        .and_then(|c| c.checked_add(sieve_cost(b2 + STAGE2_D))),
                    label: Label::Bound,
                    memory: Some(table_peak(b2 + STAGE2_D) + buffers),
                    memory_label: Label::Bound,
                    condition: Some(format!("if {} found no factor and the cofactor has {} to {} bits", earlier, from, siqs::MAX_BITS)),
                });
                earlier = "rho and the earlier curves";
            }
            stages.push(Stage {
                name: format!("quadratic sieve (SIQS) on a cofactor of {} to {} bits", siqs::MIN_BITS, siqs::MAX_BITS),
                phase: "siqs",
                limbs: k,
                units: None,
                label: Label::Unknown,
                memory: Some(siqs::memory_bound(top)),
                memory_label: Label::Bound,
                condition: Some(if before[0] > 0 {
                    format!("if rho and any ECM curves before the sieve found no factor, and {}", range)
                } else {
                    format!("if rho found no factor and {}", range)
                }),
            });
            notes.push(format!(
                "a composite cofactor of {} to {} bits is split by the quadratic sieve, after the first curves of ECM's \
                 schedule. The cofactor's size fixes how many: none below {} bits, and more for a larger cofactor, chosen \
                 to take about a quarter of the sieve's time on the machine they were timed on; the share differs on \
                 another. The sieve's work is not modelled: unknown here. ECM's schedule then runs from its first level on \
                 such a cofactor only if the sieve finds no factor",
                siqs::MIN_BITS,
                siqs::MAX_BITS,
                ECM_BEFORE_SIQS[0].0
            ));
        }
        let lv = levels(MODEL_LAST_B1);
        let costs: Vec<Option<u128>> = lv.iter().map(|l| curve_cost(k, l.b1, l.b2)).collect();
        for (l, &c) in lv.iter().zip(&costs) {
            let tag = if l.fixed { "" } else { ", after the fixed schedule" };
            stages.push(Stage {
                name: format!("ECM level B1 = {}, B2 = {}: {} curves{}", l.b1, l.b2, l.curves, tag),
                phase: "ecm",
                limbs: k,
                units: c.and_then(|c| c.checked_mul(l.curves as u128)),
                label: Label::Known,
                memory: Some(table_peak(l.table) + buffers),
                memory_label: Label::Bound,
                condition: Some(ecm_condition.into()),
            });
        }
        // (k <= 16 limbs here: every count fits; an overflow would drop the
        // chances, never clamp them)
        let costs: Option<Vec<u128>> = costs.into_iter().collect();
        let units_total = costs.as_ref().and_then(|cs| {
            lv.iter().zip(cs).try_fold(0u128, |acc, (l, &c)| acc.checked_add((l.curves as u128).checked_mul(c)?))
        });
        // targets: factors of at most d digits, beyond trial division, up to
        // the size of the smaller factor of n
        let max_digits = ((bits as f64 / 2.0) * 2f64.log10()).ceil() as u32;
        // (an n of at most siqs::MAX_BITS bits has no ECM milestones: the
        // sieve splits its cofactor before ECM's later levels)
        if let (Some(costs), Some(units_total), false) = (costs, units_total, sieved && bits <= siqs::MAX_BITS) {
            for d in [15u32, 20, 25, 30, 35, 40, 45, 50] {
                if d > max_digits.max(15) {
                    break;
                }
                let ln_p = d as f64 * 10f64.ln();
                let per: Vec<f64> = lv.iter().map(|l| smooth_chance(ln_p, l.b1, l.b2)).collect();
                let mut miss = 1.0f64;
                let cumulative: Vec<f64> = lv.iter().zip(&per).map(|(l, &p)| {
                    miss *= (1.0 - p).powf(l.curves as f64);
                    1.0 - miss
                }).collect();
                let milestone_units: Option<Vec<(f64, Option<u128>)>> =
                    MILESTONES.iter().map(|&q| units_to(&lv, &per, &costs, q).map(|u| (q, u))).collect();
                if let Some(milestone_units) = milestone_units {
                    ecm.push(EcmTarget {
                        digits: d,
                        end_chance: *cumulative.last().unwrap_or(&0.0),
                        cumulative,
                        milestone_units,
                        units_total,
                    });
                }
            }
        }
        levels_out = lv;
    }
    // a count beyond u128 is unknown, and labelled so
    for s in &mut stages {
        if s.units.is_none() {
            s.label = Label::Unknown;
        }
        if s.memory.is_none() {
            s.memory_label = Label::Unknown;
        }
    }
    FactorEstimate { bits, stages, levels: levels_out, ecm, rho_chances, total_known, notes }
}

// ---- calibration probes (E4 §7): fixed small runs of the real code, timed
// by the host, whose units are the closed forms above

/// A prime of about `limbs` limbs for the probes: Mersenne and
/// pseudo-Mersenne primes, so no factor is ever found and every run does
/// its full work.
fn probe_prime(limbs: u64) -> sagebrush_bigint::BigUint {
    use sagebrush_bigint::BigUint;
    let one = BigUint::from(1u32);
    match limbs {
        0 | 1 => (&one << 61usize) - &one,
        2 | 3 => (&one << 127usize) - &one,
        4..=9 => (&one << 255usize) - BigUint::from(19u32),
        _ => (&one << 607usize) - &one,
    }
}

/// One probe: rho (2^12 iterations on a prime of about `size` limbs), one ECM
/// curve at B1 = 2000 (its prime table included), or the probable-prime
/// test of 2^1279 - 1.  Returns (units, bits).
pub fn probe(kind: &str, size: u64) -> Result<(u128, u64), String> {
    use sagebrush_bigint::BigUint;
    let fits = |u: Option<u128>| u.ok_or_else(|| "cost_probe: a count beyond u128".to_string());
    match kind {
        "rho" => {
            let n = probe_prime(size);
            let bits = n.bits() as u64;
            let iters = 1u64 << 12;
            let _ = super::ecm::rho(&n, iters, 0x9E37_79B9);
            Ok((fits(rho_cost(limbs(bits), iters))?, bits))
        }
        "ecm" => {
            let n = probe_prime(size);
            let bits = n.bits() as u64;
            let (b1, b2) = (2000u64, fixed_b2(2000));
            let primes = crate::arith::primes_up_to(b2 + STAGE2_D);
            let _ = super::ecm::ecm_curve(&n, 7, b1, b2, &primes);
            Ok((fits(curve_cost(limbs(bits), b1, b2).and_then(|c| c.checked_add(sieve_cost(b2 + STAGE2_D))))?, bits))
        }
        "prp" => {
            let one = BigUint::from(1u32);
            let n = sagebrush_bigint::BigInt::from((&one << 1279usize) - &one);
            let _ = super::factor::is_probable_prime(&n);
            Ok((fits(prp_cost(1279))?, 1279))
        }
        _ => Err(format!("cost_probe: unknown kind {}", kind)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dickman_rho_values() {
        // rho(2) = 1 - ln 2; rho(3) ~ 0.0486083883; rho(5) ~ 3.5472470e-4
        assert!((dickman_rho(2.0) - (1.0 - 2f64.ln())).abs() < 1e-5);
        assert!((dickman_rho(3.0) - 0.048608388).abs() < 1e-4);
        assert!((dickman_rho(5.0) / 3.5472470e-4 - 1.0).abs() < 0.01);
        assert_eq!(dickman_rho(0.5), 1.0);
    }

    #[test]
    fn chances_are_monotone_and_bounded() {
        let e = factor_estimate(400);
        assert!(!e.ecm.is_empty());
        for t in &e.ecm {
            assert!(t.cumulative.iter().all(|c| (0.0..=1.0).contains(c)), "{}", t.digits);
            assert!(t.cumulative.windows(2).all(|w| w[0] <= w[1]));
            // a milestone is reached only if the schedule's end chance reaches it
            for &(q, u) in &t.milestone_units {
                assert_eq!(u.is_some(), t.end_chance >= q, "{} {}", t.digits, q);
                assert!(u.map_or(true, |u| u <= t.units_total));
            }
            // the milestones overlap: the 95% work includes the 50% work
            if let [(_, Some(a)), (_, Some(b))] = t.milestone_units[..] {
                assert!(a <= b);
            }
        }
        // a larger factor is never likelier
        for w in e.ecm.windows(2) {
            assert!(w[1].end_chance <= w[0].end_chance);
        }
        // small factors are found by the fixed schedule with near certainty
        assert!(e.ecm[0].milestone_units[1].1.is_some());
    }

    #[test]
    fn sizes_and_limits() {
        let small = factor_estimate(30);
        assert!(small.total_known && small.ecm.is_empty());
        // the stage list follows the pipeline's order
        let e = factor_estimate(80);
        let phases: Vec<&str> = e.stages.iter().map(|s| s.phase).collect();
        assert_eq!(&phases[..4], &["trial", "prp", "roots", "rho"]);
        assert!(phases[4..].iter().all(|&p| p == "ecm"));
        assert!(!e.ecm.is_empty());
        // the fixed levels are ecm.rs's schedule
        assert_eq!(e.levels.iter().filter(|l| l.fixed).map(|l| (l.b1, l.curves as usize)).collect::<Vec<_>>(), SCHEDULE.to_vec());
    }

    // A cofactor of siqs::MIN_BITS to MAX_BITS bits goes to the quadratic
    // sieve after the first curves of ECM's schedule.  The stages are in the
    // pipeline's order: rho, those curves (a bound: the row of the largest
    // such cofactor, and a smaller one gets fewer), the sieve (unknown work,
    // a memory bound), then ECM's schedule.  A level's stage counts its
    // prime table and its curves, and its condition gives the cofactors
    // that get any of its curves.  An n in that range has no ECM milestones.
    #[test]
    fn the_sieve_follows_the_first_ecm_curves() {
        let sizes = [siqs::MIN_BITS, 130, 160, 180, 200, 229, 240, siqs::MAX_BITS, 300, 1024];
        // the smallest cofactor that gets curves of each level
        let from = [130u64, 180, 230];
        for (i, &f) in from.iter().enumerate() {
            assert!(ecm_before_siqs(f)[i] > 0 && ecm_before_siqs(f - 1)[i] == 0, "{}", f);
        }
        for bits in sizes {
            let e = factor_estimate(bits);
            let top = bits.min(siqs::MAX_BITS);
            let before = ecm_before_siqs(top);
            let n = before.iter().filter(|&&c| c > 0).count();
            let phases: Vec<&str> = e.stages.iter().map(|s| s.phase).collect();
            assert_eq!(&phases[..4], &["trial", "prp", "roots", "rho"], "{}", bits);
            for (i, (s, (&(b1, _), &curves))) in e.stages[4..4 + n].iter().zip(SCHEDULE.iter().zip(&before)).enumerate() {
                let b2 = fixed_b2(b1);
                assert_eq!((s.phase, s.limbs), ("ecm", limbs(top)), "{}", bits);
                let plural = if curves == 1 { "" } else { "s" };
                assert_eq!(s.name, format!("ECM before the quadratic sieve, B1 = {}, B2 = {}: at most {} curve{}", b1, b2, curves, plural));
                let curve = curve_cost(limbs(top), b1, b2).unwrap();
                assert_eq!(s.units, Some(sieve_cost(b2 + STAGE2_D) + curve * curves as u128));
                assert_eq!(s.label, Label::Bound);
                let who = if i == 0 { "rho" } else { "rho and the earlier curves" };
                assert_eq!(s.condition, Some(format!("if {} found no factor and the cofactor has {} to {} bits", who, from[i], siqs::MAX_BITS)));
            }
            let s = &e.stages[4 + n];
            assert_eq!(s.phase, "siqs", "{}", bits);
            assert!(s.units.is_none() && s.label == Label::Unknown, "{}", bits);
            assert_eq!(s.memory, Some(siqs::memory_bound(top)));
            let who = if n > 0 { "rho and any ECM curves before the sieve found no factor, and" } else { "rho found no factor and" };
            assert_eq!(s.condition, Some(format!("if {} the cofactor has {} to {} bits", who, siqs::MIN_BITS, siqs::MAX_BITS)), "{}", bits);
            assert!(phases[5 + n..].iter().all(|&p| p == "ecm"));
            let after = &e.stages[5 + n];
            assert!(after.name.starts_with("ECM level B1 = 2000") && after.condition.as_ref().unwrap().contains("the quadratic sieve has not split"));
            assert_eq!(e.ecm.is_empty(), bits <= siqs::MAX_BITS, "{}", bits);
            let note = format!("none below {} bits", ECM_BEFORE_SIQS[0].0);
            assert!(e.notes.iter().any(|n| n.contains("not modelled") && n.contains(&note) && n.contains("about a quarter") && !n.contains("at most")));
        }
        // (the sizes above take rows with no curves, and with one, two and
        // three levels)
        let levels_of = |bits: u64| ecm_before_siqs(bits).iter().filter(|&&c| c > 0).count();
        assert_eq!([sizes[0], sizes[1], sizes[3], sizes[6]].map(levels_of), [0, 1, 2, 3]);
        // one curve of the first level, as a 130-bit n gets: the table is
        // about a sixth of the stage
        let one = &factor_estimate(130).stages[4];
        assert!(one.name.ends_with("at most 1 curve"), "{}", one.name);
        assert_eq!(sieve_cost(fixed_b2(SCHEDULE[0].0) + STAGE2_D), 454_815);
        assert_eq!(one.units, Some(2_642_926));
        // the curves' work never falls as the cofactor grows, level by
        // level: the largest cofactor's stages bound a smaller one's
        let work = |bits: u64| -> Vec<u128> {
            SCHEDULE.iter().zip(ecm_before_siqs(bits)).map(|(&(b1, _), c)| curve_cost(limbs(bits), b1, fixed_b2(b1)).unwrap() * c as u128).collect()
        };
        for bits in siqs::MIN_BITS..siqs::MAX_BITS {
            assert!(work(bits).iter().zip(work(bits + 1)).all(|(a, b)| *a <= b), "{}", bits);
        }
        assert!(factor_estimate(siqs::MIN_BITS - 1).stages.iter().all(|s| s.phase != "siqs" && !s.name.contains("sieve")));
        assert!(siqs::memory_bound(160) < siqs::memory_bound(250) && siqs::memory_bound(250) < 1 << 30);
    }

    // Above 1024 bits (the correctness review of PR 2a, EST-PIPELINE): split tests
    // perfect powers first at any size, and trial division can leave a
    // cofactor rho and ECM work on, so the estimate states those branches
    // conditionally, with rho's and ECM's work unknown, and never claims
    // that the factorization fails.
    #[test]
    fn above_1024_bits_is_conditional() {
        for bits in [1025u64, 1100, 2084, 10_000_000] {
            let e = factor_estimate(bits);
            let phases: Vec<&str> = e.stages.iter().map(|s| s.phase).collect();
            assert_eq!(phases, ["trial", "prp", "roots", "ecm"], "{}", bits);
            let last = e.stages.last().unwrap();
            assert!(last.units.is_none() && last.label == Label::Unknown && last.memory.is_some(), "{}", bits);
            assert!(last.condition.as_ref().unwrap().contains("perfect power's root"));
            assert!(e.stages[2].units.is_some() && e.stages[2].label == Label::Bound);
            assert!(e.ecm.is_empty() && !e.total_known);
            assert!(e.notes.iter().any(|n| n.contains("only if it is a perfect power")));
            assert!(!e.notes.iter().any(|n| n.contains("is not split")));
            // the memory bound covers rho and every level the 1024-bit
            // estimate models
            let m = factor_estimate(1024).stages.iter().filter(|s| ["rho", "siqs", "ecm"].contains(&s.phase)).map(|s| s.memory.unwrap()).max().unwrap();
            assert_eq!(last.memory.unwrap(), m);
        }
    }

    // The two branches, against the real pipeline: a perfect power far
    // above 1024 bits, and a cofactor trial division shrinks below it.
    #[test]
    fn above_1024_bits_the_pipeline_can_succeed() {
        use sagebrush_bigint::BigInt;
        let one = BigInt::from(1u32);
        let q = (&one << 521usize) - &one; // prime
        let n = q.pow(4);
        assert_eq!(n.bits(), 2084);
        assert_eq!(super::super::factor::factor(&n).unwrap(), vec![(q, 4)]);
        let (p1, p2): (BigInt, BigInt) = ("998244353".parse().unwrap(), "1000000007".parse().unwrap());
        let n = BigInt::from(3u32).pow(700) * &p1 * &p2;
        assert!(n.bits() > 1024);
        assert_eq!(super::super::factor::factor(&n).unwrap(), vec![(BigInt::from(3u32), 700), (p1, 1), (p2, 1)]);
    }

    // Every count is exact or unknown, never clamped (the correctness review of
    // PR 2a, EST-BOUND); the figures are CPython's, from the closed forms
    // as written in the plan (prp: (4 + 26 (bits + 1)) m_big(k); roots: the
    // sum over e of its products, term by term).
    #[test]
    fn counts_are_exact_or_unknown() {
        // where u64 saturated before: the exact counts beyond 2^64
        assert!(prp_cost(8_989_696).unwrap() <= u64::MAX as u128);
        assert_eq!(prp_cost(8_989_697), Some(18446793225993710240));
        assert_eq!(prp_cost(10_000_000), Some(25390952929725000000));
        assert_eq!(roots_cost(6_683_713), Some(18447060781041159168));
        // the first counts beyond u128: unknown, labelled so
        assert_eq!(prp_cost(23_753_194_114_880), Some(340282366919670981844554008132644298600));
        assert_eq!(prp_cost(23_753_194_114_881), None);
        assert_eq!(roots_cost(11_375_423_353_295), Some(340282366920657346910351792021376933888));
        assert_eq!(roots_cost(11_375_423_353_296), None);
        let e = factor_estimate(11_375_423_353_296);
        assert_eq!((e.stages[1].units.is_some(), &e.stages[1].label), (true, &Label::Bound));
        assert_eq!((e.stages[2].units, &e.stages[2].label), (None, &Label::Unknown));
        let e = factor_estimate(23_753_194_114_881);
        assert_eq!((e.stages[1].units, &e.stages[1].label), (None, &Label::Unknown));
        let e = factor_estimate(u64::MAX);
        assert!(e.stages.iter().all(|s| s.units.is_some() == (s.label != Label::Unknown)));
        assert!(e.stages.iter().all(|s| s.memory.is_some() && s.memory_label != Label::Unknown));
        assert_eq!(e.stages[1].memory, Some(limbs(u64::MAX) as u128 * 128));
        // the closed form of the roots is the sum term by term
        for bits in (1..6000u64).step_by(7) {
            let k = limbs(bits) as u128;
            let mut sum = 0u128;
            for e in 2..=bits / 16 {
                sum += (ceil_log2(bits) + 4) as u128 * (2 * ceil_log2(e) + 2) as u128 * (4 * k * k + 8 * k);
            }
            assert_eq!(roots_cost(bits), Some(sum), "{}", bits);
        }
    }

    #[test]
    fn probes_run() {
        for (k, l) in [("rho", 1), ("rho", 4), ("ecm", 4), ("prp", 20)] {
            let (u, b) = probe(k, l).unwrap();
            assert!(u > 0 && b > 0, "{} {}", k, l);
        }
        assert!(probe("nope", 1).is_err());
    }

    #[test]
    fn fast_enough() {
        let t = std::time::Instant::now();
        for bits in [64u64, 200, 512, 1024] {
            let _ = factor_estimate(bits);
        }
        // E4 §3: under 10 ms each (debug builds are slower; the release
        // bound is checked by the host's test)
        assert!(t.elapsed().as_millis() < 4 * 200, "{:?}", t.elapsed());
    }
}
