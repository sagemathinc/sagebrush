//! Fixed numbers for every public function and every output field. The numbers of `fixed.txt` come from check/fixed.py
//! (fractions, from a list of all bases; the first program is the textbook case with its published answers). They are
//! compared exactly in `Rat` and to 1e-14 in `f64`. The other tests name the source of their numbers.
use nu_lp_ranging::*;
use sagebrush_bigint::{BigInt, BigRational};
use Status::{Basic as B, Lower as L, Upper as U};

trait Text: Scalar {
    const F64: bool;
    fn read(s: &str) -> Self;
    fn same(&self, right: &str) -> bool;
}
impl Text for Rat {
    const F64: bool = false;
    fn read(s: &str) -> Rat {
        Rat::parse(s).unwrap()
    }
    fn same(&self, right: &str) -> bool {
        self.to_string() == right
    }
}
impl Text for f64 {
    const F64: bool = true;
    fn read(s: &str) -> f64 {
        Rat::parse(s).unwrap().to_f64()
    }
    fn same(&self, right: &str) -> bool {
        let x = f64::read(right);
        (self - x).abs() <= 1e-14 * x.abs()
    }
}

fn var(s: &str) -> Var {
    let k = s[1..].parse().unwrap();
    if s.starts_with('c') {
        Var::Col(k)
    } else {
        Var::Row(k)
    }
}
fn side(s: &str) -> Side {
    match s {
        "L" => Side::Lower,
        "U" => Side::Upper,
        "B" => Side::Both,
        _ => panic!("{s}"),
    }
}
fn param(s: &str) -> Param {
    match s.split(':').collect::<Vec<_>>()[..] {
        ["cost", j] => Param::Cost(j.parse().unwrap()),
        ["side", v, s] => Param::Side(var(v), side(s)),
        _ => panic!("{s}"),
    }
}
fn basis(s: &str, n: usize) -> Basis {
    let one = |c| match c {
        'B' => B,
        'L' => L,
        'U' => U,
        'F' => Status::Free,
        _ => panic!("{s}"),
    };
    let mut cols: Vec<Status> = s.chars().map(one).collect();
    Basis { rows: cols.split_off(n), cols }
}
fn exts<T: Text>(line: &str) -> Vec<Ext<T>> {
    let one = |s| match s {
        "inf" => Ext::PosInf,
        "-inf" => Ext::NegInf,
        s => Ext::Fin(T::read(s)),
    };
    line.split_whitespace().map(one).collect()
}
fn nums<T: Text>(words: &[&str]) -> Vec<T> {
    words.iter().map(|s| T::read(s)).collect()
}
fn same_ext<T: Text>(a: &Ext<T>, right: &str) -> bool {
    match a {
        Ext::PosInf => right == "inf",
        Ext::NegInf => right == "-inf",
        Ext::Fin(x) => !right.contains("inf") && x.same(right),
    }
}
/// `right` is "name=a,b,c"
fn same_list<T: Text>(a: &[T], right: &str) -> bool {
    let v: Vec<&str> = right.split_once('=').unwrap().1.split(',').filter(|s| !s.is_empty()).collect();
    a.len() == v.len() && a.iter().zip(v).all(|(a, s)| a.same(s))
}
fn same_var(a: Option<Var>, right: &str) -> bool {
    a == (right != "-").then(|| var(right))
}
fn same_end<T: Text>(e: &End<T>, w: &[&str]) -> bool {
    let block = match w[2] {
        "-" => Block::Nothing,
        "x" => Block::Crossing,
        v => Block::Var(var(v)),
    };
    same_ext(&e.value, w[0]) && same_ext(&e.objective, w[1]) && e.block == block && same_var(e.enter, w[3]) && same_var(e.leave, w[4])
}
fn curve_end(s: &str) -> CurveEnd {
    match s {
        "Reached" => CurveEnd::Reached,
        "Infeasible" => CurveEnd::Infeasible,
        "Unbounded" => CurveEnd::Unbounded,
        _ => panic!("{s}"),
    }
}

fn compare<T: Text>(text: &str) -> usize {
    let mut lines = text.lines().filter(|l| !l.starts_with('#')).peekable();
    let mut compared = 0;
    while let Some(head) = lines.next() {
        let size: Vec<usize> = head.strip_prefix("lp ").unwrap().split(' ').map(|s| s.parse().unwrap()).collect();
        let (n, m) = (size[0], size[1]);
        let mut row = || lines.next().unwrap();
        let c = nums::<T>(&row().split_whitespace().collect::<Vec<_>>());
        let a: Vec<Vec<T>> = (0..m).map(|_| nums(&row().split_whitespace().collect::<Vec<_>>())).collect();
        let (l, u, rl, ru) = (exts(row()), exts(row()), exts(row()), exts(row()));
        let lp = Lp::dense(c, &a, rl, ru, l, u).unwrap();
        let r = Ranging::new(&lp, &basis(row(), n), Options::default(), &never).unwrap();
        assert_eq!(row(), "all");
        assert!(!r.doubtful());
        let mut requests = vec![];
        while !lines.peek().unwrap().starts_with('=') {
            requests.push(lines.next().unwrap());
        }
        let mut requests = requests.into_iter();
        loop {
            let line = lines.next().unwrap();
            if line == "end" {
                break;
            }
            compared += 1;
            let w: Vec<&str> = line.split(' ').skip(1).collect();
            let ok = match w[0] {
                "obj" => {
                    r.objective().same(w[1])
                        && same_list(r.x(), w[2])
                        && same_list(r.y(), w[3])
                        && same_list(r.reduced_costs(), w[4])
                        && same_list(r.activity(), w[5])
                        && r.basis() == basis(&w[6]["basis=".len()..], n)
                }
                "unique" => {
                    let q = r.unique().unwrap();
                    (q.primal.to_string(), q.dual.to_string(), q.doubtful) == (w[1].into(), w[2].into(), false)
                }
                "range" => {
                    let p = param(w[1]);
                    let g = match p {
                        Param::Cost(j) => r.cost(j),
                        Param::Side(v, s) => r.side(v, s),
                    }
                    .unwrap();
                    let d = r.derivatives(p).unwrap();
                    same_ext(&g.current, w[2])
                        && same_end(&g.lo, &w[3..8])
                        && same_end(&g.hi, &w[8..13])
                        && g.slope.same(w[13])
                        && same_ext(&d.left, w[14])
                        && same_ext(&d.right, w[15])
                        && d.two_sided.to_string() == w[16]
                        && !g.doubtful
                        && !d.doubtful
                }
                "hundred" => {
                    let q: Vec<&str> = requests.next().unwrap().split_whitespace().skip(2).collect();
                    let q: Vec<(Param, T)> = q.chunks(2).map(|c| (param(c[0]), T::read(c[1]))).collect();
                    match r.hundred_percent(&q) {
                        Err(e) => w[1] == "refused" && matches!(e, Error::BadRequest(_)),
                        // a sum of 1 is marked in f64
                        Ok(h) => same_ext(&h.cost, w[1]) && same_ext(&h.sides, w[2]) && h.within.to_string() == w[3] && h.doubtful == (T::F64 && w[1..3].contains(&"1")),
                    }
                }
                "curve" => {
                    let q: Vec<&str> = requests.next().unwrap().split_whitespace().collect();
                    let (t0, t1) = (T::read(q[1]), T::read(q[2]));
                    let c = if q[0] == "costs" {
                        r.param_cost(&nums(&q[3..]), &t0, &t1, true)
                    } else {
                        let mv: Vec<_> = q[4..].chunks(3).map(|c| (var(c[0]), side(c[1]), T::read(c[2]))).collect();
                        r.param_sides(&mv, &t0, &t1, true)
                    }
                    .unwrap();
                    let mut ok = (c.left, c.right, c.doubtful) == (curve_end(w[1]), curve_end(w[2]), false);
                    ok &= same_list(&c.t, w[3]) && same_list(&c.f, w[4]) && same_list(&c.slope, w[5]);
                    if lines.peek().unwrap().starts_with("= legs") {
                        let legs: Vec<&str> = lines.next().unwrap().split(' ').skip(2).collect();
                        ok &= c.legs.len() * 3 == legs.len();
                        ok &= c.legs.iter().zip(legs.chunks(3)).all(|(l, w)| l.from.same(w[0]) && l.to.same(w[1]) && l.basis == basis(w[2], n));
                    }
                    ok
                }
                x => panic!("{x}"),
            };
            assert!(ok, "{line}");
        }
    }
    compared
}

#[test]
fn exact_answers() {
    assert_eq!(compare::<Rat>(include_str!("fixed.txt")), LINES);
}

#[test]
fn f64_answers() {
    assert_eq!(compare::<f64>(include_str!("fixed.txt")), LINES);
}
const LINES: usize = 458;

const INF: f64 = f64::INFINITY;

fn small(c: &[f64], a: &[&[f64]], rows: (&[f64], &[f64]), cols: (&[f64], &[f64])) -> Lp<f64> {
    let e = |v: &[f64]| v.iter().map(|x| if x.is_finite() { Ext::Fin(*x) } else if *x > 0.0 { Ext::PosInf } else { Ext::NegInf }).collect::<Vec<_>>();
    let a: Vec<Vec<f64>> = a.iter().map(|r| r.to_vec()).collect();
    Lp::dense(c.to_vec(), &a, e(rows.0), e(rows.1), e(cols.0), e(cols.1)).unwrap()
}

/// The textbook case: values as published (entry.json).
fn textbook() -> (Lp<f64>, Basis) {
    let lp = small(&[-3., -5.], &[&[1., 0.], &[0., 2.], &[3., 2.]], (&[-INF; 3], &[4., 12., 18.]), (&[0.; 2], &[INF; 2]));
    (lp, basis("BBBUU", 2))
}

/// `Options::exchange` leaves out the partners and nothing else; `keep_bases` the bases.
#[test]
fn options_that_leave_something_out() {
    let (lp, b) = textbook();
    let o = Options { exchange: false, ..Options::default() };
    let r = Ranging::new(&lp, &b, o, &never).unwrap();
    let c = r.cost(0).unwrap();
    let end = |v: f64, f: f64, k| End { value: Ext::Fin(v), objective: Ext::Fin(f), block: Block::Var(Var::Row(k)), enter: None, leave: None };
    assert_eq!(c, Range { current: Ext::Fin(-3.), lo: end(-7.5, -45., 1), hi: end(0., -30., 2), slope: 2., doubtful: false });
    let s = r.side(Var::Row(1), Side::Upper).unwrap();
    let hi = End { block: Block::Var(Var::Col(0)), ..end(18., -45., 0) };
    assert_eq!(s, Range { current: Ext::Fin(12.), lo: end(6., -27., 0), hi, slope: -1.5, doubtful: false });
    let c = r.param_cost(&[-1., 0.], &0., &10., false).unwrap();
    let right = Curve { t: vec![0., 4.5, 10.], f: vec![-36., -45., -67.], slope: vec![-2., -4.], left: CurveEnd::Reached, right: CurveEnd::Reached, legs: vec![], doubtful: false };
    assert_eq!(c, right);
    let o = Options::default();
    assert_eq!((o.primal_tol, o.dual_tol, o.exchange, o.max_pivots, o.max_fill), (1e-9, 1e-9, true, usize::MAX, usize::MAX));
}

/// The tolerances: 6 + 1e-5 with a largest term of 12 to 24 is beyond a bound of 6 by about 4e-7 to 8e-7 of the scale.
#[test]
fn tolerances() {
    let (mut lp, b) = textbook();
    let run = |lp: &Lp<f64>, primal_tol, dual_tol| {
        let o = Options { primal_tol, dual_tol, ..Options::default() };
        Ranging::new(lp, &b, o, &never).map(|r| r.doubtful())
    };
    lp.u[1] = Ext::Fin(6. - 1e-5);
    assert_eq!(run(&lp, 1e-9, 1e-2), Err(Error::PrimalInfeasible(Var::Col(1), Side::Upper)));
    assert_eq!(run(&lp, 1e-7, 1e-2), Err(Error::PrimalInfeasible(Var::Col(1), Side::Upper)));
    assert_eq!(run(&lp, 1e-5, 1e-9), Ok(true));
    let (mut lp, _) = textbook();
    // the price of row 1 is (c1 + 2) / 2 = 5e-6, from terms of about 1
    lp.c[1] = -2. + 1e-5;
    assert_eq!(run(&lp, 1e-2, 1e-9), Err(Error::DualInfeasible(Var::Row(1))));
    assert_eq!(run(&lp, 1e-2, 1e-7), Err(Error::DualInfeasible(Var::Row(1))));
    assert_eq!(run(&lp, 1e-9, 1e-4), Ok(true));
    // exact mode has none
    let o = Options { primal_tol: 0.5, dual_tol: 0.5, ..Options::default() };
    assert_eq!(Ranging::new(&lp.to_exact().unwrap(), &b, o, &never).err(), Some(Error::DualInfeasible(Var::Row(1))));
    for t in [1.0, -1e-9, f64::NAN] {
        assert!(matches!(run(&lp, t, 0.), Err(Error::BadRequest(_))) && matches!(run(&lp, 0., t), Err(Error::BadRequest(_))));
    }
}

/// Entries of the tableau that lost 12 digits of about 30 are marked: B^-1 (K + 1, 1) = (1, 1) for B = (1 K; 0 1).
#[test]
fn a_blurred_entry_is_marked() {
    let run = |k: f64| {
        let lp = small(&[0., 0., 1.], &[&[1., k, k + 1.], &[0., 1., 1.]], (&[0.; 2], &[INF; 2]), (&[-5., -5., 0.], &[INF; 3]));
        let r = Ranging::new(&lp, &basis("BBLLL", 3), Options { exchange: false, ..Options::default() }, &never).unwrap();
        assert!(!r.doubtful());
        let g = r.side(Var::Col(2), Side::Lower).unwrap();
        assert_eq!((g.lo.value, g.hi.value, g.slope), (Ext::NegInf, Ext::Fin(5.), 1.));
        g.doubtful
    };
    assert_eq!([1e10, 1e11, 2e12, 1e13].map(run), [false, false, true, true]);
}

/// Numbers outside 1e-60 .. 1e60 in the data or a request are marked.
#[test]
fn extreme_numbers_are_marked() {
    let run = |c: f64, d: f64| {
        let lp = small(&[c], &[], (&[], &[]), (&[1.], &[2.]));
        let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
        let h = r.hundred_percent(&[(Param::Cost(0), d)]).unwrap();
        (r.doubtful(), h.doubtful, r.param_cost(&[d], &0., &1., false).unwrap().doubtful)
    };
    assert_eq!(run(2e-60, 1.), (false, false, false));
    assert_eq!(run(5e-61, 1.), (true, true, true));
    assert_eq!(run(5e59, 5e59), (false, false, false));
    assert_eq!(run(2e60, 1.), (true, true, true));
    assert_eq!(run(1., 2e60), (false, true, true));
}

/// f64 marks a sum of the 100 percent rule within 1e-12 of 1.
#[test]
fn sums_near_one_are_marked() {
    let (lp, b) = textbook();
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    let run = |d: f64| {
        let h = r.hundred_percent(&[(Param::Side(Var::Row(2), Side::Upper), 6. * (1. + d))]).unwrap();
        (h.within, h.doubtful)
    };
    assert_eq!([-3e-12, -5e-13, 5e-13, 3e-12].map(run), [(true, false), (true, true), (false, true), (false, false)]);
}

/// Rational numbers: values worked out by hand or, for the f64 ones, from the definition of the format.
#[test]
fn rational_numbers() {
    let q = |a, b| Rat::new(a, b).unwrap();
    assert_eq!((q(6, -4).to_string(), format!("{:?}", q(6, 3))), ("-3/2".into(), "2".into()));
    assert_eq!((Rat::new(1, 0), Rat::int(-7), Rat::zero(), Rat::one()), (None, q(-7, 1), q(0, 5), q(3, 3)));
    let (a, b) = (q(3, 4), q(-5, 6));
    assert_eq!((a.add(&b), a.sub(&b), a.mul(&b), a.div(&b), a.neg()), (q(-1, 12), q(19, 12), q(-5, 8), q(-9, 10), q(-3, 4)));
    assert_eq!((a.sub_mul(&b, &a), a.compare(&b), b.sgn(), a.div(&Rat::zero())), (q(11, 8), std::cmp::Ordering::Greater, -1, Rat::zero()));
    assert_eq!((b.mag(), b.is_zero(), b.is_finite(), Rat::noise(1.0), Rat::losses(), Rat::EXACT), (5.0 / 6.0, false, true, Rat::zero(), 0, true));
    // 2^64 + 1 over 3 is not reduced to 64 bits
    let big = Rat::parse("18446744073709551617/3").unwrap();
    assert_eq!(big.mul(&Rat::int(3)).sub(&Rat::int(1)).to_string(), "18446744073709551616");
    assert_eq!((Rat::from_big(&big.to_big()), big.to_f64()), (Some(big.clone()), 6148914691236517205.0));
    assert_eq!((big.sgn(), big.neg().sgn(), big.compare(&big.neg())), (1, -1, std::cmp::Ordering::Greater));
    // 0.1 = 3602879701896397 / 2^55
    assert_eq!(Rat::from_f64(0.1), Some(q(3602879701896397, 1 << 55)));
    assert_eq!((Rat::from_f64(-6.0), Rat::from_f64(0.0), Rat::from_f64(INF)), (Some(Rat::int(-6)), Some(Rat::zero()), None));
    assert_eq!((q(1, 8).to_f64(), Rat::parse("7/2/3"), Rat::parse("-7/2")), (0.125, None, Some(q(-7, 2))));
    assert_eq!((Rat::down(&a.up()), a.clone()), (a.clone(), a));
}

/// The numbers inside the f64 mode. 1/3 = 0.333.. - and its second part, as fractions: 6004799503160661 / 2^54 + 2^-54 / 3.
#[test]
fn double_double_numbers() {
    let (one, three) = (1f64.up(), 3f64.up());
    let third = one.div(&three);
    // what is left of 1/3 after its first part: 2^-54 / 3 = 1.850371707708594e-17 (exact fraction, rounded)
    let rest = third.sub(&f64::down(&third).up());
    assert!((f64::down(&rest) / 1.850371707708594e-17 - 1.0).abs() < 1e-15);
    // (1 + 2^-30)^2 - 1 - 2^-29 = 2^-60
    let e = 2f64.powi(-30);
    let x = one.add(&e.up());
    assert_eq!(f64::down(&x.mul(&x).sub(&one).sub(&(2. * e).up())), 2f64.powi(-60));
    assert_eq!((f64::down(&one.sub_mul(&x, &one)), f64::down(&three.neg()), three.mag(), three.neg().sgn()), (-e, -3., 3., -1));
    assert_eq!((three.compare(&one), one.is_zero(), one.is_finite(), 0f64.up().is_zero()), (std::cmp::Ordering::Greater, false, true, true));
    assert_eq!(f64::down(&0f64.up().neg()).to_bits(), 0);
}

/// Data that do not fit are refused: one of the two row sides too short, a row index equal to the number of rows, a cost index equal to the
/// number of columns, which is no variable of the program; and a fraction over 0.
#[test]
fn data_that_do_not_fit() {
    let (lp, basis) = textbook();
    let new = |lp: &Lp<f64>| Ranging::new(lp, &basis, Options::default(), &never).err();
    let cut = |v: &[Ext<f64>]| v[..2].to_vec();
    assert!(matches!(new(&Lp { rl: cut(&lp.rl), ..lp.clone() }), Some(Error::Dimension(_))));
    assert!(matches!(new(&Lp { ru: cut(&lp.ru), ..lp.clone() }), Some(Error::Dimension(_))));
    assert_eq!(new(&Lp { idx: vec![0, 3, 1, 2], ..lp.clone() }), Some(Error::BadIndex));
    let r = Ranging::new(&lp, &basis, Options::default(), &never).unwrap();
    assert_eq!(r.derivatives(Param::Cost(2)).err(), Some(Error::BadIndex));
    let one = BigInt::from(1);
    assert_eq!(Rat::from_big(&BigRational::new_raw(one, BigInt::from(0))), None);
}

/// Small things of the programs and errors.
#[test]
fn programs_and_errors() {
    let (lp, _) = textbook();
    assert_eq!((lp.rows, &lp.ptr, &lp.idx, &lp.val), (3, &vec![0, 2, 4], &vec![0, 2, 1, 2], &vec![1., 3., 2., 2.]));
    let ex = lp.to_exact().unwrap();
    assert_eq!((ex.rows, &ex.c, &ex.val[1], &ex.idx), (3, &vec![Rat::int(-3), Rat::int(-5)], &Rat::int(3), &lp.idx));
    assert_eq!((&ex.rl[0], &ex.ru[2], &ex.l[1], &ex.u[0]), (&Ext::NegInf, &Ext::Fin(Rat::int(18)), &Ext::Fin(Rat::int(0)), &Ext::PosInf));
    assert!(matches!(Lp::dense(vec![1.], &[vec![1., 2.]], vec![], vec![], vec![], vec![]).err(), Some(Error::Dimension(_))));
    assert_eq!((Ext::from(2.).fin(), Ext::<f64>::PosInf.fin(), never()), (Some(&2.), None, false));
    for (e, s) in [
        (Error::Dimension("x"), "dimension mismatch: x"),
        (Error::BadIndex, "an index is out of range or repeated"),
        (Error::BadNumber, "a number is NaN or infinite"),
        (Error::BadBounds(Var::Col(1)), "the bounds of Col(1) are not in order"),
        (Error::BasisSize { basic: 2, rows: 3 }, "2 basic variables for 3 rows"),
        (Error::BadStatus(Var::Row(0)), "the status of Row(0) does not fit its bounds"),
        (Error::Singular, "the basis matrix is singular (f64: or too near to it)"),
        (Error::PrimalInfeasible(Var::Row(2), Side::Upper), "basis not optimal: Row(2) violates its bound (Upper)"),
        (Error::DualInfeasible(Var::Col(0)), "basis not optimal: the reduced cost of Col(0) has the wrong sign"),
        (Error::BadRequest("x"), "bad request: x"),
        (Error::Overflow, "floating point overflow or underflow"),
        (Error::TooLarge, "the size limit is exceeded"),
        (Error::PivotLimit, "the pivot limit is reached (f64: or rounding stops the progress)"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}

/// The example of SPEC.md, section 5, for what f64 mode cannot see: a price of -2^-104 beside terms of size 1. Exact mode
/// sees it. (Values: by hand.)
#[test]
fn a_price_below_the_resolution() {
    let e = f64::EPSILON;
    let lp = small(&[1. + e, 1. + 2. * e], &[&[1., 1. + e]], (&[1.], &[1.]), (&[0.; 2], &[5., 0.25]));
    let ex = lp.to_exact().unwrap();
    let (low, high) = (basis("BLL", 2), basis("BUL", 2));
    assert_eq!(Ranging::new(&ex, &low, Options::default(), &never).err(), Some(Error::DualInfeasible(Var::Col(1))));
    assert!(Ranging::new(&lp, &low, Options::default(), &never).is_ok());
    let r = Ranging::new(&ex, &high, Options::default(), &never).unwrap();
    let price = Rat::from_f64(-2f64.powi(-104)).unwrap();
    let quarter = Ext::Fin(Rat::new(1, 4).unwrap());
    let d = r.derivatives(Param::Cost(1)).unwrap();
    assert_eq!((&r.reduced_costs()[1], r.unique().unwrap().primal, d.left, d.right), (&price, true, quarter.clone(), quarter));
    let r = Ranging::new(&lp, &high, Options::default(), &never).unwrap();
    let d = r.derivatives(Param::Cost(1)).unwrap();
    assert_eq!((r.unique().unwrap().primal, d.left, d.right), (false, Ext::Fin(0.25), Ext::Fin(0.)));
}

/// Curves cut within 1e-12 of a breakpoint or of the end of the finite part, on both sides of t = 0. By hand: with cost 1 - 3 t
/// and 1 <= x <= 2, f = 1 - 3 t up to t = 1/3 and 2 - 6 t from there; the bounds 3 t <= x <= 1 cross at t = 1/3.
#[test]
fn curves_cut_near_a_breakpoint() {
    let near = |v: &[f64], w: &[f64]| v.len() == w.len() && v.iter().zip(w).all(|(v, w)| (v - w).abs() < 1e-11);
    let third = 1.0 / 3.0; // below 1/3 by 2^-54 / 3
    for s in [1.0, -1.0] {
        let order = |v: &[f64]| if s > 0.0 { v.to_vec() } else { v.iter().rev().copied().collect::<Vec<_>>() };
        let lp = small(&[1.], &[], (&[], &[]), (&[1.], &[2.]));
        let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
        // from `cut` to `end`, seen from t = 0
        let run = |cut: f64, end: f64, t: &[f64], f: &[f64], slope: &[f64], st: &str| {
            let ask = order(&[s * cut, s * end]);
            let c = r.param_cost(&[-3. * s], &ask[0], &ask[1], true).unwrap();
            let signed = |v: &[f64]| order(&v.iter().map(|x| s * x).collect::<Vec<_>>());
            assert!(near(&c.t, &signed(t)) && near(&c.f, &order(f)) && near(&c.slope, &signed(slope)), "{c:?}");
            assert_eq!((c.t[0], *c.t.last().unwrap(), c.left, c.right), (ask[0], ask[1], CurveEnd::Reached, CurveEnd::Reached));
            assert_eq!((c.legs[0].from, c.legs.last().unwrap().to), (ask[0], ask[1]));
            let names: Vec<Basis> = c.legs.iter().map(|l| l.basis.clone()).collect();
            let right = if s > 0.0 { st.to_string() } else { st.chars().rev().collect() };
            assert_eq!(names, right.chars().map(|x| basis(&x.to_string(), 1)).collect::<Vec<_>>());
            c.doubtful
        };
        assert!(run(third, 1., &[third, 1.], &[0., -4.], &[-6.], "U"));
        assert!(run(third * (1. - 5e-13), 1., &[third, 1.], &[0., -4.], &[-6.], "U"));
        assert!(!run(third * (1. - 2e-12), 1., &[third, third, 1.], &[0., 0., -4.], &[-3., -6.], "LU"));
        assert!(!run(third * (1. + 5e-13), 1., &[third, 1.], &[0., -4.], &[-6.], "U"));
        // the request itself is that short
        assert!(!run(0.25, 0.25 * (1. + 1e-14), &[0.25, 0.25], &[0.25, 0.25], &[-3.], "L"));

        let lp = small(&[1.], &[], (&[], &[]), (&[0.], &[1.]));
        let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
        let run = |cut: f64| {
            let ask = order(&[s * cut, s]);
            let c = r.param_sides(&[(Var::Col(0), Side::Lower, 3. * s)], &ask[0], &ask[1], true).unwrap();
            let ends = if s > 0.0 { (c.left, c.right) } else { (c.right, c.left) };
            assert_eq!((c.slope.len(), ends.1), (0, CurveEnd::Infeasible));
            assert!(c.t.iter().all(|t| *t == s * cut) && c.f.iter().all(|f| (f - 1.).abs() < 1e-11));
            assert_eq!(c.legs, c.t.iter().map(|t| Leg { from: *t, to: *t, basis: basis("L", 1) }).collect::<Vec<_>>());
            (c.t.len(), ends.0 == CurveEnd::Reached, c.doubtful)
        };
        assert_eq!([third * (1. - 5e-13), third, third * (1. + 5e-13), third * (1. + 2e-12)].map(run), [(1, true, true), (1, true, true), (1, true, true), (0, false, false)]);

        // up to just before, or just after, the crossing at 1/3; there f = 3 t
        let run = |cut: f64| {
            let ask = order(&[0., s * cut]);
            let c = r.param_sides(&[(Var::Col(0), Side::Lower, 3. * s)], &ask[0], &ask[1], false).unwrap();
            assert!(near(&c.t, &ask) && near(&c.f, &order(&[0., 3. * cut])) && near(&c.slope, &[3. * s]), "{c:?}");
            assert_eq!((c.left, c.right), (CurveEnd::Reached, CurveEnd::Reached));
            c.doubtful
        };
        assert_eq!([1. - 2e-12, 1. - 5e-13, 1., 1. + 5e-13].map(|e| run(third * e)), [false, true, true, true]);

        // x0 as at first, and x1 >= 0 with cost 1 - 3/2 t: unbounded after t = 2/3, where f = 2 - 6 t = -2 and x0 is at 2
        let lp = small(&[1., 1.], &[], (&[], &[]), (&[1., 0.], &[2., INF]));
        let r = Ranging::new(&lp, &basis("LL", 2), Options::default(), &never).unwrap();
        for cut in [2. * third * (1. - 5e-13), 2. * third * (1. + 5e-13)].map(|t| s * t) {
            let ask = order(&[cut, s]);
            let c = r.param_cost(&[-3. * s, -1.5 * s], &ask[0], &ask[1], true).unwrap();
            assert_eq!((c.t, c.legs, c.doubtful), (vec![cut], vec![Leg { from: cut, to: cut, basis: basis("UL", 2) }], true));
            assert!((c.f[0] + 2.).abs() < 1e-11);
        }
    }
}

/// The right derivative and the curve on [t0, t1] (values, slopes) in f64 mode: only the marks may tell that they are wrong. In
/// exact mode they have to be `right`, (derivative, f(t1)), worked out by hand.
fn marks(lp: &Lp<f64>, st: &str, p: Param, t: (f64, f64), right: (f64, f64)) -> (bool, bool, bool) {
    fn both<T: Text>(lp: &Lp<T>, b: &Basis, p: Param, t: (T, T)) -> (bool, Derivatives<T>, Curve<T>) {
        let r = Ranging::new(lp, b, Options::default(), &never).unwrap();
        let one = T::read("1");
        let c = match p {
            Param::Cost(j) => r.param_cost(&(0..lp.c.len()).map(|i| T::read(if i == j { "1" } else { "0" })).collect::<Vec<_>>(), &t.0, &t.1, true),
            Param::Side(v, s) => r.param_sides(&[(v, s, one)], &t.0, &t.1, true),
        };
        (r.doubtful(), r.derivatives(p).unwrap(), c.unwrap())
    }
    let b = basis(st, lp.c.len());
    let q = |x: f64| Rat::from_f64(x).unwrap();
    let (_, d, c) = both(&lp.to_exact().unwrap(), &b, p, (q(t.0), q(t.1)));
    let f = if t.1 == 0. { &c.f[0] } else { c.f.last().unwrap() };
    assert_eq!((d.right, f), (Ext::Fin(q(right.0)), &q(right.1)));
    let (r, d, c) = both(lp, &b, p, t);
    (r, d.doubtful, c.doubtful)
}

/// Two places of a ratio test closer together than a relative 1e-24 are a tie, and the smallest index gives a
/// basis that is not optimal. Input A: x0 <= 0 however far the upper side of row 1 is raised, so f stays 0. The
/// f64 answer was 1, without a mark. Input B: x0 <= t has f = -t; it was 0.
#[test]
fn a_tie_that_gives_a_wrong_price_is_marked() {
    for (a, e, d, b) in [(1., 1., 1e-24, 1.), (1., 1., 1e-25, 1.), (1., 1., 1e-26, 1.), (1., 1., 1e-23, 1.), (1., 1e-13, 1e-13, 1.), (1e6, 1e-7, 1e-7, 1e6)] {
        let lp = small(&[-1., 0.], &[&[-a, -e], &[d, b]], (&[0.; 2], &[INF, 0.]), (&[-INF, 0.], &[INF; 2]));
        assert_eq!(marks(&lp, "BLBL", Param::Side(Var::Row(1), Side::Upper), (0., 1.), (0., 0.)), (false, true, true), "{d}");
    }
    let lp = small(&[-1., -1.], &[&[-1., 1e-24], &[0., -1.]], (&[-INF, 0.], &[0., 2.]), (&[0., -INF], &[0., 0.]));
    assert_eq!(marks(&lp, "UBUB", Param::Side(Var::Col(0), Side::Upper), (0., 1.), (-1., -1.)), (false, true, true));
    // input A without the small entry has no such tie, and no mark
    let lp = small(&[-1., 0.], &[&[-1., -1.], &[0.5, 1.]], (&[0.; 2], &[INF, 0.]), (&[-INF, 0.], &[INF; 2]));
    assert_eq!(marks(&lp, "BLBL", Param::Side(Var::Row(1), Side::Upper), (0., 1.), (0., 0.)), (false, false, false));
}

/// The same program for -x in place of x (columns only).
fn mirror(lp: &Lp<f64>) -> Lp<f64> {
    let neg = |v: &[Ext<f64>]| v.iter().map(|x| match x { Ext::Fin(x) => Ext::Fin(-x), Ext::PosInf => Ext::NegInf, Ext::NegInf => Ext::PosInf }).collect::<Vec<_>>();
    let minus = |v: &[f64]| v.iter().map(|x| -x).collect::<Vec<_>>();
    Lp { c: minus(&lp.c), val: minus(&lp.val), l: neg(&lp.u), u: neg(&lp.l), ..lp.clone() }
}

/// The same for costs: x0 = x1 - x2 >= 0, x1 = 1 + e x2, x1 >= 0 >= x2, all costs 0. If x1 and x2 get the cost -t, then x2 = 0, x1 = 1 and
/// f = -t. With x0 at 0 in place of x2 it would be -2 t / (1 - e), with x2 = 1 / (1 - e) above its bound: that was the f64 answer.
#[test]
fn a_tie_that_gives_a_wrong_point_is_marked() {
    for (e, doubt) in [(1e-24, true), (1e-25, true), (0.5, false)] {
        let lp = small(&[0.; 3], &[&[1., -1., 1.], &[0., 1., -e]], (&[0., 1.], &[0., 1.]), (&[0., 0., -INF], &[INF, INF, 0.]));
        for (lp, b, ask) in [(lp.clone(), basis("BLBLL", 3), [0., -1., -1.]), (mirror(&lp), basis("BUBLL", 3), [0., 1., 1.])] {
            let ex = Ranging::new(&lp.to_exact().unwrap(), &b, Options::default(), &never).unwrap();
            let c = ex.param_cost(&ask.map(|x| Rat::int(x as i64)), &Rat::int(0), &Rat::int(1), false).unwrap();
            assert_eq!((c.f, c.slope), (vec![Rat::int(0), Rat::int(-1)], vec![Rat::int(-1)]));
            let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
            assert_eq!((r.doubtful(), r.param_cost(&ask, &0., &1., false).unwrap().doubtful), (false, doubt));
        }
    }
}

/// A breakpoint (1 + 2 a) / (1 + a) that is a relative a^2 = 5e-26 before the end t1 = 1 + a of the request, a = 2^-42. The curve
/// leaves it out, but if the slope beyond it is large, f(t1) is not 0 but -+ a^2 S. By hand:
/// - costs: x0 <= S with the cost 1 + 2 a - t (1 + a), so f(t1) = -a^2 S;
/// - sides: x0 + x1 = (1 + a) t, x0 <= 1 + 2 a, x1 costs S: f(t1) = a^2 S;
/// - t (1 + a) <= x0 <= 1 + 2 a is infeasible at t1.
#[test]
fn a_breakpoint_just_before_the_end_is_marked() {
    let a = 2f64.powi(-42);
    let (t1, big) = (1. + a, 2f64.powi(84));
    for s in [1., -1.] {
        let ask = |t: f64| if s > 0. { (0., t) } else { (-t, 0.) };
        // far enough before the breakpoint: no mark, f = 0
        let before = t1 - 4e-12;
        let lp = small(&[1. + 2. * a], &[], (&[], &[]), (&[0.], &[big]));
        let run = |t: f64| {
            let (ex, t) = (lp.to_exact().unwrap(), ask(t));
            let q = |x: f64| Rat::from_f64(x).unwrap();
            let e = Ranging::new(&ex, &basis("L", 1), Options::default(), &never).unwrap().param_cost(&[q(-s * t1)], &q(t.0), &q(t.1), false).unwrap();
            let c = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap().param_cost(&[-s * t1], &t.0, &t.1, false).unwrap();
            (if s > 0. { e.f.last().unwrap().to_f64() } else { e.f[0].to_f64() }, c.doubtful)
        };
        assert_eq!((run(t1), run(before)), ((-1., true), (0., false)));
        let lp = small(&[1. + 2. * a], &[], (&[], &[]), (&[0.], &[big]));
        let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
        let cut = |t0: f64, dc: f64| r.param_cost(&[-s * dc], &if s > 0. { t0 } else { -2. }, &if s > 0. { 2. } else { -t0 }, false).unwrap();
        // 1 + 2 a = (1 + 3 a) t at t = 1 - a + 3 a^2 - ..: the request starts at 1 - a, a relative 3 a^2 = 1.6e-25 before it
        let c = cut(1. - a, 1. + 3. * a);
        assert_eq!((c.t.len(), c.doubtful), (2, true));
        assert_eq!((cut(1. + 4e-12, 1. + 3. * a).doubtful, cut(1. - 4e-12, 1. + 3. * a).doubtful), (false, false));

        let lp = small(&[0., big, 0.], &[&[1., 1., -t1]], (&[0.], &[0.]), (&[0.; 3], &[1. + 2. * a, INF, 0.]));
        let run = |lp: &Lp<f64>, st: &str, s2: f64, t: f64| {
            let (ex, t) = (lp.to_exact().unwrap(), ask(t));
            let q = |x: f64| Rat::from_f64(x).unwrap();
            let v = |x: f64| [(Var::Col(2), Side::Both, x)];
            let e = Ranging::new(&ex, &basis(st, 3), Options::default(), &never).unwrap();
            let e = e.param_sides(&v(s2).map(|m| (m.0, m.1, q(m.2))), &q(t.0), &q(t.1), false).unwrap();
            let c = Ranging::new(lp, &basis(st, 3), Options::default(), &never).unwrap().param_sides(&v(s2), &t.0, &t.1, false).unwrap();
            (if s > 0. { e.f.last().unwrap().to_f64() } else { e.f[0].to_f64() }, c.doubtful)
        };
        for (lp, st, s2) in [(lp.clone(), "BLUL", s), (mirror(&lp), "BULL", -s)] {
            assert_eq!((run(&lp, st, s2, t1), run(&lp, st, s2, before)), ((1., true), (0., false)));
        }

        let lp = small(&[1.], &[], (&[], &[]), (&[0.], &[1. + 2. * a]));
        let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
        let run = |lo: f64, hi: f64| {
            let t = if s > 0. { (lo, hi) } else { (-hi, -lo) };
            r.param_sides(&[(Var::Col(0), Side::Lower, s * t1)], &t.0, &t.1, false).unwrap().doubtful
        };
        assert_eq!([run(0., t1), run(t1, 2.), run(0., before), run(before, 2.)], [true, true, false, false]);
    }
    // a breakpoint exactly at the end, t = k v, where x0 = g t / k reaches g v; rounding puts some of them just before it: no mark
    for (k, g, v) in (1..20).flat_map(|k| [1., 9., 11.].into_iter().flat_map(move |g| [1., 7., 11.].map(|v| (f64::from(k), g, v)))) {
        for s in [1., -1.] {
            // k x0 + k x1 = g x2, x2 = t, -g v <= x0 <= g v, and x1 takes the rest at cost 1
            let (l, u) = if s > 0. { ([-g * v, 0., 0.], [g * v, INF, 0.]) } else { ([-g * v, -INF, 0.], [g * v, 0., 0.]) };
            let lp = small(&[0., s, 0.], &[&[k, k, -g]], (&[0.], &[0.]), (&l, &u));
            let r = Ranging::new(&lp, &basis(if s > 0. { "BLUL" } else { "BUUL" }, 3), Options::default(), &never).unwrap();
            let c = r.param_sides(&[(Var::Col(2), Side::Both, s)], &0., &(k * v), false).unwrap();
            assert_eq!((c.t, c.f, c.slope, c.doubtful), (vec![0., k * v], vec![0.; 2], vec![0.], false));
        }
    }
    // a crossing that is exactly at the end: no mark
    let lp = small(&[1.], &[], (&[], &[]), (&[0.], &[3.]));
    let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
    let run = |t0: f64, t1: f64| r.param_sides(&[(Var::Col(0), Side::Lower, 1.)], &t0, &t1, false).unwrap().doubtful;
    assert_eq!((run(0., 3.), run(3., 4.)), (false, false));
}

/// The prices of x0 and x1 both reach 0 at c2 = 0, and the entry of x0 is 2.4e-13 (or 7e-12) of the largest, so
/// that it is ignored. Rounding puts it just behind x1; x0 blocks, by smallest index, and exact mode says so.
#[test]
fn an_ignored_entry_at_a_tie_is_marked() {
    for (e, c, k) in [(2.4e-13, 1. / 3., 3.), (2.4e-13, 1. / 3., 6.), (7e-12, 1. / 7., 5.)] {
        let lp = small(&[0., 0., -c], &[&[e, 1., k]], (&[1.], &[1.]), (&[0.; 3], &[INF; 3]));
        let g = Ranging::new(&lp.to_exact().unwrap(), &basis("LLBL", 3), Options::default(), &never).unwrap().cost(2).unwrap();
        assert_eq!((g.hi.value, g.hi.block), (Ext::Fin(Rat::int(0)), Block::Var(Var::Col(0))));
        let r = Ranging::new(&lp, &basis("LLBL", 3), Options::default(), &never).unwrap();
        let g = r.cost(2).unwrap();
        assert_eq!((g.hi.value, r.doubtful(), g.doubtful), (Ext::Fin(0.), false, true));
    }
}

/// Known limits of f64 mode, as SPEC.md, section 5, states them: numbers below 1e-30 of their scale are dropped without a
/// mark. The right values are by hand; exact mode has to give them.
#[test]
fn what_lies_below_the_resolution() {
    // x0 = -3 - x1 and x1 fixed at -2e-44: f = 3 b + 2 x1 for the right side b = 3 of row 0; the slack of row 1 is 2e-44
    let lp = small(&[-3., -1.], &[&[-1., -1.], &[-1., 0.]], (&[3., -2.], &[3., 3.]), (&[-INF, -2e-44], &[INF, -2e-44]));
    let (b, both, up) = (basis("BUUB", 2), Param::Side(Var::Row(0), Side::Both), Param::Side(Var::Row(1), Side::Upper));
    let ex = Ranging::new(&lp.to_exact().unwrap(), &b, Options::default(), &never).unwrap();
    let two = |x: i64| Derivatives { left: Ext::Fin(Rat::int(x)), right: Ext::Fin(Rat::int(x)), two_sided: true, doubtful: false };
    assert_eq!((ex.derivatives(both).unwrap(), ex.derivatives(up).unwrap()), (two(3), two(0)));
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    let one = |left, right| Derivatives { left, right, two_sided: false, doubtful: false };
    assert_eq!((r.derivatives(both).unwrap(), r.derivatives(up).unwrap()), (one(Ext::Fin(3.), Ext::PosInf), one(Ext::NegInf, Ext::Fin(0.))));

    // the slope (1 + e) (1 - e) - 1 = -2^-104
    let e = f64::EPSILON;
    let lp = small(&[1. + e, -1.], &[], (&[], &[]), (&[1.; 2], &[1.; 2]));
    let moves = [(Var::Col(0), Side::Both, 1. - e), (Var::Col(1), Side::Both, 1.)];
    let q = |x: f64| Rat::from_f64(x).unwrap();
    let ex = Ranging::new(&lp.to_exact().unwrap(), &basis("LU", 2), Options::default(), &never).unwrap();
    let c = ex.param_sides(&moves.map(|m| (m.0, m.1, q(m.2))), &q(0.), &q(1.), false).unwrap();
    assert_eq!(c.slope, [q(-2f64.powi(-104))]);
    let c = Ranging::new(&lp, &basis("LU", 2), Options::default(), &never).unwrap().param_sides(&moves, &0., &1., false).unwrap();
    assert_eq!((c.slope, c.doubtful), (vec![0.], false));

    // x <= 1e-20 up to 1e-40 before t = 1e-10, where row 1 forces x = 0
    let lp = small(&[-1e13], &[&[1e6], &[1e-6]], (&[-INF, 0.], &[1e-14, 1e4]), (&[-INF], &[INF]));
    let ask = |rate| [(Var::Row(1), Side::Upper, rate)];
    let ex = Ranging::new(&lp.to_exact().unwrap(), &basis("BUB", 1), Options::default(), &never).unwrap();
    let c = ex.param_sides(&ask(-1e14).map(|m| (m.0, m.1, q(m.2))), &q(0.), &q(1.), false).unwrap();
    let f: Vec<f64> = c.f.iter().map(Rat::to_f64).collect();
    assert!(f.len() == 3 && (f[1] + 1e-7).abs() < 1e-21 && c.f[2] == Rat::int(0) && c.right == CurveEnd::Infeasible);
    let c = Ranging::new(&lp, &basis("BUB", 1), Options::default(), &never).unwrap().param_sides(&ask(-1e14), &0., &1., false).unwrap();
    assert!(c.f.len() == 2 && (c.f[1] + 1e-7).abs() < 1e-21 && !c.doubtful && c.right == CurveEnd::Infeasible);
}

/// An infinite bound has no change and no rate, not even 0 (SPEC.md, section 2).
#[test]
fn an_infinite_bound_does_not_move() {
    let lp = small(&[1.], &[], (&[], &[]), (&[1.], &[INF]));
    let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
    for d in [0., 1.] {
        for s in [Side::Upper, Side::Both] {
            assert_eq!(r.param_sides(&[(Var::Col(0), s, d)], &0., &1., false), Err(Error::BadRequest("an infinite bound cannot move")));
        }
        assert_eq!(r.param_sides(&[(Var::Col(0), Side::Lower, d)], &0., &1., false).unwrap().slope, [d]);
        let h = |s| r.hundred_percent(&[(Param::Side(Var::Col(0), s), d)]);
        assert_eq!(h(Side::Upper), Err(Error::BadRequest("an infinite bound has no change")));
        assert_eq!(h(Side::Both), Err(Error::BadRequest("Side::Both needs equal bounds")));
        assert!(h(Side::Lower).unwrap().within);
    }
}

/// The largest factor of a product: (2^27 + 1) x may not overflow, so x < 2^997 (1 - 2^-27) or nearly so (SPEC.md, section 6).
#[test]
fn the_largest_factor() {
    let run = |c: f64| {
        let lp = small(&[c], &[], (&[], &[]), (&[2.], &[3.]));
        Ranging::new(&lp, &basis("L", 1), Options::default(), &never).map(|r| (*r.objective(), r.doubtful()))
    };
    let top = 2f64.powi(997);
    for c in [2f64.powi(996), 6.8e299, 1.3e300, top * (1. - 2f64.powi(-26))] {
        assert_eq!(run(c), Ok((2. * c, true)));
    }
    assert_eq!((run(top * (1. - 2f64.powi(-28))), run(top)), (Err(Error::Overflow), Err(Error::Overflow)));
}

/// Rates of the same bound add up: x >= 1 + 3 t costs 1 + 3 t. And `Free` needs both bounds infinite, not only the lower one.
#[test]
fn rates_add_up_and_free_has_no_bound() {
    let lp = small(&[1.], &[], (&[], &[]), (&[1.], &[INF]));
    let r = Ranging::new(&lp, &basis("L", 1), Options::default(), &never).unwrap();
    let c = r.param_sides(&[(Var::Col(0), Side::Lower, 1.), (Var::Col(0), Side::Lower, 2.)], &0., &2., false).unwrap();
    assert_eq!((c.t, c.f, c.slope), (vec![0., 2.], vec![1., 7.], vec![3.]));
    for (l, u, right) in [(-INF, 1., false), (1., INF, false), (-INF, INF, true)] {
        let lp = small(&[0.], &[], (&[], &[]), (&[l], &[u]));
        let e = Ranging::new(&lp, &basis("F", 1), Options::default(), &never).err();
        assert_eq!(e, (!right).then_some(Error::BadStatus(Var::Col(0))));
    }
}

/// f64: a basic value within the tolerance of its bound is given as the bound, with a mark. x = 1 from the row, x <= 1 - 1e-10.
#[test]
fn a_value_at_its_bound_up_to_the_tolerance() {
    let run = |u: f64| {
        let lp = small(&[1.], &[&[1.]], (&[1.], &[1.]), (&[0.], &[u]));
        let r = Ranging::new(&lp, &basis("BL", 1), Options::default(), &never).unwrap();
        (r.x()[0], *r.objective(), r.doubtful())
    };
    assert_eq!((run(1. - 1e-10), run(1. + 1e-10), run(2.)), ((1. - 1e-10, 1. - 1e-10, true), (1. + 1e-10, 1. + 1e-10, true), (1., 1., false)));
}

/// `unique` is marked if only the test of x is in doubt. By hand: x = 0 with cost 0 can grow up to 1, where the two rows block, at places that
/// differ by `gap`; no basic variable is at a bound, so the prices are unique.
#[test]
fn a_tie_marks_uniqueness() {
    for (gap, doubt) in [(0., false), (1e-13, true), (1e-9, false)] {
        let lp = small(&[0.], &[&[1.], &[1.]], (&[-INF; 2], &[1., 1. + gap]), (&[0.], &[INF]));
        let u = Ranging::new(&lp, &basis("LBB", 1), Options::default(), &never).unwrap().unique().unwrap();
        assert_eq!(u, Unique { primal: false, dual: true, doubtful: doubt });
    }
}
