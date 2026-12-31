//! Fixed numbers for every public function and every field of its answer. They were computed by check/fixed.py: Python
//! Fractions, the enumeration of all bases, and a plain simplex method written from SPEC.md for the numbers of steps. The
//! floats are IEEE doubles. A few one-line cases, the limits and the messages are worked out by hand. The larger kernels have
//! a solution that is chosen first: the right side and the costs are computed from it here, by plain sums of fractions.

use nu_lp_certify::*;
use num_traits::One;
use sagebrush_bigint::BigInt;
use Status::*;

fn ctl() -> Ctl<'static> {
    Ctl::default()
}
fn q(s: &str) -> Q {
    s.parse().unwrap()
}
fn qs(s: &str) -> Vec<Q> {
    s.split_whitespace().map(q).collect()
}
/// Bounds; `-` is an infinite one.
fn bs(s: &str) -> Vec<Option<Q>> {
    s.split_whitespace().map(|t| (t != "-").then(|| q(t))).collect()
}
fn st(s: &str) -> Vec<Status> {
    s.chars().map(|c| [Basic, AtLower, AtUpper, Zero]["BLUZ".find(c).unwrap()]).collect()
}
/// c; the rows of A; rl, ru, xl, xu.
fn lp(c: &str, a: &[&str], b: [&str; 4]) -> Lp {
    let e = a.iter().enumerate().flat_map(|(i, r)| qs(r).into_iter().enumerate().map(move |(j, v)| (i, j, v))).collect();
    Lp::new(qs(c), e, bs(b[0]), bs(b[1]), bs(b[2]), bs(b[3]), &ctl()).unwrap()
}
const C: &str = "3/2 -2/3 5/4 -1/7";
const A: [&str; 3] = ["2 1/3 -1 0", "1/2 -3 0 5/2", "0 1 4/3 -2/5"];
/// All kinds of bounds; the optimal basis has a multiplier of each sign on a row and on a column.
fn full() -> Lp {
    lp(C, &A, ["1 - -7/2", "9/2 11/3 8/3", "- -2 1/5 -", "- 5/2 - 6"])
}
/// The same with all bounds finite.
fn boxed() -> Lp {
    lp(C, &A, ["1 -4 -7/2", "9/2 11/3 8/3", "-1/3 -2 1/5 -11", "10/7 5/2 7/3 6"])
}
fn unbounded() -> Lp {
    lp("1 1 1/3", &["2 1 0", "1 0 -1"], ["- -9", "4 -", "0 - -", "- 5 -"])
}
fn infeasible() -> Lp {
    lp("1 1 1", &["2 3 0", "0 2 3"], ["7/2 -", "- 1/2", "- - 1", "1/4 - -"])
}
const X: &str = "11/60 5/2 1/5 443/100";
const Y: &str = "107/140 -2/35 0";
const OPT: &str = "-7453/4200";

fn beyond(var: Var, side: Side, amount: &str) -> PrimalViolation {
    PrimalViolation { var, side, amount: q(amount) }
}
fn wrong(var: Var, multiplier: &str) -> DualViolation {
    DualViolation { var, multiplier: q(multiplier) }
}
use Side::{Lower, Upper};
use Var::{Col, Row};

#[test]
fn an_lp_and_its_basic_solutions() {
    let p = full();
    // (the zeros of A are dropped)
    assert_eq!((p.rows(), p.cols(), p.entries()), (3, 4, 9));
    let BasicSolution::Regular { x, y } = basic_solution(&p, &st("BULB"), &st("LUB"), &ctl()).unwrap() else { panic!() };
    assert_eq!((x.to_vec(), y.to_vec()), (qs(X), qs(Y)));
    assert_eq!((x.len(), y.len(), x.is_empty()), (4, 3, false));
    assert_eq!((x.get(3), x.get(4), y.get(1)), (Some(q("443/100")), None, Some(q("-2/35"))));
    for (n, v) in x.numerators().iter().zip(qs(X)) {
        assert_eq!(Q::new(n.clone(), x.denominator().clone()), v);
    }
    let none = Lp::new(vec![], vec![], vec![], vec![], vec![], vec![], &ctl()).unwrap();
    let BasicSolution::Regular { x, .. } = basic_solution(&none, &[], &[], &ctl()).unwrap() else { panic!() };
    assert!(x.is_empty() && (none.rows(), none.cols(), none.entries()) == (0, 0, 0));
    // a basis that isn't optimal has a solution too
    let BasicSolution::Regular { x, y } = basic_solution(&p, &st("BBLB"), &st("LUU"), &ctl()).unwrap() else { panic!() };
    assert_eq!((x.to_vec(), y.to_vec()), (qs("-11/30 29/5 1/5 17/2"), qs("905/1064 -107/266 -2295/1064")));
    // 3 x0 - 2 x1 = 0 = -6 x0 + 4 x1 in the direction (2, 3)
    let s = lp("1 1 1", &["3 -2 1", "-6 4 5"], ["1 -", "- 5", "- - 0", "- - -"]);
    let BasicSolution::Singular { null } = basic_solution(&s, &st("BBL"), &st("LU"), &ctl()).unwrap() else { panic!() };
    assert_eq!([&null[1] / &null[0], null[2].clone()], [q("3/2"), q("0")]);
    let BasisVerdict::Singular { null } = check_basis(&s, &st("BBL"), &st("LU"), &ctl()).unwrap() else { panic!() };
    assert_eq!([&null[1] / &null[0], null[2].clone()], [q("3/2"), q("0")]);
}

#[test]
fn verdicts_on_a_basis() {
    let p = full();
    let run = |c: &str, r: &str| check_basis(&p, &st(c), &st(r), &ctl()).unwrap();
    let BasisVerdict::ProvedOptimal { objective, x, y } = run("BULB", "LUB") else { panic!() };
    assert_eq!((objective, x.to_vec(), y.to_vec()), (q(OPT), qs(X), qs(Y)));
    // a resting value whose denominator is not in the kernel's solution
    let r = lp("1 1", &["0 1"], ["2", "-", "1/3 -", "- -"]);
    let BasisVerdict::ProvedOptimal { objective, x, y } = check_basis(&r, &st("LB"), &st("L"), &ctl()).unwrap() else { panic!() };
    assert_eq!((objective, x.to_vec(), y.to_vec()), (q("7/3"), qs("1/3 2"), qs("1")));
    // a wrong sign: a column at its lower bound, a row at its upper one
    assert_eq!(run("BLLB", "LBU"), BasisVerdict::NotDualFeasible(wrong(Col(1), "-107/84")));
    assert_eq!(run("BLBB", "LUU"), BasisVerdict::NotDualFeasible(wrong(Col(1), "-5295/2884")));
    assert_eq!(run("BULB", "LBU"), BasisVerdict::NotDualFeasible(wrong(Row(2), "5/14")));
    assert_eq!(run("BBLU", "LBU"), BasisVerdict::NotPrimalFeasible { primal: beyond(Col(1), Upper, "23/10"), dual: None });
    let v = BasisVerdict::NotPrimalFeasible { primal: beyond(Row(0), Lower, "28/15"), dual: Some(wrong(Col(0), "3/2")) };
    assert_eq!(run("ZLLU", "BBB"), v);
}

#[test]
fn pairs_and_exact_bounds() {
    let p = full();
    let run = |x: &str, y: &str| check_pair(&p, &qs(x), &qs(y), &ctl()).unwrap();
    assert_eq!(run(X, Y), PairVerdict::ProvedOptimal { objective: q(OPT) });
    assert_eq!(run("14/15 -2 1/5 -28/25", Y), PairVerdict::Gap { primal: q("943/300"), dual: q(OPT) });
    assert_eq!(run(X, "3/4 0 1/8"), PairVerdict::Gap { primal: q(OPT), dual: q("-139/56") });
    assert_eq!(run(X, "1 1 0"), PairVerdict::InfiniteSide(wrong(Row(1), "1")));
    assert_eq!(run(X, "1 0 0"), PairVerdict::InfiniteSide(wrong(Col(0), "-1/2")));
    assert_eq!(run(X, "1 -1 0"), PairVerdict::InfiniteSide(wrong(Col(3), "33/14")));
    for (x, v) in [
        ("0 3 0 0", beyond(Col(1), Upper, "1/2")),
        ("0 -3 0 0", beyond(Col(1), Lower, "1")),
        ("1 0 0 7", beyond(Col(2), Lower, "1/5")),
        ("3 0 1 0", beyond(Row(0), Upper, "1/2")),
        ("1/2 0 1 0", beyond(Row(0), Lower, "1")),
    ] {
        assert_eq!(run(x, Y), PairVerdict::NotPrimalFeasible(v));
    }
    let run = |y: &str| exact_bound(&p, &qs(y), &ctl()).unwrap();
    assert_eq!(run(Y), BoundVerdict::Bound(q(OPT)));
    assert_eq!(run("1 -1 -6"), BoundVerdict::Bound(q("-8767/420")));
    assert_eq!(run("0 1 0"), BoundVerdict::InfiniteSide(wrong(Row(1), "1")));
    assert_eq!(run("0 0 0"), BoundVerdict::InfiniteSide(wrong(Col(0), "3/2")));
}

#[test]
fn farkas_vectors() {
    // z = (-4, 0, 9): the value 2 7/2 - 3 1/2 - 4 1/4 + 9 has a part from each kind of bound
    let run = |y: &str| check_farkas(&infeasible(), &qs(y), &ctl()).unwrap();
    assert_eq!(run("2 -3"), FarkasVerdict::ProvedInfeasible { value: q("27/2") });
    assert_eq!(run("0 0"), FarkasVerdict::NotPositive { value: q("0") });
    assert_eq!(run("2 3"), FarkasVerdict::InfiniteSide(wrong(Row(1), "3")));
    assert_eq!(run("2 -1"), FarkasVerdict::InfiniteSide(wrong(Col(1), "-4")));
    // x0 = 7/2, x0 <= 4: z = -1 against the bound 4 gives 7/2 - 4
    let p = lp("1", &["1"], ["7/2", "-", "-", "4"]);
    assert_eq!(check_farkas(&p, &qs("1"), &ctl()).unwrap(), FarkasVerdict::NotPositive { value: q("-1/2") });
}

#[test]
fn rays_and_their_slopes() {
    let run = |x: &str, d: &str| check_ray(&unbounded(), &qs(x), &qs(d), &ctl()).unwrap();
    for (d, slope) in [("1 -2 1", "-2/3"), ("1 -3 0", "-2"), ("0 0 -1", "-1/3")] {
        assert_eq!(run("0 1 2", d), RayVerdict::ProvedUnbounded { slope: q(slope) });
    }
    for (d, var, value) in [("-1 0 0", Col(0), "-1"), ("0 1 0", Col(1), "1"), ("1 0 0", Row(0), "2"), ("0 -1 1", Row(1), "-1")] {
        assert_eq!(run("0 1 2", d), RayVerdict::NotRecession { var, value: q(value) });
    }
    assert_eq!(run("0 1 2", "0 0 0"), RayVerdict::NotDescending { slope: q("0") });
    assert_eq!(run("-1 1 2", "1 -2 1"), RayVerdict::NotPrimalFeasible(beyond(Col(0), Lower, "1")));
    assert_eq!(run("0 5 0", "1 -2 1"), RayVerdict::NotPrimalFeasible(beyond(Row(0), Upper, "1")));
    // min x0 over x0 - x1 >= 0, x >= 0: the ray (1, 1) goes up
    let p = lp("5/2 0", &["1 -1"], ["0", "-", "0 0", "- -"]);
    assert_eq!(check_ray(&p, &qs("0 0"), &qs("1 1"), &ctl()).unwrap(), RayVerdict::NotDescending { slope: q("5/2") });
}

#[test]
fn safe_bounds_against_the_exact_ones() {
    let run = |p: &Lp, y: &[f64]| safe_bound(p, &FloatLp::new(p, &ctl()).unwrap(), y, &ctl()).unwrap();
    let below = |b: f64, d: &str, by: f64| {
        let gap = q(d) - q_from_f64(b).unwrap();
        assert!(gap >= q("0") && gap <= q_from_f64(by).unwrap(), "{b} {d}");
    };
    let boxed = boxed();
    // D(y), exactly, for these y as floats
    for (y, d) in [
        ([0.1, -0.2, 0.3], "-28268194141079130067/2522015791327477760"),
        ([-0.1, 0.7, -0.3], "-49937113628184688893/2522015791327477760"),
        ([-2.5, -3.7, 0.9], "-120717636931777939237/709316941310853120"),
        ([0.9, 0.8, 0.7], "-17165920339685383681/945755921747804160"),
        ([-0.6, -0.7, -0.8], "-210025368622423065/7881299347898368"),
        ([0.0, 0.3, -0.4], "-12539222322500092839/1261007895663738880"),
    ] {
        let b = run(&boxed, &y);
        below(b.lower, d, 2e-13);
        assert_eq!((b.missing, b.projected, b.exact_columns), (None, 0, 0));
    }
    // free sides: x_0's multiplier is exactly 0
    let p = full();
    let b = run(&p, &[1.0, -1.0, -6.0]);
    below(b.lower, "-8767/420", 1e-13);
    assert_eq!((b.missing, b.projected, b.exact_columns), (None, 0, 1));
    for (y, missing, projected, exact) in [
        ([1.0, -1.0, 0.0], (3, Lower), 0, 2),
        ([1.5, 1.0, 0.0], (0, Upper), 1, 1),
        ([0.75, 0.0, 2.0], (2, Upper), 0, 2),
        ([0.25, 0.0, 0.0], (0, Lower), 0, 1),
    ] {
        let b = run(&p, &y);
        assert_eq!((b.lower, b.missing, b.projected, b.exact_columns), (f64::NEG_INFINITY, Some(missing), projected, exact));
    }
    // Here rounding to nearest would give more than D(y). One product: 0.1 0.1, which rounds up.
    let c = ctl();
    let p = Lp::from_f64(&[0.1], &[], &[], &[], &[0.1], &[1.0], &c).unwrap();
    assert!(q_from_f64(0.1 * 0.1).unwrap() > q("12980742146337070512478121581609/1298074214633706907132624082305024"));
    assert_eq!(run(&p, &[]).lower, (0.1f64 * 0.1).next_down());
    // 2^-3000 x0 with x0 >= 2^2000: the ends 0 and infinity of the enclosures give the product 0
    let huge = Q::from_integer(BigInt::one() << 2000);
    let p = Lp::new(vec![Q::new(BigInt::one(), BigInt::one() << 3000)], vec![], vec![], vec![], vec![Some(huge)], vec![None], &c).unwrap();
    assert_eq!(run(&p, &[]), SafeBound { lower: 0.0, missing: None, projected: 0, exact_columns: 0 });
    // Three sums: 1 + 2.2 e + 1.2 e with e = 2^-53.
    let e = 2f64.powi(-53);
    let p = Lp::from_f64(&[1.0; 3], &[], &[], &[], &[1.0, 2.2 * e, 1.2 * e], &[f64::INFINITY; 3], &c).unwrap();
    below(run(&p, &[]).lower, "40564819207303356160133235631719/40564819207303340847894502572032", 1e-15);
    // The upper end of a multiplier: z = 1 + 3 0.8 e against the bound -1.
    let a = [(0, 0, 1.0), (1, 0, 1.0), (2, 0, 1.0)];
    let p = Lp::from_f64(&[1.0], &a, &[f64::NEG_INFINITY; 3], &[0.0; 3], &[-1.0], &[f64::INFINITY], &c).unwrap();
    below(run(&p, &[-0.8 * e; 3]).lower, "-40564819207303351656533608261223/40564819207303340847894502572032", 1e-15);
    // Its lower end: z = -1 - 3 0.8 e against the bound 1.
    let p = Lp::from_f64(&[-1.0], &a, &[0.0; 3], &[f64::INFINITY; 3], &[f64::NEG_INFINITY], &[1.0], &c).unwrap();
    below(run(&p, &[0.8 * e; 3]).lower, "-40564819207303351656533608261223/40564819207303340847894502572032", 1e-15);
    // The upper end of a product that rounds down, when the rest cancels: z = 0.1 0.7 - float(0.1 0.7) against the bound -2^60.
    let p = Lp::from_f64(&[-(0.1 * 0.7)], &[(0, 0, 0.1)], &[f64::NEG_INFINITY], &[0.0], &[-(2f64.powi(60))], &[0.0], &c).unwrap();
    below(run(&p, &[-0.7]).lower, "-1080863910568919/140737488355328", 10.0);
}

#[test]
fn repaired_bases_and_their_numbers_of_steps() {
    let run = |p: &Lp, c: &str, r: &str, max_pivots, bland_after| repair(p, &st(c), &st(r), RepairOptions { max_pivots, bland_after }, &ctl()).unwrap();
    // from three starts: phase 1 with a free column, a wrong basis, and one that is not primal feasible
    for (c, r, steps) in [("ZLLU", "BBB", 4), ("BLBB", "LUU", 2), ("BBLU", "LBU", 3), ("BULB", "LUB", 0)] {
        let a = run(&full(), c, r, 100, 20);
        assert_eq!((a.pivots, a.degenerate), (steps, 0));
        let Outcome::Optimal { cols, rows, objective, x, y } = a.outcome else { panic!() };
        assert_eq!((cols, rows, objective, x.to_vec(), y.to_vec()), (st("BULB"), st("LUB"), q(OPT), qs(X), qs(Y)));
    }
    // statuses that name an infinite bound, or 0 with a bound at hand, are moved: L -> Z, Z -> L, Z -> L, L -> U
    let a = run(&full(), "LZZL", "BBB", 0, 20);
    assert_eq!(a.outcome, Outcome::PivotLimit { cols: st("ZLLU"), rows: st("BBB") });
    let a = run(&full(), "ZLLU", "BBB", 1, 20);
    assert_eq!(a, Repair { outcome: Outcome::PivotLimit { cols: st("ZBLU"), rows: st("BBL") }, pivots: 1, degenerate: 0 });

    // after V. Klee and G. J. Minty, How good is the simplex algorithm?, 1972: the largest multiplier visits all 2^3 vertices
    let km = lp("-4 -2 -1", &["1 0 0", "4 1 0", "8 4 1"], ["- - -", "5 25 125", "0 0 0", "- - -"]);
    for (bland, steps) in [(20, 7), (0, 5)] {
        let a = run(&km, "LLL", "BBB", 100, bland);
        assert_eq!((a.pivots, a.degenerate), (steps, 0));
        assert!(matches!(a.outcome, Outcome::Optimal { objective, .. } if objective == q("-125")));
    }
    assert_eq!(run(&km, "LLL", "BBB", 3, 20).outcome, Outcome::PivotLimit { cols: st("LBL"), rows: st("BUB") });
    // E. M. L. Beale, Cycling in the dual simplex algorithm, Naval Research Logistics Quarterly 2 (1955): with the largest multiplier alone no step has a positive length
    let beale = lp("-3/4 150 -1/50 6", &["1/4 -60 -1/25 9", "1/2 -90 -1/50 3", "0 0 1 0"], ["- - -", "0 0 1", "0 0 0 0", "- - - -"]);
    for (bland, steps, idle) in [(0, 6, 4), (3, 6, 4), (6, 12, 10), (20, 24, 22)] {
        let a = run(&beale, "LLLL", "BBB", 100, bland);
        assert_eq!((a.pivots, a.degenerate), (steps, idle));
        let Outcome::Optimal { cols, rows, objective, x, y } = a.outcome else { panic!() };
        assert_eq!((cols, rows, objective), (st("BLBL"), st("BUU"), q("-1/20")));
        assert_eq!((x.to_vec(), y.to_vec()), (qs("1/25 0 1 0"), qs("0 -3/2 -1/20")));
    }
    let a = run(&beale, "LLLL", "BBB", 10, usize::MAX);
    assert!(matches!(a.outcome, Outcome::PivotLimit { .. }) && (a.pivots, a.degenerate) == (10, 10));

    // a free variable goes down: min x0, x0 >= -2 as a row
    let a = run(&lp("1", &["1"], ["-2", "-", "-", "-"]), "Z", "B", 100, 20);
    let Outcome::Optimal { cols, rows, objective, x, y } = a.outcome else { panic!() };
    assert_eq!((cols, rows, objective, x.to_vec(), y.to_vec(), a.pivots), (st("B"), st("L"), q("-2"), qs("-2"), qs("1"), 1));
    let a = run(&infeasible(), "UZL", "BB", 100, 20);
    assert_eq!(a, Repair { outcome: Outcome::Infeasible { y: qs("2/3 -1") }, pivots: 1, degenerate: 0 });
    let a = run(&unbounded(), "LUZ", "BB", 100, 20);
    assert_eq!(a, Repair { outcome: Outcome::Unbounded { x: qs("0 4 0"), ray: qs("1 -2 0") }, pivots: 1, degenerate: 0 });
    let p = lp("1 1", &["1 1"], ["0", "1", "0 3", "1 2"]);
    assert_eq!(run(&p, "LL", "B", 100, 20), Repair { outcome: Outcome::CrossedBounds { var: Col(1) }, pivots: 0, degenerate: 0 });
}

#[test]
fn floats_and_intervals() {
    for (x, v) in [(0.75, "3/4"), (-6.0, "-6"), (0.1, "3602879701896397/36028797018963968"), (1e23, "99999999999999991611392"), (0.0, "0")] {
        assert_eq!(q_from_f64(x), Some(q(v)));
    }
    let two = |e: usize| BigInt::one() << e;
    assert_eq!(q_from_f64(5e-324), Some(Q::new(BigInt::one(), two(1074))));
    assert_eq!(q_from_f64(f64::MAX), Some(Q::from_integer(two(1024) - two(971))));
    let bits = |v: &Q| {
        let (a, b) = q_to_interval(v);
        (a.to_bits(), b.to_bits())
    };
    assert_eq!(bits(&q("1/3")), (0x3fd5_5555_5555_5555, 0x3fd5_5555_5555_5556));
    assert_eq!(bits(&q("-2/3")), (0xbfe5_5555_5555_5556, 0xbfe5_5555_5555_5555));
    assert_eq!(bits(&q("1/10")), (0x3fb9_9999_9999_9999, 0x3fb9_9999_9999_999a));
    assert_eq!(bits(&q("100000000000000000000000")), (0x44b5_2d02_c7e1_4af6, 0x44b5_2d02_c7e1_4af7));
    // 5/3 2^-1060 is 27306.67 times the smallest float
    assert_eq!(bits(&Q::new(5.into(), BigInt::from(3) * two(1060))), (27306, 27307));
    let tiny = f64::from_bits(1);
    assert_eq!(q_to_interval(&Q::new(BigInt::one(), two(1075))), (0.0, tiny));
    assert_eq!(q_to_interval(&Q::new(BigInt::one(), two(3000))), (0.0, tiny));
    assert_eq!(q_to_interval(&Q::from_integer(two(1024) - two(970))), (f64::MAX, f64::INFINITY));
    assert_eq!(q_to_interval(&Q::from_integer(-two(2000))), (f64::NEG_INFINITY, -f64::MAX));
}

#[test]
fn limits_options_and_messages() {
    let c = ctl();
    assert_eq!(c.limits.max_bits, u64::MAX);
    let o = RepairOptions::default();
    assert_eq!((o.max_pivots, o.bland_after), (usize::MAX, 20));
    // a vector of 1000 numbers of 1000 bits: about 10^6 bits, of which the solution needs a few copies one by one
    let big = Q::from_integer((BigInt::one() << 1000) + BigInt::one());
    let p = Lp::new(vec![q("0"); 1000], vec![], vec![], vec![], vec![Some(big); 1000], vec![None; 1000], &c).unwrap();
    for (max_bits, ok) in [(1_100_000, true), (1_000_000, false)] {
        let c = Ctl { limits: Limits { max_bits }, ..c };
        assert_eq!(check_basis(&p, &[AtLower; 1000], &[], &c).is_ok(), ok, "{max_bits}");
    }
    for (e, s) in [
        (Error::NotANumber("c"), "c: not a finite number"),
        (Error::BadRational("A"), "A: a rational number with denominator zero"),
        (Error::Shape("x"), "x: wrong length"),
        (Error::Index { row: 1, col: 2 }, "entry (1, 2) is outside the matrix"),
        (Error::Duplicate { row: 1, col: 2 }, "entry (1, 2) is given twice"),
        (Error::BadStatus("s"), "malformed basis: s"),
        (Error::TooLarge("t"), "over the size limit: t"),
        (Error::Cancelled, "cancelled"),
        (Error::Internal("i"), "internal self-check failed: i"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}

/// The basis of all columns of min c'x, K x = b, x free, where b = K x and c = K'y for the given x and y.
fn known(k: &[Vec<BigInt>], x: &[Q], y: &[Q]) {
    let n = x.len();
    let a = |i: usize, j: usize| Q::from_integer(k[i][j].clone());
    let b: Vec<_> = (0..n).map(|i| Some((0..n).map(|j| a(i, j) * &x[j]).sum::<Q>())).collect();
    let c = (0..n).map(|j| (0..n).map(|i| a(i, j) * &y[i]).sum::<Q>()).collect();
    let e = (0..n * n).map(|t| (t / n, t % n, a(t / n, t % n))).collect();
    let p = Lp::new(c, e, b.clone(), b, vec![None; n], vec![None; n], &ctl()).unwrap();
    let BasicSolution::Regular { x: u, y: v } = basic_solution(&p, &vec![Basic; n], &vec![AtLower; n], &ctl()).unwrap() else { panic!() };
    assert_eq!((u.to_vec(), v.to_vec()), (x.to_vec(), y.to_vec()));
}

#[test]
fn kernels_with_a_known_solution() {
    let int = |v: i64| BigInt::from(v);
    let vector = |n: i64, a: i64, d: i64| (0..n).map(|j| Q::new(int(a * j - 5), int(d + j % 3))).collect::<Vec<Q>>();
    // 62-bit entries, 20 in a row: the residual does not fit in 128 bits
    let mut r = 1u64;
    let mut wide = || {
        r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        int((1 << 61) + (r >> 3) as i64)
    };
    let k: Vec<Vec<BigInt>> = (0..20).map(|_| (0..20).map(|_| wide()).collect()).collect();
    known(&k, &vector(20, 3, 7), &vector(20, -4, 5));
    // a right side of 150 bits, over the words of the residual, and one of 5000 bits, for more than 64 digits
    let k = [[3, 1, -2], [1, 2, 0], [-4, 0, 5]].map(|r| r.map(int).to_vec());
    for bits in [150usize, 5000] {
        let long = |t: i64| Q::from_integer((BigInt::one() << bits) * int(t) + int(1)) / q("7");
        known(&k, &[long(1), long(-2), long(5)], &[long(-3), long(1), long(2)]);
    }
    let square = |n: i64, at: &dyn Fn(i64, i64) -> i64| -> Vec<Vec<BigInt>> { (0..n).map(|i| (0..n).map(|j| int(at(i, j))).collect()).collect() };
    // Sums of up to 39 products of residues just below p, which must be reduced in time: a full row of small negative numbers
    // beside a diagonal, and a full column beside a cycle, with negative solutions;
    known(&square(40, &|i, j| if i == j { 3 + i } else if i == 0 { -1 - j } else { 0 }), &vector(40, -3, 7), &vector(40, -4, 5));
    let k = square(40, &|i, j| if i == 0 { (j == 0) as i64 } else if j == 0 { -1 - i } else if i == j { 2 } else { (j == i % 39 + 1) as i64 });
    known(&k, &vector(40, -3, 7), &vector(40, -4, 5));
    // and the dense K = L U with U = 1 on and -2 - i above the diagonal, L = 1 on and s below it.
    for s in [1, -1] {
        let u = |i: i64, j: i64| if i == j { 1 } else if i < j { -2 - i } else { 0 };
        let k = square(60, &|i, j| u(i, j) + s * (0..i).map(|t| u(t, j)).sum::<i64>());
        for a in [3, -3] {
            known(&k, &vector(60, a, 7), &vector(60, -a, 5));
        }
    }
    // 20 blocks in which the first elimination cancels an entry: it must not become a pivot
    let k = square(60, &|i, j| if i / 3 == j / 3 { [[1, 1, 0], [1, 1, 1], [0, 1, 1]][(i % 3) as usize][(j % 3) as usize] } else { 0 });
    known(&k, &vector(60, 3, 7), &vector(60, -4, 5));
}
