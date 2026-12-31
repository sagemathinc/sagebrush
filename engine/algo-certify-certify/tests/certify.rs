//! Hand cases, errors, limits, cancellation and hard linear algebra. The random runs are in check/.

use nu_lp_certify::*;
use num_traits::{One, Zero};
use sagebrush_bigint::{nmod::prev_prime, BigInt};
use std::cell::Cell;
use Status::*;

fn q(n: i64, d: i64) -> Q {
    Q::new(n.into(), d.into())
}
fn z(n: i64) -> Q {
    q(n, 1)
}
fn ctl() -> Ctl<'static> {
    Ctl::default()
}
/// min c'x, A x <= b, x >= 0.
fn std_lp(c: &[Q], a: &[Vec<Q>], b: &[Q]) -> Lp {
    let e = a.iter().enumerate().flat_map(|(i, r)| r.iter().enumerate().map(move |(j, v)| (i, j, v.clone()))).collect();
    let n = c.len();
    Lp::new(c.to_vec(), e, vec![None; b.len()], b.iter().cloned().map(Some).collect(), vec![Some(z(0)); n], vec![None; n], &ctl()).unwrap()
}
/// min 0, K x = b, x free: the basis of all columns has the kernel K.
fn square(k: &[Vec<Q>], b: &[Q]) -> Lp {
    let e = k.iter().enumerate().flat_map(|(i, r)| r.iter().enumerate().map(move |(j, v)| (i, j, v.clone()))).collect();
    let s: Vec<_> = b.iter().cloned().map(Some).collect();
    Lp::new(vec![z(1); b.len()], e, s.clone(), s, vec![None; b.len()], vec![None; b.len()], &ctl()).unwrap()
}
fn entry_lp() -> Lp {
    std_lp(&[z(-1), z(-1)], &[vec![z(3), z(1)], vec![z(1), z(3)]], &[z(1), z(1)])
}
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn int(&mut self, m: i64) -> i64 {
        (self.next() % (2 * m as u64 + 1)) as i64 - m
    }
}

#[test]
fn the_entry_lp() {
    let lp = entry_lp();
    let BasisVerdict::ProvedOptimal { objective, x, y } = check_basis(&lp, &[Basic, Basic], &[AtUpper, AtUpper], &ctl()).unwrap() else { panic!() };
    assert_eq!(objective, q(-1, 2));
    assert_eq!(x.to_vec(), [q(1, 4), q(1, 4)]);
    assert_eq!(check_pair(&lp, &x.to_vec(), &y.to_vec(), &ctl()).unwrap(), PairVerdict::ProvedOptimal { objective: q(-1, 2) });
    // one pivot away
    let v = check_basis(&lp, &[Basic, AtLower], &[AtUpper, Basic], &ctl()).unwrap();
    assert_eq!(v, BasisVerdict::NotDualFeasible(DualViolation { var: Var::Col(1), multiplier: q(-2, 3) }));
    let v = check_basis(&lp, &[Basic, AtLower], &[Basic, AtUpper], &ctl()).unwrap();
    let BasisVerdict::NotPrimalFeasible { primal, .. } = v else { panic!() };
    assert_eq!(primal, PrimalViolation { var: Var::Row(0), side: Side::Upper, amount: z(2) });
}

#[test]
fn infeasible_by_a_hair_and_value_zero() {
    let e = Q::new(BigInt::one(), BigInt::from(10).pow(30));
    let lp = |lo: Q| Lp::new(vec![z(0)], vec![(0, 0, z(1)), (1, 0, z(1))], vec![Some(lo), None], vec![None, Some(z(1))], vec![None], vec![None], &ctl()).unwrap();
    let y = [z(1), z(-1)];
    assert_eq!(check_farkas(&lp(z(1) + &e), &y, &ctl()).unwrap(), FarkasVerdict::ProvedInfeasible { value: e.clone() });
    assert_eq!(check_farkas(&lp(z(1)), &y, &ctl()).unwrap(), FarkasVerdict::NotPositive { value: z(0) });
    assert!(matches!(check_farkas(&lp(z(1) + &e), &[z(-1), z(1)], &ctl()).unwrap(), FarkasVerdict::InfiniteSide(_)));
    let r = repair(&lp(z(1) + e), &[AtLower], &[Basic, Basic], RepairOptions::default(), &ctl()).unwrap();
    assert!(matches!(r.outcome, Outcome::Infeasible { .. }));
}

#[test]
fn rays() {
    // min -x0, x0 - x1 <= 1, x >= 0
    let lp = std_lp(&[z(-1), z(0)], &[vec![z(1), z(-1)]], &[z(1)]);
    let zero = [z(0), z(0)];
    let ray = |d: [i64; 2]| check_ray(&lp, &zero, &d.map(z), &ctl()).unwrap();
    assert_eq!(ray([1, 1]), RayVerdict::ProvedUnbounded { slope: z(-1) });
    assert_eq!(ray([2, 1]), RayVerdict::NotRecession { var: Var::Row(0), value: z(1) });
    assert_eq!(ray([0, 1]), RayVerdict::NotDescending { slope: z(0) });
    assert_eq!(ray([-1, 0]), RayVerdict::NotRecession { var: Var::Col(0), value: z(-1) });
    assert!(matches!(check_ray(&lp, &[z(-1), z(0)], &[z(1), z(1)], &ctl()).unwrap(), RayVerdict::NotPrimalFeasible(_)));
    let r = repair(&lp, &[AtLower; 2], &[Basic], RepairOptions::default(), &ctl()).unwrap();
    assert!(matches!(r.outcome, Outcome::Unbounded { .. }));
}

#[test]
fn malformed_input_is_an_error() {
    let c = ctl();
    let lp = entry_lp();
    assert!(matches!(check_basis(&lp, &[Basic, Basic], &[Basic, AtUpper], &c), Err(Error::BadStatus(_))));
    assert!(matches!(check_basis(&lp, &[Basic, AtLower], &[AtUpper, AtUpper], &c), Err(Error::BadStatus(_))));
    // the row has no lower bound
    assert!(matches!(check_basis(&lp, &[Basic, Basic], &[AtLower, AtUpper], &c), Err(Error::BadStatus(_))));
    assert!(matches!(check_basis(&lp, &[Basic], &[AtUpper, AtUpper], &c), Err(Error::Shape(_))));
    assert!(matches!(check_basis(&lp, &[Basic; 2], &[AtUpper], &c), Err(Error::Shape(_))));
    assert!(matches!(check_pair(&lp, &[z(0)], &[z(0), z(0)], &c), Err(Error::Shape("x"))));
    assert!(matches!(check_farkas(&lp, &[z(0)], &c), Err(Error::Shape("y"))));
    assert!(matches!(check_ray(&lp, &[z(0), z(0)], &[], &c), Err(Error::Shape("d"))));
    // `repair` reads the statuses itself: too few and too many of each
    for (cols, rows, what) in [(1, 2, "column statuses"), (3, 2, "column statuses"), (2, 1, "row statuses"), (2, 3, "row statuses")] {
        let r = repair(&lp, &vec![AtLower; cols], &vec![Basic; rows], RepairOptions::default(), &c);
        assert!(matches!(r, Err(Error::Shape(w)) if w == what), "{cols} {rows}: {r:?}");
    }
    let fl = FloatLp::new(&lp, &c).unwrap();
    assert!(matches!(safe_bound(&lp, &fl, &[f64::NAN, 0.0], &c), Err(Error::NotANumber("y"))));
    assert!(matches!(safe_bound(&lp, &fl, &[f64::INFINITY, 0.0], &c), Err(Error::NotANumber("y"))));
    assert!(matches!(safe_bound(&lp, &fl, &[0.0], &c), Err(Error::Shape("y"))));
    let none = Lp::new(vec![], vec![], vec![], vec![], vec![], vec![], &c).unwrap();
    assert!(matches!(safe_bound(&lp, &FloatLp::new(&none, &c).unwrap(), &[0.0, 0.0], &c), Err(Error::Shape(_))));

    let inf = f64::INFINITY;
    let make = |a: f64, lo: f64, hi: f64, e: &[(usize, usize)]| {
        let e: Vec<_> = e.iter().map(|&(i, j)| (i, j, a)).collect();
        Lp::from_f64(&[1.0], &e, &[lo], &[hi], &[0.0], &[inf], &ctl())
    };
    assert!(make(1.0, -inf, inf, &[(0, 0)]).is_ok());
    assert!(matches!(make(f64::NAN, 0.0, 1.0, &[(0, 0)]), Err(Error::NotANumber("A"))));
    assert!(matches!(make(inf, 0.0, 1.0, &[(0, 0)]), Err(Error::NotANumber("A"))));
    assert!(matches!(make(1.0, f64::NAN, 1.0, &[(0, 0)]), Err(Error::NotANumber("rl"))));
    assert!(matches!(make(1.0, inf, inf, &[(0, 0)]), Err(Error::NotANumber("rl"))));
    assert!(matches!(make(1.0, 0.0, -inf, &[(0, 0)]), Err(Error::NotANumber("ru"))));
    assert!(matches!(make(1.0, 0.0, 1.0, &[(1, 0)]), Err(Error::Index { row: 1, col: 0 })));
    assert!(matches!(make(1.0, 0.0, 1.0, &[(0, 0), (0, 0)]), Err(Error::Duplicate { row: 0, col: 0 })));
    // rationals that were never normalised
    let raw = |n: i64, d: i64| Q::new_raw(n.into(), d.into());
    assert!(matches!(check_farkas(&lp, &[raw(1, 0), z(0)], &c), Err(Error::BadRational("y"))));
    let y = [raw(2, -8), raw(-3, 12)];
    assert_eq!(check_pair(&lp, &[raw(-2, -8), raw(3, 12)], &y, &c).unwrap(), PairVerdict::ProvedOptimal { objective: q(-1, 2) });
    // (in lowest terms, but over a negative denominator)
    let y = [raw(1, -4), raw(1, -4)];
    assert_eq!(check_pair(&lp, &[raw(-1, -4), raw(-1, -4)], &y, &c).unwrap(), PairVerdict::ProvedOptimal { objective: q(-1, 2) });
    assert_eq!(check_pair(&lp, &[raw(1, -4), z(0)], &y, &c).unwrap(), PairVerdict::NotPrimalFeasible(PrimalViolation { var: Var::Col(0), side: Side::Lower, amount: q(1, 4) }));
    assert!(matches!(Lp::new(vec![raw(0, 0)], vec![], vec![], vec![], vec![None], vec![None], &c), Err(Error::BadRational("c"))));
}

#[test]
fn crossed_bounds() {
    let lp = Lp::from_f64(&[1.0], &[(0, 0, 1.0)], &[2.0], &[1.0], &[0.0], &[1.0], &ctl()).unwrap();
    let r = repair(&lp, &[AtLower], &[Basic], RepairOptions::default(), &ctl()).unwrap();
    assert_eq!(r.outcome, Outcome::CrossedBounds { var: Var::Row(0) });
    for (c, r) in [([Basic], [AtLower]), ([Basic], [AtUpper]), ([AtLower], [Basic])] {
        assert!(matches!(check_basis(&lp, &c, &r, &ctl()).unwrap(), BasisVerdict::NotPrimalFeasible { .. }));
    }
}

/// Solve K x = b through a basis and multiply back here.
fn check_square(k: &[Vec<Q>], b: &[Q]) {
    let n = b.len();
    let lp = square(k, b);
    match basic_solution(&lp, &vec![Basic; n], &vec![AtLower; n], &ctl()).unwrap() {
        BasicSolution::Regular { x, y } => {
            let (x, y) = (x.to_vec(), y.to_vec());
            for i in 0..n {
                assert_eq!((0..n).map(|j| &k[i][j] * &x[j]).sum::<Q>(), b[i]);
                assert_eq!((0..n).map(|j| &k[j][i] * &y[j]).sum::<Q>(), z(1));
            }
        }
        BasicSolution::Singular { null } => {
            assert!(null.iter().any(|v| !v.is_zero()));
            for r in k {
                assert!(r.iter().zip(&null).map(|(a, v)| a * v).sum::<Q>().is_zero());
            }
        }
    }
}

#[test]
fn kernels_dense_sparse_and_singular() {
    let mut r = Rng(7);
    for t in 0..60 {
        let n = 1 + (r.next() % 45) as usize;
        let fill = [2, 10, 100][t % 3];
        let mut k: Vec<Vec<Q>> =
            (0..n).map(|_| (0..n).map(|_| if r.next() % 100 < fill || fill == 2 && r.next() % n as u64 == 0 { q(r.int(9), 1 + (r.next() % 4) as i64) } else { z(0) }).collect()).collect();
        if t % 4 == 1 && n > 3 {
            // rank n - 2 at most
            for j in 0..n {
                k[n - 1][j] = &k[0][j] + &k[1][j];
                k[2][j] = -&k[1][j] / z(3);
            }
            let lp = square(&k, &vec![z(1); n]);
            assert!(matches!(check_basis(&lp, &vec![Basic; n], &vec![AtLower; n], &ctl()).unwrap(), BasisVerdict::Singular { .. }));
        }
        let b: Vec<Q> = (0..n).map(|_| q(r.int(50), 7)).collect();
        check_square(&k, &b);
    }
}

#[test]
fn determinants_divisible_by_the_first_primes() {
    // the lifting primes are the largest below 2^62: a kernel that is singular modulo the first two of them
    let p1 = prev_prime(1 << 62);
    let p2 = prev_prime(p1);
    let big = Q::from_integer(BigInt::from(p1) * BigInt::from(p2));
    let k = vec![vec![z(1), z(1), z(0)], vec![z(1), z(1) + &big, z(0)], vec![z(0), z(2), z(3)]];
    check_square(&k, &[z(1), z(2), z(3)]);
    let lp = square(&k, &[z(1), z(2), z(3)]);
    assert!(!matches!(check_basis(&lp, &[Basic; 3], &[AtLower; 3], &ctl()).unwrap(), BasisVerdict::Singular { .. }));
    // singular over Q, and of smaller rank still modulo these primes
    let k = vec![vec![z(1), z(1), z(2)], vec![z(1), z(1) + &big, z(2) + &big], vec![z(2), z(2) + &big, z(4) + &big]];
    check_square(&k, &[z(1), z(2), z(3)]);
    let lp = square(&k, &[z(1), z(2), z(3)]);
    assert!(matches!(check_basis(&lp, &[Basic; 3], &[AtLower; 3], &ctl()).unwrap(), BasisVerdict::Singular { .. }));
    // repair replaces the dependent column
    // (the third row is the sum of the others: consistent with the right side 3 = 1 + 2, not with 4)
    let r = repair(&lp, &[Basic; 3], &[AtLower; 3], RepairOptions::default(), &ctl()).unwrap();
    assert!(matches!(r.outcome, Outcome::Unbounded { .. }));
    let r = repair(&square(&k, &[z(1), z(2), z(4)]), &[Basic; 3], &[AtLower; 3], RepairOptions::default(), &ctl()).unwrap();
    assert!(matches!(r.outcome, Outcome::Infeasible { .. }));
}

/// The last lifting step must try again without the short numerators: with these data the short ones, taken modulo p^2 for
/// the first prime p, are wrong for one component and make another one fail.
#[test]
fn a_wrong_short_numerator_in_the_last_step() {
    let k = [[-1813409, 1134885, 6856308], [-22279270, 4265620, -4510921], [-6306428, -32565321, 7449012]];
    let b = [538263, -3658912, -12623911];
    let big = |s: &str| s.parse::<BigInt>().unwrap();
    let want = [
        Q::new(big("122423398381276"), big("560885491994783")),
        Q::new(big("2027472179151300390611"), big("5588305758177617135229")),
        Q::new(big("425729683285815103748"), big("5588305758177617135229")),
    ];
    for p in [[0usize, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] {
        for sign in [1, -1] {
            let kp: Vec<Vec<Q>> = p.iter().map(|&i| p.iter().map(|&j| z(sign * k[i][j])).collect()).collect();
            let bp: Vec<Q> = p.iter().map(|&i| z(b[i])).collect();
            check_square(&kp, &bp);
            let BasicSolution::Regular { x, .. } = basic_solution(&square(&kp, &bp), &[Basic; 3], &[AtLower; 3], &ctl()).unwrap() else { panic!() };
            assert_eq!(x.to_vec(), p.iter().map(|&i| &want[i] * z(sign)).collect::<Vec<_>>());
        }
    }
    let k: Vec<Vec<Q>> = k.iter().map(|r| r.iter().map(|&v| z(v)).collect()).collect();
    let e = (0..9).map(|t| (t / 3, t % 3, k[t / 3][t % 3].clone())).collect();
    let s: Vec<_> = b.iter().map(|&v| Some(z(v))).collect();
    let lp = Lp::new(vec![z(0); 3], e, s.clone(), s, vec![None; 3], vec![None; 3], &ctl()).unwrap();
    assert!(matches!(check_basis(&lp, &[Basic; 3], &[AtLower; 3], &ctl()).unwrap(), BasisVerdict::ProvedOptimal { .. }));
    for (c, r) in [([Basic; 3], [AtLower; 3]), ([Zero; 3], [Basic; 3])] {
        let r = repair(&lp, &c, &r, RepairOptions::default(), &ctl()).unwrap();
        assert!(matches!(r.outcome, Outcome::Optimal { .. }));
    }
}

/// x_0 is a long fraction and every row a small multiple of it: turning the rows into reduced fractions is most of the
/// work, and the callback must be asked for each. (The gaps in seconds are in examples/bench.rs.)
#[test]
fn repair_asks_the_callback_for_every_fraction() {
    let d = BigInt::from(3).pow(20_000);
    let x0 = Q::new((BigInt::one() << 31_700) + BigInt::from(2), d);
    let m = 200;
    let e = (0..m).map(|i| (i, 0, z(1 + i as i64))).collect();
    // x_0 rests at its bound; nothing has to be done
    let lp = Lp::new(vec![z(1)], e, vec![Some(z(0)); m], vec![None; m], vec![Some(x0)], vec![None], &ctl()).unwrap();
    let n = Cell::new(0usize);
    let count = || {
        n.set(n.get() + 1);
        false
    };
    let c = Ctl { limits: Limits::default(), cancel: &count };
    assert!(matches!(check_basis(&lp, &[AtLower], &vec![Basic; m], &c).unwrap(), BasisVerdict::ProvedOptimal { .. }));
    let basis = n.replace(0);
    let r = repair(&lp, &[AtLower], &vec![Basic; m], RepairOptions::default(), &c).unwrap();
    assert!(matches!(r.outcome, Outcome::Optimal { .. }) && r.pivots == 0);
    // the rows' activities, their gcds, the pricing, and then check_basis (the feasibility test compares with 0, which is short)
    assert!(n.get() >= basis + 3 * m, "{} {basis}", n.get());

    // a chain x_i + t x_{i+1} = (1 + i)/3 with a long t: long solutions x and y of the kernel
    let k = 30;
    let t = Q::from_integer(BigInt::from(3).pow(400)) / Q::from_integer(BigInt::from(7).pow(140));
    let e = (0..k).flat_map(|i| [(i, i, z(1)), (i, (i + 1) % k, if i + 1 == k { z(0) } else { t.clone() })]).collect();
    let s: Vec<_> = (0..k).map(|i| Some(q(1 + i as i64, 3))).collect();
    let lp = Lp::new(vec![z(1); k], e, s.clone(), s, vec![None; k], vec![None; k], &ctl()).unwrap();
    n.set(0);
    assert!(matches!(check_basis(&lp, &vec![Basic; k], &vec![AtLower; k], &c).unwrap(), BasisVerdict::ProvedOptimal { .. }));
    let basis = n.replace(0);
    let r = repair(&lp, &vec![Basic; k], &vec![AtLower; k], RepairOptions::default(), &c).unwrap();
    assert!(matches!(r.outcome, Outcome::Optimal { .. }) && r.pivots == 0);
    // two factorisations with their solves; besides them the gcds of x, of y and of the activities, and the loops over them
    // (without the questions in one of the three this is 5 k and a few)
    assert!(n.get() >= 2 * basis + 6 * k, "{} {basis}", n.get());
}

#[test]
fn hilbert_kernels() {
    for n in [5, 15, 30] {
        let k: Vec<Vec<Q>> = (0..n).map(|i| (0..n).map(|j| q(1, i + j + 1)).collect()).collect();
        check_square(&k, &(0..n).map(|i| q(i - 2, 3)).collect::<Vec<_>>());
    }
}

#[test]
fn floats_are_taken_exactly() {
    let tiny = f64::from_bits(1);
    for x in [0.0, -0.0, 1.0, 0.1, -1.5e300, f64::MAX, f64::MIN_POSITIVE, tiny, -3.0 * tiny, 2f64.powi(-1022) - tiny, 6.02e23] {
        let v = q_from_f64(x).unwrap();
        assert_eq!(q_to_interval(&v), (x, x));
    }
    assert_eq!(q_from_f64(0.1).unwrap(), Q::new(3602879701896397u64.into(), 36028797018963968u64.into()));
    assert!([f64::NAN, f64::INFINITY, f64::NEG_INFINITY].iter().all(|&x| q_from_f64(x).is_none()));
    // no number at all
    assert_eq!(q_to_interval(&Q::new_raw(z(1).numer().clone(), z(0).numer().clone())), (f64::NEG_INFINITY, f64::INFINITY));
    let mut r = Rng(3);
    let two = |e: i64| if e >= 0 { Q::from_integer(BigInt::one() << (e as usize)) } else { Q::new(BigInt::one(), BigInt::one() << (-e as usize)) };
    for _ in 0..20000 {
        let v = q(r.int(1 << 40), 1 + (r.next() % (1 << 41)) as i64) * two(r.int(1150));
        let (lo, hi) = q_to_interval(&v);
        let ge = |x: f64, s: f64| if x.is_infinite() { x == s * f64::INFINITY } else { (q_from_f64(x).unwrap() - &v) * q(s as i64, 1) >= z(0) };
        assert!(ge(hi, 1.0) && ge(lo, -1.0), "{v}");
        assert!(lo == hi || lo.next_up() == hi, "{v} {lo} {hi}");
    }
}

#[test]
fn safe_bounds() {
    let c = ctl();
    let run = |lp: &Lp, y: &[f64]| safe_bound(lp, &FloatLp::new(lp, &c).unwrap(), y, &c).unwrap();
    // x >= 0 without upper bounds
    let lp = entry_lp();
    let b = run(&lp, &[-0.25, -0.25]);
    assert!(b.lower <= -0.5 && b.lower > -0.5 - 1e-15 && b.missing.is_none());
    let b = run(&lp, &[-0.25, -0.25 + 1e-17]);
    assert_eq!(b.lower, run(&lp, &[-0.25, -0.25]).lower); // (the sum rounds to -0.25)
    let b = run(&lp, &[-0.25, -0.2499999]);
    assert_eq!((b.lower, b.missing), (f64::NEG_INFINITY, Some((0, Side::Upper))));
    // a positive multiplier of a row without lower bound is dropped
    assert_eq!(run(&lp, &[5.0, -1.0]).projected, 1);
    let lp = Lp::from_f64(&[1.0], &[(0, 0, 1e308)], &[-1e308], &[1e308], &[-1e308], &[1e308], &c).unwrap();
    for y in [1e308, -1e308, 5e-324] {
        assert!(run(&lp, &[y]).lower <= -1e308);
    }
}

#[test]
fn float_data_belong_to_one_lp() {
    let c = ctl();
    // min -x, x <= u, 0 <= x <= 10: the same shape for every u
    let make = |u: f64| Lp::from_f64(&[-1.0], &[(0, 0, 1.0)], &[f64::NEG_INFINITY], &[u], &[0.0], &[10.0], &c).unwrap();
    let (one, two) = (make(1.0), make(2.0));
    let fl = FloatLp::new(&one, &c).unwrap();
    assert!(safe_bound(&one, &fl, &[-1.0], &c).unwrap().lower <= -1.0);
    assert!(safe_bound(&one.clone(), &fl.clone(), &[-1.0], &c).is_ok());
    assert!(matches!(safe_bound(&two, &fl, &[-1.0], &c), Err(Error::Shape("float data of another LP"))));
    let b = safe_bound(&two, &FloatLp::new(&two, &c).unwrap(), &[-1.0], &c).unwrap();
    assert!(b.lower <= -2.0 && b.lower > -2.0 - 1e-14);
}

#[test]
fn a_float_sum_that_overflows() {
    // D(y) is finite, but the terms are over the float range: -infinity without a missing column
    let c = ctl();
    let lp = Lp::from_f64(&[0.0], &[(0, 0, 1e308)], &[-1e308], &[1e308], &[-1e308], &[1e308], &c).unwrap();
    let b = safe_bound(&lp, &FloatLp::new(&lp, &c).unwrap(), &[1e308], &c).unwrap();
    assert_eq!((b.lower, b.missing), (f64::NEG_INFINITY, None));
}

#[test]
fn limits_and_cancellation() {
    let lp = entry_lp();
    let mut small = ctl();
    small.limits = Limits { max_bits: 100 };
    assert!(matches!(check_basis(&lp, &[Basic; 2], &[AtUpper; 2], &small), Err(Error::TooLarge(_))));

    let mut r = Rng(11);
    let n = 40;
    let a: Vec<Vec<Q>> = (0..n).map(|_| (0..n).map(|_| z(1 + r.int(50).abs())).collect()).collect();
    let lp = std_lp(&vec![z(-1); n], &a, &vec![z(100); n]);
    let opts = RepairOptions::default();
    let Outcome::Optimal { cols, rows, .. } = repair(&lp, &vec![AtLower; n], &vec![Basic; n], opts, &ctl()).unwrap().outcome else { panic!() };
    for stop in [0usize, 1, 5, 50, 90] {
        let left = Cell::new(stop);
        let cancel = || left.replace(left.get().saturating_sub(1)) == 0;
        let c = Ctl { limits: Limits::default(), cancel: &cancel };
        assert_eq!(check_basis(&lp, &cols, &rows, &c), Err(Error::Cancelled), "{stop}");
        left.set(stop);
        assert_eq!(repair(&lp, &vec![AtLower; n], &vec![Basic; n], opts, &c), Err(Error::Cancelled));
        assert_eq!(left.get(), 0);
    }
    let r = repair(&lp, &vec![AtLower; n], &vec![Basic; n], RepairOptions { max_pivots: 1, bland_after: 0 }, &ctl()).unwrap();
    assert!(matches!(r.outcome, Outcome::PivotLimit { .. }) && r.pivots == 1);
}

#[test]
fn many_denominators() {
    // right sides over 400 different primes: no small common denominator
    let n = 400;
    let mut p = 1 << 20;
    let b: Vec<Q> = (0..n)
        .map(|_| {
            p = prev_prime(p);
            Q::new(BigInt::one(), BigInt::from(p))
        })
        .collect();
    let e = (0..n).flat_map(|i| [(i, i, z(1)), (i, (i + 1) % n, z(if i + 1 == n { 1 } else { 0 }))]).collect();
    let s: Vec<_> = b.iter().cloned().map(Some).collect();
    let lp = Lp::new(b.clone(), e, s.clone(), s, vec![Some(z(-1)); n], vec![Some(z(1)); n], &ctl()).unwrap();
    let BasisVerdict::ProvedOptimal { objective, x, y } = check_basis(&lp, &vec![Basic; n], &vec![AtLower; n], &ctl()).unwrap() else { panic!() };
    assert_eq!(check_pair(&lp, &x.to_vec(), &y.to_vec(), &ctl()).unwrap(), PairVerdict::ProvedOptimal { objective });
}

#[test]
fn fuzz_never_panics() {
    let mut r = Rng(99);
    for _ in 0..3000 {
        let (m, n) = ((r.next() % 4) as usize, (r.next() % 5) as usize);
        let f = |r: &mut Rng| [0.0, 1.0, -1.0, 1e300, -1e-300, 5e-324, f64::INFINITY, f64::NEG_INFINITY, f64::NAN, 0.1][(r.next() % 13).min(9) as usize % 10];
        let g = |r: &mut Rng| [0.0, 1.0, -2.0, 1e300, -1e-300, 5e-324, 0.1][(r.next() % 7) as usize];
        let v = |r: &mut Rng, k: usize| (0..k).map(|_| if r.next() % 9 == 0 { f(r) } else { g(r) }).collect::<Vec<f64>>();
        let e: Vec<_> = (0..r.next() % 9).map(|_| ((r.next() % 4) as usize, (r.next() % 5) as usize, g(&mut r))).collect();
        let c: Vec<f64> = (0..n).map(|_| g(&mut r)).collect();
        let (a, b, d, w) = (v(&mut r, m), v(&mut r, m), v(&mut r, n), v(&mut r, n));
        let Ok(lp) = Lp::from_f64(&c, &e, &a, &b, &d, &w, &ctl()) else { continue };
        let st = |r: &mut Rng, k: usize| (0..k).map(|_| [Basic, Basic, AtLower, AtUpper, Zero][(r.next() % 5) as usize]).collect::<Vec<_>>();
        let (cs, rs) = (st(&mut r, n), st(&mut r, m));
        let _ = check_basis(&lp, &cs, &rs, &ctl());
        if let Ok(a) = repair(&lp, &cs, &rs, RepairOptions { max_pivots: 200, bland_after: 3 }, &ctl()) {
            assert!(!matches!(a.outcome, Outcome::PivotLimit { .. }));
        }
        let y: Vec<Q> = (0..m).map(|_| q_from_f64(g(&mut r)).unwrap()).collect();
        let x: Vec<Q> = (0..n).map(|_| q_from_f64(g(&mut r)).unwrap()).collect();
        for res in [check_pair(&lp, &x, &y, &ctl()).err(), check_farkas(&lp, &y, &ctl()).err(), check_ray(&lp, &x, &x, &ctl()).err(), exact_bound(&lp, &y, &ctl()).err()] {
            assert_eq!(res, None);
        }
        assert!(safe_bound(&lp, &FloatLp::new(&lp, &ctl()).unwrap(), &v(&mut r, m), &ctl()).is_ok_and(|b| !b.lower.is_nan()) || m > 0);
    }
}
