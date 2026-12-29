//! The checker accepts a solution made by hand and refuses broken ones. No code of the pack is used.
use polyeig_check::{verify, Claim, Report, C};

const O: C = (0.0, 0.0);
const I: C = (1.0, 0.0);
/// P(z) = diag(z^2 - 3 z + 2, z^2 + 1, 3 z - 6 (degree 1)): 1, 2; -i, i; 2, infinity.
fn question() -> Vec<Vec<C>> {
    let diag = |a: f64, b: f64, c: f64| vec![(a, 0.0), O, O, O, (b, 0.0), O, O, O, (c, 0.0)];
    vec![diag(2.0, 1.0, -6.0), diag(-3.0, 0.0, 3.0), diag(1.0, 1.0, 0.0)]
}
struct Answer {
    alpha: Vec<C>,
    beta: Vec<f64>,
    x: Vec<C>,
    eta: Vec<f64>,
}
fn answer() -> Answer {
    let e = [[I, O, O], [O, I, O], [O, O, I]];
    let pick = [0, 1, 1, 0, 2, 2];
    Answer { alpha: vec![I, (0.0, -1.0), (0.0, 1.0), (1.0, 0.0), I, I], beta: vec![1.0, 1.0, 1.0, 0.5, 0.5, 0.0], x: pick.iter().flat_map(|k| e[*k]).collect(), eta: vec![0.0; 6] }
}
fn run(a: &Answer) -> Result<Report, String> {
    verify(&question(), 3, &Claim { alpha: &a.alpha, beta: &a.beta, x: &a.x, eta: &a.eta, y: &a.x, eta_left: &a.eta, real: true }, 1e-14)
}

#[test]
fn accepts() {
    let r = run(&answer()).unwrap();
    assert!(r.eta == 0.0 && r.eta_left == 0.0 && r.points > 4 && r.determinant < 0.1, "{r:?}");
}

#[test]
fn refuses_broken_answers() {
    let bad = |what: &str, f: &dyn Fn(&mut Answer), why: &str| {
        let mut a = answer();
        f(&mut a);
        let e = run(&a).expect_err(what);
        assert!(e.contains(why), "{what}: {e}");
    };
    bad("the infinite one is missing", &|a| { a.alpha.pop(); a.beta.pop(); a.x.truncate(15); a.eta.pop(); }, "5 eigenvalues");
    // all pairs are right, but one is there twice and another not at all
    bad("2 for infinity", &|a| (a.alpha[5], a.beta[5]) = (I, 0.5), "determinant");
    bad("1 twice, 2 once", &|a| { a.alpha[3] = I; a.beta[3] = 1.0; }, "determinant");
    bad("infinity twice", &|a| (a.alpha[4], a.beta[4]) = (I, 0.0), "determinant");
    bad("a zero vector", &|a| a.x[0] = O, "norm");
    bad("a vector of norm 2", &|a| a.x[0] = (2.0, 0.0), "norm");
    bad("a wrong vector", &|a| a.x.swap(0, 1), "backward error");
    bad("a wrong eigenvalue", &|a| a.alpha[0].0 += 1e-12, "backward error");
    bad("a claimed error that is too large", &|a| a.eta[2] = 1e-13, "claimed");
    bad("NaN claimed", &|a| a.eta[2] = f64::NAN, "claimed");
    bad("out of order", &|a| { a.alpha.swap(0, 4); a.beta.swap(0, 4); a.x.swap(0, 12); a.x.swap(2, 14); }, "order");
    bad("infinity first", &|a| { a.alpha.swap(0, 5); a.beta.swap(0, 5); a.x.swap(0, 15); a.x.swap(2, 17); }, "order");
    bad("i before -i", &|a| a.alpha.swap(1, 2), "arguments");
    bad("-x", &|a| a.x[0] = (-1.0, 0.0), "phase");
    bad("i x", &|a| a.x[4] = (0.0, 1.0), "phase");
    bad("NaN", &|a| a.x[3].1 = f64::NAN, "finite");
    bad("(0, 0)", &|a| a.alpha[5] = O, "(0, 0)");
    bad("beta < 0", &|a| { a.beta[0] = -1.0; a.alpha[0] = (-1.0, 0.0); }, "negative");
    bad("both numbers of a pair doubled", &|a| { a.alpha[4].0 *= 2.0; a.beta[4] *= 2.0; }, "scaled");
    bad("infinity as (2, 0)", &|a| a.alpha[5].0 = 2.0, "scaled");
    // still of norm 1, with the right phase and a small error, but not the conjugate of the other one
    bad("a vector that isn't conjugate", &|a| { a.x[3] = (0.0, 1e-15); a.eta[1] = 1e-15; }, "conjugates");
    bad("no conjugate", &|a| a.alpha[1].1 += 2.0 * f64::EPSILON, "conjugate");
    assert!(verify(&question(), 3, &Claim { alpha: &[], beta: &[], x: &[], eta: &[], y: &[], eta_left: &[], real: true }, 1e-14).is_err());
    let a = answer();
    let c = Claim { alpha: &a.alpha, beta: &a.beta, x: &a.x, eta: &a.eta, y: &[], eta_left: &[], real: true };
    assert!(verify(&question(), 3, &c, 1e-14).is_ok() && verify(&question(), 3, &c, f64::NAN).is_err() && verify(&question()[..1], 3, &c, 1e-14).is_err());
}

/// diag(z - 1, 2^-60 (z - 2)): a relative change of 2^-60 makes it singular, so no determinant decides anything, and 1 twice, or 5 for 2, is accepted.
/// `points` says so: a caller must look at it.
#[test]
fn undecided() {
    let e = 2f64.powi(-60);
    let q = vec![vec![(-1.0, 0.0), O, O, (-2.0 * e, 0.0)], vec![I, O, O, (e, 0.0)]];
    for (second, x) in [(0.5, [I, O, O, I]), (1.0, [I, O, I, O]), (0.2, [I, O, O, I])] {
        let eta = if second == 0.2 { 3.0 * e / 6.0 } else { 0.0 };
        let r = verify(&q, 2, &Claim { alpha: &[I, I], beta: &[1.0, second], x: &x, eta: &[0.0, eta], y: &[], eta_left: &[], real: true }, 1e-14).unwrap();
        assert!(r.points == 0 && r.determinant == 0.0, "{r:?}");
    }
}

/// The residual is right where squares of its entries vanish, and scales don't matter.
#[test]
fn scales() {
    for s in [1e-300, 1e-160, 1e160, 1e300] {
        let q: Vec<Vec<C>> = question().iter().map(|a| a.iter().map(|z| (z.0 * s, z.1 * s)).collect()).collect();
        let a = answer();
        let c = |al: &[C]| verify(&q, 3, &Claim { alpha: al, beta: &a.beta, x: &a.x, eta: &a.eta, y: &[], eta_left: &[], real: true }, 1e-14).map(|r| r.eta);
        assert!(c(&a.alpha).unwrap() < 1e-15);
        let mut b = a.alpha.clone();
        b[0].0 += 1e-9;
        assert!(c(&b).is_err());
    }
}
