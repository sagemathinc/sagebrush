//! Rules known in closed form pass; broken ones are refused.
use quad_golub_welsch_check::*;

const TOL: Tolerance = Tolerance { size: 1e-16, rel: 4e-16, weight: 4e-15 };

/// a claim from nodes and weights that sum to 2 (Legendre)
fn claim(x: &[f64], w: &[f64]) -> Claim {
    let w: Vec<f64> = w.iter().map(|w| w / 2.0).collect();
    Claim { nodes: x.to_vec(), tails: vec![], log_weights: w.iter().map(|w| w.ln()).collect(), weights: w }
}
fn legendre(c: &Claim, ends: &[f64]) -> Result<(), String> {
    let (a, b) = jacobi(0.0, 0.0, c.nodes.len());
    certify(&a, &b, ends, c, 0..c.nodes.len(), TOL)
}
fn sums(c: &Claim, degree: usize) -> f64 {
    let y: Vec<Big> = c.nodes.iter().map(|&x| &Big::new(x) + &Big::int(1)).collect();
    moments(&y, &c.weights, &Moments::jacobi(0.0, 0.0), degree)
}
fn four() -> Claim {
    // N = 4: x^2 = 3/7 -+ (2/7) sqrt(6/5), w = (18 +- sqrt 30) / 36
    let r = (6f64 / 5.0).sqrt() * 2.0 / 7.0;
    let (x, y) = ((3.0 / 7.0 + r).sqrt(), (3.0 / 7.0 - r).sqrt());
    let (v, w) = ((18.0 - 30f64.sqrt()) / 36.0, (18.0 + 30f64.sqrt()) / 36.0);
    claim(&[-x, -y, y, x], &[v, w, w, v])
}

#[test]
fn known_rules_pass() {
    let x = 0.6f64.sqrt();
    let three = claim(&[-x, 0.0, x], &[5.0 / 9.0, 8.0 / 9.0, 5.0 / 9.0]);
    legendre(&three, &[]).unwrap();
    assert!(sums(&three, 5) < 2e-15 && sums(&three, 6) > 1e-3);
    legendre(&four(), &[]).unwrap();
    assert!(sums(&four(), 7) < 2e-15 && sums(&four(), 8) > 1e-5);
    let radau = claim(&[-1.0, 1.0 / 3.0], &[0.5, 1.5]);
    legendre(&radau, &[-1.0]).unwrap();
    assert!(sums(&radau, 2) < 1e-15 && sums(&radau, 3) > 1e-2);
    let y = (3f64 / 7.0).sqrt();
    let lobatto = claim(&[-1.0, -y, 0.0, y, 1.0], &[0.1, 49.0 / 90.0, 32.0 / 45.0, 49.0 / 90.0, 0.1]);
    legendre(&lobatto, &[-1.0, 1.0]).unwrap();
    assert!(sums(&lobatto, 7) < 2e-15 && sums(&lobatto, 8) > 1e-4);
    // the wrong kind of rule for the same numbers
    assert!(legendre(&lobatto, &[]).is_err() && legendre(&radau, &[]).is_err() && legendre(&three, &[-1.0]).is_err() && legendre(&three, &[-1.0, 1.0]).is_err());
}

#[test]
fn broken_rules_are_refused() {
    let good = four();
    let mut cases: Vec<(&str, Claim)> = Vec::new();
    let mut add = |what, f: &dyn Fn(&mut Claim)| {
        let mut c = good.clone();
        f(&mut c);
        cases.push((what, c));
    };
    add("two weights swapped", &|c| {
        c.weights.swap(0, 1);
        c.log_weights.swap(0, 1);
    });
    add("only the logarithms swapped", &|c| c.log_weights.swap(0, 1));
    add("only the weights swapped", &|c| c.weights.swap(0, 1));
    add("a weight off by 1e-13", &|c| c.weights[2] *= 1.0 + 1e-13);
    add("a logarithm off by 1e-13", &|c| c.log_weights[2] += 1e-13);
    add("a node off by 1e-15", &|c| c.nodes[1] *= 1.0 + 1e-15);
    add("two nodes swapped", &|c| c.nodes.swap(1, 2));
    add("a node twice", &|c| c.nodes[1] = c.nodes[0]);
    add("a negative weight", &|c| c.weights[0] = -c.weights[0]);
    add("a weight not a number", &|c| c.weights[0] = f64::NAN);
    add("an infinite node", &|c| c.nodes[3] = f64::INFINITY);
    add("a weight 0", &|c| c.weights[0] = 0.0);
    add("an infinite weight", &|c| c.weights[0] = f64::INFINITY);
    add("a wrong tail", &|c| c.tails = vec![0.0, 1e-15, 0.0, 0.0]);
    add("too few tails", &|c| c.tails = vec![0.0]);
    add("a weight missing", &|c| {
        c.weights.pop();
    });
    for (what, c) in &cases {
        assert!(legendre(c, &[]).is_err(), "{what} was accepted");
    }
    // the moments see these alone
    for (what, c) in &cases[..4] {
        assert!(*what == "only the logarithms swapped" || sums(c, 7) > 1e-14, "{what}: moments {}", sums(c, 7));
    }
    // another measure
    let (a, b) = jacobi(0.0, 1e-12, 4);
    assert!(certify(&a, &b, &[], &good, 0..4, TOL).is_err());
}

#[test]
fn a_tiny_weight_is_seen() {
    // a = 0, 1; b_1 = 1e-60: nodes 0 - 1e-60, 1 + 1e-60; weights 1, 1e-60
    let (a, b) = given(&[0.0, 1.0], &[1.0, 1e-60]);
    let c = |w: f64| Claim { nodes: vec![-1e-60, 1.0], tails: vec![0.0, 1e-60], weights: vec![1.0, w], log_weights: vec![0.0, w.ln()] };
    certify(&a, &b, &[], &c(1e-60), 0..2, TOL).unwrap();
    assert!(certify(&a, &b, &[], &c(1e-60 * (1.0 + 1e-13)), 0..2, TOL).is_err());
}

#[test]
fn arithmetic() {
    let x = |v| Big::new(v);
    let e = &(&(&x(1.0) / &x(3.0)) * &x(3.0)) - &x(1.0);
    assert!(e.sign() < 0 && e.to_f64() > -1e-70);
    assert_eq!((&x(1e300) + &x(-1e300)).sign(), 0);
    assert_eq!((&x(5e-324) * &x(0.5)).parts().1, -1074);
    assert_eq!((&x(1e200) * &x(1e-200)).to_f64(), 1.0);
    assert!((&x(1e300) + &x(1e-300)) > x(0.0) && x(-2.0) < x(-1.0) && x(-0.75).to_f64() == -0.75);
}
