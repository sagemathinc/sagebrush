//! Every long loop asks for a stop. The questions are counted, so nothing here depends on time or load.
use spf_legendre::*;
const A: Branch = Branch::Auto;
const N: Norm = Norm::None;

/// The questions asked by f.
fn count<T>(f: impl Fn(Stop) -> Result<T, Error>) -> u64 {
    let mut n = 0;
    assert!(f(&mut || { n += 1; false }).is_ok());
    n
}

/// f asks at least `least` times, and ends at the first, the middle and the last of them, without another question.
fn checks<T>(what: &str, least: u64, f: impl Fn(Stop) -> Result<T, Error>) -> u64 {
    let all = count(&f);
    assert!(all >= least.max(1), "{what}: {all} checks, not {least}");
    for k in [1, all.div_ceil(2), all] {
        let mut n = 0;
        let e = f(&mut || { n += 1; n >= k }).err();
        assert_eq!((e, n), (Some(Error::Cancelled), k), "{what}: check {k} of {all}");
    }
    all
}

/// checks in a loop of n steps that checks every 4096, or in filling n elements
fn steps(n: u64) -> u64 {
    n / 4096
}
fn fill(n: u64) -> u64 {
    n.div_ceil(1 << 16)
}

#[test]
fn loops_check_at_least_every_4096_steps() {
    const M: i64 = 50_000;
    let m = M as u64;
    for x in [0.0, 0.3, 0.9, 1.0, 1.5, 1e40, f64::INFINITY] {
        checks(&format!("p {x}"), steps(m), |s| p(A, M, 0, x, N, s));
        // three columns and the loop that uses them; four arrays
        checks(&format!("p_all {x}"), 4 * steps(m) + 4 * fill(m), |s| p_all(A, M, 0, x, N, s));
        // columns of 201 .. 1: one check at least for each
        checks(&format!("p_all square {x}"), 200, |s| p_all(A, 200, 200, x, N, s));
    }
    for x in [0.0, 0.3, 0.9, 1.0 + 1e-13, 1.1, 1.5] {
        checks(&format!("q degree {x}"), steps(m), |s| q(A, M, 0, x, s));
        checks(&format!("q order {x}"), steps(m), |s| q(A, 0, M, x, s));
        checks(&format!("q_all degrees {x}"), 3 * steps(m) + 2 * fill(m), |s| q_all(A, 0, M, x, s));
        checks(&format!("q_all orders {x}"), steps(m) + fill(m), |s| q_all(A, M, 0, x, s));
        // a check at least for each degree
        checks(&format!("q_all square {x}"), 200, |s| q_all(A, 200, 200, x, s));
    }
    for x in [1.0, 1e40] {
        checks(&format!("q_all {x}"), steps(501 * 501) + fill(501 * 501), |s| q_all(A, 500, 500, x, s));
    }
    checks("q huge: factorials", steps(m), |s| q(A, 0, M, 1e40, s));
    checks("p, n = m: factorials", steps(2 * m), |s| p(A, M, M, 0.3, N, s));
    // the powers of r, (2n)!, n!, the run down through the orders, two arrays
    checks("legendre", 3 * steps(70_000) + steps(140_000) + 2 * fill(70_001), |s| legendre(70_000, 0.3, N, s));
    checks("legendre NaN", fill(200_001), |s| legendre(200_000, f64::NAN, N, s));
    let square = |w: u64| fill(401 * 801) * w;
    checks("p_all NaN", square(2), |s| p_all(A, 400, 400, f64::NAN, N, s));
    checks("q_all NaN", fill(601 * 601), |s| q_all(A, 600, 600, f64::NAN, s));
    checks("sph_legendre_p_all NaN", square(2), |s| sph_legendre_p_all(400, 400, f64::NAN, s));
    checks("sph_harm_y_all NaN", square(2), |s| sph_harm_y_all(400, 400, 1.0, f64::NAN, s));
    // the harmonics make the factors e^(i m phi), 64 between checks, beside the same columns
    let one = checks("sph_legendre_p_all", 400, |s| sph_legendre_p_all(400, 400, 1.0, s));
    let all = checks("sph_harm_y_all", 400, |s| sph_harm_y_all(400, 400, 1.0, 0.3, s));
    assert!(all >= one + 401 / 64, "the factors of phi: {all} {one}");
    // off the branch: order 0 as p_all, and the rows of NaN
    let zero = count(|s| p_all(A, 400, 0, 1.5, N, s));
    let all = checks("assoc_legendre_p_all", 0, |s| assoc_legendre_p_all(400, 400, 1.5, false, false, s));
    assert!(all >= zero + square(1) + steps(400 * 401 / 2), "rows off the branch: {all} {zero}");
}
