//! The complex root isolation (nf/roots.rs) asks the host for a Stop often
//! enough at high degree: QQbar.zeta(n) and the exact cos and sin of rational
//! multiples of pi isolate the roots of a cyclotomic polynomial of degree
//! phi(n), and an Aberth iteration there is n^2 products of p-bit complex
//! numbers.  In its own test binary: the check counters are process-wide.

use num_traits::One;
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::hooks;

#[test]
fn root_isolation_polls_the_host_at_every_root() {
    // Phi_503 = x^502 + ... + x + 1
    let f = vec![BigInt::one(); 503];
    sagebrush_interrupt::clear();
    hooks::reset();
    hooks::trace();
    let start = std::time::Instant::now();
    let roots = sagebrush_classgroup::api::complex_roots(&f, 40).expect("the roots of Phi_503");
    let total = start.elapsed().as_nanos() as u64;
    let gap = hooks::max_poll_gap_ns();
    let coarse = hooks::coarse();
    hooks::reset();
    assert_eq!(roots.len(), 502);
    println!("{} host polls in {:.3} s, longest gap {:.3} ms", coarse, total as f64 / 1e9, gap as f64 / 1e6);
    // (the gap is between polls; with none or few, the run itself is the gap)
    assert!(total / (coarse + 1) < 250_000_000, "{} host polls in {:.3} s", coarse, total as f64 / 1e9);
    assert!(gap < 250_000_000, "the host went {:.3} ms without a poll", gap as f64 / 1e6);
}
