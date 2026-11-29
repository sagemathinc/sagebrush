//! Stop during level-sized modular-forms work (EN11d S1): P^1(Z/N)'s
//! tables, rational_newforms, level_data and dims with an explicit
//! character either ask for Stop throughout or no longer do level-sized
//! work.  (A file of its own: the hooks and the Stop request are
//! process-wide.  Native only: a Stop unwinds.)

#![cfg(not(target_arch = "wasm32"))]

use sagebrush_interrupt::{catch, hooks};
use sagebrush_modsym::p1::P1List;
use serde_json::Value;

fn call(req: &str) -> Value {
    serde_json::from_str(&sagebrush_web::call(req)).unwrap()
}

#[test]
fn level_sized_work_stops_promptly() {
    // P^1(Z/N)'s tables: N normalizations per proper divisor, a check every
    // 1024 and a host poll every 65536th.  5040 has 60 divisors
    let steps = 59 * 5040u64;
    hooks::reset();
    hooks::trace();
    let p1 = P1List::new(5040);
    let (total, coarse) = (hooks::total(), hooks::coarse());
    hooks::reset();
    assert_eq!(p1.len(), 13824, "psi(5040)");
    assert_eq!((total, coarse), (steps.div_ceil(1024), steps.div_ceil(65536)));
    sagebrush_interrupt::request();
    let r = catch(|| P1List::new(5040).len());
    let checks = hooks::total();
    hooks::reset();
    sagebrush_interrupt::clear();
    assert!(r.is_err() && checks == 1, "a pre-armed Stop stops the tables at their first check: {}", checks);

    // an elimination asks the WebAssembly host for Stop at every step (a
    // fine check() asks only every 1024th time): a full-rank 300 x 300
    // matrix (lower triangular, nonzero diagonal) is 300 steps, 300 polls
    let p = 2147483647u64;
    let m: Vec<Vec<u64>> = (0..300u64).map(|i| (0..300u64).map(|j| if j <= i { (i * 7919 + j * 104729 + 1) % p } else { 0 }).collect()).collect();
    hooks::reset();
    hooks::trace();
    let (rows, pivots) = sagebrush_modsym::linalg::rref_mod(m, p);
    let (steps, polls) = (hooks::traced("modsym step").len(), hooks::coarse());
    hooks::reset();
    assert_eq!((rows.len(), pivots.len(), steps, polls), (300, 300, 300, 300));

    // rational_newforms: the first call also computes (and caches) the lower
    // levels; on the second, the checks are this level's own.  A pre-armed
    // Stop and one at half of them stop it, the longest gap between checks
    // is short, and the next call gives the same reply
    const REQ: &str = r#"{"fn":"rational_newforms","n":1155}"#;
    let want = sagebrush_web::call(REQ);
    assert!(want.starts_with(r#"{"ok":"#), "{}", &want[..want.len().min(120)]);
    hooks::reset();
    hooks::trace();
    assert_eq!(sagebrush_web::call(REQ), want);
    let (total, gap) = (hooks::total(), hooks::max_gap_ns());
    hooks::reset();
    assert!(total > 2, "{} checks", total);
    assert!((gap as f64) < 50e6, "longest gap between checks {} ms", gap as f64 / 1e6);
    for at in [0, total / 2] {
        hooks::reset();
        if at == 0 {
            sagebrush_interrupt::request();
        } else {
            hooks::arm_at(at);
        }
        let r = catch(|| sagebrush_web::call(REQ));
        hooks::reset();
        sagebrush_interrupt::clear();
        assert!(r.is_err(), "Stop at check {} of {}", at, total);
        assert_eq!(sagebrush_web::call(REQ), want);
    }

    // level_data at a level near 10^18 answers from the divisors (a scan of
    // 1..=N ignored Stop): the prime 10^18 - 11 has 2 cusps, both rational
    let r = call(r#"{"fn":"level_data","n":999999999999999989}"#);
    assert_eq!(r["ok"]["cusps"].as_u64(), Some(2), "{}", r);

    // dims with an explicit character: restrictions are built without the
    // N^2 pairwise check (a host poll per row of it, at least N per
    // restriction), and give the trivial fast path's dimensions
    let chars = call(r#"{"fn":"characters","n":50021}"#);
    let triv = chars["ok"].as_array().unwrap().iter().find(|c| c["order"] == 1).unwrap()["chi"].clone();
    let fast = call(r#"{"fn":"dims","n":50021,"k":2}"#);
    hooks::reset();
    let table = call(&format!(r#"{{"fn":"dims","n":50021,"k":2,"chi":{}}}"#, triv));
    let coarse = hooks::coarse();
    hooks::reset();
    assert_eq!(table, fast);
    assert_eq!((fast["ok"]["cusp"].as_u64(), fast["ok"]["new"].as_u64()), (Some(4168), Some(4168)), "Sage 10.10: {}", fast);
    assert!(coarse < 1000, "{} host polls: the pairwise check ran", coarse);
}
