//! The SDPA reader, the verified functions, and (with SDPLIB_DIR set, see check/fetch_sdplib.sh) some SDPLIB files.
use nu_cone_sdp_ipm::*;

const SMALL: &str = "\"a comment\n* another\n 2 = mDIM\n 2 = nBLOCK\n (2, -2) = bLOCKsTRUCT\n{10.0, 20.0}\n0 1 1 1 1.0\n0 1 2 2 2.0\n0 2 1 1 3.0\n0 2 2 2 4.0\n1 1 1 1 1.0\n1 1 2 2 1.0\n2 1 2 2 5.0\n2 1 1 2 2.0\n2 2 1 1 6.0\n2 2 2 2 4.0\n1 2 1 1 +1.0e0\n";

#[test]
fn sdpa_format() {
    let p = read_sdpa(SMALL).unwrap();
    assert_eq!(p.blocks(), [Block::Dense(2), Block::Diag(2)]);
    assert_eq!(p.rhs(), [10.0, 20.0]);
    let e: Vec<Entry> = p.entries().collect();
    assert_eq!(e.len(), 11);
    assert_eq!(e[0], Entry { mat: 0, block: 0, row: 0, col: 0, value: -1.0 });
    // any cut of the text gives a value or an error, never a panic
    for k in 0..SMALL.len() {
        let _ = read_sdpa(&SMALL[..k]);
        let _ = read_sdpa(&format!("{}-7 x\u{e9} 99999999999999999999{}", &SMALL[..k], &SMALL[k..]));
    }
    for (text, line) in [("", 1), ("x\n", 1), ("0\n", 1), ("1\n1\n0\n", 3), ("1\n1\n2\n1.0\n1 1 1 1\n", 5), ("1\n1\n2\n1.0\n1 0 1 1 1.0\n", 5), ("1\n1\n2\n", 4), ("99999999999\n1\n2\n1.0\n", 5)] {
        assert_eq!(read_sdpa(text).map(|_| ()), Err(Error::Syntax { line }), "{text:?}");
    }
    assert!(matches!(read_sdpa("1\n1\n2\n1.0\n3 1 1 1 1.0\n"), Err(Error::BadIndex { .. })));
    assert!(matches!(read_sdpa("1\n1\n2\nnan\n"), Err(Error::NotFinite { .. })));
}

#[test]
fn verified_eigenvalue_bounds() {
    let f = |a: &[f64], n| least_eigenvalue_bound(a, n, &|| false).unwrap();
    assert!(f(&[1.0], 1) <= 1.0 && f(&[1.0], 1) > 1.0 - 1e-8);
    assert!(f(&[-1.0], 1) <= -1.0 && f(&[-1.0], 1) > -1.0 - 1e-8);
    assert!(f(&[0.0], 1) <= 0.0 && f(&[0.0], 1) > -1e-300);
    // [[1, 1], [1, 1 - 2^-53]] has a least eigenvalue just below 0
    let v = f(&[1.0, 1.0, 1.0, 1.0 - f64::EPSILON / 2.0], 2);
    assert!(v < -5e-17 && v > -1e-14, "{v:e}");
    assert_eq!(f(&[f64::NAN], 1), f64::NEG_INFINITY);
    assert_eq!(f(&[1.0, 0.0, f64::INFINITY, 1.0], 2), f64::NEG_INFINITY);
    let big = f(&[1e308, 0.0, 1e308, 1e308], 2);
    assert!(big <= 1.0);
    assert!(f(&[5e-324], 1) <= 5e-324);
    assert!(least_eigenvalue_bound(&[1.0; 3], 2, &|| false).is_err());
    assert_eq!(least_eigenvalue_bound(&[2.0; 9], 3, &|| true), Err(Error::Cancelled));
    // the second difference matrix: 2 - 2 cos(pi / (n + 1))
    let n = 150;
    let a: Vec<f64> = (0..n * n).map(|k: usize| match (k / n).abs_diff(k % n) { 0 => 2.0, 1 => -1.0, _ => 0.0 }).collect();
    let exact = 4.0 * (std::f64::consts::PI / 302.0).sin().powi(2);
    let low = f(&a, n);
    assert!(low > 0.0 && low <= exact);
    let b: Vec<f64> = (0..n * n).map(|k| a[k] - if k % (n + 1) == 0 { 1.0 } else { 0.0 }).collect();
    let low = f(&b, n);
    assert!(low <= exact - 1.0 + 1e-15 && low > exact - 1.0 - 1e-6, "{low} {exact}");
}

#[test]
fn a_bound_from_a_poor_y_is_still_a_bound() {
    // least eigenvalue 1 of [[2, 1], [1, 2]] with trace X = 1
    let e = |mat, row, col, value| Entry { mat, block: 0, row, col, value };
    let p = Problem::new(&[Block::Dense(2)], &[1.0], &[e(0, 0, 0, 2.0), e(0, 0, 1, 1.0), e(0, 1, 1, 2.0), e(1, 0, 0, 1.0), e(1, 1, 1, 1.0)]).unwrap();
    for y in [-1e10, -5.0, 0.0, 0.9, 1.0, 1.1, 7.0, 1e10, 1e300] {
        let b = lower_bound(&p, &[y], &[1.0], &|| false).unwrap();
        assert!(b.bound <= 1.0, "{y} {}", b.bound);
        let free = lower_bound(&p, &[y], &[f64::INFINITY], &|| false).unwrap();
        assert!(free.bound <= 1.0);
        assert_eq!(free.bound == f64::NEG_INFINITY, y > 0.95, "{y}");
    }
    assert!(!prove_primal_infeasible(&p, &[1.0], &|| false).unwrap());
    assert!(!prove_primal_infeasible(&p, &[-1.0], &|| false).unwrap());
}

#[test]
fn sdplib() {
    let Some(dir) = std::env::var_os("SDPLIB_DIR") else {
        println!("SDPLIB_DIR not set, nothing checked");
        return;
    };
    // published optima (README of SDPLIB 1.2), SDPA sign; the digits given there
    for (name, value, status) in [
        ("control1", 17.78463, Status::Optimal),
        ("truss1", -8.999996, Status::Optimal),
        ("truss3", -9.109996, Status::Optimal),
        ("truss4", -9.009996, Status::Optimal),
        ("truss5", -132.6357, Status::Optimal),
        ("theta1", 23.0, Status::Optimal),
        ("theta2", 32.87917, Status::Optimal),
        ("mcp100", 226.1574, Status::Optimal),
        ("mcp124-1", 141.9905, Status::Optimal),
        ("arch0", 0.566517, Status::Optimal),
        ("qap5", -436.0, Status::IllPosed),
        ("infp1", 0.0, Status::DualInfeasible),
        ("infp2", 0.0, Status::DualInfeasible),
        ("infd1", 0.0, Status::PrimalInfeasible),
        ("infd2", 0.0, Status::PrimalInfeasible),
    ] {
        let text = std::fs::read_to_string(std::path::Path::new(&dir).join(format!("{name}.dat-s"))).unwrap();
        let s = solve(&read_sdpa(&text).unwrap(), &Options::default(), &|| false).unwrap();
        assert_eq!(s.status, status, "{name}");
        if matches!(status, Status::Optimal | Status::IllPosed) {
            assert!((-s.primal_objective - value).abs() < 1e-6 * (1.0 + value.abs()), "{name}: {}", s.primal_objective);
        }
    }
}
