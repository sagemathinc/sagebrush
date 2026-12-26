//! Long numbers: comparisons of close fractions must not use the stack, and the callback must be asked between long products.

use nu_lp_certify::*;
use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;
use std::cell::Cell;
use Status::*;

fn z(n: i64) -> Q {
    Q::from_integer(n.into())
}
fn ctl() -> Ctl<'static> {
    Ctl::default()
}
/// `==` of two `Q` recurses, so that the tests compare like this.
fn same(a: &Q, b: &Q) -> bool {
    a.numer() == b.numer() && a.denom() == b.denom()
}
/// F(k+1)/F(k) and F(k+2)/F(k+1) for Fibonacci numbers, the smaller first, and their difference 1/(F(k) F(k+1)): the two
/// have k - 2 terms of their continued fractions in common.
fn close(k: usize) -> (Q, Q, Q) {
    let (mut a, mut b) = (BigInt::one(), BigInt::one());
    for _ in 1..k {
        let c = &a + &b;
        a = std::mem::replace(&mut b, c);
    }
    let c = &a + &b;
    let d = Q::new_raw(BigInt::one(), &a * &b);
    let (p, q) = (Q::new_raw(b.clone(), a), Q::new_raw(c, b));
    // F(k+1)/F(k) is above the golden section for even k
    if k % 2 == 0 {
        (q, p, d)
    } else {
        (p, q, d)
    }
}
/// Run f on a thread with a stack of 256 kB. (A stack overflow ends the whole test program.)
fn small_stack(f: impl FnOnce() + Send + 'static) {
    std::thread::Builder::new().stack_size(1 << 18).spawn(f).unwrap().join().unwrap();
}
/// min c x0 with the given rows (coefficient, lower, upper) and bounds of x0.
fn one(c: Q, rows: Vec<(Q, Option<Q>, Option<Q>)>, l: Option<Q>, u: Option<Q>) -> Lp {
    let e = rows.iter().enumerate().map(|(i, r)| (i, 0, r.0.clone())).collect();
    let (rl, ru) = rows.into_iter().map(|r| (r.1, r.2)).unzip();
    Lp::new(vec![c], e, rl, ru, vec![l], vec![u], &ctl()).unwrap()
}
const K: usize = 9000;

#[test]
fn close_fractions_in_check_pair() {
    small_stack(|| {
        let (a, b, d) = close(K);
        // x = b above its bound a: feasible, and D(0) = a is below the objective b
        let lp = one(z(1), vec![], Some(a.clone()), None);
        let PairVerdict::Gap { primal, dual } = check_pair(&lp, &[b.clone()], &[], &ctl()).unwrap() else { panic!() };
        assert!(same(&primal, &b) && same(&dual, &a));
        let v = check_pair(&one(z(1), vec![], Some(b.clone()), None), &[a.clone()], &[], &ctl()).unwrap();
        let PairVerdict::NotPrimalFeasible(v) = v else { panic!() };
        assert!(v.var == Var::Col(0) && v.side == Side::Lower && same(&v.amount, &d));
        let v = check_pair(&one(z(-1), vec![], None, Some(a.clone())), &[b.clone()], &[], &ctl()).unwrap();
        let PairVerdict::NotPrimalFeasible(v) = v else { panic!() };
        assert!(v.var == Var::Col(0) && v.side == Side::Upper && same(&v.amount, &d));
    });
}

#[test]
fn close_fractions_in_check_ray_and_check_basis() {
    small_stack(|| {
        let (a, b, d) = close(K);
        let lp = one(z(-1), vec![], Some(a.clone()), None);
        let RayVerdict::ProvedUnbounded { slope } = check_ray(&lp, &[b.clone()], &[z(1)], &ctl()).unwrap() else { panic!() };
        assert!(same(&slope, &z(-1)));
        // a row and a column that miss a bound by d
        let lp = one(z(1), vec![(z(1), None, Some(a.clone()))], Some(b.clone()), None);
        let BasisVerdict::NotPrimalFeasible { primal: v, dual: None } = check_basis(&lp, &[AtLower], &[Basic], &ctl()).unwrap() else { panic!() };
        assert!(v.var == Var::Row(0) && v.side == Side::Upper && same(&v.amount, &d));
        let BasisVerdict::NotPrimalFeasible { primal: v, .. } = check_basis(&lp, &[Basic], &[AtUpper], &ctl()).unwrap() else { panic!() };
        assert!(v.var == Var::Col(0) && v.side == Side::Lower && same(&v.amount, &d));
    });
}

#[test]
fn close_fractions_in_repair() {
    small_stack(|| {
        let (a, b, _) = close(K);
        let run = |lp: &Lp| repair(lp, &[AtLower], &vec![Basic; lp.rows()], RepairOptions::default(), &ctl()).unwrap();
        // crossed bounds, and the same bounds the right way round: a flip to the upper one
        let r = run(&one(z(-1), vec![], Some(b.clone()), Some(a.clone())));
        assert!(matches!(r.outcome, Outcome::CrossedBounds { var: Var::Col(0) }));
        let r = run(&one(z(-1), vec![], Some(a.clone()), Some(b.clone())));
        let Outcome::Optimal { objective, cols, .. } = r.outcome else { panic!() };
        assert!(same(&objective, &-b.clone()) && cols == [AtUpper] && (r.pivots, r.degenerate) == (1, 0));
        // the phase 1 test on a row on either side of its bound, and the infeasible LP
        let (sa, sb) = (|| Some(a.clone()), || Some(b.clone()));
        for (x, l, u, bad) in [(&b, sa(), None, false), (&a, sb(), None, true), (&a, None, sb(), false), (&b, None, sa(), true)] {
            let r = run(&one(z(1), vec![(z(1), l, u)], Some(x.clone()), Some(x.clone())));
            assert_eq!(matches!(r.outcome, Outcome::Infeasible { .. }), bad);
        }
        // the ratio test: max x0 below a and b, in both orders
        for (p, q) in [(&a, &b), (&b, &a)] {
            let r = run(&one(z(-1), vec![(z(1), None, Some(p.clone())), (z(1), None, Some(q.clone()))], Some(z(0)), None));
            let Outcome::Optimal { objective, .. } = r.outcome else { panic!() };
            assert!(same(&objective, &-a.clone()) && r.pivots == 1);
        }
    });
}

/// How often `f` asks the callback.
fn questions<T>(f: impl FnOnce(&Ctl) -> T) -> (usize, T) {
    let n = Cell::new(0usize);
    let count = || {
        n.set(n.get() + 1);
        false
    };
    let r = f(&Ctl { limits: Limits::default(), cancel: &count });
    (n.get(), r)
}

/// Integers of `BITS` bits, so that all denominators are 1 but the one of `UNDER`, and every product takes 6 x 10^4
/// word products or more, which is over the 2^14 between two questions.
const BITS: usize = 16_000;
fn long(i: usize) -> Q {
    Q::from_integer((BigInt::one() << BITS) + BigInt::from(2 * i + 1))
}
/// 1/3^10000 (15,850 bits).
fn under() -> Q {
    Q::new_raw(BigInt::one(), BigInt::from(3).pow(10_000))
}

#[test]
fn the_callback_is_asked_for_every_long_product_of_the_columns() {
    let n = 300;
    // column j rests at the long integer l_j; its upper bound is l_j + 1 + 1/3^10000. Row and objective are zero.
    let (l, c): (Vec<_>, Vec<_>) = (0..n).map(|j| (Some(long(j)), Q::zero())).unzip();
    let u: Vec<_> = l.iter().map(|q| q.as_ref().map(|q| q + z(1) + under())).collect();
    let lp = Lp::new(c, vec![], vec![], vec![], l.clone(), u, &ctl()).unwrap();
    let x: Vec<Q> = l.iter().flatten().cloned().collect();
    let (k, v) = questions(|c| check_basis(&lp, &vec![AtLower; n], &[], c));
    assert!(matches!(v, Ok(BasisVerdict::ProvedOptimal { .. })));
    // once for the multiplier of each column, once for its comparison
    assert!(k >= 2 * n, "check_basis {k}");
    let (k, v) = questions(|c| check_pair(&lp, &x, &[], c));
    assert!(matches!(v, Ok(PairVerdict::ProvedOptimal { .. })));
    assert!(k >= 2 * n, "check_pair {k}");
    let (k, v) = questions(|c| check_ray(&lp, &x, &vec![z(0); n], c));
    assert!(matches!(v, Ok(RayVerdict::NotDescending { .. })));
    assert!(k >= n, "check_ray {k}");
    let (k, v) = questions(|c| repair(&lp, &vec![AtLower; n], &[], RepairOptions::default(), c));
    assert!(matches!(v, Ok(Repair { outcome: Outcome::Optimal { .. }, .. })));
    // check_basis (2 n), the two bounds against each other, the phase 1 test on both bounds, the pricing
    assert!(k >= 6 * n, "repair {k}");
}

#[test]
fn the_callback_is_asked_for_every_long_product_of_a_sum() {
    let n = 300;
    // one row with long integer coefficients, x long: every term of the row's activity is a long product
    let e = (0..n).map(|j| (0, j, long(j))).collect();
    let lp = Lp::new(vec![z(0); n], e, vec![Some(z(0))], vec![None], vec![Some(z(0)); n], vec![None; n], &ctl()).unwrap();
    let x: Vec<Q> = (0..n).map(long).collect();
    let (k, v) = questions(|c| check_pair(&lp, &x, &[z(0)], c));
    assert!(matches!(v, Ok(PairVerdict::ProvedOptimal { .. })));
    assert!(k >= 2 * n, "activity {k}");
    // rows with long bounds and long multipliers, no entries: the terms y_i l_i
    let lp = Lp::new(vec![], vec![], (0..n).map(|i| Some(long(i))).collect(), vec![None; n], vec![], vec![], &ctl()).unwrap();
    let (k, v) = questions(|c| check_farkas(&lp, &x, c));
    assert!(matches!(v, Ok(FarkasVerdict::ProvedInfeasible { .. })));
    // once for a term, once for adding it
    assert!(k >= 2 * n, "dual value {k}");
    // terms 1/p and 1/p', whose sums need gcds and products of denominators
    let y: Vec<Q> = (0..n).map(|i| Q::new_raw(BigInt::one(), long(i).numer().clone())).collect();
    let lp = Lp::new(vec![], vec![], vec![Some(z(1)); n], vec![None; n], vec![], vec![], &ctl()).unwrap();
    let (k, v) = questions(|c| check_farkas(&lp, &y[..n], c));
    assert!(matches!(v, Ok(FarkasVerdict::ProvedInfeasible { .. })));
    assert!(k >= n, "sum of fractions {k}");
}

#[test]
fn the_callback_is_asked_for_every_long_product_of_the_solver() {
    // the kernel diag(1, .., 1) with a last column of long integers: M N = d b has a long product in every row
    let n = 60;
    let e = (0..n).map(|i| (i, i, z(1))).chain((0..n - 1).map(|i| (i, n - 1, long(i)))).collect();
    let b: Vec<Option<Q>> = (0..n).map(|i| Some(long(3 * i))).collect();
    let lp = Lp::new(vec![z(0); n], e, b.clone(), b, vec![None; n], vec![None; n], &ctl()).unwrap();
    let (k, v) = questions(|c| check_basis(&lp, &vec![Basic; n], &vec![AtLower; n], c));
    assert!(matches!(v, Ok(BasisVerdict::ProvedOptimal { .. })));
    // (the count is deterministic: 3494, and one more since the objective has its own question; 3134 in round 2, which counted products by the length of one factor)
    assert!(k >= 3450, "solver {k}");
}

#[test]
fn the_callback_is_asked_for_every_exact_column_of_a_safe_bound() {
    // free columns: every multiplier is open and computed exactly
    let n = 300;
    let e: Vec<_> = (0..n).map(|j| (0, j, 0.1)).collect();
    let free = (vec![f64::NEG_INFINITY; n], vec![f64::INFINITY; n]);
    let lp = Lp::from_f64(&vec![0.1; n], &e, &[1.0], &[1.0], &free.0, &free.1, &ctl()).unwrap();
    let fl = FloatLp::new(&lp, &ctl()).unwrap();
    let (k, v) = questions(|c| safe_bound(&lp, &fl, &[1.0], c));
    let v = v.unwrap();
    assert_eq!((v.exact_columns, v.missing, v.projected), (n, None, 0));
    assert!(v.lower == 1.0f64.next_down(), "{}", v.lower);
    assert!(k >= n, "safe_bound {k}");
}

#[test]
fn every_function_can_be_cancelled() {
    // 20,000 columns and rows with one entry each: min sum x, x_i >= 1, x >= 0; the callback says stop at once
    let n = 20_000;
    let make = |c: &Ctl| {
        let e = (0..n).map(|i| (i, i, z(1))).collect();
        Lp::new(vec![z(1); n], e, vec![Some(z(1)); n], vec![None; n], vec![Some(z(0)); n], vec![None; n], c)
    };
    let stop = || true;
    let c = Ctl { limits: Limits::default(), cancel: &stop };
    let gone = Some(Error::Cancelled);
    let floats: Vec<_> = (0..n).map(|i| (i, i, 1.0)).collect();
    let (one, zero, inf) = (vec![1.0; n], vec![0.0; n], vec![f64::INFINITY; n]);
    assert_eq!(make(&c).err(), gone);
    assert_eq!(Lp::from_f64(&one, &floats, &one, &inf, &zero, &inf, &c).err(), gone);
    let lp = make(&ctl()).unwrap();
    let fl = FloatLp::new(&lp, &ctl()).unwrap();
    let (x, cs, rs) = (vec![z(1); n], vec![Basic; n], vec![AtLower; n]);
    assert_eq!(FloatLp::new(&lp, &c).err(), gone);
    assert_eq!(safe_bound(&lp, &fl, &one, &c).err(), gone);
    assert_eq!(basic_solution(&lp, &cs, &rs, &c).err(), gone);
    assert_eq!(check_basis(&lp, &cs, &rs, &c).err(), gone);
    assert_eq!(check_pair(&lp, &x, &x, &c).err(), gone);
    assert_eq!(check_farkas(&lp, &x, &c).err(), gone);
    assert_eq!(check_ray(&lp, &x, &x, &c).err(), gone);
    assert_eq!(exact_bound(&lp, &x, &c).err(), gone);
    assert_eq!(repair(&lp, &cs, &rs, RepairOptions::default(), &c).err(), gone);
}

#[test]
fn the_callback_is_asked_between_a_difference_a_quotient_and_a_reduction() {
    // max x0 below 100 rows x0 <= 2 + i, or below the last one alone: each finite bound costs two questions in the ratio test
    let m = 100;
    let run = |all: bool| {
        let rows = (0..m).map(|i| (z(1), None, (all || i + 1 == m).then(|| z(2 + i as i64)))).collect();
        let lp = one(z(-1), rows, Some(z(0)), None);
        let (k, v) = questions(|c| repair(&lp, &[AtLower], &vec![Basic; m], RepairOptions::default(), c));
        assert!(matches!(v, Ok(Repair { outcome: Outcome::Optimal { .. }, pivots: 1, degenerate: 0 })));
        k
    };
    assert_eq!(run(true) - run(false), m - 1);
    // an LP without rows and columns: one question, before the objective c'x is reduced
    let lp = Lp::new(vec![], vec![], vec![], vec![], vec![], vec![], &ctl()).unwrap();
    assert_eq!(questions(|c| check_pair(&lp, &[], &[], c)), (1, Ok(PairVerdict::ProvedOptimal { objective: z(0) })));
}
