//! Rules from coefficients: discrete measures, close nodes, wide scales, errors, cancelling, limits.
mod common;
use common::*;
use quad_golub_welsch::*;
use quad_golub_welsch_check as chk;

fn certified(a: &[f64], b: &[f64], e: Ends) -> Rule {
    let r = rec(a, b, e).unwrap_or_else(|x| panic!("{x} for {:?}", &a[..a.len().min(4)]));
    sound(&r, &chk::given(a, b), e, 0..a.len());
    r
}
/// The same for nodes about 1e-14 or less apart (matrix of size 1): the weights are known to about 1e-31 / distance only.
fn loose(a: &[f64], b: &[f64], e: Ends) -> Rule {
    let r = rec(a, b, e).unwrap();
    let c = claim(&r);
    let m = chk::given(a, b);
    let gap = r.nodes.windows(2).map(|x| x[1] - x[0]).fold(1.0, f64::min);
    chk::certify(&m.0, &m.1, &ends(e), &c, 0..a.len(), chk::Tolerance { size: 1e-30, rel: 0.0, weight: 1e-15 + 1e-31 / gap }).unwrap();
    r
}
/// numbers in [0, 1) that look random: the standard library's hash of a counter
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        use std::hash::Hasher;
        self.0 += 1;
        let mut h = std::collections::hash_map::DefaultHasher::new();
        h.write_u64(self.0);
        (h.finish() >> 11) as f64 / 9007199254740992.0
    }
}

#[test]
fn charlier() {
    // weights e^-1 / k! at k = 0, 1, 2, ...: a_j = j + 1, b_j = j. The rule's first nodes are close to the integers and its
    // vectors fall off steeply: the recurrence from one end alone fails here.
    let n = 30;
    let a: Vec<f64> = (0..n).map(|j| (j + 1) as f64).collect();
    let b: Vec<f64> = (0..n).map(|j| (j as f64).max(1.0)).collect();
    let r = certified(&a, &b, Ends::Free);
    let mut f = (-1f64).exp();
    for k in 0..8 {
        assert!((r.nodes[k] - k as f64).abs() < 1e-14 && (r.weights[k] / f - 1.0).abs() < 1e-13, "{k}");
        f /= (k + 1) as f64;
    }
    // N = 1500: beyond the check's digits; compare with the measure itself
    let n = 1500;
    let a: Vec<f64> = (0..n).map(|j| (j + 1) as f64).collect();
    let b: Vec<f64> = (0..n).map(|j| (j as f64).max(1.0)).collect();
    let r = rec(&a, &b, Ends::Free).unwrap();
    let mut l = -1.0;
    for k in 0..1000 {
        assert!((r.nodes[k] - k as f64).abs() <= 1e-28 * 1500.0 && (r.log_weights[k] - l).abs() < 1e-12 * f64::max(1.0, -l), "{k} {} {l}", r.log_weights[k]);
        l -= ((k + 1) as f64).ln();
    }
}

#[test]
fn random_coefficients() {
    let mut g = Rng(7);
    for round in 0..150 {
        let n = 1 + (g.next() * 24.0) as usize;
        let spread = [0.0, 1.0, 4.0][round % 3];
        let a: Vec<f64> = (0..n).map(|_| (g.next() - 0.5) * 4.0).collect();
        let b: Vec<f64> = (0..n).map(|_| 10f64.powf((g.next() - 1.0) * spread) * (0.1 + g.next())).collect();
        certified(&a, &b, Ends::Free);
        // ends outside all zeros
        certified(&a, &b, Ends::One(-5.0 - g.next()));
        certified(&a, &b, Ends::One(5.0 + g.next()));
        if n > 1 {
            certified(&a, &b, Ends::Two(-6.0, 5.0 + g.next()));
        }
    }
}

#[test]
fn close_nodes() {
    // Wilkinson's matrix of order 21: its largest eigenvalues agree in 14 digits
    let a: Vec<f64> = (0..21).map(|j| (j as f64 - 10.0).abs()).collect();
    let r = certified(&a, &[1.0; 21], Ends::Free);
    let d = r.nodes[20] - r.nodes[19];
    assert!(d > 0.0 && d < 1e-13);
    // order 31: nodes 23 and 24 are the same double (and all pairs above them)
    let a: Vec<f64> = (0..31).map(|j| (j as f64 - 15.0).abs()).collect();
    assert_eq!(rec(&a, &[1.0; 31], Ends::Free), Err(Error::Coincide(24)));
    // 1 -+ 1e-20
    assert_eq!(rec(&[1.0, 1.0], &[1.0, 1e-40], Ends::Free), Err(Error::Coincide(1)));
    assert_eq!(rec(&[1.0, 1.0], &[1.0, 1e-239], Ends::Free), Err(Error::Coincide(1)));
    // it is the second pair, though the first node can't be computed well, either
    assert_eq!(rec(&[2.0, 2.0, 0.0], &[1.0, 1e-80, 1e-90], Ends::Free), Err(Error::Coincide(2)));
    let (a, b) = ([5.0, 0.0, 1.0, 3.0, 3.0], [1.0, 2.9406981122586395e-78, 1.1623331017810043e-74, 1.72464238201775e-118, 1.23392821406296e-94]);
    assert_eq!(rec(&a, &b, Ends::Free), Err(Error::Coincide(3)));
    // the same about 0: distinct doubles
    let r = certified(&[0.0, 0.0], &[1.0, 1e-40], Ends::Free);
    assert_eq!(r.nodes, [-1e-20, 1e-20]);
    // the first three rows alone (Laguerre-Radau) have the eigenvalue 0, but the starting value for 0 is wrong by more than the distance to the
    // next nodes: apart only by bisection
    let r = loose(&[1.0, 3.0, 2.0, 1e-19, 2e-19], &[1.0, 1.0, 4.0, 1e-42, 1e-42], Ends::Free);
    assert!(r.nodes[0].abs() < 1e-21 && (r.nodes[1] - 1e-19).abs() < 1e-21 && (r.nodes[2] - 2e-19).abs() < 1e-21);
    // the same with a prescribed node close by, which stays as it is
    let r = loose(&[1.0, 3.0, 2.0, 0.0], &[1.0, 1.0, 4.0, 1e-42], Ends::One(-1e-19));
    assert!(r.nodes[0] == -1e-19 && r.nodes[1].abs() < 1e-22);
    // weights down to 1e-158; node 10 lies 1e-18 beside a zero of an earlier polynomial, which costs its weight two digits
    let a = [0.0, 2.0, 2.0, 3.0, 2.0, 0.0, 0.0, 2.0, 1.0, 1.0, 3.0, 2.0, 1.0];
    let b = [
        1.0, 4.663712525706586e-05, 4.688573754205029e-27, 1.2979363774900669e-15, 1.10562918746314e-26, 9.143517296268174e-26, 9.448848790894805e-19,
        0.0046448980981757875, 1.833604696214781e-10, 7.023599674436782e-25, 5.622163213299443e-16, 2.5990032179061334e-30, 7.090083872311666e-05,
    ];
    let r = rec(&a, &b, Ends::Two(-0.0023197584097606585, 3.0000000000195057)).unwrap();
    // (mpmath, 120 digits: the check's 256 bits aren't enough)
    for (i, w, l) in [(2, 0.9999883411264864, -1.16589414787871e-5), (8, 1.1658873513593015e-5, -11.3594429928932), (10, 7.5825188755220857e-141, -322.63865266223), (12, 9.390513491956264e-158, -361.568744716355)] {
        assert!((r.weights[i] / w - 1.0).abs() < if i == 10 { 2e-14 } else { 1e-15 } && (r.log_weights[i] - l).abs() < 1e-11, "{i}: {:e}", r.weights[i]);
    }
    // nodes far below the accuracy of the starting values
    let tiny = [0.0, 1e-18, 3e-18, 5e-20, 1.0];
    let r = loose(&tiny, &[1.0, 1e-46, 1e-48, 1e-47, 1e-44], Ends::Free);
    assert!((r.nodes[1] - 5e-20).abs() < 1e-25 && r.nodes[4] == 1.0);
    // closer than 1e-28 of the largest entry: said so, though they are distinct doubles
    assert_eq!(rec(&[1e-40, 0.0, 1.0], &[1.0, 1e-90, 1e-90], Ends::Free), Err(Error::Coincide(1)));
    assert_eq!(rec(&[0.0, 0.0, 0.0, 0.0], &[1.0, 1e-70, 1.0, 1e-70], Ends::Free), Err(Error::Coincide(2)));
}

#[test]
fn slowly_converging_pairs() {
    // two nodes far closer to each other than the accuracy of the starting values: 12 rounds don't always bring them home
    let r = loose(&[0.0; 4], &[1.0, 1e-40, 2.0, 0.25], Ends::Free);
    assert!((r.nodes[2] / 1e-20 * 3.0 - 1.0).abs() < 1e-15 && (r.weights[2] - 0.5).abs() < 1e-10);
    let r = go(Weight::MeixnerPollaczek { lambda: 1.6681289465296468e-38, phi: std::f64::consts::FRAC_PI_2 }, 6, Ends::Free);
    assert!((r.nodes[3] / 7.375e-20 - 1.0).abs() < 1e-3 && (r.weights[3] - 0.5).abs() < 1e-10);
    let a = [-5.349944737696153e-25, -2.2125920392198343e-24, 3.7649200418444366e-21, 3.436832139505879e-25];
    let r = loose(&a, &[1.0, 1.1191197226041396e-35, 0.005121801016195226, 0.10767709435926166], Ends::Free);
    assert!((r.nodes[2] / 3.268e-18 - 1.0).abs() < 1e-3 && (r.weights[2] - 0.5).abs() < 1e-2);
    // and many more of this kind
    let mut g = Rng(11);
    let mut asked = 0;
    for round in 0..1000 {
        let n = 3 + (g.next() * 17.0) as usize;
        let at = 1 + (g.next() * (n - 1) as f64) as usize;
        let b: Vec<f64> = (0..n).map(|j| if j == at { 10f64.powf(-24.0 - 20.0 * g.next()) } else { 0.1 + g.next() }).collect();
        let a: Vec<f64> = (0..n).map(|_| if round % 2 == 0 { 0.0 } else { (g.next() - 0.5) * 10f64.powf(-25.0 * g.next()) }).collect();
        loose(&a, &b, Ends::Free);
        let again = rule_from_recurrence(&a, &b, Ends::Free, Mass::Unit, &mut || {
            asked += 1;
            false
        });
        assert!(again.is_ok());
    }
    // any other condition for "converged" shows here
    assert_eq!(asked, 33579);
}

#[test]
fn ends_beside_a_zero() {
    let charlier = |p: f64, n: usize| -> (Vec<f64>, Vec<f64>) { ((0..n).map(|j| j as f64 + p).collect(), (0..n).map(|j| if j == 0 { 1.0 } else { p * j as f64 }).collect()) };
    // 6e-35 below the first zero of q_12
    let (a, b) = charlier(0.016428695306024848, 13);
    let r = certified(&a, &b, Ends::Two(2.531787325380347e-19, 12.952059888225927));
    assert!((r.nodes[11] - 11.182452403027863).abs() < 1e-14 && (r.weights[12] / 5.1986e-38 - 1.0).abs() < 1e-4);
    // 3e-35 above it
    let (a, b) = charlier(0.03266907270835938, 13);
    assert_eq!(rec(&a, &b, Ends::Two(3.3012795466968574e-19, 11.483505427183863)), Err(Error::EndPoint));
    // a node far away
    let r = certified(&[-0.5584985911070852, -1.0384985911070852, -2.4284985911070853], &[1.0, 0.58, 1.66], Ends::One(-6.43991225572576e-17));
    assert!((r.nodes[0] / -2.29927917017e24 - 1.0).abs() < 1e-11);
    let r = certified(&[0.14307304731096115, 0.84592608014878, 0.5], &[1.0, 0.17359460731707704, 1.0], Ends::One(1.0395639670432837));
    assert!((r.nodes[0] / -8.9e22 - 1.0).abs() < 1e-2);
    // named weights: the zero is nearer to 1 than 1e-17
    check(Weight::Jacobi { s: -1.0 + 2f64.powi(-53), t: 1e10 }, 30, Ends::Two(-1.25, 1.0));
    check(Weight::Jacobi { s: -0.9999999963327881, t: -0.9999999999999999 }, 20, Ends::Two(-1.0, 1.000000000000167));
    // q_2 = x^2 - 2^-100: the zero itself is refused, its neighbours are not
    let (a, b) = ([0.0; 3], [1.0, 2f64.powi(-100), 1.0]);
    let z = 2f64.powi(-50);
    assert_eq!(rec(&a, &b, Ends::One(z)), Err(Error::EndPoint));
    assert_eq!(rec(&a, &b, Ends::One(z.next_down())), Err(Error::EndPoint));
    let r = rec(&a, &b, Ends::One(z.next_up())).unwrap(); // the other nodes: about -z and -1 / (1.1e-31)
    assert!((r.nodes[1] / -z - 1.0).abs() < 1e-14 && r.nodes[0] < -1e30 && r.nodes[2] == z.next_up());
    // on the only zero of q_1
    for c in [0.0, 0.3] {
        assert_eq!(rec(&[c, 1.0], &[1.0; 2], Ends::One(c)), Err(Error::EndPoint));
    }
    // beside the zero 0 of q_1 the other node is -1/c: refused beyond 2^200
    let r = rec(&[0.0; 2], &[1.0; 2], Ends::One(2f64.powi(-150))).unwrap();
    assert_eq!(r.nodes, [-(2f64.powi(150)), 2f64.powi(-150)]);
    assert_eq!(rec(&[0.0; 2], &[1.0; 2], Ends::One(2f64.powi(-250))), Err(Error::EndPoint));
}

#[test]
fn far_ends() {
    // nodes close beside a far end, but not beside each other
    let l = go(Weight::Legendre, 4, Ends::Free);
    for c in [1e10, 2.7582054191562936e19, 1e40, 1e60] {
        let r = go(Weight::Jacobi { s: 5e-324, t: -5e-324 }, 5, Ends::One(c));
        assert!(r.nodes[4] == c && (0..4).all(|i| (r.nodes[i] - l.nodes[i]).abs() < 1e-9), "{c}: {:?}", r.nodes);
        let r = go(Weight::Legendre, 6, Ends::Two(-c, c));
        assert!(mirrored(&r) && (0..4).all(|i| (r.nodes[i + 1] - l.nodes[i]).abs() < 1e-9), "{c}: {:?}", r.nodes);
        let (a, b) = ([0.5, -0.25, 0.0, 1.0, 0.3], [1.0, 0.5, 0.25, 0.75, 0.5]);
        // (the check measures errors by the largest entry)
        let r = if c < 1e20 { certified(&a, &b, Ends::Two(-1.0, c)) } else { rec(&a, &b, Ends::Two(-1.0, c)).unwrap() };
        assert!(r.nodes[4] == c && r.nodes[..4].windows(2).all(|x| x[1] - x[0] > 0.1) && r.nodes[3] < 2.0);
    }
    let r = go(Weight::Legendre, 3, Ends::One(-1e60));
    assert!(r.nodes[0] == -1e60 && (r.nodes[2] - 1.0 / 3f64.sqrt()).abs() < 1e-15);
    let p = 6.380227265180858e-05;
    let (a, b): (Vec<f64>, Vec<f64>) = (0..13).map(|j| (j as f64 + p, if j == 0 { 1.0 } else { p * j as f64 })).unzip();
    // (the rounded coefficients have a zero of q_8 below the first number)
    assert_eq!(rec(&a, &b, Ends::Two(-1.0756301345308407e-21, 11.000765358837649)), Err(Error::EndPoint));
    certified(&a, &b, Ends::Two(-1e-17, 11.000765358837649));
}

#[test]
fn many_close_nodes() {
    // a chain of nearly equal, nearly uncoupled entries around 0
    let n = 200;
    let mid = |j: usize| (j as f64 - 90.5) * 1e-22;
    let a: Vec<f64> = (0..n).map(|j| if j + 1 == n { 1.0 } else { mid(j) }).collect();
    let r = rec(&a, &vec![1e-60; n], Ends::Free).unwrap();
    // to first order the nodes are the a_i, and the first component of vector i is the product over k < i of sqrt b / (a_i - a_k)
    for i in 0..n {
        assert!((r.nodes[i] - a[i]).abs() < 1e-30);
        let l: f64 = (0..i).map(|k| 1e-60f64.ln() - 2.0 * (a[i] - a[k]).ln()).sum();
        assert!((r.log_weights[i] - l).abs() <= 1e-13 * l.abs() + 1e-13, "{i} {} {l}", r.log_weights[i]);
    }
}

#[test]
fn scales() {
    let (a, b) = ([0.3, -0.2, 0.7, 0.1], [2.0, 0.5, 0.25, 0.8]);
    let r = rec(&a, &b, Ends::Free).unwrap();
    for k in [-1000, -500, -20, 7, 500] {
        let s = 2f64.powi(k);
        let r2 = rec(&a.map(|x| x * s), &b.map(|x| x * s * s), Ends::Free);
        if k == -1000 || k == 500 && s * s > 1e300 {
            continue; // b out of range
        }
        let r2 = r2.unwrap();
        assert!((0..4).all(|i| r2.nodes[i] == r.nodes[i] * s) && r2.weights == r.weights && r2.log_weights == r.log_weights, "{k}");
    }
    // subnormal b, subnormal a, masses at the ends of the range
    let r = certified(&[1e-160, 5e-324, 0.0], &[1.0, 5e-324, 1e-320], Ends::Free);
    assert!(r.nodes[0] < 0.0);
    for m in [5e-324, 1e-310, 1e-250, 1.0, 1.7e308] {
        let r = rule_from_recurrence(&[0.0, 0.0], &[m, 1.0], Ends::Free, Mass::Own, &mut || false).unwrap();
        assert!((r.log_mass - m.ln()).abs() <= 2.3e-16 * m.ln().abs().max(1.0) && r.nodes == [-1.0, 1.0]);
        assert_eq!(r.weights[0], m / 2.0);
    }
    // the largest doubles
    assert_eq!(rec(&[1.7e308], &[1.0], Ends::Free).unwrap().nodes, [1.7e308]);
    assert_eq!(rec(&[1.7e308, 1.0], &[1.0, 1.7e308], Ends::Free), Err(Error::Range(1)));
    assert_eq!(rec(&[1.0, 1.0], &[1.0, 1.0], Ends::Two(-1.7e308, 1.7e308)).unwrap().nodes, [-1.7e308, 1.7e308]);
    assert!(rec(&[1.7e154, 1.7e154], &[1.0, 1.7e308], Ends::Free).unwrap().nodes[1] > 2.9e154);
    // a prescribed end that scaling can't keep
    let r = rec(&[1e200, 1.5e200], &[1.0, 1e300], Ends::One(1e-300)).unwrap();
    assert_eq!((r.nodes[0], r.node_tails[0]), (1e-300, 0.0));
    let r = rec(&[-1e200, -1.5e200], &[1.0, 1e300], Ends::One(1e-300)).unwrap();
    assert_eq!((r.nodes[1], r.node_tails[1]), (1e-300, 0.0));
}

#[test]
fn symmetric_about_a_point() {
    let b = [1.0, 0.7, 0.2, 0.9, 0.4, 0.3];
    for n in 1..7 {
        assert!(mirrored(&certified(&[0.0; 6][..n], &b[..n], Ends::Free)));
        let r = certified(&[2.5; 6][..n], &b[..n], Ends::Free);
        for i in 0..n {
            assert!((r.nodes[i] + r.nodes[n - 1 - i] - 5.0).abs() <= 1e-15);
            assert_eq!(r.weights[i], r.weights[n - 1 - i]);
        }
        if n % 2 == 1 {
            assert_eq!(r.nodes[n / 2], 2.5);
        }
        if n > 1 {
            assert!(mirrored(&certified(&[0.0; 6][..n], &b[..n], Ends::Two(-4.0, 4.0))));
            certified(&[2.5; 6][..n], &b[..n], Ends::Two(-1.5, 6.5)); // even
            certified(&[2.5; 6][..n], &b[..n], Ends::Two(-1.5, 6.75)); // not even
            certified(&[0.1; 6][..n], &b[..n], Ends::Two(-5.0, 5.2)); // distances no doubles
        }
        certified(&[2.5; 6][..n], &b[..n], Ends::One(-1.5));
    }
    // the middle of the two ends is a double, their distance from it isn't: solved as not even, with the ends as they are
    // (40 rows, so that the last weights feel half a unit in the last place of the ends)
    certified(&[2f64.powi(-52); 40], &[0.25; 40], Ends::Two(-2.0, 2.0 + 2f64.powi(-51)));
}

#[test]
fn unused_entries() {
    // the last a (one end), the last a and b (two ends) don't matter, whatever their size
    let (mut a, mut b) = ([0.3, -0.2, 0.7, 0.1], [2.0, 0.5, 0.25, 0.8]);
    let one = rec(&a, &b, Ends::One(-3.0));
    let two = rec(&a, &b, Ends::Two(-3.0, 4.0));
    a[3] = -1e300;
    assert_eq!(rec(&a, &b, Ends::One(-3.0)), one);
    b[3] = 1e-300;
    assert_eq!(rec(&a, &b, Ends::Two(-3.0, 4.0)), two);
    assert!(one.is_ok() && two.is_ok());
    // but they are checked
    a[3] = f64::NAN;
    assert_eq!(rec(&a, &b, Ends::One(-3.0)), Err(Error::NotFinite(3)));
}

#[test]
fn errors() {
    use Error::*;
    let f = Ends::Free;
    let own = |a: &[f64], b: &[f64], e| rule_from_recurrence(a, b, e, Mass::Own, &mut || false);
    let nan = f64::NAN;
    let inf = f64::INFINITY;
    assert_eq!(own(&[], &[], f), Err(TooFew));
    assert_eq!(own(&[0.0], &[1.0, 1.0], f), Err(Length));
    assert_eq!(own(&[0.0], &[1.0], Ends::Two(-1.0, 1.0)), Err(TooFew));
    assert_eq!(own(&[0.0, nan], &[1.0, 1.0], f), Err(NotFinite(1)));
    assert_eq!(own(&[0.0, inf], &[1.0, 1.0], f), Err(NotFinite(1)));
    assert_eq!(own(&[0.0, 1.0], &[1.0, nan], f), Err(NotFinite(1)));
    assert_eq!(own(&[0.0, 1.0], &[inf, 1.0], f), Err(NotFinite(0)));
    for z in [0.0, -0.0, -1.0] {
        assert_eq!(own(&[0.0, 1.0], &[1.0, z], f), Err(NotPositive(1)));
        assert_eq!(own(&[0.0, 1.0], &[z, 1.0], f), Err(NotPositive(0)));
        assert!(rec(&[0.0, 1.0], &[z, 1.0], f).is_ok()); // Mass::Unit: b[0] isn't looked at
    }
    assert!(rec(&[0.0, 1.0], &[nan, 1.0], f).is_ok());
    let log = |x| rule_from_recurrence(&[0.0], &[nan], f, Mass::Log(x), &mut || false).map(|r| r.log_weights[0]);
    assert_eq!((log(-5000.5), log(nan), log(inf), log(2e15), log(-2e15)), (Ok(-5000.5), Err(NotFinite(0)), Err(NotFinite(0)), Err(Range(0)), Err(Range(0))));
    assert_eq!(log(1e15), Ok(1e15));
    // ends: not finite, not in order, inside, on a zero
    let (a, b) = ([0.0, 0.0, 0.0], [1.0, 1.0, 1.0]);
    assert_eq!(rec(&a, &b, Ends::One(nan)), Err(NotFinite(0)));
    assert_eq!(rec(&a, &b, Ends::Two(-3.0, inf)), Err(NotFinite(0)));
    assert_eq!(rec(&a, &b, Ends::Two(nan, 3.0)), Err(NotFinite(0)));
    assert_eq!(rec(&a, &b, Ends::Two(3.0, -3.0)), Err(EndPoint));
    assert_eq!(rec(&a, &b, Ends::Two(3.0, 3.0)), Err(EndPoint));
    for c in [-0.9, 0.0, 0.5, 1.0, -1.0] {
        // q_2 = x^2 - 1
        assert_eq!(rec(&a, &b, Ends::One(c)), Err(EndPoint), "{c}");
        assert_eq!(rec(&a, &b, Ends::Two(c, 3.0)), Err(EndPoint));
        assert_eq!(rec(&a, &b, Ends::Two(-3.0, c)), Err(EndPoint));
    }
    assert_eq!(rec(&a, &b, Ends::Two(2.0, 3.0)), Err(EndPoint));
    assert_eq!(rec(&a, &b, Ends::Two(-3.0, -2.0)), Err(EndPoint));
    certified(&a, &b, Ends::One(1.0 + 1e-12));
    // spans
    assert_eq!(rec(&[1.0, 0.0], &[1.0, 1e-250], f), Err(Range(1)));
    assert_eq!(rec(&[1e200, 0.0], &[1.0, 1.0], f), Err(Range(1)));
    assert_eq!(rec(&[1.0; 4], &[1.0, 1e-100, 1e-245, 1e-100], f), Err(Range(2))); // beside a, not beside the other b
    certified(&[1.0, 0.0], &[1.0, 1e-239], f);
    // named weights
    let named = |w, n, e| rule(&w, n, e, Mass::Own, &mut || false).map(|r| r.nodes.len());
    for s in [-1.0, -2.0, nan, inf, 1.1e12] {
        assert_eq!(named(Weight::Laguerre { s }, 2, f), Err(Parameter));
        assert_eq!(named(Weight::Jacobi { s, t: 0.0 }, 2, f), Err(Parameter));
        assert_eq!(named(Weight::Jacobi { s: 0.0, t: s }, 2, f), Err(Parameter));
        assert_eq!(coefficients(&Weight::Laguerre { s }, 2), Err(Parameter));
    }
    assert_eq!(named(Weight::Jacobi { s: 1.1e10, t: 0.0 }, 2, f), Err(Parameter));
    assert_eq!(named(Weight::Jacobi { s: 0.0, t: 1.1e10 }, 2, f), Err(Parameter));
    assert_eq!(named(Weight::Hermite { s: -0.5 }, 2, f), Err(Parameter));
    for (lambda, phi) in [(0.0, 1.0), (-1.0, 1.0), (1.0, 0.0), (1.0, 9e-61), (1.0, 3.1415926535897936), (1.0, nan), (nan, 1.0), (2e12, 1.0)] {
        assert_eq!(named(Weight::MeixnerPollaczek { lambda, phi }, 2, f), Err(Parameter));
    }
    assert_eq!(named(Weight::MeixnerPollaczek { lambda: 1e-300, phi: 1.0 }, 2, f), Err(Range(1)));
    assert_eq!(named(Weight::Legendre, 0, f), Err(TooFew));
    assert_eq!(named(Weight::Legendre, MAX_N + 1, f), Err(TooMany));
    assert_eq!(named(Weight::Legendre, usize::MAX, f), Err(TooMany));
    assert_eq!(coefficients(&Weight::Legendre, MAX_N + 1), Err(TooMany));
    assert_eq!(coefficients(&Weight::Legendre, 0), Err(TooFew));
    for (w, e) in [
        (Weight::Legendre, Ends::One(0.5)),
        (Weight::Legendre, Ends::One(-0.9999999999999999)),
        (Weight::Legendre, Ends::Two(-1.0, 0.9999999999999999)),
        (Weight::Legendre, Ends::Two(-0.5, 1.0)),
        (Weight::Laguerre { s: 0.0 }, Ends::One(1e-300)),
        (Weight::Laguerre { s: 0.0 }, Ends::Two(-1.0, 5.0)),
        (Weight::Hermite { s: 0.0 }, Ends::One(-100.0)),
        (Weight::Hermite { s: 0.0 }, Ends::Two(-100.0, 100.0)),
        (Weight::MeixnerPollaczek { lambda: 1.0, phi: 1.0 }, Ends::One(-1e9)),
    ] {
        assert_eq!(named(w, 3, e), Err(EndPoint), "{w:?} {e:?}");
    }
    assert_eq!(named(Weight::Legendre, 3, Ends::One(1e200)), Err(Range(0)));
    // over 2^200, on either side alone
    assert_eq!(named(Weight::Legendre, 3, Ends::Two(-1.0, 1e61)), Err(Range(0)));
    assert_eq!(named(Weight::Legendre, 3, Ends::Two(-1e61, 1.0)), Err(Range(0)));
    assert_eq!(named(Weight::Legendre, 3, Ends::Two(-1.0, 1e60)), Ok(3));
    assert_eq!(named(Weight::Legendre, 3, Ends::Two(-1e60, 1.0)), Ok(3));
    for e in [TooFew, TooMany, Length, NotFinite(1), NotPositive(1), Parameter, EndPoint, Range(1), Coincide(1), NoConvergence, Cancelled] {
        assert!(!e.to_string().is_empty());
    }
}

#[test]
fn cancelling() {
    // stopped at any question: Cancelled; all questions answered with no: the same rule
    let a: Vec<f64> = (0..24).map(|j| f64::from(j) * 0.1).collect();
    let b = vec![1.0; 24];
    let runs: Vec<(&str, Box<dyn Fn(&mut dyn FnMut() -> bool) -> Result<Rule, Error>>)> = vec![
        ("factors", Box::new(|s| rule(&Weight::Laguerre { s: 0.0 }, 24, Ends::Free, Mass::Unit, s))),
        ("general", Box::new(move |s| rule_from_recurrence(&a, &b, Ends::Free, Mass::Unit, s))),
        ("bisection", Box::new(|s| rule_from_recurrence(&[1.0, 3.0, 2.0, 1e-19, 2e-19], &[1.0, 1.0, 4.0, 1e-42, 1e-42], Ends::Free, Mass::Unit, s))),
        ("bisection, not of a prescribed node", Box::new(|s| rule_from_recurrence(&[1.0, 3.0, 2.0, 0.0], &[1.0, 1.0, 4.0, 1e-42], Ends::One(-1e-19), Mass::Unit, s))),
        ("a pair", Box::new(|s| rule_from_recurrence(&[0.0; 4], &[1.0, 1e-40, 2.0, 0.25], Ends::Free, Mass::Unit, s))),
        ("a far end", Box::new(|s| rule(&Weight::Legendre, 12, Ends::One(1e19), Mass::Unit, s))),
        ("one node", Box::new(|s| rule(&Weight::Legendre, 1, Ends::Free, Mass::Unit, s))),
        ("one node, general", Box::new(|s| rule_from_recurrence(&[1.0], &[1.0], Ends::Free, Mass::Unit, s))),
    ];
    let mut seen = Vec::new();
    for (what, f) in &runs {
        let mut total = 0;
        let good = f(&mut || {
            total += 1;
            false
        });
        assert!(good.is_ok());
        for k in 0..total {
            let mut i = 0;
            let r = f(&mut || {
                i += 1;
                i > k
            });
            assert_eq!((r, i), (Err(Error::Cancelled), k + 1), "{what}: question {k} of {total}");
        }
        seen.push((*what, total));
    }
    // exact numbers: every place that asks counts here
    let want = [("factors", 62), ("general", 58), ("bisection", 259), ("bisection, not of a prescribed node", 115), ("a pair", 123), ("a far end", 27), ("one node", 1), ("one node, general", 1)];
    assert_eq!(seen, want);
}

#[test]
fn the_recurrence_at_a_prescribed_node_can_be_cancelled() {
    // the point lies between the largest zeros of q_600 and q_999: refused after 700 steps, cancelled at step 512
    let (a, b) = (vec![0.0; 1000], vec![0.25; 1000]);
    for e in [Ends::One(0.99999), Ends::One(-0.99999), Ends::Two(-0.99999, 2.0), Ends::Two(-2.0, 0.99999)] {
        assert_eq!(rec(&a, &b, e), Err(Error::EndPoint));
        assert_eq!(rule_from_recurrence(&a, &b, e, Mass::Unit, &mut || true), Err(Error::Cancelled));
    }
}

#[test]
fn weights_beside_close_nodes() {
    // SPEC.md, 5: relative errors of about 1e-31 |J| / distance, in large weights and in the sum, too. True values: mpmath, 120 digits,
    // from the matrix and the definition of the Radau and Lobatto rule
    let bound = |size: f64, gap: f64| 1e-15 + 4e-31 * size / gap;
    let near = |r: &Rule, w: &[(usize, f64)], t: f64| {
        for &(i, v) in w {
            assert!((r.weights[i] / v - 1.0).abs() < t, "{i}: {} {v}", r.weights[i]);
        }
        assert!((r.weights.iter().sum::<f64>() / r.log_mass.exp() - 1.0).abs() < t);
    };
    let (a, b) = ([0.8197999334571179, -1.152459214381841, -1.2550154776245115e28, -1.3321729382993546], [0.721415256813096, 0.3093917977934844, 2.3649167252173357e28, 0.19185964901500294]);
    let r = rule_from_recurrence(&a, &b, Ends::Free, Mass::Own, &mut || false).unwrap();
    near(&r, &[(0, 2.127715925287547e-85), (1, 3.76510332998833e-31), (2, 0.3322995095776137), (3, 0.38911574723548236)], bound(1.26e28, 1.11));
    let charlier = |n: usize| -> (Vec<f64>, Vec<f64>) { (0..n).map(|j| (j as f64 + 0.01, if j == 0 { 1.0 } else { 0.01 * j as f64 })).unzip() };
    let (a, b) = charlier(21);
    near(&rec(&a, &b, Ends::One(7.530406469872102e-20)).unwrap(), &[(0, 0.0031191134394416127), (1, 0.9869307203097264), (2, 0.009900498337491681)], bound(20.01, 2.27e-27));
    let (a, b) = charlier(19);
    near(&rec(&a, &b, Ends::Two(7.530406696636552e-20, 17.16721061377377)).unwrap(), &[(0, 0.9900498332468769), (2, 0.009900498337491681)], 1e-12);
    // closer still, 6.2e-29 and 4.3e-29 of the largest entry: refused, by the last test and not as `Coincide`
    assert_eq!(rec(&[0.0, 1.0, 0.0], &[1.0, 3.5907627301530885e-29, 2.6044127589952774e-29], Ends::Free), Err(Error::NoConvergence));
    let b = [1.0, 6.7164886161695e-43, 2.197535055363675e-8, 2.8427917284178327e-31, 3.823487913823568e-37];
    assert_eq!(rec(&[0.0; 5], &b, Ends::One(-0.00014824085318709132)), Err(Error::NoConvergence));
}

#[test]
fn minus_zero_is_zero() {
    // 0 is the first place of every bisection; with -0.0 on the diagonal an eigenvalue was lost in the count there
    let z = [-0.0; 4];
    for (n, b, e) in [
        (3, [1.0, 1e-40, 0.01, 0.0], Ends::One(1e20)),
        (4, [1.0, 1e-40, 2.0, 0.25], Ends::Free),
        (4, [1.0, 1e-40, 2.0, 0.25], Ends::Two(-1e20, 3e20)),
        (4, [1.0, 1e-30, 1e-36, 0.5], Ends::One(-1e20)),
    ] {
        let r = rec(&[0.0; 4][..n], &b[..n], e);
        assert!(r.is_ok(), "{b:?} {e:?} {r:?}");
        assert_eq!(rec(&z[..n], &b[..n], e), r);
    }
    // `coefficients` gives such numbers
    let w = Weight::MeixnerPollaczek { lambda: 1.0, phi: std::f64::consts::FRAC_PI_2 };
    let (a, b, _) = coefficients(&w, 5).unwrap();
    assert_eq!(a, [0.0; 5]);
    assert_eq!(rec(&a, &b, Ends::One(1e20)), rec(&[0.0; 5], &b, Ends::One(1e20)));
}

#[test]
fn questions_come_often() {
    // one for every QR sweep (about 1.7 a node) and for every evaluation of 8 nodes (2 or 3 rounds); times are in RESULTS.md
    for w in [Weight::Laguerre { s: 0.0 }, Weight::MeixnerPollaczek { lambda: 1.0, phi: 1.0 }] {
        let mut k = 0;
        let ask = &mut || {
            k += 1;
            false
        };
        rule(&w, 2000, Ends::Free, Mass::Own, ask).unwrap();
        assert!(k > 2000 + 2 * 250, "{k}");
    }
}

/// FNV-1a over all bits of a rule
fn hash(h: &mut u64, r: &Rule) {
    for x in r.nodes.iter().chain(&r.node_tails).chain(&r.weights).chain(&r.log_weights).chain([&r.log_mass]) {
        for b in x.to_bits().to_le_bytes() {
            *h = (*h ^ u64::from(b)).wrapping_mul(0x100000001b3);
        }
    }
}

#[test]
fn same_bits() {
    let mut h = 0xcbf29ce484222325;
    for n in [1, 2, 9, 64, 65, 300] {
        for w in [
            Weight::Legendre,
            Weight::Chebyshev1,
            Weight::Jacobi { s: 0.5, t: -0.3 },
            Weight::Jacobi { s: -0.9999999, t: 1e10 },
            Weight::Laguerre { s: 0.0 },
            Weight::Laguerre { s: 1234.5 },
            Weight::Hermite { s: 0.0 },
            Weight::MeixnerPollaczek { lambda: 0.3, phi: 2.0 },
        ] {
            hash(&mut h, &rule(&w, n, Ends::Free, Mass::Own, &mut || false).unwrap());
        }
        hash(&mut h, &rule(&Weight::Legendre, n, Ends::One(-1.5), Mass::Own, &mut || false).unwrap());
        hash(&mut h, &rule(&Weight::Laguerre { s: 0.0 }, n, Ends::One(0.0), Mass::Own, &mut || false).unwrap());
    }
    println!("{h:#x}");
    assert_eq!(h, BITS);
}
const BITS: u64 = 0x8d9248ae11bac948;
