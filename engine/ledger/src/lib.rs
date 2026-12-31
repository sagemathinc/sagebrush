//! The Sagebrush engine's memory ledger (no-cliffs plan C r13, C-1).
//!
//! - The engine's total from the host (lib/_capacity.py `engine_total`, D0's
//!   consumer contract) with the binding rows' usage measures, and its
//!   reviewed share E = total / 4 ([`SHARE_DEN`]).
//! - An admission reads the binding rows' usage measure FRESH, holding the
//!   ledger's lock, and commits in the same critical section (C r13 §1: no
//!   cached measure), checking
//!
//!   phi * (L + O + x) <= E,
//!
//!   with O the gross outstanding obligations and L the live estimate:
//!   natively R_res, the engine's own long-lived bytes, beside the room
//!   check of every row, O + x <= room_for(available), whose available is
//!   the row's figure less everything in use under it (measure.rs: the
//!   cgroup's working set, VmSize, VmData; the machine's MemAvailable).
//!   The session's other memory (the interpreter, the person's own objects)
//!   is in the room and never in L: as L, a fresh session's 350 MB was more
//!   than a 3 GB limit's whole share, and every call was refused.  In
//!   WebAssembly L is initial pages + max(live heap blocks, R_res). A plain
//!   JSON string and its input span have their own allocator margin
//!   (reserve_parse).
//! - The reader does no allocation under the lock: files are opened when the
//!   total is set (outside the lock) and read with pread into a stack buffer;
//!   the chains' sums live in a fixed slot table.
//! - What the ledger promises (C r13 §2): governed admissions never hold more
//!   than E / phi, nor take the measured domain past its room as measured at
//!   admission, and every later check re-reads; it does NOT prevent ungoverned growth (other code, other
//!   processes) or OS out-of-memory conditions.
//! - An unreadable measure (and, for now, macOS and Windows) is fail-closed:
//!   [`certified`] is false, and no cap may be removed on the ledger's
//!   strength there.
//! - Chains, the outer exit's O_chain = 0 rule (released first, then reported
//!   as an internal error) and typed errors as in C r10.
//!
//! No cap is removed by this crate: callers adopt it path by path.

use std::cell::Cell;
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Mutex;

mod measure;
pub use measure::{Measure, MeasureKind, Reading, Row};

#[cfg(any(test, target_arch = "wasm32", feature = "test-hooks"))]
pub mod live;

mod not_given;
pub use not_given::{forget_not_given, not_given};

mod growth;
pub use growth::{growth_envelope, last_growth_delta, reserve_growth, GrowPermit, Growth, PAGE};

#[cfg(feature = "ledger-audit")]
pub mod audit;

// ------------------------------------------------------------------ the total

/// The share of the engine's total the ledger may hold: E = total / 4
/// (plan C r4 section 1.1, a reviewed constant).
pub const SHARE_DEN: u64 = 4;
/// The allocator-overhead factor phi = FRAG_NUM / FRAG_DEN = 21/8, calibrated
/// (no-cliffs C r4 section 1.2) against the committed pages a fresh
/// WebAssembly instance grows by per byte requested at the peak: the worst
/// first call of the five workloads is 1.677431 (bnf6), times the plan's 1.5
/// margin = 2.516 <= 2.625 (VM3, Oct 25; the phi-probe build on
/// nocliffs/phi-probe).  A finite sample, not a general bound: the page
/// growth itself stays bounded by the growth envelope and its permits.
pub const FRAG_NUM: u64 = 21;
pub const FRAG_DEN: u64 = 8;
/// The nominal total when the host gives none: D0's fallback (1 GiB).
pub const NOMINAL_TOTAL: u64 = 1 << 30;
const WASM_BYTES: u64 = 1 << 32;

/// Where the total came from (lib/_capacity.py engine_total's status).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TotalStatus {
    Observed,
    Zero,
    Nominal,
    /// WebAssembly only (C r16b section 3.2): no shared row applies, so
    /// there is no shared check (never from a native host)
    Absent,
}

impl TotalStatus {
    /// As the hosts push it: 0 observed, 1 zero, 2 nominal.
    pub fn from_code(c: u32) -> Option<TotalStatus> {
        match c {
            0 => Some(TotalStatus::Observed),
            1 => Some(TotalStatus::Zero),
            2 => Some(TotalStatus::Nominal),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            TotalStatus::Observed => "observed",
            TotalStatus::Zero => "zero",
            TotalStatus::Nominal => "nominal",
            TotalStatus::Absent => "absent",
        }
    }
}

/// The engine's total: bytes, status, and whether it also bounds the host.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Total {
    pub bytes: u64,
    pub status: TotalStatus,
    pub joint: bool,
    /// WebAssembly: the host found an applicable row that is joint or
    /// unknown (C r17 section 1.3), so the ledger is not certified there
    /// (natively each row is measured instead: always false)
    pub uncertified: bool,
}

const NOMINAL: Total = Total { bytes: NOMINAL_TOTAL, status: TotalStatus::Nominal, joint: false, uncertified: false };

/// E: the bytes the ledger may hold for this total.
pub fn allowance(t: Total) -> u64 {
    t.bytes / SHARE_DEN
}

/// The total pushed as WebAssembly numbers: bytes an integer from 0 to
/// 2^53, status 0, 1, 2 or 3 (absent: no shared row applies, C r16b
/// section 3.2), and `uncertified` 0 or 1 (C r17 section 1.3:
/// 1 when some applicable row is joint or unknown, from lib/_capacity.py
/// engine_rows; it was the least rows' joint flag before); anything else
/// is none.
pub fn total_from_wasm(bytes: f64, status: u32, uncertified: u32) -> Option<Total> {
    let ok = bytes.is_finite() && bytes >= 0.0 && bytes.fract() == 0.0 && bytes <= 9007199254740992.0;
    // (3: no shared row applies, C r16b section 3.2; WebAssembly hosts only)
    let status = if status == 3 { TotalStatus::Absent } else { TotalStatus::from_code(status)? };
    (ok && uncertified <= 1).then_some(Total { bytes: bytes as u64, status, joint: uncertified == 1, uncertified: uncertified == 1 })
}

/// The instance-local total (C r16b sections 1-3: a row bounding this one
/// WebAssembly memory's address space, the wasm32 ceiling), checked without
/// R_ret: retired siblings are outside its scope.  None: no instance row
/// (no instance check, as before C r16b).  The WebAssembly host pushes it
/// with the shared total; tests.
pub fn set_instance_total(total: Option<Total>) {
    state().instance = total;
}

/// Set the sticky fault (an invalid figure from the host, C r16b section
/// 3.2: never certified from then on).
pub fn set_fault() {
    state().fault = true;
}

/// Whether the sticky fault is set.
pub fn faulted() -> bool {
    state().fault
}

/// The instance-local total in force, if any.
pub fn instance_total() -> Option<Total> {
    state().instance
}

/// The instance-local total pushed as WebAssembly numbers: bytes as in
/// total_from_wasm, status 0, 1 or 2, or 3 for none; Err for anything else.
// (the one error is "invalid": the web export sets the sticky fault for it)
#[allow(clippy::result_unit_err)]
pub fn instance_total_from_wasm(bytes: f64, status: u32) -> Result<Option<Total>, ()> {
    if status == 3 {
        return Ok(None);
    }
    match total_from_wasm(bytes, status, 0) {
        Some(t) if t.status != TotalStatus::Absent => Ok(Some(t)),
        _ => Err(()),
    }
}

/// Whether the pushed totals certify (WebAssembly; C r17 section 1.3, C
/// r16b section 3.2): no fault, no joint or unknown applicable row, every
/// total present observed, and an observed instance total when the shared
/// one is absent.
fn wasm_totals_certified(fault: bool, t: Total, instance: Option<Total>) -> bool {
    let inst_ok = instance.is_none_or(|i| i.status == TotalStatus::Observed);
    !fault
        && !t.uncertified
        && inst_ok
        && match t.status {
            TotalStatus::Observed => true,
            TotalStatus::Absent => instance.is_some(),
            _ => false,
        }
}

/// Set the total (the WebAssembly host pushes it before a dispatch; tests).
/// Changing the total leaves live blocks and the initial pages unchanged.
pub fn set_total(total: Option<Total>) {
    let mut s = state();
    s.total = total;
    #[cfg(not(target_arch = "wasm32"))]
    {
        s.total_at = total.map(|_| std::time::Instant::now());
    }
}

/// R_ret and the failed-creation fault, pushed by the WebAssembly host (C r14
/// section 2, r15 section 4, r17 section 2): `bytes` must be finite, >= 0,
/// an integer, at most 2^53 - 1 and a multiple of the 64 KiB page;
/// `faulted` 0 or 1.  Anything else is an internal error and a sticky fault
/// (fail closed: the ledger is not certified from then on).  A fault, once
/// set, stays: neither this nor a total refresh clears it.
pub fn set_retired(bytes: f64, faulted: u32) -> Result<(), EngineError> {
    let ok = bytes.is_finite() && bytes >= 0.0 && bytes.fract() == 0.0 && bytes <= 9007199254740991.0 && (bytes as u64).is_multiple_of(PAGE) && faulted <= 1;
    let mut s = state();
    if !ok {
        s.fault = true;
        drop(s);
        return Err(EngineError::Internal(format!("an invalid retired-bytes figure ({}, fault {})", bytes, faulted)));
    }
    s.retired = bytes as u64;
    s.fault |= faulted == 1;
    Ok(())
}

/// R_ret as the ledger holds it (diagnostics, tests).
pub fn retired_bytes() -> u64 {
    state().retired
}

/// Set the total and every applicable row with its usage measure (the
/// native host; tests).  The measures' files are opened here, outside the
/// lock.
#[cfg(not(target_arch = "wasm32"))]
pub fn set_total_and_measure(total: Option<Total>, rows: &[Row]) {
    let m = Measure::open(rows);
    let mut s = state();
    s.total = total;
    s.total_at = total.map(|_| std::time::Instant::now());
    s.measure = m;
}

/// The native host's answer when the ledger asks for its total.
#[cfg(not(target_arch = "wasm32"))]
pub enum HostAnswer {
    /// the total and every applicable row
    Total(Total, Vec<Row>),
    /// no usable answer: the nominal total, uncertified (and asked again)
    Unreadable,
    /// the host did not ask its source on this thread (no caller there to
    /// receive what the source might raise): the total in force stays, still
    /// due for its refresh, and `certified` is false until a fresh answer
    NotAsked,
}

#[cfg(not(target_arch = "wasm32"))]
impl HostAnswer {
    /// A host's answer from its parts, as the bindings receive them (the
    /// Python extension's set_memory_total_source and the native addon's
    /// total host share it): None, or (bytes, status code, joint, rows), each
    /// row (kind, path, figure).  An unknown status is Unreadable; an unknown
    /// row kind (or a cgroup row without its path) is kept as Unknown, so the
    /// ledger fails closed rather than drops it.
    pub fn from_parts(parts: Option<(u64, u32, bool, Vec<(String, Option<String>, u64)>)>) -> HostAnswer {
        let Some((bytes, status, joint, rows)) = parts else {
            return HostAnswer::Unreadable;
        };
        let Some(status) = TotalStatus::from_code(status) else {
            return HostAnswer::Unreadable;
        };
        let total = Total { bytes, status, joint, uncertified: false };
        let rows = rows
            .into_iter()
            .map(|(k, p, figure)| {
                let kind = match (k.as_str(), p) {
                    ("cgroup", Some(p)) => MeasureKind::Cgroup(p),
                    ("address_space", _) => MeasureKind::AddressSpace,
                    ("data_segment", _) => MeasureKind::DataSegment,
                    ("physical", _) => MeasureKind::Physical,
                    ("windows_job", _) => MeasureKind::WindowsJob,
                    ("windows_physical", _) => MeasureKind::WindowsPhysical,
                    _ => MeasureKind::Unknown,
                };
                Row { kind, figure }
            })
            .collect();
        HostAnswer::Total(total, rows)
    }
}

/// The native host: its answer, and whether this thread may ask it at all
/// (published together, in the one registration that stands).  `may_ask`
/// false means the answer here would be NotAsked, so a refresh on this
/// thread could change nothing (C-2c-i hot path, scope r3 section 1).
#[cfg(not(target_arch = "wasm32"))]
struct TotalHost {
    answer: Box<dyn Fn() -> HostAnswer + Send + Sync>,
    may_ask: fn() -> bool,
}
#[cfg(not(target_arch = "wasm32"))]
static TOTAL_HOST: std::sync::OnceLock<TotalHost> = std::sync::OnceLock::new();
/// (the native host's TOTAL, a limit, not a usage, is asked again when 100
/// ms old; the usage measure itself is never cached: C r13 section 1)
#[cfg(not(target_arch = "wasm32"))]
const TOTAL_REFRESH: std::time::Duration = std::time::Duration::from_millis(100);

/// Register the native host's total and applicable rows (the first
/// registration stands): asked outside the ledger's lock.
#[cfg(not(target_arch = "wasm32"))]
pub fn set_total_host(f: impl Fn() -> HostAnswer + Send + Sync + 'static) {
    set_total_host_asking(f, || true);
}

/// Register the native host's total with its `may_ask` predicate: true on a
/// thread where `f` would ask its source, false where it would answer
/// NotAsked.  It runs outside the ledger's lock, so it must be a plain
/// thread-local read (no lock, no host code).  The first registration of
/// either kind stands.
#[cfg(not(target_arch = "wasm32"))]
pub fn set_total_host_asking(f: impl Fn() -> HostAnswer + Send + Sync + 'static, may_ask: fn() -> bool) {
    let _ = TOTAL_HOST.set(TotalHost { answer: Box::new(f), may_ask });
}

/// Take the native host's answer.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn apply_host_answer(a: HostAnswer) {
    match a {
        HostAnswer::Total(t, rows) => set_total_and_measure(Some(t), &rows),
        HostAnswer::Unreadable => set_total_and_measure(None, &[]),
        HostAnswer::NotAsked => {}
    }
}

/// The total in force (refreshed from the native host when 100 ms old,
/// outside the lock), or the nominal one.
pub fn total() -> Total {
    #[cfg(not(target_arch = "wasm32"))]
    if let Some(host) = TOTAL_HOST.get() {
        let stale = state().total_at.is_none_or(|t| t.elapsed() >= TOTAL_REFRESH);
        if stale {
            apply_host_answer((host.answer)());
        }
    }
    state().total.unwrap_or(NOMINAL)
}

/// Whether the total is fresh enough to certify: always without a native
/// host (tests; a total set directly); with one, answered within
/// TOTAL_REFRESH.  A read on a thread that could not ask its source
/// (HostAnswer::NotAsked) leaves it stale: then nothing is certified on it,
/// and a certification-dependent chain refuses (the correctness review's #164 r3 gate).
#[cfg(not(target_arch = "wasm32"))]
fn total_fresh(s: &State) -> bool {
    TOTAL_HOST.get().is_none() || s.total_at.is_some_and(|t| t.elapsed() < TOTAL_REFRESH)
}

/// Whether every applicable row is checked on this platform with this
/// total (fail-closed: a cap may be removed on the ledger's strength only
/// where this is true).  Natively: every row has a fresh measure.  In
/// WebAssembly: an observed total whose rows are all engine-only (the host's
/// classification, C r17 section 1.3; a joint row has no fresh measure in
/// the instance yet).
pub fn certified() -> bool {
    let _ = total();
    #[cfg(target_arch = "wasm32")]
    {
        let s = state();
        s.total.is_some_and(|t| wasm_totals_certified(s.fault, t, s.instance))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        // every row must have opened AND read freshly now (the correctness review's
        // CORR-C2A-1: an opened file whose contents are unreadable or
        // invalid doesn't certify; admissions re-check at their own read)
        #[cfg(any(test, feature = "test-hooks"))]
        if hooks::UNREADABLE.load(Relaxed) {
            return false;
        }
        measure::prepare();
        let mut s = state();
        !s.fault && total_fresh(&s) && s.total.is_some() && s.measure.available() && s.measure.read_each(|_| {})
    }
}

// ------------------------------------------------------------------ errors

/// A memory refusal: what was asked, and the figures it was refused on.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Refusal {
    pub what: String,
    /// the scope of the row that refused (C r16b): "shared", "instance" or
    /// "native"
    pub row: &'static str,
    pub need: u64,
    /// E, the ledger's allowance
    pub allowance: u64,
    /// the live estimate L and gross outstanding obligations O at the check
    pub live: u64,
    pub outstanding: u64,
    pub total: u64,
    pub status: TotalStatus,
    pub joint: bool,
    /// Some(room_for(available)) when an availability check refused: the
    /// machine's (the physical row) or another row's room (its figure less
    /// what is in use under it)
    pub available: Option<u64>,
    /// whether L was measured (false: fail-closed platform or unreadable)
    pub measured: bool,
    /// R_ret, the retired WebAssembly instances' pages counted as live in
    /// this domain (C r14 section 2; 0 natively)
    pub retired: u64,
}

/// The engine's typed errors: a memory refusal (D1's error on the host), or
/// an internal guard that found a bug (never reported as memory).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EngineError {
    Memory(Refusal),
    Internal(String),
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EngineError::Memory(r) => match r.available {
                Some(a) => write!(f, "{}: {} more bytes do not fit in the {} bytes this machine has available (beyond its reserve)", r.what, r.need, a),
                None if r.row == "instance" => write!(
                    f,
                    "{}: {} more bytes do not fit in this engine instance: {} in use and {} reserved, against {} (a quarter of its {} bytes of address space)",
                    r.what, r.need, r.live, r.outstanding, r.allowance, r.total
                ),
                None if r.retired > 0 => write!(
                    f,
                    "{}: {} more bytes do not fit: {} in use, {} held by retired engine instances and {} reserved, against {} (a quarter of the engine's {} total of {} bytes)",
                    r.what, r.need, r.live, r.retired, r.outstanding, r.allowance, r.status.name(), r.total
                ),
                None => write!(
                    f,
                    "{}: {} more bytes do not fit: {} in use and {} reserved, against {} (a quarter of the engine's {} total of {} bytes)",
                    r.what, r.need, r.live, r.outstanding, r.allowance, r.status.name(), r.total
                ),
            },
            EngineError::Internal(m) => write!(f, "internal error in the engine's memory ledger: {}", m),
        }
    }
}

impl std::error::Error for EngineError {}

// ------------------------------------------------------------------ the state

/// The chains' outstanding sums: a fixed slot table (no allocation under the
/// lock).  More concurrent chains than slots is an internal error.
const CHAIN_SLOTS: usize = 256;

struct State {
    total: Option<Total>,
    /// WebAssembly: the instance-local total (C r16b), checked without R_ret
    instance: Option<Total>,
    #[cfg(not(target_arch = "wasm32"))]
    total_at: Option<std::time::Instant>,
    #[cfg(not(target_arch = "wasm32"))]
    measure: Measure,
    /// Baseline for synthetic page tests without a live allocator.
    baseline: Option<u64>,
    /// WebAssembly: R_ret, the pages of retired instances of this domain
    /// still pending their finalizers (C r14 section 2), set by the host
    retired: u64,
    /// WebAssembly: a sticky fault (an invalid retired figure, or the
    /// host's failed-creation debt, C r15 section 4 and r17 section 2): not
    /// certified from then on; an ordinary total refresh doesn't clear it
    fault: bool,
    /// WebAssembly: the bytes of the growth permit in flight on this
    /// instance (C r15 section 2: at most one), 0 for none
    permit_in_flight: u64,
    /// the last committed growth's Delta-L (audit only)
    last_growth_delta: u64,
    outstanding: u64,
    resident: u64,
    /// bytes ever converted to residents (C r12 section 2's C)
    converted: u64,
    chains: [(u64, u64); CHAIN_SLOTS],
    /// chains whose operation was entered as certification-dependent
    /// (`Operation::enter_certified`): their admissions never fall back to
    /// an unmeasured check (0: an empty slot)
    certified_chains: [u64; CHAIN_SLOTS],
}

static STATE: Mutex<State> = Mutex::new(State {
    total: None,
    instance: None,
    #[cfg(not(target_arch = "wasm32"))]
    total_at: None,
    #[cfg(not(target_arch = "wasm32"))]
    measure: Measure::NONE,
    baseline: None,
    retired: 0,
    fault: false,
    permit_in_flight: 0,
    last_growth_delta: 0,
    outstanding: 0,
    resident: 0,
    converted: 0,
    chains: [(0, 0); CHAIN_SLOTS],
    certified_chains: [0; CHAIN_SLOTS],
});

/// Mirrors of O and R_res for the test-only audit allocator, which must not
/// take the lock.
pub(crate) static O_MIRROR: AtomicU64 = AtomicU64::new(0);
pub(crate) static RES_MIRROR: AtomicU64 = AtomicU64::new(0);

fn state() -> std::sync::MutexGuard<'static, State> {
    // (every update is a few integer operations that cannot panic halfway)
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

impl State {
    /// Err(()) when every slot is taken (the caller reports it after the
    /// lock is released: no allocation under the lock).
    fn chain_add(&mut self, chain: u64, x: u64) -> Result<(), ()> {
        if let Some(slot) = self.chains.iter_mut().find(|s| s.0 == chain && s.1 > 0) {
            slot.1 += x;
            return Ok(());
        }
        match self.chains.iter_mut().find(|s| s.1 == 0) {
            Some(slot) => {
                *slot = (chain, x);
                Ok(())
            }
            None => Err(()),
        }
    }

    fn chain_take(&mut self, chain: u64, x: u64) -> u64 {
        match self.chains.iter_mut().find(|s| s.0 == chain && s.1 > 0) {
            Some(slot) => {
                let t = x.min(slot.1);
                slot.1 -= t;
                t
            }
            None => 0,
        }
    }

    fn chain_sum(&self, chain: u64) -> u64 {
        self.chains.iter().filter(|s| s.0 == chain).map(|s| s.1).sum()
    }

    fn is_certified_chain(&self, chain: u64) -> bool {
        chain != 0 && self.certified_chains.contains(&chain)
    }

    fn mark_certified_chain(&mut self, chain: u64) -> Result<(), ()> {
        match self.certified_chains.iter_mut().find(|c| **c == 0) {
            Some(slot) => {
                *slot = chain;
                Ok(())
            }
            None => Err(()),
        }
    }

    fn unmark_certified_chain(&mut self, chain: u64) {
        for c in self.certified_chains.iter_mut().filter(|c| **c == chain) {
            *c = 0;
        }
    }

    fn set_outstanding(&mut self, v: u64) {
        self.outstanding = v;
        O_MIRROR.store(v, Relaxed);
    }

    fn set_resident(&mut self, v: u64) {
        self.resident = v;
        RES_MIRROR.store(v, Relaxed);
    }
}

/// The gross outstanding obligations, all chains.
pub fn outstanding_bytes() -> u64 {
    state().outstanding
}

/// The registered residents.
pub fn resident_bytes() -> u64 {
    state().resident
}

/// The gross outstanding obligations of one chain.
pub fn chain_outstanding(chain: u64) -> u64 {
    state().chain_sum(chain)
}

/// The live estimate L now (a fresh read; diagnostics and the host's joint
/// check).
pub fn live_estimate() -> u64 {
    #[cfg(not(target_arch = "wasm32"))]
    measure::prepare();
    let mut s = state();
    let (l, _, _) = live_locked(&mut s);
    l
}

fn tracked_live(s: &State) -> Option<u64> {
    #[cfg(any(target_arch = "wasm32", feature = "test-hooks"))]
    if growth::paged_committed().is_some() {
        return live::usage(s.resident);
    }
    let _ = s;
    None
}

/// L (and the availability bound, natively) under the lock, from a fresh
/// read; the third value is whether it was measured.
fn live_locked(s: &mut State) -> (u64, Option<u64>, bool) {
    #[cfg(any(target_arch = "wasm32", feature = "test-hooks"))]
    if let Some(l) = tracked_live(s) {
        return (l, None, true);
    }
    #[cfg(target_arch = "wasm32")]
    unreachable!();
    #[cfg(not(target_arch = "wasm32"))]
    {
        // (diagnostics: the largest row usage; admissions check each row)
        let (mut usage, mut available) = (0u64, None);
        let measured = s.measure.read_each(|r| {
            usage = usage.max(r.usage);
            available = available.or(r.available);
        });
        if measured {
            (usage.max(s.resident), available, true)
        } else {
            (s.resident, None, false)
        }
    }
}

/// D0's reserve for an availability figure: 256 MiB + ceil(a / 10).
pub fn reserve_for(available: u64) -> u64 {
    (256 << 20) + available.div_ceil(10)
}

/// The room of an availability figure: what is beyond its reserve, and never
/// less than a quarter of it (lib/_capacity.py share_of's rule for a small
/// session: with the reserve alone, no call at all is admitted once less than
/// about 284 MiB is free, a 1.5 kB request included).
pub fn room_for(available: u64) -> u64 {
    available.saturating_sub(reserve_for(available)).max(available / 4)
}

// ------------------------------------------------------------------ chains

static NEXT_CHAIN: AtomicU64 = AtomicU64::new(1);

thread_local! {
    static CHAIN: Cell<u64> = const { Cell::new(0) };
    /// exclusive mode (no-cliffs C r8 section 2): every parallel entry runs
    /// sequentially on its calling thread while it is set
    static EXCLUSIVE: Cell<bool> = const { Cell::new(false) };
}

/// The current thread's chain (0: no outer entry).
pub fn current_chain() -> u64 {
    CHAIN.with(|c| c.get())
}

/// Whether this thread runs in exclusive mode (C r8 section 2: the wrapper
/// in sagebrush-par then runs every parallel entry sequentially here).
pub fn is_exclusive() -> bool {
    EXCLUSIVE.with(|e| e.get())
}

/// What a parallel closure inherits from the thread that spawned it
/// (no-cliffs C-2c scope r2 section 1.2): its chain and the exclusive flag.
/// Identity only: never an asking call or an operation, whose thread-bound
/// guards stay on the owner thread.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Context {
    pub chain: u64,
    pub exclusive: bool,
}

impl Context {
    /// This thread's context.
    pub fn current() -> Context {
        Context { chain: current_chain(), exclusive: is_exclusive() }
    }

    /// Install this context on the current thread until the guard drops;
    /// the thread's previous context then comes back, on success, error,
    /// panic or Stop alike (a reused pool thread keeps nothing).  Entering
    /// the context already installed writes nothing (the parallel wrapper
    /// does it per item, millions of times in one call); the guard still
    /// restores on drop, in any drop order.
    pub fn enter(self) -> ContextGuard {
        let prev = Context::current();
        if prev != self {
            CHAIN.with(|c| c.set(self.chain));
            EXCLUSIVE.with(|e| e.set(self.exclusive));
        }
        ContextGuard { prev, _thread: ThreadBound::default() }
    }
}

/// The guard of [`Context::enter`]: restores the previous context when
/// dropped.  Thread-bound (neither Send nor Sync).
#[must_use = "the context is restored as soon as the guard is dropped"]
pub struct ContextGuard {
    prev: Context,
    _thread: ThreadBound,
}

impl Drop for ContextGuard {
    fn drop(&mut self) {
        // (the thread ends at `prev` whatever happened in between: written
        // only when it isn't there already)
        if Context::current() != self.prev {
            CHAIN.with(|c| c.set(self.prev.chain));
            EXCLUSIVE.with(|e| e.set(self.prev.exclusive));
        }
    }
}

/// Refresh a stale total where this thread may ask the host's source (C-2c
/// scope r2 section 2.3): the parallel wrapper calls it before handing work
/// out.  The host alone decides whether this thread is the asking owner (the
/// Python host answers NotAsked on any other thread, so a worker refreshes
/// nothing and never moves the total's age); the source runs outside the
/// ledger's lock, as for any admission.
///
/// Where it could change nothing it returns at once, without the lock (the
/// parallel wrapper calls it on every entry, ~10^4 times in one modsym call):
/// with no native host the read was all it did, and on a thread whose
/// `may_ask` is false the host's answer would be NotAsked.  Anywhere else it
/// is `total()`, unchanged: an owner refreshes exactly as before.
pub fn refresh_if_owner() {
    #[cfg(not(target_arch = "wasm32"))]
    match TOTAL_HOST.get() {
        None => return,
        Some(host) if !(host.may_ask)() => return,
        Some(_) => {}
    }
    let _ = total();
}

/// Run f under a given chain (a parallel closure runs under its parent's).
pub fn with_chain<T>(chain: u64, f: impl FnOnce() -> T) -> T {
    struct Restore(u64);
    impl Drop for Restore {
        fn drop(&mut self) {
            CHAIN.with(|c| c.set(self.0));
        }
    }
    let _r = Restore(CHAIN.with(|c| c.replace(chain)));
    f()
}

/// An engine entry: the outer one on a thread starts a chain, nested ones
/// join it.  The outer entry's exit requires the chain's outstanding
/// obligations to be zero: [`Operation::finish`] releases what remained
/// (cleanup first, under the lock), then reports it as an internal error; a
/// drop (an unwind) only releases it.
///
/// An operation installs and clears its own thread's chain, so it is bound to
/// that thread: it is neither Send nor Sync (a worker joins the chain with
/// [`with_chain`], it does not take the guard).
///
/// ```compile_fail
/// fn send<T: Send>(_: T) {}
/// send(sagebrush_ledger::Operation::enter());
/// ```
///
/// ```compile_fail
/// fn sync<T: Sync>() {}
/// sync::<sagebrush_ledger::Operation>();
/// ```
///
/// (the same check compiles for a type that may move, a reservation)
///
/// ```
/// fn send<T: Send>() {}
/// send::<sagebrush_ledger::Reservation>();
/// ```
pub struct Operation {
    chain: u64,
    outer: bool,
    done: bool,
    /// this operation marked its chain certification-dependent (and unmarks
    /// it when it ends)
    protected: bool,
    _thread: ThreadBound,
}

/// (a marker that makes a guard of thread-local state neither Send nor Sync)
type ThreadBound = std::marker::PhantomData<*const ()>;

impl Operation {
    pub fn enter() -> Operation {
        let cur = current_chain();
        if cur != 0 {
            return Operation { chain: cur, outer: false, done: false, protected: false, _thread: ThreadBound::default() };
        }
        let chain = NEXT_CHAIN.fetch_add(1, Relaxed);
        CHAIN.with(|c| c.set(chain));
        Operation { chain, outer: true, done: false, protected: false, _thread: ThreadBound::default() }
    }

    /// Enter an operation that DEPENDS on certification: a caller that
    /// lifts a cap on the ledger's strength (no-cliffs C r17; the correctness review's
    /// CORR-C2A-1 refresh case).  None unless `certified()` holds now; then,
    /// for as long as it lasts, every admission on its chain needs a fresh
    /// measured read of every applicable row, and refuses otherwise.  A total
    /// refresh that leaves a row unmeasured or unknown, or a host source that
    /// fails, can't silently downgrade it to the unmeasured check.  (None
    /// also when the chain can't be marked: the caller takes its capped
    /// route.)
    pub fn enter_certified() -> Option<Operation> {
        if !certified() {
            return None;
        }
        let mut op = Operation::enter();
        let mut s = state();
        if s.is_certified_chain(op.chain) {
            return Some(op); // (nested in a certification-dependent chain)
        }
        if s.mark_certified_chain(op.chain).is_err() {
            return None;
        }
        op.protected = true;
        Some(op)
    }

    pub fn chain(&self) -> u64 {
        self.chain
    }

    pub fn finish(mut self) -> Result<(), EngineError> {
        self.done = true;
        let left = self.close();
        if left > 0 {
            Err(EngineError::Internal(format!("{} reserved bytes outlived their call (released at its end)", left)))
        } else {
            Ok(())
        }
    }

    fn close(&mut self) -> u64 {
        if self.protected {
            self.protected = false;
            state().unmark_certified_chain(self.chain);
        }
        if !self.outer {
            return 0;
        }
        CHAIN.with(|c| c.set(0));
        let mut s = state();
        let left = s.chain_take(self.chain, !0u64);
        let o = s.outstanding - left;
        s.set_outstanding(o);
        left
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        if !self.done {
            self.close();
        }
    }
}

// ------------------------------------------------------------------ reservations

/// Reserved bytes, released when dropped (or made resident).
#[must_use = "a reservation is released as soon as it is dropped"]
pub struct Reservation {
    amount: u64,
    chain: u64,
}

/// Registered resident bytes (a cache entry, a result), released when the
/// owner drops this.
#[must_use = "a resident is unregistered as soon as it is dropped"]
pub struct Resident {
    amount: u64,
}

impl Resident {
    pub fn amount(&self) -> u64 {
        self.amount
    }
}

impl Drop for Resident {
    fn drop(&mut self) {
        let mut s = state();
        let r = s.resident - self.amount.min(s.resident);
        s.set_resident(r);
    }
}

impl Reservation {
    pub fn amount(&self) -> u64 {
        self.amount
    }

    /// Reserve `extra` more bytes (a growing credit), checked as a new
    /// admission.
    pub fn grow(&mut self, what: &str, extra: u64) -> Result<(), EngineError> {
        admit(what, extra, self.chain, 0, 0)?;
        self.amount += extra;
        Ok(())
    }

    /// The reserved bytes now live in an object that outlives the
    /// reservation: they leave O and become a registered resident, in one
    /// critical section (C r10 section 1).
    pub fn register_resident(mut self) -> Resident {
        let amount = std::mem::take(&mut self.amount);
        let mut s = state();
        let t = s.chain_take(self.chain, amount);
        let o = s.outstanding - t;
        s.set_outstanding(o);
        let r = s.resident + amount;
        s.set_resident(r);
        s.converted += amount;
        Resident { amount }
    }

    /// The allocations made while the returned guard lives are this
    /// reservation's (the test-only audit attributes them; a no-op
    /// otherwise).
    pub fn scope(&self) -> Scope {
        Scope::enter_with(self.amount)
    }
}

impl Drop for Reservation {
    fn drop(&mut self) {
        if self.amount > 0 {
            let mut s = state();
            let t = s.chain_take(self.chain, self.amount);
            let o = s.outstanding - t;
            s.set_outstanding(o);
        }
    }
}

thread_local! {
    pub(crate) static COVER: Cell<u32> = const { Cell::new(0) };
    // (the innermost reservation scope: its amount, and the audit's live bytes when it began; u64::MAX: a scope with
    // no amount of its own, a span's, a fence's or a resident's.  The test-only audit's per-scope check reads it.)
    pub(crate) static SCOPE_TOP: Cell<(u64, u64)> = const { Cell::new((u64::MAX, 0)) };
}

/// A coverage scope: allocations made on this thread while it lives belong
/// to a governing reservation, span, fence or resident under construction
/// (C r12 section 4).  Only the test-only audit reads it.  Bound to its
/// thread like [`Operation`]:
///
/// ```compile_fail
/// fn send<T: Send>(_: T) {}
/// send(sagebrush_ledger::Scope::enter());
/// ```
///
/// ```compile_fail
/// fn sync<T: Sync>() {}
/// sync::<sagebrush_ledger::Scope>();
/// ```
pub struct Scope(ThreadBound, (u64, u64), (u64, u64));

impl Scope {
    pub fn enter() -> Scope {
        Scope::enter_with(u64::MAX)
    }

    /// A reservation's scope: its allocations are this reservation's, of
    /// `amount` bytes (the audit's per-scope check).
    fn enter_with(amount: u64) -> Scope {
        COVER.with(|c| c.set(c.get() + 1));
        #[cfg(feature = "ledger-audit")]
        let live = audit::live();
        #[cfg(not(feature = "ledger-audit"))]
        let live = 0;
        let prev = SCOPE_TOP.with(|t| t.replace((amount, live)));
        Scope(ThreadBound::default(), prev, (amount, live))
    }
}

impl Drop for Scope {
    /// The enclosing scope resumes, its own: what this scope's allocations
    /// still hold is this scope's (its own reservation's, or a span's,
    /// fence's or resident's), so the enclosing scope's start moves past it,
    /// and its check counts only its own growth.
    fn drop(&mut self) {
        SCOPE_TOP.with(|t| {
            // (a scope nested in this one moved its start on, never back)
            debug_assert!(t.get().0 == self.2 .0 && t.get().1 >= self.2 .1, "scopes end in the reverse order they began");
            #[cfg(feature = "ledger-audit")]
            let held = audit::live().saturating_sub(self.2 .1);
            #[cfg(not(feature = "ledger-audit"))]
            let held = 0;
            t.set((self.1 .0, self.1 .1.saturating_add(held)))
        });
        COVER.with(|c| c.set(c.get() - 1));
    }
}

#[cfg(any(test, feature = "test-hooks"))]
pub mod hooks {
    //! Tests only: fake rows (the measures as read under the lock) and a
    //! pause between the read and the commit.
    use super::*;

    /// (limit, None: the total's bytes; usage; machine availability)
    pub(crate) type FakeRow = (Option<u64>, u64, Option<u64>);
    pub(crate) static FAKE: Mutex<Option<Vec<FakeRow>>> = Mutex::new(None);
    pub(crate) static PAUSE: Mutex<Option<std::sync::Arc<std::sync::Barrier>>> = Mutex::new(None);
    pub(crate) static UNREADABLE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    /// the fake instance's committed bytes (u64::MAX: none, the native
    /// ledger); with one set, growth runs on pages as in WebAssembly
    pub(crate) static FAKE_COMMITTED: AtomicU64 = AtomicU64::new(u64::MAX);

    /// Run growth on fake pages (WebAssembly's model) with this many
    /// committed bytes, or none (the native ledger).
    pub fn set_fake_committed(bytes: Option<u64>) {
        FAKE_COMMITTED.store(bytes.unwrap_or(u64::MAX), Relaxed);
    }

    /// A fake `memory.grow` of `bytes` (after a permit).
    pub fn fake_grow(bytes: u64) {
        let c = FAKE_COMMITTED.load(Relaxed);
        assert_ne!(c, u64::MAX, "no fake pages");
        FAKE_COMMITTED.store(c + bytes, Relaxed);
    }

    /// Files to write between a cgroup row's reads: (stage, path, text),
    /// stage 1 after the first usage read, 2 after the stat read (a cache
    /// that grows or shrinks mid-measure).
    pub(crate) static BETWEEN_READS: Mutex<Vec<(u8, String, String)>> = Mutex::new(Vec::new());

    /// Write these files at that stage of every cgroup row's next reads
    /// (empty: none).
    pub fn set_between_reads(script: Vec<(u8, String, String)>) {
        *BETWEEN_READS.lock().unwrap() = script;
    }

    pub(crate) fn run_between_reads(stage: u8) {
        for (s, path, text) in BETWEEN_READS.lock().unwrap().iter() {
            if *s == stage {
                std::fs::write(path, text).unwrap();
            }
        }
    }

    pub(crate) fn fake_committed() -> Option<u64> {
        match FAKE_COMMITTED.load(Relaxed) {
            c if c == u64::MAX => None,
            c => Some(c),
        }
    }

    /// Every check's fresh read fails (an opened measure whose contents
    /// became unreadable), until cleared: certified() is false and an
    /// admission refuses.
    pub fn set_fake_unreadable(on: bool) {
        UNREADABLE.store(on, Relaxed);
    }

    /// One row at the total's limit with this usage (and availability),
    /// read by every check until cleared.
    pub fn set_fake_usage(usage: Option<(u64, Option<u64>)>) {
        *FAKE.lock().unwrap() = usage.map(|(u, a)| vec![(None, u, a)]);
    }

    /// Several rows, each (limit, usage, availability), read by every check
    /// until cleared (C r17 section 1.4).
    pub fn set_fake_rows(rows: Option<Vec<(u64, u64, Option<u64>)>>) {
        *FAKE.lock().unwrap() = rows.map(|v| v.into_iter().map(|(l, u, a)| (Some(l), u, a)).collect());
    }

    /// The next admission waits on `b` twice between its read and its
    /// commit, still holding the ledger's lock (a concurrent ledger
    /// transition must wait).
    pub fn pause_next_admission(b: std::sync::Arc<std::sync::Barrier>) {
        *PAUSE.lock().unwrap() = Some(b);
    }
}

/// One row's check (C r13; C r17 section 1.3; C r16 section 1's per-row
/// measure rule): phi (L_r + R_ret + O + x) <= E_r, R_ret only on the
/// WebAssembly watermark row (0 on native rows),
/// E_r = figure / 4, L_r = R_res on a row whose room is measured, else
/// max(the row's usage, R_res); and where the room is measured,
/// O + x <= room_for(available).  In u128: no overflow for any u64
/// inputs.  Some((allowance, room)) when it refuses (room: Some for the
/// availability check).
fn row_refuses(figure: u64, live: u64, retired: u64, available: Option<u64>, outstanding: u64, x: u64, plain: u64) -> Option<(u64, Option<u64>)> {
    let e = figure / SHARE_DEN;
    let gross = live as u128 + retired as u128 + outstanding as u128 + x as u128;
    // Only the two exact-size spans (see reserve_parse). Even a bad
    // length cannot discount retired bytes or outstanding obligations.
    let spans = 2 * plain.min(live).min(x) as u128;
    if 2 * FRAG_NUM as u128 * (gross - spans) + 25 * spans > 2 * FRAG_DEN as u128 * e as u128 {
        return Some((e, None));
    }
    if let Some(a) = available {
        let room = room_for(a);
        if outstanding as u128 + x as u128 > room as u128 {
            return Some((e, Some(room)));
        }
    }
    None
}

/// The row a refusal names when no row check refused (an unmeasured or
/// unreadable check): the shared total in WebAssembly, natively the rows.
const DEFAULT_ROW: &str = if cfg!(target_arch = "wasm32") { "shared" } else { "native" };

/// The shared row in force (C r16b section 3.2, fail closed): the total as
/// pushed; none when it is absent and an instance row is checked; and the
/// nominal total when it is absent and no instance row applies (absence is
/// never an empty set of checks).
pub(crate) fn shared_row(t: Total, instance_checked: bool) -> Option<Total> {
    match t.status {
        TotalStatus::Absent if instance_checked => None,
        TotalStatus::Absent => Some(Total { bytes: NOMINAL_TOTAL, status: TotalStatus::Nominal, ..t }),
        _ => Some(t),
    }
}

/// A row that refused, with its own figures (C r16b: a refusal names the
/// binding row; R_ret only on the shared one).
#[derive(Clone, Copy)]
struct Hit {
    figure: u64,
    live: u64,
    allowance: u64,
    room: Option<u64>,
    row: &'static str,
    status: TotalStatus,
    joint: bool,
    retired: u64,
}

// The cache lives above this crate. Never call its owner under the ledger
// lock. Tables still held by a product remain live and are measured again.
static RECLAIM: std::sync::OnceLock<fn()> = std::sync::OnceLock::new();

pub fn set_cache_reclaimer(f: fn()) {
    let _ = RECLAIM.set(f);
}

fn admit(what: &str, x: u64, chain: u64, plain: u64, held: u64) -> Result<(), EngineError> {
    admit_once(what, x, chain, plain, held, None, true)
}

/// (`held`: bytes the caller has allocated already and holds no reservation
/// for: residents from this admission on, if it succeeds.  `old`: what the
/// caller gives back in the same step: not counted against it here, released
/// if the admission succeeds and untouched if it doesn't)
fn admit_once(what: &str, x: u64, chain: u64, plain: u64, held: u64, old: Option<&(Reservation, Resident)>, retry: bool) -> Result<(), EngineError> {
    let t = total();
    #[cfg(not(target_arch = "wasm32"))]
    measure::prepare();
    let mut s = state();
    let (old_reserved, old_resident) = old.map_or((0, 0), |(r, h)| (r.amount, h.amount));
    let outstanding = s.outstanding.saturating_sub(old_reserved);
    let resident = s.resident.saturating_sub(old_resident).saturating_add(held);
    // R_ret: always a term on the WebAssembly watermark row (C r16 section 1),
    // never on native rows (their measures don't involve instances)
    let retired = s.retired;
    let fault = s.fault;
    // the instance-local row (C r16b): its own pages, never R_ret
    let instance = s.instance;
    let tracked = tracked_live(&s);
    let inst_live = instance.and_then(|_| growth::paged_committed().map(|c| growth::paged_live(&mut s, c)));
    let plain = if tracked.is_some() { plain } else { 0 };
    // a certification-dependent chain never takes an unmeasured check
    let protected = s.is_certified_chain(chain);
    // every row is checked (C r17 section 1.3); the first that refuses is
    // reported, with its own figures (Hit).  The decision is made under
    // the lock, the error (which allocates) built after it is released.
    let mut first: Option<Hit> = None;
    let mut live_seen = resident;
    let mut on_row = |figure: u64, meta: Total, usage: u64, rr: u64, available: Option<u64>, row: &'static str| {
        // (a row whose room is measured: everything in use there, the
        // session's own memory too, is in the room, so the engine's share
        // holds the engine's bytes only)
        let live = if available.is_some() { resident } else { usage.max(resident) };
        live_seen = live_seen.max(live);
        if first.is_none() {
            if let Some((e, room)) = row_refuses(figure, live, rr, available, outstanding, x, plain) {
                first = Some(Hit { figure, live, allowance: e, room, row, status: meta.status, joint: meta.joint, retired: rr });
            }
        }
    };
    // (the shared row in force: none only beside a checked instance row)
    let shared = shared_row(t, inst_live.is_some());
    #[allow(unused_mut)]
    let mut faked = false;
    #[cfg(any(test, feature = "test-hooks"))]
    {
        let g = hooks::FAKE.lock().unwrap();
        if let Some(rows) = g.as_ref() {
            faked = true;
            // (the fake rows stand for the watermark row too: R_ret counts;
            // none when no shared row is in force)
            for &(figure, usage, available) in rows.iter().filter(|_| shared.is_some()) {
                let sh = shared.unwrap_or(t);
                on_row(figure.unwrap_or(sh.bytes), sh, usage, retired, available, "shared");
            }
        }
        drop(g);
        let b = hooks::PAUSE.lock().unwrap().take();
        if let Some(b) = b {
            b.wait();
            b.wait();
        }
    }
    #[allow(unused_mut)]
    let mut measured = true;
    // (the shared total, unless no shared row applies: C r16b section 3.2)
    if let (false, Some(sh), Some(l)) = (faked, shared, tracked) {
        on_row(sh.bytes, sh, l, retired, None, "shared");
    }
    if let (Some(i), Some(l)) = (instance, inst_live) {
        on_row(i.bytes, i, l, 0, None, "instance");
    }
    // (WebAssembly: a certification-dependent chain needs the total still
    // certified: observed, every applicable row engine-only)
    #[cfg(target_arch = "wasm32")]
    let unmeasurable = protected && !wasm_totals_certified(fault, t, instance);
    // (natively: a certification-dependent chain needs a fresh total, not one
    // left stale by a read that could not ask, HostAnswer::NotAsked)
    #[cfg(not(target_arch = "wasm32"))]
    #[allow(unused_mut)]
    let mut unmeasurable = protected && (fault || !total_fresh(&s));
    // a measure that opened but can't be read now fails closed at this
    // admission (the correctness review's CORR-C2A-1): no residents-only fallback that
    // would admit past an unmeasured row
    #[allow(unused_mut)]
    let mut unreadable = false;
    #[cfg(any(test, feature = "test-hooks"))]
    if faked && hooks::UNREADABLE.load(Relaxed) {
        unreadable = true;
        measured = false;
    }
    #[cfg(not(target_arch = "wasm32"))]
    if !faked && tracked.is_none() {
        if s.measure.available() {
            let meta = shared.unwrap_or(t);
            measured = s.measure.read_each(|r| on_row(r.figure, meta, r.usage, 0, r.available, "native"));
            unreadable = !measured;
        } else if protected {
            // a certification-dependent operation whose rows became
            // unmeasured or unknown at a refresh (or whose host source
            // failed): refused, never downgraded
            measured = false;
            unmeasurable = true;
        } else {
            // (an operation that never depended on certification, on rows
            // with no measure: no cap was lifted for it; the residents
            // against the total, as in C-1)
            measured = false;
            if let Some(sh) = shared {
                on_row(sh.bytes, sh, 0, 0, None, "native");
            }
        }
    }
    // Even a host that omits the instance row or pushes a larger total
    // cannot extend wasm32. Free blocks in committed pages remain usable.
    if let (None, Some(l)) = (first, tracked) {
        if l as u128 + outstanding as u128 + x as u128 > WASM_BYTES as u128 {
            first = Some(Hit { figure: WASM_BYTES, live: l, allowance: WASM_BYTES / SHARE_DEN,
                room: None, row: "instance", status: TotalStatus::Observed, joint: false, retired: 0 });
        }
    }
    // (an unmeasured or unreadable check names the shared row in force,
    // else the instance row, with that row's own figures)
    let fallback = match (shared, instance, inst_live) {
        (None, Some(i), Some(l)) => Hit { figure: i.bytes, live: l, allowance: allowance(i), room: None, row: "instance", status: i.status, joint: i.joint, retired: 0 },
        (sh, _, _) => {
            let sh = sh.unwrap_or(t);
            let rr = if DEFAULT_ROW == "shared" { retired } else { 0 };
            Hit { figure: sh.bytes, live: live_seen, allowance: allowance(sh), room: None, row: DEFAULT_ROW, status: sh.status, joint: sh.joint, retired: rr }
        }
    };
    if (unreadable || unmeasurable) && first.is_none() {
        first = Some(fallback);
    }
    let first = first;
    let slots_full = first.is_none() && s.chain_add(chain, x).is_err();
    if first.is_none() && !slots_full {
        if let Some((r, _)) = old {
            s.chain_take(r.chain, r.amount);
        }
        s.set_outstanding(outstanding + x);
        s.set_resident(resident);
        s.converted += held;
        return Ok(());
    }
    drop(s);
    if slots_full {
        return Err(EngineError::Internal(format!("more than {} chains hold reservations at once", CHAIN_SLOTS)));
    }
    if retry && !unreadable && !unmeasurable {
        if let Some(reclaim) = RECLAIM.get() {
            reclaim();
            return admit_once(what, x, chain, plain, held, old, false);
        }
    }
    let h = first.unwrap_or(fallback);
    Err(EngineError::Memory(Refusal {
        what: what.to_string(),
        row: h.row,
        need: x,
        allowance: h.allowance,
        live: h.live,
        outstanding,
        total: h.figure,
        status: h.status,
        joint: h.joint,
        available: h.room,
        measured,
        retired: h.retired,
    }))
}

/// Reserve the full JSON tree bound. On wasm the longest unescaped
/// string of length `plain` occupies contiguous bytes in the live input
/// and one exact-size String in the tree. An 81,269,699-byte plain request
/// grew a fresh instance by 81,330,176 bytes during parsing (1.001x).
/// With the same 1.5 margin as phi, rounded up to sixteenths, these two
/// spans cost 25/16. All other bytes, including scratch, keep phi.
pub fn reserve_parse(x: u64, plain: u64) -> Result<Reservation, EngineError> {
    let chain = current_chain();
    admit("a JSON request's parsed form", x, chain, plain, 0)?;
    Ok(Reservation { amount: x, chain })
}

/// Reserve `x` bytes for `what` on the current chain, before allocating
/// them: Ok(reservation) or a typed memory refusal.
pub fn reserve(what: &str, x: u64) -> Result<Reservation, EngineError> {
    let chain = current_chain();
    admit(what, x, chain, 0, 0)?;
    Ok(Reservation { amount: x, chain })
}

/// Reserve `x` bytes more for a call that grew: `held` bytes of it are
/// allocated already, under what `lent` holds.  The engine's share counts
/// both; the room of a measured row counts `x` alone, since the measure sees
/// what is allocated.  On success `lent` becomes the new reservation and the
/// held bytes, registered, in one step; refused, it stays as it is.
pub fn reserve_beside(lent: &mut Option<(Reservation, Resident)>, what: &str, x: u64, held: u64) -> Result<(), EngineError> {
    let chain = current_chain();
    admit_once(what, x, chain, 0, held, lent.as_ref(), true)?;
    if let Some((r, h)) = lent {
        // (given back in that step)
        (r.amount, h.amount) = (0, 0);
    }
    *lent = Some((Reservation { amount: x, chain }, Resident { amount: held }));
    Ok(())
}

#[cfg(test)]
mod tests;
