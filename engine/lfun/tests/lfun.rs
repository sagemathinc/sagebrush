// L(E, s) against tests/lfun_reference.txt: PARI/GP's lfun at 38 digits (run as an oracle by
// gen/lfun_reference.sage) for fourteen curves, ranks 0 to 5, with and without CM, conductors 11 to
// 22,329,098, at points inside and outside the critical strip and up to |Im s| = 1000.
use sagebrush_lfun::{anlist, root_number, terms_needed, LSeries, Local, C64};

struct Curve {
    name: String,
    a: [i64; 5],
    conductor: u64,
    eps: i32,
    local: Vec<Local>,
    values: Vec<(C64, C64)>,
}

fn reference() -> Vec<Curve> {
    let mut out: Vec<Curve> = vec![];
    for line in include_str!("lfun_reference.txt").lines() {
        if line.starts_with('#') || line.is_empty() {
            continue;
        }
        let w: Vec<&str> = line.split_whitespace().collect();
        if w[0] == "curve" {
            let a = [0, 1, 2, 3, 4].map(|i| w[2 + i].parse().unwrap());
            let local = w[9..]
                .iter()
                .map(|pa| {
                    let (p, ap) = pa.split_once(':').unwrap();
                    Local { p: p.parse().unwrap(), ap: ap.parse().unwrap(), good: false }
                })
                .collect();
            out.push(Curve { name: w[1].into(), a, conductor: w[7].parse().unwrap(), eps: w[8].parse().unwrap(), local, values: vec![] });
        } else {
            let f: Vec<f64> = w.iter().map(|x| x.parse().unwrap()).collect();
            out.last_mut().unwrap().values.push((C64::new(f[0], f[1]), C64::new(f[2], f[3])));
        }
    }
    out
}

#[test]
fn values_and_root_numbers_against_pari() {
    let mut worst = 0f64;
    for c in reference() {
        let m = c.values.iter().map(|&(s, _)| terms_needed(c.conductor, s).unwrap()).max().unwrap();
        let m = m.max(terms_needed(c.conductor, C64::new(1.1, 0.37)).unwrap() * 2) + 1;
        let an = anlist(c.a, &c.local, m).unwrap();
        assert_eq!(root_number(&an, c.conductor), Ok(c.eps), "{}: root number", c.name);
        let l = LSeries::new(&an, c.conductor, c.eps).unwrap();
        for &(s, want) in &c.values {
            let got = l.value(s).unwrap();
            let err = (got - want).abs() / want.abs().max(1.0);
            worst = worst.max(err);
            eprintln!("{:>10} s = {:>5}{:+}i  err {:.1e}", c.name, s.re, s.im, err);
            assert!(err < 1e-11, "{}: L({:?}) = {:?}, PARI {:?} (error {:.1e})", c.name, s, got, want, err);
        }
    }
    eprintln!("largest error {:.2e}", worst);
}

#[test]
fn two_torsion_trace_reaches_lseries() {
    // Sage 10.10: exact a_p and root numbers, and L(E, 1) at 192 bits.
    for (a4, a6, conductor, p_bad, traces) in [
        (-18515, -1192366, 414736, 23, [0, 32, 0]),
        (-157115, -29474774, 3519376, 67, [0, -32, 0]),
    ] {
        let local = [2, 7, p_bad].map(|p| Local { p, ap: 0, good: false });
        let m = 2 * terms_needed(conductor, C64::new(1.1, 0.37)).unwrap();
        let an = anlist([0, 0, 0, a4, a6], &local, m).unwrap();
        for (p, want) in [1823, 1831, 1847].into_iter().zip(traces) {
            assert_eq!(an[p], want, "a_{p} for [{a4}, {a6}]");
        }
        assert_eq!(root_number(&an, conductor), Ok(1));
        if a4 == -18515 {
            let got = LSeries::new(&an, conductor, 1).unwrap().value(C64::ONE).unwrap();
            // Absolute tolerance allows for rounding in the exponential sum.
            assert!((got - 1.612_493_429_945_493_1).abs() < 5e-13, "{got:?}");
        }
    }
}

// Check each component of the Sage 10.10 values separately. A whole-value
// tolerance can hide a sign error or a lost small component.
fn assert_components(got: C64, want: C64, rel: f64) {
    assert!((got.re - want.re).abs() <= rel * want.re.abs(), "real: {got:?} vs {want:?}");
    assert!((got.im - want.im).abs() <= rel * want.im.abs(), "imaginary: {got:?} vs {want:?}");
}

fn small_curve(a: [i64; 5], n: u64, ap: i64, eps: i32) -> LSeries {
    let local = [Local { p: n, ap, good: false }];
    let m = terms_needed(n, C64::ONE).unwrap().max(terms_needed(n, C64::ZERO).unwrap());
    LSeries::new(&anlist(a, &local, m).unwrap(), n, eps).unwrap()
}

#[test]
fn resolves_the_sign_on_both_sides_of_an_odd_center() {
    let l = small_curve([0, 1, 1, 0, 0], 43, -1, -1);
    let ulp = f64::EPSILON;
    // Relative 2e-12 allows for roundoff in the derivative sum while
    // resolving offsets well below the rounding error of the two halves.
    for (s, want) in [
        (C64::real(1.0 + ulp), C64::real(7.627_764_522_643_649e-17)),
        (C64::real(1.0 - ulp), C64::real(-7.627_764_522_643_647e-17)),
        (C64::new(1.0 + ulp, 1e-20), C64::new(7.627_764_522_643_649e-17, 3.435_239_746_184_783e-21)),
    ] {
        assert_components(l.value(s).unwrap(), want, 2e-12);
    }
}

#[test]
fn keeps_the_tail_relative_to_the_distance_from_trivial_zeros() {
    let a = [0, -1, 1, -10, -20];
    let local = [Local { p: 11, ap: 1, good: false }];
    // Allocate exactly the advertised number of coefficients at each point.
    // Relative 2e-12 allows for roundoff in the normalized sum and resolves
    // the tail that was dropped when the result was measured against 1.
    for (s, want) in [
        (C64::real(1e-20), C64::real(1.521_471_417_259_180_4e-21)),
        (C64::real(-1e-20), C64::real(-1.521_471_417_259_180_4e-21)),
        (C64::new(1e-20, 1e-20), C64::new(1.521_471_417_259_180_4e-21, 1.521_471_417_259_180_4e-21)),
        (C64::new(-1.0, 1e-20), C64::new(-3.254_004_811_436_429_3e-42, -1.168_775_674_160_154e-21)),
    ] {
        let m = terms_needed(11, s).unwrap();
        let l = LSeries::new(&anlist(a, &local, m).unwrap(), 11, 1).unwrap();
        assert_components(l.value(s).unwrap(), want, 2e-12);
    }
}

#[test]
fn converges_in_the_small_imaginary_component() {
    let l = small_curve([0, 0, 1, -1, 0], 37, -1, -1);
    // Relative 2e-12 allows for the continued fraction and the derivative
    // sum. The real part is quadratic in the pure imaginary displacement.
    for (y, want) in [
        (1e-20, C64::new(-1.865_477_972_681_619_4e-41, 3.059_997_738_340_523e-21)),
        (-1e-20, C64::new(-1.865_477_972_681_619_4e-41, -3.059_997_738_340_523e-21)),
        (1e-12, C64::new(-1.865_477_972_681_619_6e-25, 3.059_997_738_340_523e-13)),
    ] {
        assert_components(l.value(C64::new(1.0, y)).unwrap(), want, 2e-12);
    }
    let gamma = sagebrush_lfun::gamma_inc(C64::new(1.0, 1e-20), C64::real(3.0)).unwrap().value();
    assert_components(gamma, C64::new(0.049_787_068_367_863_94, 6.774_506_621_989_169e-22), 2e-12);
}

#[test]
fn refuses_when_the_odd_center_linear_coefficient_is_unresolved() {
    let l = small_curve([0, 0, 1, -7, 6], 5077, -1, -1);
    // Sage 10.10 gives a value of order 1e-36 here (an order-three zero).
    assert_eq!(
        l.value(C64::new(1.0, 1e-12)),
        Err("L(E, s): central derivative is unresolved in double precision".into()),
    );
}
