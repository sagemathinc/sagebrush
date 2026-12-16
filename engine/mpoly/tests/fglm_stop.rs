//! Stop during FGLM over GF(p) (the interrupt crate's test hooks): the lex
//! bases of (x^1000000) and (x^2, y^500000) go through FGLM, whose setup (the
//! staircase of a million monomials, the border, the normal forms and the
//! multiplication maps) and walk check Stop once per monomial or row.  A
//! Stop armed in any of them stops there, the setup's longest stretch of
//! CPU time between two simulated WebAssembly host polls is short, and the
//! next call works.  One test: the hooks and the request flag are
//! process-wide.

use num_traits::One;
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::{catch, hooks};
use sagebrush_mpoly::{call, QPoly};

fn gfp(n: usize, text: &str, p: u64) -> Vec<u8> {
    let f = QPoly::from_text(n, text).unwrap();
    QPoly { num: f.num.reduce_mod(p), den: BigInt::one(), p }.to_bytes()
}

/// The lex basis of the polynomials (bytes) as text, or the Stop.
fn lex(fs: &[Vec<u8>]) -> Result<Result<Vec<String>, String>, sagebrush_interrupt::Interrupted> {
    let mut args: Vec<&[u8]> = vec![b"lex"];
    args.extend(fs.iter().map(|f| f.as_slice()));
    catch(|| call("groebner", &args).map(|out| out.iter().map(|b| QPoly::from_bytes(b).unwrap().to_text()).collect()))
}

/// Run with a Stop armed at the k-th check of `phase` and, so that a
/// phase that never checks fails promptly rather than running on, at the
/// `backstop`-th check of any: (stopped?, the phase it stopped in, the
/// checks made, the longest CPU time between two host polls in ms).
fn stop_in(phase: &'static str, k: u64, backstop: u64, fs: &[Vec<u8>]) -> (bool, &'static str, u64, f64) {
    hooks::reset();
    hooks::trace();
    hooks::arm_in_phase(phase, k);
    hooks::arm_after(backstop);
    let r = lex(fs);
    let (at, total, cpu) = (hooks::stopped_in(), hooks::total(), hooks::max_poll_gap_cpu_ns() as f64 / 1e6);
    sagebrush_interrupt::clear();
    (r.is_err(), at, total, cpu)
}

fn stop_after_setup(fs: &[Vec<u8>]) -> u64 {
    // A Stop at the walk's first check: the whole setup ran, polling the
    // host within 250 ms of CPU time throughout (a loaded host stretches the
    // wall time of the same work, not the CPU time: this bound is the work's)
    let (stopped, at, setup_checks, cpu) = stop_in("fglm.walk", 1, 20_000_000, fs);
    assert!(stopped && at == "fglm.walk", "stopped {} in {:?}", stopped, at);
    eprintln!("setup ran in full: {} checks; longest CPU time between host polls {:.2} ms", setup_checks, cpu);
    if hooks::thread_cpu_ns().is_some() {
        assert!(cpu > 0.0 && cpu <= 250.0, "{:.2} ms of CPU time between two host polls in FGLM's setup", cpu);
    }
    setup_checks
}

#[test]
fn fglm_stops_in_its_setup_and_walk_and_recovers() {
    // WebAssembly runs FGLM on one thread
    std::env::set_var("SAGEBRUSH_THREADS", "1");
    let big = vec![gfp(1, "1000000:1", 32003)];
    let small = vec![gfp(2, "2,0:1;0,1:-1", 32003), gfp(2, "0,2:1;0,0:-2", 32003)];
    let small_basis = lex(&small).unwrap().unwrap();
    // Sage 10.10 over GF(32003): [x^2 - y, y^2 - 2].
    assert_eq!(small_basis, ["2,0:1;0,1:32002", "0,2:1;0,0:32001"]);
    // Both million-dimensional walks reserve about 10 TB for dense rows.
    // Give the ledger 128 TiB to avoid falling back to F4. Stop fires
    // before the walk builds more than a few rows.
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(1 << 47, 0, None)]));
    let setup_checks = stop_after_setup(&big);
    // A Stop in each loop of the setup (the staircase of a million
    // monomials, the border, the normal forms, the multiplication map), at
    // its k-th check, stops there: each loop checks as it goes, however fast
    // the host (one that didn't would run to its end, and the backstop just
    // past the setup's checks would stop the walk instead)
    for (phase, k) in [("fglm.staircase", 200_000), ("fglm.border", 200_000), ("fglm.normal_forms", 1), ("fglm.mult", 200_000)] {
        let (stopped, at, _, _) = stop_in(phase, k, setup_checks + 16, &big);
        assert!(stopped && at == phase, "{}: stopped {} in {:?}", phase, stopped, at);
    }
    // The walk's product (a million coordinates: a check every 4096) and
    // its elimination (a check every 1024 echelon rows and at each row it
    // reduces by) check in their own phases: a Stop armed in each, at its
    // 100th and first check, stops there, within the walk's first steps
    // (without the product's or the elimination's checks, the backstop a
    // thousand checks past the setup stops the walk elsewhere)
    for (phase, k) in [("fglm.walk.apply", 100), ("fglm.walk.reduce", 1)] {
        let (stopped, at, _, _) = stop_in(phase, k, setup_checks + 1000, &big);
        assert!(stopped && at == phase, "{}: stopped {} in {:?}", phase, stopped, at);
    }
    // The univariate staircase has only one border monomial. Here all
    // 500002 border monomials need pivots. Check each stage even on a
    // machine fast enough to build the entire matrix within 250 ms.
    let wide = [gfp(2, "2,0:1", 32003), gfp(2, "0,500000:1", 32003)];
    stop_after_setup(&wide);
    sagebrush_ledger::hooks::set_fake_rows(None);
    let counts = hooks::counts();
    hooks::reset();
    for phase in ["fglm.preprocess", "fglm.columns", "fglm.pivots", "fglm.index", "fglm.rows"] {
        assert!(counts.iter().any(|&(name, n)| name == phase && n >= 500_002), "missing checks in {phase}: {counts:?}");
    }
    // Sage 10.10 gives [x^2, y^500000]. Finish the walk on a smaller
    // instance of the same family after Stop (the walk stores dense vectors).
    let short = [gfp(2, "2,0:1", 32003), gfp(2, "0,16:1", 32003)];
    assert_eq!(lex(&short).unwrap().unwrap(), ["2,0:1", "0,16:1"]);

    // At the default budget FGLM declines in the staircase. The next
    // check is in target-order F4, which has no phase name.
    hooks::reset();
    hooks::trace();
    assert_eq!(lex(&big).unwrap().unwrap(), ["1000000:1"]);
    let last = *hooks::traced("fglm.staircase").last().unwrap();
    hooks::reset();
    hooks::trace();
    hooks::arm_at(last + 1);
    assert!(lex(&big).is_err());
    assert_eq!(hooks::stopped_in(), "");
    assert_eq!(hooks::traced("fglm.staircase").last(), Some(&last));
    sagebrush_interrupt::clear();
    hooks::reset();
    assert_eq!(lex(&big).unwrap().unwrap(), ["1000000:1"]);
    assert_eq!(lex(&small).unwrap().unwrap(), small_basis);
    assert_eq!(small_basis.len(), 2);
}
