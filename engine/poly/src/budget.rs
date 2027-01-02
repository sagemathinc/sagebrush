//! The resource budget of one factorization call (plan r3, sections 5.1
//! and 5.3): one work remainder, in limb operations (a limb is 64 bits),
//! and one live-memory reservation, in bytes, shared by every phase,
//! square-free part, precision level and nested call.  Long-running
//! helpers debit the work before they run; data that grows with the input
//! is reserved before it is allocated, by a guard that releases it when
//! dropped (also when an interrupt or a refusal unwinds the call).
//! Exhausting either gives [`FactorLimit`], an error: never a partial or
//! unfactored "success".
//!
//! All size and work arithmetic is checked; an overflow is a refusal.

use std::cell::{Cell, RefCell};
use std::fmt;

/// The phases of a factorization, for refusals and the tests' debit log.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Admission,
    Squarefree,
    Modular,
    Hensel,
    Prepass,
    Zassenhaus,
    Cld,
    Lattice,
    Lll,
    Echelon,
    Reconstruct,
    /// Binomials (binomial.rs): cyclotomic polynomials, perfect powers and
    /// the homogenized pieces with their certificate.
    Cyclotomic,
    PerfectPower,
    Homogenize,
}

pub const PHASES: usize = 14;

/// How many phase guards a Budget tracks inline (see `Budget::enter`).
const PHASE_DEPTH: usize = 32;

impl Phase {
    fn index(self) -> usize {
        self as usize
    }
    pub fn name(self) -> &'static str {
        match self {
            Phase::Admission => "admission",
            Phase::Squarefree => "square-free decomposition",
            Phase::Modular => "modular factorization",
            Phase::Hensel => "Hensel lifting",
            Phase::Prepass => "small-subset pre-pass",
            Phase::Zassenhaus => "subset recombination",
            Phase::Cld => "CLD columns",
            Phase::Lattice => "lattice",
            Phase::Lll => "LLL",
            Phase::Echelon => "echelon",
            Phase::Reconstruct => "reconstruction",
            Phase::Cyclotomic => "cyclotomic polynomials",
            Phase::PerfectPower => "perfect powers",
            Phase::Homogenize => "homogenized pieces",
        }
    }
}

/// Where a budget's memory limit came from (item D0).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MemorySource {
    /// The caller's limits (Budget::new, or an enclosing with_default_limits).
    Policy,
    /// The default budget, with the host's share of the memory it observed
    /// free (sagebrush_interrupt::memory_share).
    HostShare,
    /// The default budget without a figure from the host: Limits::DEFAULT.
    NoHostFigure,
}

/// What a refusal is (rank-3 plan r3, section 3.5).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// A resource limit was reached (work, memory, a representable size).
    Resource,
    /// A proved invariant failed: a bug, never an expected outcome for a
    /// valid input, and never reported as a resource limit.
    Internal,
}

/// The start of every internal error's message: how the JSON surface
/// (engine/web) and the Python callers recognize one in a string.
pub const INTERNAL_PREFIX: &str = "factor: internal error";

/// How a refusal names the operation it refused: the message's prefix, the
/// owner of a memory share, and the outcome (a factorization's by default,
/// through `Display`; others through [`FactorLimit::message`]).
pub struct Op {
    /// The start of an internal error's message (recognized as such).
    pub internal: &'static str,
    /// The start of a resource refusal's message.
    pub name: &'static str,
    pub share: &'static str,
    pub outcome: &'static str,
}

/// A factorization's refusals.
pub const FACTOR: Op = Op { internal: INTERNAL_PREFIX, name: "factor", share: "this factorization's", outcome: "not factored" };

/// The start of every internal error's message from an LLL reduction.
pub const LLL_INTERNAL_PREFIX: &str = "LLL: internal error";

/// An LLL reduction's refusals.
pub const LLL: Op = Op { internal: LLL_INTERNAL_PREFIX, name: "LLL", share: "this reduction's", outcome: "not reduced" };

/// A refusal: a resource limit was reached, or (kind Internal) a proved
/// invariant failed; nothing was factored.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FactorLimit {
    pub kind: Kind,
    pub phase: Phase,
    pub what: &'static str,
    pub need: u64,
    pub remaining: u64,
    /// The budget's memory limit, as applied (copied when the budget was
    /// made), and where it came from.
    pub memory_limit: u64,
    pub memory_source: MemorySource,
}

thread_local! {
    // set when a failed invariant's refusal is made into its message: the
    // provenance of an internal error, which text alone (it may be wrapped,
    // and a caller's text may contain the same words) cannot give
    static INTERNAL_RAISED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Whether a failed invariant's message was made on this thread since the
/// last call (which clears it): a public call clears it on entry and reads
/// it to type its error.
pub fn take_internal_raised() -> bool {
    INTERNAL_RAISED.with(|c| c.replace(false))
}

impl FactorLimit {
    /// The refusal's message, naming the operation `op` refused.
    pub fn message(&self, op: &Op) -> String {
        use std::fmt::Write;
        if self.kind == Kind::Internal {
            INTERNAL_RAISED.with(|c| c.set(true));
            return format!("{} ({} in {}); please report it; {}", op.internal, self.what, self.phase.name(), op.outcome);
        }
        let mut m = format!("{}: resource limit exceeded ({} in {}: {} > {}", op.name, self.what, self.phase.name(), self.need, self.remaining);
        if self.what.starts_with("memory") {
            // (writing to a String can't fail)
            let _ = match self.memory_source {
                MemorySource::Policy => Ok(()),
                MemorySource::HostShare => write!(m, "; the limit, {} bytes, is {} share of the memory observed free", self.memory_limit, op.share),
                MemorySource::NoHostFigure => write!(m, "; the limit, {} bytes, is the default: no memory figure from the host", self.memory_limit),
            };
        }
        m + "); " + op.outcome
    }
}

impl fmt::Display for FactorLimit {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message(&FACTOR))
    }
}

impl std::error::Error for FactorLimit {}

pub type FResult<T> = Result<T, FactorLimit>;

/// The limits of one public call.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// The aggregate work, in limb operations.
    pub work: u64,
    /// The aggregate live memory, in bytes.
    pub memory: u64,
    /// Short-circuits, also charged to `work`.
    pub subsets: u64,
    pub divisions: u64,
    /// Input admission.
    pub max_degree: usize,
    pub max_coeff_bits: u64,
    pub max_total_bits: u64,
}

impl Limits {
    /// The default of every call that makes its own budget: no work, subset,
    /// division or input-size limit (a computation's own time is the
    /// user's: interrupting is the control), and the memory guard kept at
    /// 512 MiB, since running out of memory loses the session.  Finite
    /// limits are opt-in: Budget::new(Limits::CALIBRATED) or a policy of
    /// the caller's, also through with_default_limits.  Pinned by
    /// tests::default_is_unlimited_except_memory.
    pub const DEFAULT: Limits = Limits {
        work: u64::MAX,
        memory: 512 << 20,
        subsets: u64::MAX,
        divisions: u64::MAX,
        max_degree: usize::MAX,
        max_coeff_bits: u64::MAX,
        max_total_bits: u64::MAX,
    };
    /// The finite limits that were the default until C0's follow-up, kept as
    /// the documented opt-in policy.  The work constant was calibrated on
    /// VM 1 (Oct 22, at 01b3343e; tests::timings, the wasm comparison in
    /// the PR): the slowest sustained throughput measured (cases of 0.2 s
    /// or more) was 3.3e8 units/s natively (S_6, lattice-bound; dense
    /// Hensel/modular cases ran at 6.6e8 to 3.4e9) and 1.9e8 units/s in
    /// wasm (S_6; wasm was 1.4x to 2.1x native).  W = 2^33 is then at most
    /// about 26 s native and 45 s in wasm at the slowest measured rates.
    /// Pinned by tests::calibrated_work.
    pub const CALIBRATED: Limits = Limits {
        work: 1 << 33,
        memory: 512 << 20,
        subsets: 1 << 20,
        divisions: 4096,
        max_degree: 10_000,
        max_coeff_bits: 1 << 20,
        max_total_bits: 1 << 24,
    };
    /// No limits (factor_mod and squarefree for other crates, as before).
    pub const UNLIMITED: Limits = Limits {
        work: u64::MAX,
        memory: u64::MAX,
        subsets: u64::MAX,
        divisions: u64::MAX,
        max_degree: usize::MAX,
        max_coeff_bits: u64::MAX,
        max_total_bits: u64::MAX,
    };
}

/// The budget of one call.  Shared by reference (interior mutability), so
/// reservation guards can live alongside other borrows.
pub struct Budget {
    limits: Limits,
    memory_source: MemorySource,
    work: Cell<u64>,
    live: Cell<u64>,
    subsets: Cell<u64>,
    divisions: Cell<u64>,
    phase: Cell<Phase>,
    /// The phases entered and not yet popped, innermost last, each with
    /// whether its guard still lives: a guard may drop out of nesting order
    /// (an explicit drop), and the phase is then the innermost live guard's.
    /// The first PHASE_DEPTH inline, as entering a phase must not allocate
    /// (the tests' audit); deeper ones in `spill` (entry PHASE_DEPTH + i).
    entered: [Cell<(Phase, bool)>; PHASE_DEPTH],
    spill: RefCell<Vec<(Phase, bool)>>,
    depth: Cell<usize>,
    /// Debits per phase (for the tests' coverage log; also cheap).
    debits: [Cell<u64>; PHASES],
    peak: Cell<u64>,
    /// The tests' memory limit, replacing the policy's after setup.
    #[cfg(test)]
    memory_override: Cell<Option<u64>>,
}

thread_local! {
    static DEFAULT_OVERRIDE: Cell<Option<Limits>> = const { Cell::new(None) };
}

impl Default for Budget {
    /// The limits of an enclosing with_default_limits on this thread,
    /// unchanged (an explicit policy is never widened, and the host is not
    /// asked); else Limits::DEFAULT (no limit but memory) with the memory of
    /// the host's share, asked once here and copied into the budget, so that
    /// a later share never changes a budget already made (item D0); without
    /// a share, Limits::DEFAULT.
    fn default() -> Budget {
        if let Some(l) = DEFAULT_OVERRIDE.with(|o| o.get()) {
            return Budget::new(l);
        }
        Budget::default_with(sagebrush_interrupt::memory_share())
    }
}

/// Run f with `limits` as the default of every call on this thread that
/// makes its own budget (try_factor and the callers built on it): for
/// tests of how callers propagate refusals, and for callers that want
/// tighter limits.  The previous default is restored afterwards, also when
/// f unwinds.
pub fn with_default_limits<T>(limits: Limits, f: impl FnOnce() -> T) -> T {
    struct Restore(Option<Limits>);
    impl Drop for Restore {
        fn drop(&mut self) {
            DEFAULT_OVERRIDE.with(|o| o.set(self.0));
        }
    }
    let _r = Restore(DEFAULT_OVERRIDE.with(|o| o.replace(Some(limits))));
    f()
}

impl Budget {
    pub fn new(limits: Limits) -> Budget {
        Budget {
            limits,
            memory_source: MemorySource::Policy,
            work: Cell::new(limits.work),
            live: Cell::new(0),
            subsets: Cell::new(limits.subsets),
            divisions: Cell::new(limits.divisions),
            phase: Cell::new(Phase::Admission),
            entered: std::array::from_fn(|_| Cell::new((Phase::Admission, false))),
            spill: RefCell::new(Vec::new()),
            depth: Cell::new(0),
            debits: Default::default(),
            peak: Cell::new(0),
            #[cfg(test)]
            memory_override: Cell::new(None),
        }
    }

    pub fn unlimited() -> Budget {
        Budget::new(Limits::UNLIMITED)
    }

    pub fn limits(&self) -> &Limits {
        &self.limits
    }

    pub fn memory_source(&self) -> MemorySource {
        self.memory_source
    }

    /// The default budget (no explicit policy) for a host share: its memory,
    /// copied into the budget, or Limits::DEFAULT's without one.
    fn default_with(share: Option<u64>) -> Budget {
        match share {
            Some(share) => Budget { memory_source: MemorySource::HostShare, ..Budget::new(Limits { memory: share, ..Limits::DEFAULT }) },
            None => Budget { memory_source: MemorySource::NoHostFigure, ..Budget::new(Limits::DEFAULT) },
        }
    }

    pub fn phase(&self) -> Phase {
        self.phase.get()
    }

    /// Whether no work limit was set (the default): the limit, not what is
    /// left, which earlier debits lower.
    pub fn work_unlimited(&self) -> bool {
        self.limits.work == u64::MAX
    }

    /// The work left, in limb operations.
    pub fn work_left(&self) -> u64 {
        self.work.get()
    }

    /// The live reservation now and its peak, in bytes.
    pub fn live(&self) -> u64 {
        self.live.get()
    }
    pub fn peak(&self) -> u64 {
        self.peak.get()
    }

    /// Tests: a new memory limit from now on, and the peak restarted at the
    /// live reservation.
    #[cfg(test)]
    pub fn set_memory_limit(&self, m: u64) {
        self.memory_override.set(Some(m));
        self.peak.set(self.live.get());
    }

    /// How many debits each phase made (the tests' coverage log).
    pub fn debit_counts(&self) -> [u64; PHASES] {
        let mut out = [0; PHASES];
        for (o, c) in out.iter_mut().zip(&self.debits) {
            *o = c.get();
        }
        out
    }
    pub fn debited(&self, p: Phase) -> bool {
        self.debits[p.index()].get() > 0
    }

    /// Enter a phase until the guard drops.  Guards may drop in any order:
    /// the phase is then the innermost live guard's, or Admission with none.
    pub fn enter(&self, p: Phase) -> PhaseGuard<'_> {
        self.phase.set(p);
        let d = self.depth.get();
        if d < PHASE_DEPTH {
            self.entered[d].set((p, true));
        } else {
            self.spill.borrow_mut().push((p, true));
        }
        self.depth.set(d + 1);
        PhaseGuard { b: self, slot: d }
    }

    /// Entry i of the phase stack (see `entered`).
    fn entry(&self, i: usize) -> (Phase, bool) {
        if i < PHASE_DEPTH {
            self.entered[i].get()
        } else {
            self.spill.borrow()[i - PHASE_DEPTH]
        }
    }

    pub fn refuse(&self, what: &'static str, need: u64, remaining: u64) -> FactorLimit {
        FactorLimit { kind: Kind::Resource, phase: self.phase.get(), what, need, remaining, memory_limit: self.limits.memory, memory_source: self.memory_source }
    }

    /// A failed proved invariant (an internal error, never a result).
    pub fn internal(&self, what: &'static str) -> FactorLimit {
        FactorLimit { kind: Kind::Internal, phase: self.phase.get(), what, need: 0, remaining: 0, memory_limit: self.limits.memory, memory_source: self.memory_source }
    }

    /// Debit `units` limb operations (computed by the caller with checked
    /// arithmetic: pass the Option from a checked chain).
    pub fn debit(&self, units: Option<u64>) -> FResult<()> {
        sagebrush_interrupt::check();
        let left = self.work.get();
        let units = units.ok_or_else(|| self.refuse("work (overflow)", u64::MAX, left))?;
        #[cfg(test)]
        crate::alloc_spy::audit_point(self.live.get(), self.phase.get().name());
        let c = &self.debits[self.phase.get().index()];
        c.set(c.get().saturating_add(1));
        if units > left {
            return Err(self.refuse("work", units, left));
        }
        self.work.set(left - units);
        Ok(())
    }

    /// One subset candidate (a short-circuit; the caller also debits work).
    pub fn take_subset(&self) -> FResult<()> {
        let n = self.subsets.get();
        if n == 0 {
            return Err(self.refuse("subset candidates", 1, 0));
        }
        self.subsets.set(n - 1);
        Ok(())
    }

    /// One exact trial division (a short-circuit; the caller also debits).
    pub fn take_division(&self) -> FResult<()> {
        let n = self.divisions.get();
        if n == 0 {
            return Err(self.refuse("trial divisions", 1, 0));
        }
        self.divisions.set(n - 1);
        Ok(())
    }

    /// Reserve `bytes` of live memory before allocating them; released when
    /// the guard drops.
    pub fn reserve(&self, bytes: Option<u64>) -> FResult<Reservation<'_>> {
        let live = self.live.get();
        let limit = self.limits.memory;
        #[cfg(test)]
        let limit = self.memory_override.get().unwrap_or(limit);
        let room = limit.saturating_sub(live);
        let bytes = bytes.ok_or_else(|| self.refuse("memory (overflow)", u64::MAX, room))?;
        if bytes > room {
            #[cfg(test)]
            crate::alloc_spy::note_refusal();
            return Err(self.refuse("memory", bytes, room));
        }
        #[cfg(test)]
        crate::alloc_spy::audit_point(live, self.phase.get().name());
        self.live.set(live + bytes);
        if live + bytes > self.peak.get() {
            self.peak.set(live + bytes);
        }
        Ok(Reservation {
            b: self,
            bytes,
            #[cfg(test)]
            tag: None,
        })
    }

    /// A reservation for one named object of the ledger (rank-3 plan r3,
    /// section 3.7): the same as `reserve`; the tests' audit also checks
    /// that the allocations made under `tag(name)` stay within it.
    pub fn reserve_as(&self, _name: &'static str, bytes: Option<u64>) -> FResult<Reservation<'_>> {
        #[allow(unused_mut)]
        let mut r = self.reserve(bytes)?;
        #[cfg(test)]
        {
            crate::alloc_spy::tag_reserved(_name, spy_bytes(r.bytes));
            r.tag = Some(_name);
        }
        Ok(r)
    }
}

/// The tests' attribution of allocations to a named object of the ledger
/// (see `Budget::reserve_as`): until the guard drops, this thread's
/// allocations belong to `name`.  Nothing outside the tests.
pub(crate) fn tag(_name: &'static str) -> TagGuard {
    TagGuard {
        #[cfg(test)]
        prev: crate::alloc_spy::set_tag(Some(_name)),
    }
}

pub(crate) struct TagGuard {
    #[cfg(test)]
    prev: Option<&'static str>,
}

impl Drop for TagGuard {
    fn drop(&mut self) {
        #[cfg(test)]
        crate::alloc_spy::set_tag(self.prev);
    }
}

/// Bytes as the tests' spy counts reservations (i128, exactly: a
/// reservation of 2^63 bytes or more is possible with an unlimited budget).
#[cfg(test)]
fn spy_bytes(n: u64) -> i128 {
    n as i128
}

/// Leaves its phase when dropped (see `Budget::enter`).
pub struct PhaseGuard<'a> {
    b: &'a Budget,
    /// Its entry in the Budget's phase stack.
    slot: usize,
}

impl Drop for PhaseGuard<'_> {
    fn drop(&mut self) {
        let b = self.b;
        let i = self.slot;
        if i < PHASE_DEPTH {
            b.entered[i].set((b.entered[i].get().0, false));
        } else {
            b.spill.borrow_mut()[i - PHASE_DEPTH].1 = false;
        }
        // pop the ended guards above the innermost live one
        let mut d = b.depth.get();
        while d > 0 && !b.entry(d - 1).1 {
            d -= 1;
        }
        b.spill.borrow_mut().truncate(d.saturating_sub(PHASE_DEPTH));
        b.depth.set(d);
        b.phase.set(if d == 0 { Phase::Admission } else { b.entry(d - 1).0 });
    }
}

/// Reserved live memory; released when dropped.
pub struct Reservation<'a> {
    b: &'a Budget,
    bytes: u64,
    #[cfg(test)]
    tag: Option<&'static str>,
}

impl Reservation<'_> {
    pub fn bytes(&self) -> u64 {
        self.bytes
    }

    /// Take `other`'s bytes (of the same Budget) into this one: they are
    /// added here and `other` is emptied (its drop then releases nothing),
    /// so the Budget's live bytes do not change; in tests each tag's
    /// reserved bytes move with them. Another Budget's reservation, or a sum
    /// past u64, is an internal error with both reservations as they were.
    pub fn merge(&mut self, other: &mut Reservation<'_>) -> FResult<()> {
        if !std::ptr::eq(self.b, other.b) {
            return Err(self.b.internal("budget: a reservation merged across budgets"));
        }
        let Some(sum) = self.bytes.checked_add(other.bytes) else {
            return Err(self.b.internal("budget: a merged reservation overflowed"));
        };
        self.bytes = sum;
        #[cfg(test)]
        {
            if let Some(t) = other.tag {
                crate::alloc_spy::tag_reserved(t, -spy_bytes(other.bytes));
            }
            if let Some(t) = self.tag {
                crate::alloc_spy::tag_reserved(t, spy_bytes(other.bytes));
            }
        }
        other.bytes = 0;
        Ok(())
    }

    /// Release all but `bytes` of it (at most what it holds).
    pub fn shrink(&mut self, bytes: u64) {
        let less = self.bytes.saturating_sub(bytes);
        self.b.live.set(self.b.live.get() - less);
        self.bytes -= less;
        #[cfg(test)]
        if let Some(t) = self.tag {
            crate::alloc_spy::tag_reserved(t, -spy_bytes(less));
        }
    }
}

impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        self.b.live.set(self.b.live.get() - self.bytes);
        #[cfg(test)]
        if let Some(t) = self.tag {
            crate::alloc_spy::tag_reserved(t, -spy_bytes(self.bytes));
        }
    }
}

// ------------------------------------------------------------------ the byte and work models

/// Limbs of a b-bit integer (at least 1).
pub fn limbs(bits: u64) -> u64 {
    bits.div_ceil(64).max(1)
}

/// Bytes charged for one big integer of `bits` bits: twice its limbs (an
/// integer grown in place, an accumulator, can hold up to about twice the
/// capacity it needs) plus its header.
pub fn big_bytes(bits: u64) -> Option<u64> {
    limbs(bits).checked_mul(16)?.checked_add(32)
}

/// Bytes charged for a vector of `len` big integers of `bits` bits each
/// (twice the length: capacity doubling while pushing), plus its header
/// and the slot of a reservation-carrying holder in an outer vector.
pub fn poly_bytes(len: u64, bits: u64) -> Option<u64> {
    len.checked_mul(2)?.checked_mul(big_bytes(bits)?)?.checked_add(64)
}

/// Bytes charged for a vector of `len` words.
pub fn words_bytes(len: u64) -> Option<u64> {
    len.checked_mul(16)?.checked_add(24)
}

/// Work of a schoolbook product of polynomials with `la`, `lb` coefficients
/// of `ba`, `bb` bits.
pub fn mul_work(la: u64, ba: u64, lb: u64, bb: u64) -> Option<u64> {
    la.max(1).checked_mul(lb.max(1))?.checked_mul(limbs(ba))?.checked_mul(limbs(bb))
}

/// Work of a schoolbook division of a (`la` coefficients, `ba` bits) by b
/// (`lb`, `bb`).
pub fn div_work(la: u64, ba: u64, lb: u64, bb: u64) -> Option<u64> {
    let q = la.saturating_sub(lb) + 1;
    let l = limbs(ba).checked_add(limbs(bb))?;
    q.checked_mul(lb.max(1))?.checked_mul(l.checked_mul(l)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_and_memory_are_aggregate() {
        let b = Budget::new(Limits { work: 100, memory: 1000, ..Limits::DEFAULT });
        {
            let _p = b.enter(Phase::Hensel);
            b.debit(Some(60)).unwrap();
        }
        let _p = b.enter(Phase::Lll);
        // fits alone, not after the first debit
        let e = b.debit(Some(60)).unwrap_err();
        assert_eq!((e.phase, e.what, e.need, e.remaining), (Phase::Lll, "work", 60, 40));
        assert!(b.debited(Phase::Hensel) && b.debited(Phase::Lll) && !b.debited(Phase::Cld));
        // two reservations that fit alone but not together
        let r1 = b.reserve(Some(600)).unwrap();
        assert!(b.reserve(Some(600)).is_err());
        drop(r1);
        let _r2 = b.reserve(Some(600)).unwrap();
        assert_eq!(b.live(), 600);
        // overflow is a refusal
        assert!(b.debit(None).is_err());
        assert!(b.reserve(None).is_err());
        assert!(e.to_string().starts_with("factor: resource limit exceeded (work in LLL: 60 > 40)"));
        assert_eq!(e.kind, Kind::Resource);
        // an internal error says so, and never reads as a resource limit
        let b2 = Budget::unlimited();
        let i = {
            let _p = b2.enter(Phase::Lll);
            b2.internal("an invariant")
        };
        assert_eq!(i.kind, Kind::Internal);
        assert_eq!(i.to_string(), format!("{} (an invariant in LLL); please report it; not factored", INTERNAL_PREFIX));
    }

    #[test]
    fn default_memory_from_the_host_share() {
        // (default_with, the default budget for a given share: the
        // process-wide share itself is left alone, as other tests make
        // default budgets in parallel; item D0)
        let b = Budget::default_with(None);
        assert_eq!((b.limits().memory, b.memory_source()), (512 << 20, MemorySource::NoHostFigure));
        let e = b.reserve(Some(1 << 40)).err().unwrap();
        assert_eq!((e.memory_limit, e.memory_source), (512 << 20, MemorySource::NoHostFigure));
        assert!(e.to_string().contains("; the limit, 536870912 bytes, is the default: no memory figure from the host); not factored"), "{}", e);
        // a share applies, exactly; the budget keeps its copy
        let b = Budget::default_with(Some(3000));
        assert_eq!((b.limits().memory, b.memory_source()), (3000, MemorySource::HostShare));
        assert!(b.reserve(Some(3000)).is_ok());
        let e = b.reserve(Some(3001)).err().unwrap();
        assert_eq!((e.what, e.need, e.remaining, e.memory_limit), ("memory", 3001, 3000, 3000));
        assert!(e.to_string().ends_with("; the limit, 3000 bytes, is this factorization's share of the memory observed free); not factored"), "{}", e);
        // a share of 0 refuses every reservation
        assert!(Budget::default_with(Some(0)).reserve(Some(1)).is_err());
        // the other limits are the default's
        let l = Budget::default_with(Some(3000)).limits().to_owned();
        assert_eq!((l.work, l.subsets, l.divisions, l.max_degree), (Limits::DEFAULT.work, Limits::DEFAULT.subsets, Limits::DEFAULT.divisions, Limits::DEFAULT.max_degree));
        // an explicit policy is used as given (never widened, nor narrowed)
        let tight = Limits { memory: 1000, ..Limits::DEFAULT };
        let b = with_default_limits(tight, Budget::default);
        assert_eq!((b.limits().memory, b.memory_source()), (1000, MemorySource::Policy));
        let e = b.reserve(Some(1001)).err().unwrap();
        assert!(e.to_string().ends_with("(memory in admission: 1001 > 1000); not factored"), "{}", e);
        assert_eq!(Budget::new(Limits::DEFAULT).memory_source(), MemorySource::Policy);
    }

    #[test]
    fn reservations_release_on_unwind() {
        let b = Budget::new(Limits { memory: 1000, ..Limits::DEFAULT });
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _g = b.reserve(Some(900)).unwrap();
            panic!("unwind");
        }));
        assert!(r.is_err());
        assert_eq!(b.live(), 0);
        assert_eq!(b.phase(), Phase::Admission);
    }

    #[test]
    fn phase_guards_drop_in_any_order() {
        let b = Budget::unlimited();
        // out of nesting order: the outer guard ends first
        let g1 = b.enter(Phase::Squarefree);
        let g2 = b.enter(Phase::Modular);
        drop(g1);
        assert_eq!(b.phase(), Phase::Modular);
        drop(g2);
        assert_eq!(b.phase(), Phase::Admission);
        // three guards, the middle one first, then the outer, then the inner
        let g1 = b.enter(Phase::Squarefree);
        let g2 = b.enter(Phase::Modular);
        let g3 = b.enter(Phase::Hensel);
        drop(g2);
        assert_eq!(b.phase(), Phase::Hensel);
        drop(g3);
        assert_eq!(b.phase(), Phase::Squarefree);
        let g4 = b.enter(Phase::Lll);
        drop(g1);
        assert_eq!(b.phase(), Phase::Lll);
        drop(g4);
        assert_eq!(b.phase(), Phase::Admission);
        // in nesting order, as before
        {
            let _a = b.enter(Phase::Hensel);
            {
                let _b = b.enter(Phase::Hensel);
                assert_eq!(b.phase(), Phase::Hensel);
            }
            assert_eq!(b.phase(), Phase::Hensel);
            let _c = b.enter(Phase::Cld);
            assert_eq!(b.phase(), Phase::Cld);
        }
        assert_eq!(b.phase(), Phase::Admission);
        // deeper than the tracked guards, dropped in order
        {
            let all = [Phase::Squarefree, Phase::Modular, Phase::Hensel, Phase::Lll];
            let gs: Vec<_> = (0..PHASE_DEPTH + 8).map(|i| b.enter(all[i % 4])).collect();
            assert_eq!(b.phase(), all[(PHASE_DEPTH + 7) % 4]);
            for (i, g) in gs.into_iter().enumerate().rev() {
                assert_eq!(b.phase(), all[i % 4]);
                drop(g);
            }
        }
        assert_eq!(b.phase(), Phase::Admission);
        // and on unwind, out of order
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let g1 = b.enter(Phase::Squarefree);
            let _g2 = b.enter(Phase::Modular);
            drop(g1);
            panic!("unwind");
        }));
        assert!(r.is_err());
        assert_eq!(b.phase(), Phase::Admission);
    }

    #[test]
    fn a_reused_phase_slot_never_outlives_its_guard() {
        // 31 Modular, Squarefree in the last inline entry, one Modular past
        // it; Squarefree ends and Hensel reuses its entry, then ends
        let b = Budget::new(Limits { work: 0, ..Limits::DEFAULT });
        let mut gs: Vec<_> = (0..PHASE_DEPTH - 1).map(|_| b.enter(Phase::Modular)).collect();
        let sq = b.enter(Phase::Squarefree);
        let m = b.enter(Phase::Modular);
        drop(sq);
        assert_eq!(b.phase(), Phase::Modular);
        drop(b.enter(Phase::Hensel));
        assert_eq!(b.phase(), Phase::Modular);
        assert_eq!(b.debit(Some(1)).unwrap_err().phase, Phase::Modular);
        drop(m);
        gs.clear();
        assert_eq!(b.phase(), Phase::Admission);
        // 32 Squarefree and one Modular past them: the Squarefree ones end
        // first, then the Modular one
        let sqs: Vec<_> = (0..PHASE_DEPTH).map(|_| b.enter(Phase::Squarefree)).collect();
        let m = b.enter(Phase::Modular);
        drop(sqs);
        assert_eq!(b.phase(), Phase::Modular);
        drop(m);
        assert_eq!(b.phase(), Phase::Admission);
    }

    #[test]
    fn phase_guards_match_the_live_guard_model() {
        // random enters and drops, up to past twice the inline depth: the
        // phase is always the newest live guard's (Admission with none)
        const ALL: [Phase; 5] = [Phase::Squarefree, Phase::Modular, Phase::Hensel, Phase::Lll, Phase::Cld];
        let b = Budget::unlimited();
        let mut live: Vec<(Phase, PhaseGuard<'_>)> = Vec::new();
        let mut x: u64 = 0x9e37_79b9_7f4a_7c15;
        for step in 0..20_000 {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            let cap = 2 * PHASE_DEPTH + 8;
            if live.is_empty() || (live.len() < cap && x % 5 < 3) {
                let p = ALL[(x >> 8) as usize % ALL.len()];
                live.push((p, b.enter(p)));
            } else {
                // a random live guard ends (often not the newest)
                let i = (x >> 8) as usize % live.len();
                live.remove(i);
            }
            assert_eq!(b.phase(), live.last().map_or(Phase::Admission, |e| e.0), "step {step}");
        }
        live.clear();
        assert_eq!(b.phase(), Phase::Admission);
    }

    #[test]
    fn the_spy_counts_oversized_reservations_exactly() {
        // a tagged reservation past 2^63 shrunk to 8 bytes still covers an
        // 8-byte allocation under its tag
        let (_, rep) = crate::alloc_spy::audit(|| {
            let b = Budget::unlimited();
            let mut r = b.reserve_as("t", Some((1 << 63) + 9)).unwrap();
            r.shrink(8);
            let v = {
                let _t = tag("t");
                std::hint::black_box(vec![0u8; 8])
            };
            b.debit(Some(1)).unwrap();
            drop(v);
        });
        assert_eq!(rep.tag_breaches, 0, "{:?}", rep.first_breach);
        // the excess over a 2^63-byte reservation made before the audit
        let b = Budget::unlimited();
        let _r = b.reserve(Some(1 << 63)).unwrap();
        let (_, rep) = crate::alloc_spy::audit(|| {
            let v = std::hint::black_box(vec![0u8; 8]);
            b.debit(Some(1)).unwrap();
            drop(v);
        });
        assert_eq!(rep.excess, i64::MIN + 8, "{rep:?}");
    }

    #[test]
    fn merging_a_tagged_reservation_of_2_pow_63_bytes() {
        let (_, rep) = crate::alloc_spy::audit(|| {
            let b = Budget::unlimited();
            let mut big = b.reserve_as("donor", Some(1 << 63)).unwrap();
            let mut r = b.reserve_as("recipient", Some(1)).unwrap();
            r.merge(&mut big).unwrap();
            assert_eq!((r.bytes(), big.bytes(), b.live()), ((1 << 63) + 1, 0, (1 << 63) + 1));
            r.shrink(0);
            assert_eq!(b.live(), 0);
            let mut huge = b.reserve_as("donor", Some(u64::MAX)).unwrap();
            let mut z = b.reserve_as("recipient", Some(0)).unwrap();
            z.merge(&mut huge).unwrap();
            assert_eq!(b.live(), u64::MAX);
        });
        assert_eq!(rep.tag_breaches, 0, "{rep:?}");
    }
}
