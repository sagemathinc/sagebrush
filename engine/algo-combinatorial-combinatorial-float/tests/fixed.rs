//! Fixed numbers for every public function, every output field and every branch of the real arguments.
//! Doubles of real arguments: mpmath with 90 digits, from the quotient of Gammas in SPEC.md. Integers and what is
//! rounded from them: Python's integers (math.comb, math.perm, products, the alternating sum for S(n, k), Newton's
//! identities for S(n, n-d)); Bernoulli and Euler numbers: sympy's fractions. None comes from this pack.
use combinatorial_float::*;
use sagebrush_bigint::BigInt;
const INF: f64 = f64::INFINITY;

/// The same double, the sign of a zero too.
#[track_caller]
fn same(a: f64, b: f64, what: (f64, f64)) {
    assert!(a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan()), "{what:?}: {a} is not {b}");
}
fn all(f: impl Fn(f64, f64) -> f64, rows: &[(f64, f64, f64)]) {
    for &(n, k, v) in rows {
        same(f(n, k), v, (n, k));
    }
}
fn b(s: &str) -> BigInt {
    s.bytes().fold(BigInt::from(0), |n, c| n * 10 + (c - b'0') as u64)
}
fn i(n: i64) -> BigInt {
    BigInt::from(n)
}

#[test]
fn fixed_binom() {
    let rows = [
        // n-k+1 and k+1 above 1/2
        (10.5, 4.25, 292.49252636073317), (4.5, 5.25, 0.07809630424447121), (1e10, 2.5, 3.0090111116905106e24),
        (1000.5, 500.25, 3.8214981833637914e299), (1e-5, 0.3, 0.858399209123203),
        // one of them below, n+1 above 0; then below 0; then both below
        (2.5, -0.75, 0.1106364310130009), (3.25, -7.5, -0.00022706217001220848), (4.5, 6.75, 0.0043652658355309475),
        (-0.25, -0.625, 0.5815619603377548), (-20.5, 45.0, -1.578814040742191e16), (-6.25, -9.5, -110.15033302672339),
        (-7.3, -2.6, -0.005252835836237834),
        // a pole of Gamma(n-k+1); the product for integers k up to 40, and Beta above
        (-2.75, 1.25, 0.0), (-2.9942, 118920.0, 6643175895.957303), (60.5, 41.0, 3586124336982147.5),
        (1000.00005, 2.0, 499500.04997500125),
    ];
    all(binom, &rows);
    all(comb, &[(10.5, 4.25, 292.49252636073317), (2.5, -0.75, 0.0), (4.5, 5.25, 0.0), (1e6, 40.0, 1.2246618176842478e192)]);
    // 512 <= k, and from the table and beyond it
    all(comb, &[(1029.0, 513.0, 1.4242787458535595e308), (1050.0, 520.0, INF), (1100.0, 300.0, 2.2644121522633343e278),
        (2000.0, 170.0, 1.2674795904537542e251), (1000.0, 500.0, 2.7028824094543655e299)]);
}
#[test]
fn fixed_repetition_and_perm() {
    all(comb_repetition, &[
        (2.5, 3.5, 7.7606981774333725), (0.3, 0.25, 0.5960115086515775), (-3.4, 1.6, 6.842825019729382),
        (7.25, -0.5, 0.22121183608767517), (40.5, 30.25, 5.15356810135673e19), (600.0, 400.0, 2.9791634317525374e290),
    ]);
    all(perm, &[
        (5.5, 2.25, 34.74741332003683), (100.25, 30.5, 7.147118281186453e58), (1000000.5, 3.5, 9.999973750008203e20),
        (0.75, 0.5, 1.0139673601009271), (30.0, 2.5, 4624.203945688806), (100.0, 40.0, 1.1215762526664625e76),
        (1e15, 12.0, 9.99999999999934e179), (171.0, 170.0, INF), (170.0, 169.0, 7.257415615307999e306),
    ]);
}
#[test]
fn fixed_factorials() {
    for (n, v) in [(0.1, 0.9513507698668732), (4.5, 52.34277778455352), (25.75, 1.7795689291197685e26), (150.3, 2.572079389827024e263),
        (170.6, 1.5858969096672565e308)] {
        same(factorial(n), v, (n, 0.0));
        same(factorial_extended(n), v, (n, 0.0));
        assert_eq!(r::factorial(n), (v, None));
    }
    for (n, v) in [(-0.3, 1.2980553326475577), (-2.5, 2.363271801207355), (-3.75, -1.0044979832303123), (-20.2, 2.423127753869336e-17)] {
        same(factorial(n), 0.0, (n, 0.0));
        same(factorial_extended(n), v, (n, 0.0));
        assert_eq!(r::factorial(n), (v, None));
    }
    all(|n, k| factorialk(n, k).unwrap(), &[(100.0, 7.0, 2.8297527644990343e23), (299.0, 2.0, 3.753274111571926e306)]);
    same(factorial2(299.0).unwrap(), 3.753274111571926e306, (299.0, 2.0));
    all(|n, k| factorialk_extended(n, k).unwrap(), &[
        (4.5, 2.0, 9.675449857400844), (-3.5, 2.0, -1.1467199830993593), (-1.7, 2.0, 2.7534297601400324),
        (7.25, 3.0, 33.52088846914259), (-8.5, 3.0, 0.12582942185083146), (2.5, 0.5, 7.5), (1.25, 0.05, 1.992375),
        (-0.2, 0.75, 1.66119415298114), (100.5, 7.5, 7.684221658475107e21), (60.0, 0.3, 1.251506106839432e271),
        (1000.0, 0.9, INF), (1.0, 0.001, 1.0),
    ]);
    same(factorial2_extended(6.5), 62.89042407310549, (6.5, 2.0));
    same(factorial2_extended(-2.6), -1.4020807222950775, (-2.6, 2.0));
}
#[test]
fn fixed_stirling_and_sequences() {
    all(|n, k| stirling2(n, k).unwrap(), &[
        (60.0, 59.0, 1770.0), (100.0, 30.0, 6.506288053843862e114), (200.0, 150.0, 3.025069076428294e142),
        (240.0, 200.0, 2.1481198482567477e126), (1e7, 9999990.0, 2.691109470802454e130),
    ]);
    let (v, e) = (bernoulli(258), euler(187));
    assert_eq!((v.len(), e.len()), (259, 188));
    for (n, x) in [(1, -0.5), (12, -0.2531135531135531), (30, 601580873.9006424), (100, -2.8382249570693707e78),
        (200, -3.647077264519136e215), (257, 0.0), (258, 1.3352784187354634e306)] {
        same(v[n], x, (n as f64, 0.0));
    }
    for (n, x) in [(8, 1385.0), (20, 370371188237525.0), (30, -4.415438932490231e26), (100, 2.9035283466610976e138),
        (186, -3.245547458389247e306), (187, 0.0)] {
        same(e[n], x, (n as f64, 0.0));
    }
}
#[test]
fn fixed_matlab_and_r() {
    // the warning begins above flintmax = 2^53: C(2^53, 1) and C(2^53 + 2, 1); C(56, 23) lies between 2^52 and 2^53
    let f = 9007199254740992.0;
    assert_eq!(matlab::nchoosek(f, 1.0), Ok((f, false)));
    assert_eq!(matlab::nchoosek(f + 2.0, 1.0), Ok((f + 2.0, true)));
    assert_eq!(matlab::nchoosek(f - 1.0, 1.0), Ok((f - 1.0, false)));
    assert_eq!(matlab::nchoosek(1000.0, 500.0), Ok((2.7028824094543655e299, true)));
    assert_eq!(matlab::factorial(170.0), Ok(7.257415615307999e306));
    // values where R 4.3.3 takes n for the integer next to it, or C(n, m-k) rounded (SPEC.md): here always the value for n
    all(|n, k| r::choose(n, k).0, &[
        (26.000002, 14.0, 9657714.509913126), (40.00000388, 27.0, 12033274163.631283), (1000.00005, 2.0, 499500.04997500125),
        (-0.5, 1e7, 0.000178412409385122), (-1.5, 5e6, 2523.1327112550935), (-2.9942, 118920.0, 6643175895.957303),
        (60.00000001, 30.0, 1.1826458237483584e17), (3000000.27, 30.0, 7.760965741202755e161), (5e-8, 30.0, -1.6666663365288795e-9),
    ]);
    // k is rounded, with a warning from 1e-7 on
    use r::Warning::KRounded;
    for (k, w) in [(2.00000009, None), (2.0000002, Some(KRounded)), (1.9999998, Some(KRounded))] {
        assert_eq!(r::choose(5.5, k), (12.375, w), "{k}");
    }
}
#[test]
fn fixed_exact() {
    let c = comb_exact(&i(100), &i(50)).unwrap();
    assert_eq!(c, b("100891344545564193334812497256"));
    assert_eq!(comb_repetition_exact(&i(24), &i(17)).unwrap(), b("88732378800"));
    assert_eq!(perm_exact(&i(30), &i(18)).unwrap(), b("553761949463615692800000"));
    assert_eq!(factorial_exact(&i(30)).unwrap(), b("265252859812191058636308480000000"));
    assert_eq!(factorial2_exact(&i(29)).unwrap(), b("6190283353629375"));
    assert_eq!(factorialk_exact(&i(50), &i(3)).unwrap(), b("13106744139423334400000"));
    assert_eq!(stirling2_exact(&i(30), &i(12)).unwrap(), b("177979707061075333384555"));
    assert_eq!(stirling2_exact(&i(45), &i(40)).unwrap(), b("4239463004700"));
    // large ones by their length in bits and their rest modulo 10^9 + 7
    let two = |e: u32| i(1) << e;
    for (x, bits, rest) in [
        // from the primes; j factors in words; j factors above 2^64
        (comb_exact(&i(100_000), &i(40_000)), 97087, 677656472),
        (comb_exact(&(two(40) + 1), &i(1500)), 46332, 519205499),
        (comb_exact(&(two(70) + 3), &i(1200)), 73451, 301972707),
        // the recurrence, then the sum of binomials
        (stirling2_exact(&i(300), &i(150)), 1258, 568085204),
        (stirling2_exact(&i(1200), &i(30)), 5781, 686671688),
        (stirling2_exact(&i(1_000_000), &i(999_980)), 717, 662301433),
        (stirling2_exact(&two(80), &(two(80) - 9)), 1413, 684872436),
    ] {
        let x = x.unwrap();
        assert_eq!((x.bits(), x % 1_000_000_007), (bits, i(rest)));
    }
}
/// Numbers with more steps than 2^31 words of work: S(n, k) against the recurrence modulo a prime.
#[test]
fn stirling_numbers_of_many_steps() {
    let (n, k, p) = (3520usize, 1445usize, 1_000_000_007u64);
    let mut row = vec![0u64; k + 1];
    row[0] = 1;
    for _ in 0..n {
        for j in (1..=k).rev() {
            row[j] = (row[j] * j as u64 + row[j - 1]) % p;
        }
        row[0] = 0;
    }
    assert_eq!(stirling2_exact(&i(n as i64), &i(k as i64)).unwrap() % p, i(row[k] as i64));
}
#[test]
fn fixed_limits_and_texts() {
    assert_eq!(MIN_ORDER, 9.5367431640625e-7);
    assert_eq!(factorialk_extended(1.0, MIN_ORDER), Ok(1.0));
    assert_eq!(factorialk_extended(1.0, MIN_ORDER.next_down()), Err(Error::Order));
    // the one bound: a list of more factors has no index
    let over = i(MAX_FACTORS as i64) + 1;
    assert_eq!(perm_exact(&(&over * 2), &over), Err(Error::TooLarge));
    assert_eq!(factorial_exact(&over), Err(Error::TooLarge));
    assert_eq!(stirling2_exact(&(&over + 2), &i(2)), Err(Error::TooLarge));
    // results of more than 2^24 bits
    let big = i(1) << (1u32 << 24);
    assert_eq!(perm_exact(&big, &i(1)), Ok(big.clone()));
    assert_eq!(factorialk_exact(&big, &big), Ok(big.clone()));
    assert_eq!(comb_repetition_exact(&big, &i(1)), Ok(big.clone()));
    assert_eq!((bernoulli(10_000_001).len(), euler(10_000_001).len()), (10_000_002, 10_000_002));
    for (e, s) in [
        (Error::NotInteger, "the argument must be an integer"),
        (Error::Domain, "the argument is outside the domain"),
        (Error::Order, "the order of the multifactorial must be positive (and not tiny)"),
        (Error::TooLarge, "the result is too large"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}
