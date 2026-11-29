//! Stop during the Dirichlet characters' enumeration (X08 P2-1): a pre-armed
//! Stop stops `characters` at its first check, a Stop armed mid-run stops it
//! there, the next call gives the same reply, and the host polls are counted
//! (one per row of each character's multiplicativity check, at least), with
//! the reservation released after every exit.  (A file of its own: the hooks
//! and the Stop request are process-wide.  Native only: a Stop unwinds.)

#![cfg(not(target_arch = "wasm32"))]

use sagebrush_interrupt::{catch, hooks};

const REQ: &str = r#"{"fn":"characters","n":1009}"#;

#[test]
fn characters_stop_promptly_and_recover() {
    let held = sagebrush_web::sb_outstanding_bytes();
    hooks::reset();
    hooks::trace();
    let want = sagebrush_web::call(REQ);
    let (total, coarse, polls, gap) = (hooks::total(), hooks::coarse(), hooks::traced("dirichlet poll").len() as u64, hooks::max_gap_ns());
    hooks::reset();
    assert!(want.starts_with(r#"{"ok":[{"#), "{}", &want[..want.len().min(80)]);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "released once the reply is text");
    // 1009 is prime: one Galois orbit of characters per divisor of 1008
    let orbits = want.matches(r#""order":"#).count() as u64;
    assert_eq!(orbits, 30);
    // the checks, exactly: each orbit's multiplicativity check asks the host
    // once per row (30 x 1009), its character table and its first loop once
    // (30 + 30), its conductor once per divisor tried (1 for the trivial
    // character, 2 for the 29 others); the group's log table and the
    // enumeration once (1 + 1).  At 1009 no loop reaches 1024 steps, so every
    // check is a host poll
    assert_eq!((total, coarse, polls), (30391, 30391, 30391));
    assert!((gap as f64) < 50e6, "longest gap between checks {} ms", gap as f64 / 1e6);

    // a pre-armed Stop: the first check stops it
    sagebrush_interrupt::request();
    hooks::reset();
    let r = catch(|| sagebrush_web::call(REQ));
    let checks = hooks::total();
    hooks::reset();
    sagebrush_interrupt::clear();
    assert!(r.is_err(), "a pre-armed Stop stops characters");
    assert!(checks <= 4, "at its first checks: {}", checks);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "released after the unwind");

    // a Stop at a quarter, half and near the end stops it, and the next call
    // gives the same reply
    for at in [total / 4, total / 2, total - 1] {
        hooks::reset();
        hooks::arm_at(at);
        let r = catch(|| sagebrush_web::call(REQ));
        hooks::reset();
        sagebrush_interrupt::clear();
        assert!(r.is_err(), "Stop at check {} of {}", at, total);
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
        assert_eq!(sagebrush_web::call(REQ), want);
    }

    // (one test: the ledger's fake rows are process-wide too) a tiny
    // allowance refuses the group before it is built
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(4096, 0, None)]));
    let r = sagebrush_web::call(r#"{"fn":"characters","n":100003}"#);
    sagebrush_ledger::hooks::set_fake_rows(None);
    // (the group's own reservation, not an orbit's growth after it)
    assert!(r.contains("characters: ") && r.contains(" bytes refused") && !r.contains("more bytes"), "{}", &r[..r.len().min(120)]);

    // the poll's cadence on a long loop: a check every 1024 steps, a host
    // poll every 65536th
    hooks::reset();
    for i in 0..200_000u64 {
        sagebrush_modsym::dirichlet::poll(i);
    }
    let (total, coarse) = (hooks::total(), hooks::coarse());
    hooks::reset();
    assert_eq!((total, coarse), (196, 4));
}
