//! Right answers written down by hand, and broken ones that must be refused.
use int_barycentric_check::*;

fn z(x: &[f64]) -> Vec<Z> {
    x.iter().map(|x| [*x, 0.0]).collect()
}

/// p = x^2 through -1, 0, 2; at 3: 9, 6, 2.
fn parabola(values: &[f64], bounds: &[f64]) -> Result<Report, Fault> {
    let (x, f, at) = (z(&[-1.0, 0.0, 2.0]), z(&[1.0, 0.0, 4.0]), z(&[3.0]));
    let case = Case { nodes: &exact(&x), multiplicities: &[1, 1, 1], data: &f, columns: 1, points: &exact(&at), on: &[None], order: 2 };
    check_values(&case, &z(values), bounds)
}

#[test]
fn values() {
    let r = parabola(&[9.0, 6.0, 2.0], &[1e-300, 1e-300, 1e-9]).unwrap();
    assert!((r.proved, r.unknown) == (3, 0) && r.share < 1e-6);
    // the differences here are thirds: that a value is exact can't be seen in ball arithmetic
    assert_eq!(parabola(&[9.0, 6.0, 2.0], &[0.0, 1.0, 1.0]), Err(Fault::Undecided(0)));
    let r = parabola(&[9.0 + 1e-10, 6.0, f64::NAN], &[2e-10, 1e-200, f64::INFINITY]).unwrap();
    assert!((r.proved, r.unknown) == (2, 1) && (r.share - 0.5).abs() < 1e-5);
    assert_eq!(parabola(&[9.0 + 3e-10, 6.0, 2.0], &[2e-10, 0.0, 0.0]), Err(Fault::Wrong(0)));
    assert_eq!(parabola(&[9.0, 6.0, 1.0], &[0.0, 0.0, 1e-9]), Err(Fault::Wrong(2)));
    assert_eq!(parabola(&[9.0, f64::NAN, 2.0], &[0.0, 1.0, 0.0]), Err(Fault::NotANumber(1)));
    assert_eq!(parabola(&[9.0, f64::INFINITY, 2.0], &[0.0, 1.0, 0.0]), Err(Fault::NotANumber(1)));
    assert_eq!(parabola(&[9.0, 6.0, 2.0], &[0.0, f64::NAN, 0.0]), Err(Fault::NotANumber(1)));
    assert_eq!(parabola(&[9.0, 6.0, 2.0], &[0.0, -1.0, 0.0]), Err(Fault::NotANumber(1)));
    assert_eq!(parabola(&[9.0, 6.0], &[0.0, 0.0]), Err(Fault::Shape));
    assert_eq!(parabola(&[], &[]), Err(Fault::Shape));
}

/// Data of x^4 at 0 and 2, three rows each, plain derivatives; p = x^4 since the degree is up to 5.
#[test]
fn plain_derivatives() {
    let x = z(&[0.0, 2.0]);
    let at = z(&[1.0]);
    let run = |f: &[f64], v: f64| {
        let f = z(f);
        let case = Case { nodes: &exact(&x), multiplicities: &[3, 3], data: &f, columns: 1, points: &exact(&at), on: &[None], order: 0 };
        check_values(&case, &z(&[v]), &[1e-12])
    };
    assert!(run(&[0.0, 0.0, 0.0, 16.0, 32.0, 48.0], 1.0).is_ok());
    // the second derivative divided by 2!
    assert_eq!(run(&[0.0, 0.0, 0.0, 16.0, 32.0, 24.0], 1.0), Err(Fault::Wrong(0)));
}

#[test]
fn on_a_node() {
    let (x, f, at) = (z(&[0.1, 0.3]), z(&[0.7, 0.2]), z(&[0.3]));
    let case = Case { nodes: &exact(&x), multiplicities: &[1, 1], data: &f, columns: 1, points: &exact(&at), on: &[Some(1)], order: 0 };
    assert!(check_values(&case, &z(&[0.2]), &[0.0]).is_ok());
    assert_eq!(check_values(&case, &z(&[0.2f64.next_up()]), &[0.0]), Err(Fault::Wrong(0)));
}

#[test]
fn weights() {
    // -1, 0, 2: products 3, -2, 6
    let x = z(&[-1.0, 0.0, 2.0]);
    let run = |m: &[f64], e: &[i64], t: f64| check_weights(&exact(&x), &[1, 1, 1], &z(m), e, &vec![t; m.len()]);
    let good = [4.0 / 3.0, -1.0, 4.0 / 3.0];
    assert_eq!(run(&good, &[-2, -1, -3], 2e-16).unwrap().proved, 3);
    assert_eq!(run(&[good[0], -1.0, good[2].next_up()], &[-2, -1, -3], 1.2e-16), Err(Fault::Wrong(2)));
    assert_eq!(run(&[good[0], 1.0, good[2]], &[-2, -1, -3], 1e-15), Err(Fault::Wrong(1)));
    assert_eq!(run(&good, &[-2, -1, -4], 1e-15), Err(Fault::Wrong(2)));
    assert_eq!(run(&good[..2], &[-2, -1], 1e-15), Err(Fault::Shape));
    // 1 / (x^2 (x - 2)) = -1/2 / x^2 - 1/4 / x + 1/4 / (x - 2)
    let x = z(&[0.0, 2.0]);
    let run = |m: [f64; 3]| check_weights(&exact(&x), &[2, 1], &z(&m), &[0; 3], &[1e-15; 3]);
    assert!(run([-0.5, -0.25, 0.25]).is_ok());
    assert_eq!(run([-0.5, 0.25, 0.25]), Err(Fault::Wrong(1)));
    assert_eq!(run([-0.25, -0.5, 0.25]), Err(Fault::Wrong(0)));
}

#[test]
fn matrix() {
    // nodes 0, 1, 2
    let x = z(&[0.0, 1.0, 2.0]);
    let good = [-1.5, 2.0, -0.5, -0.5, 0.0, 0.5, 0.5, -2.0, 1.5];
    assert_eq!(check_matrix(&exact(&x), &z(&good), 1e-15).unwrap().proved, 9);
    for i in 0..9 {
        let mut bad = good;
        bad[i] += 1e-12;
        assert_eq!(check_matrix(&exact(&x), &z(&bad), 1e-15), Err(Fault::Wrong(i)));
    }
    assert_eq!(check_matrix(&exact(&x), &z(&good[..8]), 1e-15), Err(Fault::Shape));
    assert_eq!(check_matrix(&exact(&x), &z(&good), f64::NAN), Err(Fault::Shape));
    for v in [f64::INFINITY, f64::NEG_INFINITY, f64::NAN] {
        let mut bad = good;
        bad[5] = v;
        assert_eq!(check_matrix(&exact(&x), &z(&bad), 1e-15), Err(Fault::NotANumber(5)));
    }
    // nodes 0, h, 2 h with h = 2^-1023: the entries go to 2^1024, their sums beyond; a wrong diagonal is still seen
    let h = f64::MIN_POSITIVE / 2.0;
    let x = z(&[0.0, h, 2.0 * h]);
    let top = 2f64.powi(1022);
    let half: Vec<f64> = good.iter().map(|v| v * top).collect();
    // (these are the entries for 2 h: half of the right ones)
    assert_eq!(check_matrix(&exact(&z(&[0.0, 2.0 * h, 4.0 * h])), &z(&half), 1e-15).unwrap().unknown, 0);
    assert!(matches!(check_matrix(&exact(&x), &z(&half), 1e-15), Err(Fault::Wrong(_))));
    let mut bad = half.clone();
    bad[4] = f64::MAX;
    assert_eq!(check_matrix(&exact(&z(&[0.0, 2.0 * h, 4.0 * h])), &z(&bad), 1e-15), Err(Fault::Wrong(4)));
}

#[test]
fn lebesgue() {
    // 0, 1, 2 at 1/2: 3/8 + 3/4 + 1/8
    let x = z(&[0.0, 1.0, 2.0]);
    assert!(check_lebesgue(&exact(&x), [0.5, 0.0], 1.249).unwrap() > 0.999);
    assert_eq!(check_lebesgue(&exact(&x), [0.5, 0.0], 1.2501), Err(Fault::Wrong(0)));
    assert_eq!(check_lebesgue(&exact(&x), [0.5, 0.0], f64::NAN), Err(Fault::NotANumber(0)));
}

#[test]
fn parts() {
    // 0, 1/3, 2/3, 1
    let nodes = family(2, 4, 0.0, 1.0);
    let (high, low) = ([0.0, 1.0 / 3.0, 2.0 / 3.0, 1.0], [0.0, 1.0 / 54043195528445952.0, 1.0 / 27021597764222976.0, 0.0]);
    let t = [1e-30, 1e-32, 1e-32, 1e-30];
    assert_eq!(check_parts(&nodes, &high, &low, &t).unwrap().proved, 4);
    assert_eq!(check_parts(&nodes, &high, &[0.0; 4], &t), Err(Fault::Wrong(1)));
    assert_eq!(check_parts(&nodes, &high[..3], &low[..3], &t[..3]), Err(Fault::Shape));
}

#[test]
fn families() {
    let near = |v: Vec<sagebrush_ball::CBall>, w: &[f64]| v.iter().zip(w).all(|(v, w)| (v.re.to_f64_approx() - w).abs() < 1e-15);
    let r = 3f64.sqrt() / 2.0;
    assert!(near(family(0, 3, -1.0, 1.0)(200), &[-r, 0.0, r]));
    assert!(near(family(1, 4, -1.0, 1.0)(200), &[-1.0, -0.5, 0.5, 1.0]));
    assert!(near(family(2, 5, 0.0, 1.0)(200), &[0.0, 0.25, 0.5, 0.75, 1.0]));
}

/// Sizes that overflow, or name what isn't there.
#[test]
fn shapes() {
    let (x, f, at) = (z(&[0.0, 1.0]), z(&[0.0, 1.0]), z(&[0.5]));
    let run = |s: &[usize], on: Option<usize>, order: usize, columns: usize| {
        let case = Case { nodes: &exact(&x), multiplicities: s, data: &f, columns, points: &exact(&at), on: &[on], order };
        check_values(&case, &z(&[0.5]), &[0.0])
    };
    assert!(run(&[1, 1], None, 0, 1).is_ok());
    for bad in [run(&[1, 1], Some(2), 0, 1), run(&[1, 1], None, usize::MAX, 1), run(&[usize::MAX, 3], None, 0, 1), run(&[1, 1], None, 0, usize::MAX), run(&[2, 0], None, 0, 1)] {
        assert_eq!(bad, Err(Fault::Shape));
    }
    assert_eq!(check_weights(&exact(&x), &[1, 1], &z(&[-1.0, 1.0]), &[0, i64::MIN], &[0.0; 2]), Err(Fault::Shape));
    assert_eq!(check_weights(&exact(&x), &[usize::MAX, 3], &z(&[-1.0, 1.0]), &[0, 0], &[0.0; 2]), Err(Fault::Shape));
    for kind in 0..3 {
        assert_eq!(check_parts(&family(kind, 1, 0.0, 1.0), &[0.5], &[0.0], &[1e-9]).unwrap().proved, 1);
        assert_eq!(check_parts(&family(kind, 0, 0.0, 1.0), &[], &[], &[]), Err(Fault::Shape));
    }
}
