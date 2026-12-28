#![allow(dead_code)]
use quad_golub_welsch::*;
use quad_golub_welsch_check as chk;
use quad_golub_welsch_check::{Big, Claim, Tolerance};

pub fn go(w: Weight, n: usize, e: Ends) -> Rule {
    rule(&w, n, e, Mass::Unit, &mut || false).unwrap_or_else(|x| panic!("{w:?} {n} {e:?}: {x}"))
}
pub fn rec(a: &[f64], b: &[f64], e: Ends) -> Result<Rule, Error> {
    rule_from_recurrence(a, b, e, Mass::Unit, &mut || false)
}
pub fn ends(e: Ends) -> Vec<f64> {
    match e {
        Ends::Free => vec![],
        Ends::One(x) => vec![x],
        Ends::Two(x, y) => vec![x, y],
    }
}
pub fn claim(r: &Rule) -> Claim {
    Claim { nodes: r.nodes.clone(), tails: r.node_tails.clone(), weights: r.weights.clone(), log_weights: r.log_weights.clone() }
}
/// the recurrence of a named weight, by the check's own formulas
pub fn matrix(w: Weight, n: usize) -> (Vec<Big>, Vec<Big>) {
    match w {
        Weight::Legendre => chk::jacobi(0.0, 0.0, n),
        Weight::Chebyshev1 => chk::jacobi(-0.5, -0.5, n),
        Weight::Chebyshev2 => chk::jacobi(0.5, 0.5, n),
        Weight::Jacobi { s, t } => chk::jacobi(s, t, n),
        Weight::Gegenbauer { alpha } => {
            assert_eq!((alpha - 0.5) + 0.5, alpha, "the check takes alpha - 1/2 as a double");
            chk::jacobi(alpha - 0.5, alpha - 0.5, n)
        }
        Weight::Laguerre { s } => chk::laguerre(s, n),
        Weight::Hermite { s } => chk::hermite(s, n),
        Weight::MeixnerPollaczek { lambda, phi } => {
            assert_eq!(phi, std::f64::consts::FRAC_PI_2);
            // DLMF 18.22.8 with cos = 0, sin = 1, monic: b_j = j (j + 2 lambda - 1) / 4
            let b = (0..n).map(|j| &(&Big::int(j) * &(&(&Big::int(j) + &Big::new(2.0 * lambda)) - &Big::int(1))) * &Big::new(0.25));
            (vec![Big::int(0); n], b.collect())
        }
    }
}
/// far tighter than double precision for node + tail; weights to 6 units of 2^-53 or 1e-15
pub const TIGHT: Tolerance = Tolerance { size: 3e-29, rel: 0.0, weight: 1e-15 };

/// Everything a rule promises: order, signs, tails, counts, and the certificate for the nodes in `which`.
pub fn sound(r: &Rule, m: &(Vec<Big>, Vec<Big>), e: Ends, which: impl Iterator<Item = usize>) {
    let n = r.nodes.len();
    assert!(r.nodes.windows(2).all(|x| x[0] < x[1]));
    assert!(r.nodes.iter().zip(&r.node_tails).all(|(x, t)| x + t == *x), "a tail is over half a unit in the last place");
    assert!(r.weights.iter().all(|w| *w >= 0.0) && r.log_weights.iter().all(|w| w.is_finite()));
    assert_eq!(r.out_of_range, r.weights.iter().filter(|w| !(f64::MIN_POSITIVE..=f64::MAX).contains(*w)).count());
    match e {
        Ends::One(c) => {
            let i = if r.nodes[0] == c { 0 } else { n - 1 };
            assert!(r.nodes[i] == c && r.node_tails[i] == 0.0);
        }
        Ends::Two(c, d) => assert!(r.nodes[0] == c && r.nodes[n - 1] == d && r.node_tails[0] == 0.0 && r.node_tails[n - 1] == 0.0),
        Ends::Free => {}
    }
    chk::certify(&m.0, &m.1, &ends(e), &claim(r), which, TIGHT).unwrap_or_else(|x| panic!("{n} {e:?} {:?}: {x}", &r.nodes[..n.min(3)]));
}
pub fn check(w: Weight, n: usize, e: Ends) -> Rule {
    check_some(w, n, e, 40)
}
/// about `k` nodes evenly between, and three at both ends
pub fn check_some(w: Weight, n: usize, e: Ends, k: usize) -> Rule {
    let r = go(w, n, e);
    let step = (n / k).max(1);
    let which: Vec<usize> = (0..n).filter(|i| i % step == 0 || *i < 3 || *i + 3 >= n).collect();
    let m = matrix(w, n);
    println!("{w:?}");
    sound(&r, &m, e, which.into_iter());
    r
}
pub fn mirrored(r: &Rule) -> bool {
    let n = r.nodes.len();
    (0..n).all(|i| r.nodes[i] == -r.nodes[n - 1 - i] && r.node_tails[i] == -r.node_tails[n - 1 - i] && r.weights[i] == r.weights[n - 1 - i] && r.log_weights[i] == r.log_weights[n - 1 - i])
}
