// The ledger's admission, ownership and exit rules (plan C r13).  The tests
// share the process-wide state, so each takes SERIAL and starts from a clean
// ledger; the usage measures are fakes (hooks::set_fake_usage, set_fake_rows), read under
// the lock at every check as the real one is.
use super::*;
use std::sync::{Arc, Barrier};

pub(super) static SERIAL: Mutex<()> = Mutex::new(());

fn fresh(total_bytes: u64) -> std::sync::MutexGuard<'static, ()> {
    let g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = state();
    s.set_outstanding(0);
    s.set_resident(0);
    s.chains = [(0, 0); CHAIN_SLOTS];
    s.certified_chains = [0; CHAIN_SLOTS];
    s.baseline = None;
    s.retired = 0;
    s.fault = false;
    s.instance = None;
    s.permit_in_flight = 0;
    s.last_growth_delta = 0;
    #[cfg(not(target_arch = "wasm32"))]
    {
        s.measure = Measure::NONE;
    }
    drop(s);
    hooks::set_fake_unreadable(false);
    hooks::set_fake_committed(None);
    hooks::set_fake_usage(Some((0, None)));
    set_total(Some(Total { bytes: total_bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
    g
}

/// E = total / 4 and phi = FRAG_NUM / FRAG_DEN (21/8): a total of 4 phi n
/// gives exactly n usable bytes when n is a multiple of FRAG_DEN (then E is
/// exact), which every test's figure is.
fn total_for_usable(n: u64) -> u64 {
    assert_eq!(n % FRAG_DEN, 0, "usable figures are multiples of FRAG_DEN");
    n * SHARE_DEN * FRAG_NUM / FRAG_DEN
}

#[test]
fn the_union_counts_pending_and_measured_bytes() {
    // the correctness review's witness (C r4) with a measured domain: 10 in use, then 40
    // reserved (not yet allocated), then the domain grows by 40 outside the
    // ledger (50 in use); a new 20 against 80 usable: 50 + 40 + 20 = 110,
    // refused; without the pending 40, 50 + 20 = 70 fits
    let _g = fresh(total_for_usable(80));
    hooks::set_fake_usage(Some((10, None)));
    let pending = reserve("pending", 40).unwrap();
    hooks::set_fake_usage(Some((50, None)));
    match reserve("new", 20) {
        Err(EngineError::Memory(r)) => assert_eq!((r.need, r.live, r.outstanding, r.measured), (20, 50, 40, true)),
        _ => panic!("the union must refuse"),
    }
    drop(pending);
    assert!(reserve("new", 20).is_ok());
}

#[test]
fn plain_parse_charge_covers_the_measured_peak() {
    // The "one long string" row in web/tests/json_parse_alloc.rs:
    // the request stays live alongside the native parser's peak.
    let (input, plain, peak, bound) = (1_600_037u64, 1_600_000, 1_600_650, 1_601_266);
    // Apply reserve_parse's measured wasm growth ratio and 1.5 margin.
    let required = ((input + peak) * 3 * 81_330_176).div_ceil(2 * 81_269_699);
    let refuses = |allowance| row_refuses(allowance * SHARE_DEN, input, 0, None, 0, bound, plain).is_some();
    assert!(refuses(required - 1), "the charge must cover {required} bytes");

    // Both plain spans cost 25/16, the remaining bytes 21/8.
    let charge = (25 * 2 * plain + 42 * (input + bound - 2 * plain)).div_ceil(16);
    assert!(refuses(charge - 1));
    assert!(!refuses(charge));
}

#[test]
fn retained_growth_after_a_release_is_seen_by_the_next_check() {
    // the correctness review's C r12 case: usage 100; reserve 100; a covered allocation
    // grows the domain to 200; free it and release O, no resident; the next
    // check reads 200 (no cached measure).
    let _g = fresh(total_for_usable(256));
    hooks::set_fake_usage(Some((100, None)));
    let r = reserve("work", 100).unwrap();
    hooks::set_fake_usage(Some((200, None))); // (grown, and retained after the free)
    drop(r);
    match reserve("next", 57) {
        Err(EngineError::Memory(r)) => assert_eq!(r.live, 200),
        _ => panic!("200 + 57 > 256 must be refused"),
    }
    assert!(reserve("next", 56).is_ok());
}

#[test]
fn a_resident_conversion_is_counted_whatever_the_measure_says() {
    // L = max(U, R_res): a resident of 300 counts even if the measure
    // reads less (it is read at each check, under the lock)
    let _g = fresh(total_for_usable(1000));
    let r = reserve("cache entry", 300).unwrap();
    let res = r.register_resident();
    assert_eq!((outstanding_bytes(), resident_bytes()), (0, 300));
    assert!(reserve("next", 701).is_err());
    assert!(reserve("next", 700).is_ok());
    drop(res);
    assert_eq!(resident_bytes(), 0);
}

#[test]
fn machine_availability_refuses_when_others_use_the_machine() {
    // C r13 section 3: the process share fits, but external usage leaves
    // too little available (fake /proc/meminfo)
    let _g = fresh(total_for_usable(64 << 30));
    let avail = 600 << 20; // reserve(600 MiB) = 256 MiB + 60 MiB: room 284 MiB
    hooks::set_fake_usage(Some((1 << 20, Some(avail))));
    let room = avail - reserve_for(avail);
    assert!(reserve("fits", room).is_ok());
    match reserve("over", room + 1) {
        Err(EngineError::Memory(r)) => assert_eq!(r.available, Some(room)),
        _ => panic!("availability must refuse"),
    }
    // little left: a quarter of it, whatever the reserve
    for (avail, room) in [(300u64 << 20, 75u64 << 20), (40 << 20, 10 << 20), (0, 0)] {
        hooks::set_fake_usage(Some((1 << 20, Some(avail))));
        assert_eq!(room_for(avail), room);
        assert!(reserve("fits", room).is_ok());
        assert!(matches!(reserve("over", room + 1), Err(EngineError::Memory(r)) if r.available == Some(room)));
    }
}

#[test]
fn two_admissions_before_either_allocates_cannot_both_fit() {
    // 30 in use: one 50 fits (80 <= 104), both don't (130 > 104)
    let _g = fresh(total_for_usable(104));
    hooks::set_fake_usage(Some((30, None)));
    let (start, held) = (Arc::new(Barrier::new(2)), Arc::new(Barrier::new(2)));
    let hs: Vec<_> = (0..2)
        .map(|_| {
            let (start, held) = (start.clone(), held.clone());
            std::thread::spawn(move || {
                start.wait();
                let r = reserve("each", 50);
                held.wait();
                r.map(|r| r.amount()).ok()
            })
        })
        .collect();
    let got: Vec<_> = hs.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(got.iter().filter(|g| g.is_some()).count(), 1, "{:?}", got);
    assert_eq!(outstanding_bytes(), 0);
}

#[test]
fn a_transition_during_the_read_to_commit_window_waits() {
    // the read and the commit share one critical section: a release on
    // another thread waits until the paused admission has committed
    let _g = fresh(total_for_usable(96));
    let first = reserve("first", 40).unwrap();
    let b = Arc::new(Barrier::new(2));
    hooks::pause_next_admission(b.clone());
    let h = std::thread::spawn(move || reserve("paused", 50).map(|r| r.amount()).ok());
    b.wait(); // (the admission has read, holding the lock)
    let t = std::thread::spawn(move || drop(first));
    std::thread::sleep(std::time::Duration::from_millis(50));
    assert!(!t.is_finished(), "the release must wait for the lock");
    b.wait();
    // 40 outstanding when it read: 40 + 50 = 90 <= 96
    assert_eq!(h.join().unwrap(), Some(50));
    t.join().unwrap();
}

#[test]
fn an_outer_exit_releases_what_remains_then_reports_it_as_internal() {
    let _g = fresh(total_for_usable(1000));
    let op = Operation::enter();
    let chain = op.chain();
    std::mem::forget(reserve("forgotten", 123).unwrap());
    let nested = Operation::enter();
    assert_eq!(nested.finish(), Ok(()));
    assert_eq!(chain_outstanding(chain), 123);
    match op.finish() {
        Err(EngineError::Internal(m)) => assert!(m.contains("123"), "{}", m),
        e => panic!("expected an internal error, got {:?}", e),
    }
    assert_eq!((outstanding_bytes(), current_chain()), (0, 0));
}

#[test]
fn a_clean_exit_and_an_unwind_both_leave_nothing() {
    let _g = fresh(total_for_usable(1000));
    let op = Operation::enter();
    {
        let _r = reserve("work", 400).unwrap();
    }
    assert_eq!(op.finish(), Ok(()));
    let r = std::panic::catch_unwind(|| {
        let _op = Operation::enter();
        let _r = reserve("work", 400).unwrap();
        panic!("Stop");
    });
    assert!(r.is_err());
    assert_eq!((outstanding_bytes(), current_chain()), (0, 0));
}

#[test]
fn a_worker_joins_the_chain_without_taking_the_guard() {
    // (the guard is thread-bound, CORR-C1-2: compile_fail doctests on
    // Operation and Scope; a worker runs under the chain with with_chain)
    let _g = fresh(total_for_usable(1000));
    let op = Operation::enter();
    let chain = op.chain();
    std::thread::scope(|s| {
        s.spawn(|| {
            assert_eq!(current_chain(), 0);
            with_chain(chain, || {
                assert_eq!(current_chain(), chain);
                let r = reserve("worker", 300).unwrap();
                assert_eq!(chain_outstanding(chain), 300);
                drop(r);
            });
            assert_eq!(current_chain(), 0);
        });
    });
    assert_eq!(current_chain(), chain);
    assert_eq!(op.finish(), Ok(()));
    assert_eq!((outstanding_bytes(), current_chain()), (0, 0));
}

#[test]
fn a_host_that_did_not_ask_leaves_the_total_in_force() {
    // (CORR-C1-1: a read on a thread with no asking call runs no source; the
    // total stays, still due for its refresh, and an unreadable answer is
    // the nominal total, uncertified)
    let _g = fresh(total_for_usable(1000));
    let now = || {
        let s = state();
        (s.total, s.total_at)
    };
    let before = now();
    assert!(before.0.is_some());
    apply_host_answer(HostAnswer::NotAsked);
    assert_eq!(now(), before);
    apply_host_answer(HostAnswer::Unreadable);
    assert_eq!(now(), (None, None));
    let t = Total { bytes: 8000, status: TotalStatus::Observed, joint: false, uncertified: false };
    apply_host_answer(HostAnswer::Total(t, vec![]));
    let (total, at) = now();
    assert_eq!(total, Some(t));
    assert!(at.is_some());
}

#[test]
fn an_observed_zero_refuses_and_no_total_is_nominal() {
    let _g = fresh(0);
    set_total(Some(Total { bytes: 0, status: TotalStatus::Zero, joint: false, uncertified: false }));
    assert!(matches!(reserve("x", 1), Err(EngineError::Memory(r)) if r.allowance == 0 && r.status == TotalStatus::Zero));
    set_total(None);
    assert_eq!(total(), NOMINAL);
}

#[test]
fn an_unmeasured_platform_is_not_certified() {
    // fail-closed: no measure (no binding row, or one this build can't
    // read) means certified() is false
    let _g = fresh(total_for_usable(1000));
    #[cfg(not(target_arch = "wasm32"))]
    {
        let t = Some(Total { bytes: 1 << 30, status: TotalStatus::Observed, joint: true, uncertified: false });
        let row = |kind| Row { kind, figure: 1 << 30 };
        set_total_and_measure(t, &[row(MeasureKind::WindowsJob)]);
        assert!(!certified());
        set_total_and_measure(t, &[row(MeasureKind::Cgroup("/nonexistent/memory.current".into()))]);
        assert!(!certified());
        if cfg!(target_os = "linux") {
            set_total_and_measure(t, &[row(MeasureKind::Physical)]);
            assert!(certified());
            let mut seen = vec![];
            assert!(state().measure.read_each(|r| seen.push(r)), "the process's own measure");
            assert!(seen.len() == 1 && seen[0].usage > 0 && seen[0].available.unwrap() > 0, "{:?}", seen);
            // (C r17 section 1.2: one unknown row among measured ones is
            // enough to fail closed)
            set_total_and_measure(t, &[row(MeasureKind::Physical), row(MeasureKind::Unknown)]);
            assert!(!certified());
            set_total_and_measure(t, &[row(MeasureKind::Physical), Row { kind: MeasureKind::AddressSpace, figure: 1 << 40 }]);
            assert!(certified());
            let mut n = 0;
            assert!(state().measure.read_each(|r| n += (r.figure == 1 << 40) as u32));
            assert_eq!(n, 1, "each row is read with its own figure");
        }
    }
}

#[test]
fn a_credit_grows_by_new_admissions() {
    let _g = fresh(total_for_usable(104));
    let mut c = reserve("credit", 64).unwrap();
    assert!(c.grow("credit", 40).is_ok());
    assert_eq!((c.amount(), outstanding_bytes()), (104, 104));
    assert!(c.grow("credit", 1).is_err());
    drop(c);
    assert_eq!(outstanding_bytes(), 0);
}

#[test]
fn wasm_totals_are_checked() {
    // (the third number is now the host's classification, C r17 section
    // 1.3: 1 when some applicable row is joint or unknown)
    assert_eq!(total_from_wasm(4294967296.0, 0, 1), Some(Total { bytes: 1 << 32, status: TotalStatus::Observed, joint: true, uncertified: true }));
    assert_eq!(total_from_wasm(4294967296.0, 0, 0).map(|t| t.uncertified), Some(false));
    // (3 is absent since C r16b: no shared row applies; 4 and up are none)
    assert_eq!(total_from_wasm(1.0, 3, 0).map(|t| t.status), Some(TotalStatus::Absent));
    for (b, s, j) in [(-1.0, 0, 0), (1.5, 0, 0), (f64::NAN, 0, 0), (f64::INFINITY, 0, 0), (1.0, 4, 0), (1.0, 0, 2), (1e300, 0, 0)] {
        assert_eq!(total_from_wasm(b, s, j), None, "{} {} {}", b, s, j);
    }
}

#[test]
fn proc_fields_parse_without_allocating() {
    let text = b"Name:\tx\nVmSize:\t  1234 kB\nRssAnon:\t 10 kB\nVmSwap:\t0 kB\n";
    assert_eq!(measure::kb_field(text, b"VmSize:"), Some(1234 * 1024));
    assert_eq!(measure::kb_field(text, b"RssAnon:"), Some(10 * 1024));
    assert_eq!(measure::kb_field(text, b"VmData:"), None);
    assert_eq!(measure::parse_uint(b"  4096\n"), Some(4096));
    assert_eq!(measure::parse_uint(b"none\n"), None);
}

#[test]
fn internal_errors_are_not_memory_errors() {
    let m = EngineError::Internal("x".into());
    assert!(!matches!(m, EngineError::Memory(_)));
    assert!(m.to_string().starts_with("internal error"));
}

#[test]
fn every_applicable_row_is_checked_not_only_the_least() {
    // the correctness review's probe (C r17 section 1.1), natively: the least figure is 4 GiB
    // (here 256 MiB used), a larger joint row is 8 GiB (2304 MiB used).  With
    // phi = 21/8, 32 MiB fits the least row (21/8 (256 + 32) = 756 <= 1024
    // MiB) but not the joint one (21/8 (2304 + 32) > 2048 MiB): refused, on
    // the joint row's figures.
    const MIB: u64 = 1 << 20;
    let _g = fresh(4096 * MIB);
    hooks::set_fake_rows(Some(vec![(4096 * MIB, 256 * MIB, None), (8192 * MIB, 2304 * MIB, None)]));
    match reserve("probe", 32 * MIB) {
        Err(EngineError::Memory(r)) => assert_eq!((r.total, r.allowance, r.live), (8192 * MIB, 2048 * MIB, 2304 * MIB)),
        other => panic!("the joint row must refuse: {:?}", other.map(|r| r.amount())),
    }
    assert_eq!(outstanding_bytes(), 0);
    // the least row alone (what a check of the least rows only would see)
    // admits it: the difference this test pins
    hooks::set_fake_rows(Some(vec![(4096 * MIB, 256 * MIB, None)]));
    let r = reserve("probe", 32 * MIB).unwrap();
    drop(r);
    // the order of the rows doesn't matter; the first refusing row is reported
    hooks::set_fake_rows(Some(vec![(8192 * MIB, 2304 * MIB, None), (4096 * MIB, 256 * MIB, None)]));
    assert!(matches!(reserve("probe", 32 * MIB), Err(EngineError::Memory(r)) if r.total == 8192 * MIB));
}

#[test]
fn a_physical_row_among_others_keeps_its_availability_check() {
    const MIB: u64 = 1 << 20;
    let _g = fresh(1 << 40);
    let avail = 1024 * MIB; // reserve 256 + 103 MiB: room about 665 MiB
    hooks::set_fake_rows(Some(vec![(1 << 40, 0, None), (1 << 40, 0, Some(avail))]));
    assert!(matches!(reserve("big", 700 * MIB), Err(EngineError::Memory(r)) if r.available.is_some()));
    let r = reserve("ok", 600 * MIB).unwrap();
    drop(r);
}

#[cfg(target_os = "linux")]
fn fixture(dir: &std::path::Path, name: &str, text: &str) -> String {
    let p = dir.join(name);
    std::fs::write(&p, text).unwrap();
    p.to_str().unwrap().to_string()
}

/// A cgroup row's figure in the cgroup tests (about 16.5 GB: the engine's
/// share of it, E / phi, about 1.56 GB, is far above this test process's own
/// anonymous memory), and the scale that makes their usage figures, written
/// as small numbers, cgroup-sized: 1000000 scaled is the figure
/// itself (no room), 50000 scaled about 820 MB.
const CG_FIGURE: u64 = 16_384_000_000;
const CG_SCALE: u64 = 16384;

/// The text with each number scaled by CG_SCALE.
fn cg(text: &str) -> String {
    let mut out = String::new();
    let mut num = String::new();
    for ch in text.chars().chain(std::iter::once('\0')) {
        if ch.is_ascii_digit() {
            num.push(ch);
            continue;
        }
        if !num.is_empty() {
            out += &(num.parse::<u64>().unwrap() * CG_SCALE).to_string();
            num.clear();
        }
        if ch != '\0' {
            out.push(ch);
        }
    }
    out
}

#[cfg(target_os = "linux")]
fn scratch_dir(tag: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("sb-ledger-{}-{}", tag, std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
#[cfg(target_os = "linux")]
fn a_measure_that_becomes_unreadable_uncertifies_and_refuses() {
    // the correctness review's CORR-C2A-1 probe, on a real (cgroup-format) usage file: high
    // usage refuses; the same opened file made non-numeric must neither
    // certify nor admit (no residents-only fallback); a valid figure again
    // recovers
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let d = scratch_dir("unreadable");
    let path = fixture(&d, "memory.current", &cg("1000000\n"));
    let t = Some(Total { bytes: CG_FIGURE, status: TotalStatus::Observed, joint: true, uncertified: false });
    set_total_and_measure(t, &[Row { kind: MeasureKind::Cgroup(path.clone()), figure: CG_FIGURE }]);
    assert!(certified());
    assert!(matches!(reserve("x", 1024), Err(EngineError::Memory(r)) if r.measured), "high usage refuses");
    // the source changes between the certification and the admission
    std::fs::write(&path, "not a number\n").unwrap();
    assert!(matches!(reserve("x", 1024), Err(EngineError::Memory(r)) if !r.measured), "an unreadable measure must refuse");
    assert!(!certified(), "an unreadable measure must not certify");
    assert_eq!(outstanding_bytes(), 0);
    // recovery
    std::fs::write(&path, "1000\n").unwrap();
    assert!(certified());
    let r = reserve("x", 1024).unwrap();
    drop(r);
    // one invalid source among good rows
    let bad = fixture(&d, "bad.current", "abc\n");
    set_total_and_measure(t, &[Row { kind: MeasureKind::Physical, figure: 1 << 40 }, Row { kind: MeasureKind::Cgroup(path.clone()), figure: CG_FIGURE }, Row { kind: MeasureKind::Cgroup(bad), figure: CG_FIGURE }]);
    assert!(!certified());
    assert!(matches!(reserve("x", 1024), Err(EngineError::Memory(r)) if !r.measured));
    std::fs::remove_dir_all(&d).unwrap();
}

#[test]
fn a_fake_unreadable_measure_fails_closed() {
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_unreadable(true);
    assert!(!certified());
    assert!(matches!(reserve("x", 8), Err(EngineError::Memory(r)) if !r.measured));
    hooks::set_fake_unreadable(false);
    assert!(reserve("x", 8).is_ok());
}

#[test]
#[cfg(target_os = "linux")]
fn any_number_of_rows_is_measured_no_cutoff() {
    // the hardening review's LIMIT-C2A-1: no fixed row table.  16, 17 and a deep chain
    // of 70 cgroup rows (as _cgroup_dirs can walk) plus the physical row are
    // all certified, and every row is checked: one high row among 70 refuses
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let d = scratch_dir("rows");
    let t = Some(Total { bytes: CG_FIGURE, status: TotalStatus::Observed, joint: true, uncertified: false });
    for n in [16usize, 17, 70] {
        let mut rows: Vec<Row> = (0..n).map(|i| Row { kind: MeasureKind::Cgroup(fixture(&d, &format!("g{}", i), "1000\n")), figure: CG_FIGURE }).collect();
        rows.push(Row { kind: MeasureKind::Physical, figure: 1 << 40 });
        set_total_and_measure(t, &rows);
        assert!(certified(), "{} cgroup rows + physical must certify", n);
        let mut seen = 0;
        assert!(state().measure.read_each(|_| seen += 1));
        assert_eq!(seen, n + 1, "every row read");
        let r = reserve("x", 1024).unwrap();
        drop(r);
    }
    std::fs::write(d.join("g42"), cg("1000000\n")).unwrap();
    // (by its room: nothing left under its figure)
    assert!(matches!(reserve("x", 1024), Err(EngineError::Memory(r)) if r.measured && r.available == Some(0)), "the 43rd row refuses");
    std::fs::remove_dir_all(&d).unwrap();
}

#[test]
#[cfg(target_os = "linux")]
fn a_certified_operation_is_not_downgraded_by_a_refresh() {
    // the correctness review's refresh/reopen probe (CORR-C2A-1): an operation entered as
    // certification-dependent keeps refusing when a total refresh leaves a
    // row unknown or unmeasured, or the host source fails; an ordinary
    // operation in the same state keeps C-1's unmeasured check
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let d = scratch_dir("refresh");
    let path = fixture(&d, "memory.current", "1000\n");
    let t = Some(Total { bytes: CG_FIGURE, status: TotalStatus::Observed, joint: true, uncertified: false });
    let good = [Row { kind: MeasureKind::Cgroup(path.clone()), figure: CG_FIGURE }];
    set_total_and_measure(t, &good);
    let op = Operation::enter_certified().expect("certified at entry");
    let r = reserve("held", 4096).unwrap();
    // a refresh replaces the measure with an unknown row
    set_total_and_measure(t, &[Row { kind: MeasureKind::Unknown, figure: CG_FIGURE }]);
    assert!(matches!(reserve("next", 1024), Err(EngineError::Memory(e)) if !e.measured), "an unknown refreshed row must refuse");
    // a refresh whose host source failed: no total, no rows
    set_total_and_measure(None, &[]);
    assert!(matches!(reserve("next", 1024), Err(EngineError::Memory(e)) if !e.measured), "a failed host source must refuse");
    // a refresh whose file was deleted (it reopens unmeasured)
    std::fs::remove_file(&path).unwrap();
    set_total_and_measure(t, &good);
    assert!(matches!(reserve("next", 1024), Err(EngineError::Memory(e)) if !e.measured), "a failed reopen must refuse");
    assert_eq!(outstanding_bytes(), 4096, "nothing admitted past the refusals");
    drop(r);
    assert_eq!(op.finish(), Ok(()));
    // an ordinary (not certification-dependent) operation keeps C-1's check
    let op = Operation::enter();
    let r = reserve("ordinary", 1024).unwrap();
    drop(r);
    assert_eq!(op.finish(), Ok(()));
    // and the chain mark is gone once the certified operation ended
    assert!(state().certified_chains.iter().all(|&c| c == 0));
    std::fs::remove_dir_all(&d).unwrap();
}

#[test]
fn enter_certified_needs_certification_now() {
    let _g = fresh(total_for_usable(1000));
    // (fresh: no measure at all: not certified)
    assert!(Operation::enter_certified().is_none());
    assert_eq!(current_chain(), 0);
}

#[test]
#[cfg(target_os = "linux")]
fn a_nested_certified_entry_keeps_the_outer_mark() {
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let d = scratch_dir("nested");
    let path = fixture(&d, "memory.current", "1000\n");
    let t = Some(Total { bytes: CG_FIGURE, status: TotalStatus::Observed, joint: true, uncertified: false });
    set_total_and_measure(t, &[Row { kind: MeasureKind::Cgroup(path), figure: CG_FIGURE }]);
    let outer = Operation::enter_certified().unwrap();
    let inner = Operation::enter_certified().unwrap();
    assert_eq!(inner.finish(), Ok(()));
    assert!(state().is_certified_chain(outer.chain()), "the outer mark stays after the nested one ends");
    let chain = outer.chain();
    assert_eq!(outer.finish(), Ok(()));
    assert!(!state().is_certified_chain(chain));
    std::fs::remove_dir_all(&d).unwrap();
}

// ------------------------------------------------------------------ C-2b-i: page growth (C r15 sections 1-2), R_ret (r14 section 2, r15 section 4, r16 section 1)

const P: u64 = PAGE;

/// Fake pages: `committed` bytes, and a total whose floor(E / phi) is
/// `usable` (a multiple of FRAG_DEN).
fn paged(committed: u64, usable: u64) -> std::sync::MutexGuard<'static, ()> {
    let g = fresh(total_for_usable(usable));
    hooks::set_fake_committed(Some(committed));
    g
}

#[test]
fn the_envelope_covers_header_rounding_and_one_slack_page() {
    assert_eq!(growth_envelope(0), Some(2 * P));
    assert_eq!(growth_envelope(1), Some(2 * P));
    assert_eq!(growth_envelope(P - 64), Some(2 * P));
    assert_eq!(growth_envelope(P - 63), Some(3 * P));
    for k in [1u64, 2, 16] {
        assert_eq!(growth_envelope(k * P - 1), Some((k + 2) * P));
        assert_eq!(growth_envelope(k * P), Some((k + 2) * P));
        assert_eq!(growth_envelope(k * P + 1), Some((k + 2) * P));
    }
    // checked: no wrap
    assert_eq!(growth_envelope(!0u64), None);
    assert_eq!(growth_envelope(!0u64 - 64), None);
}

#[test]
fn natively_a_growth_is_a_whole_block_reservation_without_permits() {
    let _g = fresh(total_for_usable(1 << 20));
    let mut g = reserve_growth("block", 4096).unwrap();
    assert_eq!((g.granted(), g.held(), outstanding_bytes()), (4096, 4096, 4096));
    assert!(matches!(g.permit(P), Err(EngineError::Internal(_))));
    drop(g);
    assert_eq!(outstanding_bytes(), 0);
}

#[test]
fn g_is_the_envelope_or_the_room_and_zero_room_is_reuse_only() {
    // floor(E/phi) = 100 pages, L = 10 pages: room 90 pages
    let _g = paged(10 * P, 100 * P);
    let g = reserve_growth("block", 100).unwrap();
    assert_eq!((g.granted(), outstanding_bytes()), (2 * P, 2 * P));
    drop(g);
    assert_eq!(outstanding_bytes(), 0);
    // room exactly 0 (L = floor(E/phi)): success, nothing granted
    hooks::set_fake_committed(Some(100 * P));
    let mut z = reserve_growth("block", 100).unwrap();
    assert_eq!((z.granted(), z.held(), outstanding_bytes()), (0, 0, 0));
    assert!(matches!(z.permit(P), Err(EngineError::Memory(r)) if r.need == P));
}

#[test]
fn a_permit_beyond_what_the_room_granted_refuses_with_need_k() {
    // room one page, a block whose envelope is two pages: g = 1 page; a
    // grow of two pages refuses at the permit (need = k), one page is fine
    let _g = paged(10 * P, 11 * P);
    let mut g = reserve_growth("block", 100).unwrap();
    assert_eq!(g.granted(), P);
    match g.permit(2 * P) {
        Err(EngineError::Memory(r)) => assert_eq!((r.need, r.what.as_str()), (2 * P, "memory growth")),
        _ => panic!("two pages against one held must refuse"),
    }
    let p = g.permit(P).unwrap();
    hooks::fake_grow(P);
    p.commit();
    assert_eq!((g.held(), outstanding_bytes()), (0, 0));
}

#[test]
fn commit_releases_the_full_k_so_the_boundary_admission_fits() {
    // the hardening review's case (C r15 section 2.3): baseline + resident dominate L,
    // so a grow raises M but not L (Delta-L = 0); the full k still leaves O,
    // and a host admission at the exact boundary fits.  (Mutation: release
    // Delta-L instead of k; then O keeps 2 pages and the boundary refuses.)
    let _g = paged(10 * P, 64 * P);
    let keep = reserve("result", 20 * P).unwrap().register_resident();
    hooks::set_fake_usage(Some((30 * P, None))); // L = max(M, B_w + R_res) = 30 pages, as admit reads it
    let mut g = reserve_growth("block", 3 * P).unwrap();
    for _ in 0..2 {
        let p = g.permit(P).unwrap();
        hooks::fake_grow(P);
        p.commit();
    }
    assert_eq!(last_growth_delta(), 0, "M grew under the B_w + R_res watermark");
    // during the call: g = 5 pages granted, 2 committed, so O = 3 pages; the
    // boundary is 64 - 30 - 3 = 31 pages (with Delta-L released, O would
    // still be 5 pages and 31 would refuse)
    assert_eq!((g.granted(), g.held(), outstanding_bytes()), (5 * P, 3 * P, 3 * P));
    let edge = reserve("host result", 31 * P).unwrap();
    assert!(reserve("one more", FRAG_DEN).is_err());
    drop(edge);
    drop(g);
    assert_eq!(outstanding_bytes(), 0);
    drop(keep);
}

#[test]
fn a_failed_grow_changes_nothing_and_a_new_permit_follows() {
    let _g = paged(10 * P, 100 * P);
    let mut g = reserve_growth("block", 100).unwrap();
    let (held, o) = (g.held(), outstanding_bytes());
    {
        let _p = g.permit(P).unwrap();
        // (memory.grow returned -1: no fake_grow, no commit)
    }
    assert_eq!((g.held(), outstanding_bytes(), hooks::fake_committed()), (held, o, Some(10 * P)));
    let p = g.permit(P).unwrap();
    hooks::fake_grow(P);
    p.commit();
    assert_eq!(g.held(), held - P);
}

#[test]
fn one_permit_in_flight_per_instance_across_handles() {
    let _g = paged(10 * P, 100 * P);
    let mut a = reserve_growth("a", 100).unwrap();
    let mut b = reserve_growth("b", 100).unwrap();
    let pa = a.permit(P).unwrap();
    assert!(matches!(b.permit(P), Err(EngineError::Internal(m)) if m.contains("in flight")));
    drop(pa);
    assert!(b.permit(P).is_ok());
}

#[test]
fn nested_handles_keep_their_own_held_and_drop_releases_only_it() {
    let _g = paged(10 * P, 100 * P);
    let before = outstanding_bytes();
    let op = Operation::enter();
    let a = reserve_growth("outer", 100).unwrap();
    let inner = Operation::enter();
    let mut b = reserve_growth("inner", P + 1).unwrap();
    assert_eq!((a.held(), b.held()), (2 * P, 3 * P));
    let p = b.permit(P).unwrap();
    hooks::fake_grow(P);
    p.commit();
    drop(b);
    assert_eq!(outstanding_bytes(), before + 2 * P);
    assert_eq!(inner.finish(), Ok(()));
    drop(a);
    assert_eq!(op.finish(), Ok(()));
    assert_eq!(outstanding_bytes(), before);
}

#[test]
fn success_then_a_refusal_or_panic_keeps_m_and_returns_o() {
    let _g = paged(10 * P, 100 * P);
    let o0 = outstanding_bytes();
    let r = std::panic::catch_unwind(|| {
        let mut g = reserve_growth("block", 3 * P).unwrap();
        let p = g.permit(P).unwrap();
        hooks::fake_grow(P);
        p.commit();
        panic!("Stop");
    });
    assert!(r.is_err());
    assert_eq!((outstanding_bytes(), hooks::fake_committed()), (o0, Some(11 * P)));
}

#[test]
fn f5a_call_shape_charges_g_plus_t_never_the_block_twice() {
    // C r14 section 1.5 / 4.3: reserve(T) for the host, reserve_growth(B)
    // for the block; O peaks at g + T (+ R).  (Mutation: add reserve(B)
    // back, and the peak is B + g + T.)
    let _g = paged(10 * P, 1000 * P);
    let block = 8 * P;
    let mut h = reserve("nmod host", 3 * P).unwrap();
    let g = reserve_growth("nmod block", block).unwrap();
    h.grow("nmod result", P).unwrap();
    assert_eq!(outstanding_bytes(), g.granted() + 3 * P + P);
    assert_eq!(g.granted(), growth_envelope(block).unwrap());
    drop(g);
    drop(h);
    assert_eq!(outstanding_bytes(), 0);
}

#[test]
fn a_permit_must_be_whole_pages() {
    let _g = paged(10 * P, 100 * P);
    let mut g = reserve_growth("block", 100).unwrap();
    assert!(matches!(g.permit(P + 1), Err(EngineError::Internal(_))));
}

#[test]
fn retired_pages_count_as_live_by_one_byte_and_at_equality() {
    // phi (L + R_ret + O + x) <= E: 80 usable, R_ret 24 (fake rows stand
    // for the watermark row), live 16: x = 40 fits exactly, 48 doesn't
    let _g = fresh(total_for_usable(80 * P));
    hooks::set_fake_usage(Some((16 * P, None)));
    set_retired((24 * P) as f64, 0).unwrap();
    assert_eq!(retired_bytes(), 24 * P);
    match reserve("x", 40 * P + FRAG_DEN) {
        Err(EngineError::Memory(r)) => {
            assert_eq!((r.retired, r.live), (24 * P, 16 * P));
            assert!(EngineError::Memory(r).to_string().contains("retired engine instances"));
        }
        _ => panic!("one step over must refuse"),
    }
    assert!(reserve("x", 40 * P).is_ok());
}

#[test]
fn the_room_counts_retired_pages() {
    let _g = paged(10 * P, 100 * P);
    set_retired((89 * P) as f64, 0).unwrap();
    let g = reserve_growth("block", 100).unwrap();
    assert_eq!(g.granted(), P); // 100 - 10 - 89
}

#[test]
fn an_invalid_retired_figure_is_internal_and_a_sticky_fault() {
    for (b, f) in [(f64::NAN, 0), (-65536.0, 0), (65536.5, 0), (9007199254740992.0, 0), (1000.0, 0), (65536.0, 2)] {
        let _g = fresh(total_for_usable(1 << 20));
        assert!(!state().fault);
        assert!(matches!(set_retired(b, f), Err(EngineError::Internal(_))), "{} {}", b, f);
        assert!(state().fault && !certified());
        // an ordinary refresh doesn't clear it, nor does a valid figure
        set_total(Some(Total { bytes: total_for_usable(1 << 20), status: TotalStatus::Observed, joint: false, uncertified: false }));
        assert!(set_retired(0.0, 0).is_ok());
        assert!(state().fault && !certified(), "a fault stays");
    }
}

#[test]
fn the_failed_creation_fault_is_sticky_and_refuses_protected_growth() {
    let _g = paged(10 * P, 100 * P);
    let op = Operation::enter();
    {
        let mut s = state();
        s.mark_certified_chain(op.chain()).unwrap();
    }
    // control: certified (observed, no fault), a protected growth is granted
    drop(reserve_growth("block", 100).unwrap());
    set_retired(0.0, 1).unwrap();
    set_retired(0.0, 0).unwrap();
    assert!(state().fault);
    assert!(matches!(reserve_growth("block", 100), Err(EngineError::Memory(_))));
    state().unmark_certified_chain(op.chain());
    assert_eq!(op.finish(), Ok(()));
}

// ---- C r16b: the instance-local row takes no R_ret; both scopes are checked

/// Pages with no shared row (absent) and an instance total of `usable`
/// usable bytes; the fake usage rows (which stand for the shared watermark
/// row) are cleared.
fn instance_only(committed: u64, usable: u64) -> std::sync::MutexGuard<'static, ()> {
    let g = fresh(total_for_usable(usable));
    hooks::set_fake_usage(None);
    hooks::set_fake_committed(Some(committed));
    set_total(Some(Total { bytes: 0, status: TotalStatus::Absent, joint: false, uncertified: false }));
    set_instance_total(Some(Total { bytes: total_for_usable(usable), status: TotalStatus::Observed, joint: false, uncertified: false }));
    g
}

#[test]
fn the_instance_row_takes_no_retired_pages_by_one_byte_and_at_equality() {
    // phi (L + O + x) <= E_inst: 80 usable, L 16: x = 64 fits exactly, one
    // FRAG_DEN more doesn't; R_ret (far over the room) is not a term
    let _g = instance_only(16 * P, 80 * P);
    set_retired((1000 * P) as f64, 0).unwrap();
    match reserve("x", 64 * P + FRAG_DEN) {
        Err(EngineError::Memory(r)) => {
            assert_eq!((r.row, r.live), ("instance", 16 * P));
            // (LIMIT-C2BII-2: the instance row's own figures, never the
            // absent shared record's, and no R_ret)
            let inst = total_for_usable(80 * P);
            assert_eq!((r.status, r.total, r.allowance, r.joint, r.retired), (TotalStatus::Observed, inst, inst / SHARE_DEN, false, 0));
            let m = EngineError::Memory(r).to_string();
            assert!(m.contains("this engine instance") && !m.contains("retired"), "{}", m);
        }
        _ => panic!("one step over must refuse"),
    }
    assert!(reserve("x", 64 * P).is_ok());
}

#[test]
fn both_scopes_are_checked_and_the_shared_row_still_takes_retired_pages() {
    // shared 100 usable with R_ret 30 (fake row: usage 10), instance 80
    // usable (L 10): the shared row binds at 60, the instance one at 70
    let _g = fresh(total_for_usable(100 * P));
    hooks::set_fake_usage(Some((10 * P, None)));
    hooks::set_fake_committed(Some(10 * P));
    set_instance_total(Some(Total { bytes: total_for_usable(80 * P), status: TotalStatus::Observed, joint: false, uncertified: false }));
    set_retired((30 * P) as f64, 0).unwrap();
    match reserve("x", 60 * P + FRAG_DEN) {
        Err(EngineError::Memory(r)) => {
            let t = total_for_usable(100 * P);
            assert_eq!((r.row, r.status, r.total, r.allowance, r.retired), ("shared", TotalStatus::Observed, t, t / SHARE_DEN, 30 * P));
        }
        _ => panic!("the shared row must refuse"),
    }
    let r = reserve("x", 60 * P).unwrap();
    drop(r);
    // without R_ret the shared row would admit 90: the instance row (70) binds
    set_retired(0.0, 0).unwrap();
    set_instance_total(Some(Total { bytes: total_for_usable(80 * P), status: TotalStatus::Zero, joint: false, uncertified: false }));
    set_retired((5 * P) as f64, 0).unwrap();
    match reserve("x", 70 * P + FRAG_DEN) {
        Err(EngineError::Memory(r)) => {
            // (its own status, zero here, and no R_ret though 5 pages are retired)
            let i = total_for_usable(80 * P);
            assert_eq!((r.row, r.status, r.total, r.allowance, r.retired), ("instance", TotalStatus::Zero, i, i / SHARE_DEN, 0));
        }
        _ => panic!("the instance row must refuse"),
    }
    set_retired(0.0, 0).unwrap();
    assert!(reserve("x", 70 * P).is_ok());
}

#[test]
fn the_growth_room_is_the_least_over_the_rows_in_force() {
    // shared 100 usable, R_ret 30, instance 50 usable, L 10: rooms 60 and 40
    let _g = paged(10 * P, 100 * P);
    set_instance_total(Some(Total { bytes: total_for_usable(50 * P), status: TotalStatus::Observed, joint: false, uncertified: false }));
    set_retired((30 * P) as f64, 0).unwrap();
    assert_eq!(reserve_growth("block", 69 * P).unwrap().granted(), 40 * P);
    // the instance row alone (shared absent): 40, R_ret not a term
    set_total(Some(Total { bytes: 0, status: TotalStatus::Absent, joint: false, uncertified: false }));
    assert_eq!(reserve_growth("block", 69 * P).unwrap().granted(), 40 * P);
    set_instance_total(Some(Total { bytes: total_for_usable(100 * P), status: TotalStatus::Observed, joint: false, uncertified: false }));
    assert_eq!(reserve_growth("block", 69 * P).unwrap().granted(), 71 * P, "W(b) within an instance room of 90");
}

/// The room of the nominal shared total (D0's 1 GiB) at L and R_ret.
fn nominal_room(live: u64, retired: u64) -> u64 {
    (NOMINAL_TOTAL / SHARE_DEN) * FRAG_DEN / FRAG_NUM - live - retired
}

#[test]
fn no_usable_row_is_never_permission_the_nominal_total_is_checked() {
    // LIMIT-C2BII-1 (the correctness review): an absent shared total and no instance total
    // fail closed to the nominal total, for growth (never the whole
    // envelope) and for ordinary reservations (never no check at all)
    let _g = paged(10 * P, 100 * P);
    set_retired((30 * P) as f64, 0).unwrap();
    set_total(Some(Total { bytes: 0, status: TotalStatus::Absent, joint: false, uncertified: false }));
    set_instance_total(None);
    let room = nominal_room(10 * P, 30 * P);
    let g = reserve_growth("block", 1 << 40).unwrap();
    assert_eq!(g.granted(), room, "the nominal room, not W(1 TiB)");
    drop(g);
    assert_eq!(outstanding_bytes(), 0);
    // an envelope that overflows is refused on the nominal shared row
    match reserve_growth("block", u64::MAX) {
        Err(EngineError::Memory(r)) => assert_eq!((r.row, r.status, r.total, r.retired), ("shared", TotalStatus::Nominal, NOMINAL_TOTAL, 30 * P)),
        _ => panic!("an overflowing envelope must refuse"),
    }
    // ordinary admission: the fake row stands for the watermark row (usage 10)
    hooks::set_fake_usage(Some((10 * P, None)));
    match reserve("x", 1 << 40) {
        Err(EngineError::Memory(r)) => {
            assert_eq!((r.row, r.status, r.total, r.allowance, r.retired), ("shared", TotalStatus::Nominal, NOMINAL_TOTAL, NOMINAL_TOTAL / SHARE_DEN, 30 * P));
        }
        _ => panic!("1 TiB with no usable row must refuse"),
    }
    assert_eq!(outstanding_bytes(), 0, "the refused call holds nothing");
    assert!(reserve("x", room - FRAG_DEN).is_ok());
    // with no measure either: the native fallback checks the nominal total
    hooks::set_fake_usage(None);
    match reserve("x", 1 << 40) {
        Err(EngineError::Memory(r)) => assert_eq!((r.status, r.total), (TotalStatus::Nominal, NOMINAL_TOTAL)),
        _ => panic!("1 TiB with no usable row and no measure must refuse"),
    }
    // and an instance row present makes the shared absence real again
    set_instance_total(Some(Total { bytes: total_for_usable(100 * P), status: TotalStatus::Observed, joint: false, uncertified: false }));
    assert_eq!(shared_row(total(), true), None);
}

#[test]
fn growth_refusals_name_the_binding_row_with_its_own_figures() {
    // LIMIT-C2BII-2: the instance row binds (room 40, shared absent, R_ret
    // 30 retired): a permit over the grant reports the instance's own total
    // and status, retired 0; then the shared row binds (room 30 < 40)
    let _g = paged(10 * P, 100 * P);
    set_retired((30 * P) as f64, 0).unwrap();
    let inst = Total { bytes: total_for_usable(50 * P), status: TotalStatus::Observed, joint: false, uncertified: false };
    set_instance_total(Some(inst));
    set_total(Some(Total { bytes: 0, status: TotalStatus::Absent, joint: false, uncertified: false }));
    let mut g = reserve_growth("block", 69 * P).unwrap();
    assert_eq!(g.granted(), 40 * P);
    match g.permit(41 * P) {
        Err(EngineError::Memory(r)) => {
            assert_eq!((r.row, r.status, r.total, r.allowance, r.joint, r.retired), ("instance", TotalStatus::Observed, inst.bytes, inst.bytes / SHARE_DEN, false, 0));
        }
        _ => panic!("a permit over the grant must refuse"),
    }
    drop(g);
    match reserve_growth("block", u64::MAX) {
        Err(EngineError::Memory(r)) => assert_eq!((r.row, r.status, r.total, r.retired), ("instance", TotalStatus::Observed, inst.bytes, 0)),
        _ => panic!("an overflowing envelope must refuse"),
    }
    // shared 70 usable, R_ret 30, L 10: room 30, under the instance's 40
    let shared = Total { bytes: total_for_usable(70 * P), status: TotalStatus::Observed, joint: false, uncertified: false };
    set_total(Some(shared));
    let mut g = reserve_growth("block", 69 * P).unwrap();
    assert_eq!(g.granted(), 30 * P);
    match g.permit(31 * P) {
        Err(EngineError::Memory(r)) => {
            assert_eq!((r.row, r.status, r.total, r.allowance, r.retired), ("shared", TotalStatus::Observed, shared.bytes, shared.bytes / SHARE_DEN, 30 * P));
        }
        _ => panic!("a permit over the grant must refuse"),
    }
    drop(g);
}

#[test]
fn certification_with_an_absent_shared_total_needs_an_observed_instance_total() {
    let obs = Total { bytes: 1 << 32, status: TotalStatus::Observed, joint: false, uncertified: false };
    let absent = Total { bytes: 0, status: TotalStatus::Absent, joint: false, uncertified: false };
    let nominal = Total { status: TotalStatus::Nominal, ..obs };
    assert!(wasm_totals_certified(false, obs, None));
    assert!(wasm_totals_certified(false, obs, Some(obs)));
    assert!(wasm_totals_certified(false, absent, Some(obs)));
    assert!(!wasm_totals_certified(false, absent, None), "absent and no instance total");
    assert!(!wasm_totals_certified(false, obs, Some(nominal)), "an instance total present but not observed");
    assert!(!wasm_totals_certified(false, Total { uncertified: true, ..absent }, Some(obs)), "a joint or unknown row anywhere");
    assert!(!wasm_totals_certified(true, absent, Some(obs)), "the fault");
    assert!(!wasm_totals_certified(false, nominal, Some(obs)));
}

#[test]
fn the_pushed_totals_parse_absent_and_refuse_anything_else() {
    // (absent is a status, never zero: a zero total stays a zero total)
    assert_eq!(total_from_wasm(0.0, 3, 1).map(|t| (t.status, t.uncertified)), Some((TotalStatus::Absent, true)));
    assert_eq!(total_from_wasm(0.0, 1, 0).map(|t| t.status), Some(TotalStatus::Zero));
    assert_eq!(TotalStatus::from_code(3), None, "a native host never sends absent");
    assert_eq!(instance_total_from_wasm(4294967296.0, 0), Ok(Some(Total { bytes: 1 << 32, status: TotalStatus::Observed, joint: false, uncertified: false })));
    assert_eq!(instance_total_from_wasm(0.0, 3), Ok(None));
    for (b, st) in [(f64::NAN, 0), (-1.0, 0), (0.5, 0), (1e17, 0), (65536.0, 7), (65536.0, 4)] {
        assert_eq!(instance_total_from_wasm(b, st), Err(()), "{} {}", b, st);
    }
}

#[test]
#[cfg(target_os = "linux")]
fn a_cgroup_rows_inactive_file_pages_are_not_live() {
    // #2770: a cgroup row's usage is memory.current less memory.stat's
    // inactive_file (v1: usage_in_bytes less total_inactive_file).  At a 1 MiB
    // joint total, 1000000 bytes "used" refuses any reservation; with 990000
    // of them inactive file pages, 1024 bytes are admitted.  A large shmem or
    // anon load is still refused, a stat file that is missing or has no
    // number for the key leaves the full usage (never fail-open), and each
    // version reads its own key.
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let t = Some(Total { bytes: CG_FIGURE, status: TotalStatus::Observed, joint: true, uncertified: false });
    let case = |tag: &str, usage_name: &str, stat: Option<&str>| {
        let d = scratch_dir(tag);
        let usage = fixture(&d, usage_name, &cg("1000000\n"));
        if let Some(text) = stat {
            fixture(&d, "memory.stat", &cg(text));
        }
        set_total_and_measure(t, &[Row { kind: MeasureKind::Cgroup(usage), figure: CG_FIGURE }]);
        assert!(certified(), "{}: the usage is measured", tag);
        let admitted = match reserve("x", 1024) {
            Ok(r) => {
                drop(r);
                true
            }
            Err(EngineError::Memory(r)) => {
                assert!(r.measured, "{}: a measured refusal", tag);
                false
            }
            Err(e) => panic!("{}: {:?}", tag, e),
        };
        std::fs::remove_dir_all(&d).unwrap();
        admitted
    };
    let v2 = "anon 8000\nfile 991000\nshmem 1000\nfile_mapped 0\nactive_anon 9000\ninactive_anon 0\nactive_file 0\ninactive_file 990000\n";
    assert!(case("cache-v2", "memory.current", Some(v2)), "page cache is not live use");
    let v1 = "cache 991000\nrss 9000\ninactive_file 0\ntotal_cache 991000\ntotal_rss 9000\ntotal_inactive_file 990000\n";
    assert!(case("cache-v1", "memory.usage_in_bytes", Some(v1)), "v1: total_inactive_file");
    let shmem = "anon 9000\nfile 991000\nshmem 990000\nactive_anon 999000\ninactive_anon 0\nactive_file 1000\ninactive_file 0\n";
    assert!(!case("shmem", "memory.current", Some(shmem)), "tmpfs pages stay counted");
    let anon = "anon 990000\nfile 10000\nshmem 0\nactive_anon 990000\nactive_file 10000\ninactive_file 0\n";
    assert!(!case("anon", "memory.current", Some(anon)), "anonymous memory stays counted");
    assert!(!case("no-stat", "memory.current", None), "no memory.stat: the full usage");
    assert!(!case("bad-stat", "memory.current", Some("inactive_file lots\n")), "no number: the full usage");
    // (each version's key: v2 does not read v1's hierarchical total, nor the reverse)
    assert!(!case("v2-key", "memory.current", Some("total_inactive_file 990000\ninactive_file 0\n")), "v2 reads inactive_file");
    assert!(!case("v1-key", "memory.usage_in_bytes", Some("inactive_file 990000\ntotal_inactive_file 0\n")), "v1 reads total_inactive_file");
}

#[test]
#[cfg(target_os = "linux")]
fn a_cgroup_rows_working_set_is_room_not_the_engines_share() {
    // the CI runners' refusals (the memory-guard shadow's under-load probe):
    // a 16.2 GB container whose working set (memory.current less
    // inactive_file) was 1.92 GB, the engine's own process about 130 MB of
    // anonymous memory; every engine call was refused, the working set
    // standing as the engine's live against E / phi = 1.545 GB.  The
    // working set is the row's room now: admitted.  A full cgroup
    // refuses by its room, and the reading is this process's own
    // anonymous memory and the figure less the working set.
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let figure = 16_224_616_448u64;
    let t = Some(Total { bytes: figure, status: TotalStatus::Observed, joint: true, uncertified: false });
    let d = scratch_dir("working-set");
    let usage = fixture(&d, "memory.current", "9503000000\n");
    fixture(&d, "memory.stat", "anon 1100000000\nfile 8300000000\nshmem 51000000\nactive_file 359000000\ninactive_file 7581000000\n");
    set_total_and_measure(t, &[Row { kind: MeasureKind::Cgroup(usage.clone()), figure }]);
    assert!(certified());
    let mut seen = Vec::new();
    assert!(state().measure.read_each(|r| seen.push(r)));
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].available, Some(figure - (9_503_000_000 - 7_581_000_000)), "the room: the figure less the working set");
    assert!(seen[0].usage > 0 && seen[0].usage < 9_503_000_000 - 7_581_000_000, "live: this process's anonymous memory, not the cgroup's");
    let r = reserve("a JSON request's parsed form", 1517).expect("others' 1.92 GB is not the engine's live");
    drop(r);
    // a full cgroup refuses, by its room
    std::fs::write(&usage, format!("{}\n", figure + 7_581_000_000)).unwrap();
    match reserve("x", 1024) {
        Err(EngineError::Memory(r)) => {
            assert!(r.measured && r.available == Some(0), "{:?}", r);
            assert!(r.live < 1 << 30, "the refusal's live is the process's own: {}", r.live);
        }
        other => panic!("a full cgroup must refuse: {:?}", other.map(|_| ())),
    }
    std::fs::remove_dir_all(&d).unwrap();
}

#[test]
fn a_sessions_own_memory_is_in_the_room_not_in_the_engines_share() {
    // #25443: under a 3 GB limit a fresh session's 356 MB, read as the
    // engine's live, was more than the whole share (3 GB x 2/21 = 293 MB),
    // and a 1.5 kB request was refused with 2.6 GB free.  So was one under a
    // larger limit once the person's own objects had grown.
    const MB: u64 = 1_000_000;
    let _g = fresh(3000 * MB);
    let calls = |limit: u64, own: u64| {
        hooks::set_fake_rows(Some(vec![(limit * MB, own * MB, Some((limit - own) * MB))]));
        reserve("a JSON request's parsed form", 1517)
    };
    for limit in [1000, 2000, 3000, 4000, 8000, 16000] {
        assert!(calls(limit, 356).is_ok(), "a fresh session of 356 MB under {limit} MB");
        assert!(calls(limit, limit / 2).is_ok(), "a session holding half of {limit} MB");
    }
    // the room still refuses what does not fit in it: 1000 MB left, less its reserve
    let room = 1000 * MB - reserve_for(1000 * MB);
    let at = |x: u64| {
        hooks::set_fake_rows(Some(vec![(16000 * MB, 15000 * MB, Some(1000 * MB))]));
        reserve("x", x)
    };
    assert!(at(room).is_ok());
    assert!(matches!(at(room + 1), Err(EngineError::Memory(r)) if r.available == Some(room) && r.live == 0));
    // and what the engine itself holds still counts, long-lived or reserved
    let held = at(200 * MB).unwrap().register_resident();
    hooks::set_fake_rows(Some(vec![(3000 * MB, 500 * MB, Some(2500 * MB))]));
    let usable = 3000 * MB / SHARE_DEN * FRAG_DEN / FRAG_NUM;
    let r = reserve("y", 50 * MB).unwrap();
    assert!(matches!(reserve("z", usable - 250 * MB + 1), Err(EngineError::Memory(r)) if (r.live, r.outstanding, r.available) == (200 * MB, 50 * MB, None)));
    assert!(reserve("z", usable - 250 * MB).is_ok());
    drop((r, held));
}

#[test]
fn a_grown_calls_allocated_bytes_count_in_the_share_and_once_in_the_room() {
    const MB: u64 = 1_000_000;
    let _g = fresh(3000 * MB);
    let usable = 3000 * MB / SHARE_DEN * FRAG_DEN / FRAG_NUM;
    // 200 MB allocated, 2500 MB left: the rest of the share, not one byte more
    hooks::set_fake_rows(Some(vec![(3000 * MB, 500 * MB, Some(2500 * MB))]));
    assert!(matches!(reserve_beside(&mut None, "g", usable - 200 * MB + 1, 200 * MB), Err(EngineError::Memory(r)) if (r.live, r.available) == (200 * MB, None)));
    assert_eq!((resident_bytes(), outstanding_bytes()), (0, 0), "a refusal registers nothing");
    let mut lent = None;
    reserve_beside(&mut lent, "g", usable - 200 * MB, 200 * MB).unwrap();
    assert_eq!((resident_bytes(), outstanding_bytes()), (200 * MB, usable - 200 * MB));
    // grown again, what it had isn't counted against it, and is given back in
    // the same step; refused, it keeps what it had, however little is free now
    let id = current_chain();
    reserve_beside(&mut lent, "g", usable - 250 * MB, 250 * MB).unwrap();
    let has = (250 * MB, usable - 250 * MB);
    assert_eq!((resident_bytes(), outstanding_bytes()), has);
    assert_eq!(chain_outstanding(id), has.1);
    assert!(reserve_beside(&mut lent, "g", usable - 250 * MB + 1, 250 * MB).is_err());
    assert_eq!((resident_bytes(), outstanding_bytes(), chain_outstanding(id)), (has.0, has.1, has.1));
    hooks::set_fake_rows(Some(vec![(3000 * MB, 2999 * MB, Some(MB))]));
    assert!(reserve_beside(&mut lent, "g", usable - 250 * MB, 250 * MB).is_err());
    assert_eq!((resident_bytes(), outstanding_bytes(), chain_outstanding(id)), (has.0, has.1, has.1));
    drop(lent);
    assert_eq!((resident_bytes(), outstanding_bytes()), (0, 0));
    // the room, measured with the 200 MB allocated, holds all of itself
    let room = room_for(400 * MB);
    hooks::set_fake_rows(Some(vec![(30000 * MB, 29600 * MB, Some(400 * MB))]));
    assert!(reserve_beside(&mut None, "g", room, 200 * MB).is_ok());
    assert!(matches!(reserve_beside(&mut None, "g", room + 1, 200 * MB), Err(EngineError::Memory(r)) if r.available == Some(room)));
}

#[test]
#[cfg(target_os = "linux")]
fn a_process_limits_use_is_its_room() {
    // the same for RLIMIT_AS and RLIMIT_DATA (ulimit -v, -d): this process's
    // VmSize and VmData against the limit, not against the engine's share
    let _g = fresh(1 << 30);
    hooks::set_fake_usage(None);
    for kind in [MeasureKind::AddressSpace, MeasureKind::DataSegment] {
        let set = |figure: u64| {
            let t = Some(Total { bytes: figure, status: TotalStatus::Observed, joint: true, uncertified: false });
            set_total_and_measure(t, &[Row { kind: kind.clone(), figure }]);
            assert!(certified());
            let mut seen = Vec::new();
            assert!(state().measure.read_each(|r| seen.push(r)));
            assert_eq!(seen[0].available, Some(figure.saturating_sub(seen[0].usage)));
            seen[0].usage
        };
        let used = set(1 << 40);
        assert!(used > 0);
        // (1 GiB left, whatever part of the limit is used)
        set(used + (1 << 30));
        assert!(reserve("a JSON request's parsed form", 1517).is_ok(), "{kind:?}");
        // under what is in use: no room
        set(used / 2);
        assert!(matches!(reserve("x", 1024), Err(EngineError::Memory(r)) if r.available == Some(0)), "{kind:?}");
    }
}

#[test]
fn a_cgroup_row_without_the_status_keeps_its_working_set() {
    // the process's own anonymous memory for the share and the room under the
    // figure; without the status (denied, or a forked child's parent gone),
    // the working set stands as live with no room check (the stricter reading
    // of before, never an admission the old reading would refuse)
    use crate::measure::cgroup_reading;
    assert_eq!(cgroup_reading(1000, 300, Some(50)), (50, Some(700)));
    assert_eq!(cgroup_reading(1000, 1300, Some(50)), (50, Some(0)), "over the figure: no room");
    assert_eq!(cgroup_reading(1000, 300, None), (300, None));
}

#[test]
fn memory_stat_fields_by_whole_key() {
    use crate::measure::stat_field;
    let t = b"active_file 5\ninactive_filex 7\ninactive_file 1220\ntotal_inactive_file 99\n";
    assert_eq!(stat_field(t, b"inactive_file"), Some(1220));
    assert_eq!(stat_field(t, b"total_inactive_file"), Some(99));
    assert_eq!(stat_field(t, b"active_file"), Some(5));
    assert_eq!(stat_field(t, b"shmem"), None);
    assert_eq!(stat_field(b"inactive_file\n", b"inactive_file"), None);
}

#[test]
fn a_cache_sample_must_fit_both_usage_reads() {
    // cgroup_live(u1, c, u2): max(u1, u2) - c when c <= min(u1, u2), else
    // max(u1, u2) (the SEC/LIMITS review: the two files are not a snapshot)
    use crate::measure::cgroup_live;
    assert_eq!(cgroup_live(1000, Some(900), 1000), 100, "consistent: the cache is subtracted");
    assert_eq!(cgroup_live(100, Some(1000), 1100), 1100, "cache grew between the reads: the full usage");
    assert_eq!(cgroup_live(1100, Some(1000), 150), 1100, "cache shrank between the reads: the full usage");
    assert_eq!(cgroup_live(1100, Some(1000), 1050), 100, "fits both: the larger usage less it");
    assert_eq!(cgroup_live(1000, Some(1000), 1000), 0);
    assert_eq!(cgroup_live(1000, None, 1200), 1200, "no cache figure: the larger usage");
    assert_eq!(cgroup_live(1 << 50, Some(1 << 50), 1 << 50), 0);
}

#[test]
#[cfg(target_os = "linux")]
fn a_cache_that_changes_mid_read_is_not_subtracted() {
    // the files changed between the reads, through the hook: a cache that
    // grows after the first usage read (50000 used, then 990000 of cache
    // and 1040000 used) and one that shrinks after the stat read (990000 of
    // 1000000 cached, then 20000 used) are refused at a 1 MiB joint total;
    // subtracting a lone sample would admit both (50000 - 50000 = 0;
    // 1000000 - 990000 = 10000, or 20000 - 20000 = 0)
    let _g = fresh(total_for_usable(1000));
    hooks::set_fake_usage(None);
    let t = Some(Total { bytes: CG_FIGURE, status: TotalStatus::Observed, joint: true, uncertified: false });
    let admitted = |tag: &str, usage0: &str, stat0: &str, script: &dyn Fn(&str, &str) -> Vec<(u8, String, String)>| {
        let d = scratch_dir(tag);
        let usage = fixture(&d, "memory.current", &cg(usage0));
        let stat = fixture(&d, "memory.stat", &cg(stat0));
        set_total_and_measure(t, &[Row { kind: MeasureKind::Cgroup(usage.clone()), figure: CG_FIGURE }]);
        // (the script's texts scaled as the files' are)
        hooks::set_between_reads(script(&usage, &stat).into_iter().map(|(k, p, text)| (k, p, cg(&text))).collect());
        let ok = match reserve("x", 1024) {
            Ok(r) => {
                drop(r);
                true
            }
            Err(EngineError::Memory(r)) => {
                assert!(r.measured, "{}", tag);
                false
            }
            Err(e) => panic!("{}: {:?}", tag, e),
        };
        hooks::set_between_reads(Vec::new());
        std::fs::remove_dir_all(&d).unwrap();
        ok
    };
    // (controls: no change mid-read)
    assert!(admitted("steady-low", "50000\n", "inactive_file 0\n", &|_, _| Vec::new()), "50000 used: admitted");
    assert!(admitted("steady-cache", "1000000\n", "inactive_file 990000\n", &|_, _| Vec::new()), "consistent cache: admitted");
    assert!(!admitted("grows", "50000\n", "inactive_file 0\n", &|u, s| vec![(1, s.to_string(), "inactive_file 990000\n".into()), (1, u.to_string(), "1040000\n".into())]),
        "a cache that grew between the reads is not subtracted from the first usage");
    assert!(!admitted("shrinks", "1000000\n", "inactive_file 990000\n", &|u, _| vec![(2, u.to_string(), "20000\n".into())]),
        "a cache that shrank after its read is not subtracted from the later usage");
}
