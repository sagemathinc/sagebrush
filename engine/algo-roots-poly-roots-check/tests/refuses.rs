//! The check on answers written by hand: good ones pass, broken ones are refused.
use polyroots_check::*;

const P: [(f64, f64); 4] = [(1.0, 0.0), (-6.0, 0.0), (11.0, 0.0), (-6.0, 0.0)];
struct Own {
    z: Vec<(f64, f64)>,
    r: Vec<f64>,
    m: Vec<usize>,
    e: Vec<f64>,
    k: Vec<f64>,
    b: f64,
}
fn good() -> Own {
    let z = vec![(3.0, 0.0), (2.0, 0.0), (1.0, 0.0)];
    let k = z.iter().map(|&z| pointwise(&P, z).1).collect();
    Own { z, r: vec![1e-20; 3], m: vec![1; 3], e: vec![0.0; 3], k, b: 1e-18 }
}
fn run(o: &Own) -> Result<Report, String> {
    let a = Answer { roots: &o.z, radius: &o.r, multiplicity: &o.m, backward_error: &o.e, condition: &o.k, set_backward_error: o.b };
    check_all(&P, &a)
}
#[test]
fn accepts() {
    let r = run(&good()).unwrap();
    assert_eq!((r.isolated, r.rebuild), (3, 0.0));
}
#[test]
fn refuses() {
    let bad = |f: &dyn Fn(&mut Own), what: &str| {
        let mut o = good();
        f(&mut o);
        let e = run(&o).expect_err(what);
        assert!(e.contains(what), "{what}: {e}");
    };
    bad(&|o| o.z[0].0 = 3.0 + 1e-12, "rebuilt");
    bad(&|o| (o.z[0].0, o.b) = (3.0 + 1e-12, 1.0), "its disc holds 0 roots");
    // a root given twice and another one missing: each point is a root, so only the set can show it
    bad(&|o| o.z[0] = o.z[1], "rebuilt");
    bad(&|o| o.z[2].1 = 1e-9, "rebuilt");
    bad(&|o| (o.r[0], o.b) = (1.5, 1.0), "root 0");
    bad(&|o| o.e[1] = 1e-10, "backward error");
    bad(&|o| o.k[1] *= 1.01, "condition");
    bad(&|o| o.r[2] = f64::NAN, "radius");
    bad(&|o| o.r[0] = -1.0, "radius");
    bad(&|o| _ = o.z.pop(), "lengths");
    bad(&|o| (o.z[0].0, o.r[0], o.b) = (3.5, 0.0, 10.0), "as exact");
}
#[test]
fn counts() {
    // (x-1)^2 (x-5)
    let q = [(1.0, 0.0), (-7.0, 0.0), (11.0, 0.0), (-5.0, 0.0)];
    assert_eq!(count_in_disc(&q, (1.0, 0.0), 0.5), Some(2));
    assert_eq!(count_in_disc(&q, (5.0, 0.0), 0.5), Some(1));
    assert_eq!(count_in_disc(&q, (3.0, 0.0), 0.5), Some(0));
    assert_eq!(count_in_disc(&q, (3.0, 0.0), 2.0), None);
    assert_eq!(exact_multiplicity(&q, (1.0, 0.0)), 2);
    assert!(rebuild_error(&q, &[(1.0, 0.0), (1.0, 0.0), (5.0, 0.0)]) == 0.0);
    let e = rebuild_error(&q, &[(1.0, 0.0), (1.0, 0.0), (5.0 + 5e-10, 0.0)]);
    assert!(e > 1e-11 && e < 1e-9);
}
