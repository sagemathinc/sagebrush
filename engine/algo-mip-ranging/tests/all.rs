use nu_lp_ranging::*;
use std::cell::Cell;

fn q(a: i64, b: i64) -> Rat {
    Rat::new(a, b).unwrap()
}
fn z(a: i64) -> Rat {
    Rat::int(a)
}
fn fin(a: i64, b: i64) -> Ext<Rat> {
    Ext::Fin(q(a, b))
}
use Status::{Basic as B, Free as F, Lower as L, Upper as U};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11
    }
    fn below(&mut self, n: i64) -> i64 {
        (self.next() % n as u64) as i64
    }
    fn chance(&mut self, percent: i64) -> bool {
        self.below(100) < percent
    }
}

/// An integer program built around an optimal basis: x is chosen first, then bounds that fit it, then multipliers of
/// the right signs, then c = d + A'y. `deg` is the chance in percent of a zero slack or a zero price.
fn planted(rng: &mut Rng, n: usize, m: usize, fill: i64, deg: i64) -> (Lp<Rat>, Basis) {
    around(rng, n, m, deg, |rng| (0..m).map(|_| (0..n).map(|_| if rng.chance(fill) { rng.below(19) - 9 } else { 0 }).collect()).collect())
}

/// The same with a given maker of the matrix.
fn around(rng: &mut Rng, n: usize, m: usize, deg: i64, matrix: impl Fn(&mut Rng) -> Vec<Vec<i64>>) -> (Lp<Rat>, Basis) {
    let mut st = vec![L; n + m];
    let mut left = m;
    while left > 0 {
        let k = rng.below((n + m) as i64) as usize;
        if st[k] != B {
            st[k] = B;
            left -= 1;
        }
    }
    let a = matrix(rng);
    let mut x: Vec<i64> = (0..n).map(|_| rng.below(21) - 10).collect();
    for j in 0..n {
        if st[j] != B && rng.chance(5) {
            st[j] = F;
            x[j] = 0;
        }
    }
    let act: Vec<i64> = a.iter().map(|r| r.iter().zip(&x).map(|(p, q)| p * q).sum()).collect();
    let (mut lo, mut up, mut d) = (vec![], vec![], vec![]);
    for (k, v) in x.iter().chain(&act).enumerate() {
        let room = |rng: &mut Rng| if rng.chance(deg) { 0 } else { 1 + rng.below(9) };
        let price = if rng.chance(deg) { 0 } else { 1 + rng.below(9) };
        let (l, u, p) = match st[k] {
            F => (None, None, 0),
            B => {
                let l = (!rng.chance(20)).then(|| v - room(rng));
                let u = (!rng.chance(40)).then(|| v + room(rng));
                (l, u, 0)
            }
            _ => {
                let other = if rng.chance(15) { Some(0) } else if rng.chance(50) { Some(1 + rng.below(9)) } else { None };
                if rng.chance(40) {
                    st[k] = U;
                    (other.map(|o| v - o), Some(*v), -price)
                } else {
                    (Some(*v), other.map(|o| v + o), price)
                }
            }
        };
        lo.push(l.map_or(Ext::NegInf, |l| Ext::Fin(z(l))));
        up.push(u.map_or(Ext::PosInf, |u| Ext::Fin(z(u))));
        d.push(p);
    }
    let c: Vec<Rat> = (0..n).map(|j| z(d[j] + (0..m).map(|i| a[i][j] * d[n + i]).sum::<i64>())).collect();
    let a: Vec<Vec<Rat>> = a.iter().map(|r| r.iter().map(|x| z(*x)).collect()).collect();
    let (ru, rl) = (up.split_off(n), lo.split_off(n));
    let rows = st.split_off(n);
    (Lp::dense(c, &a, rl, ru, lo, up).unwrap(), Basis { cols: st, rows })
}

fn regular(rng: &mut Rng, n: usize, m: usize, fill: i64, deg: i64) -> (Lp<Rat>, Basis) {
    loop {
        let (lp, b) = planted(rng, n, m, fill, deg);
        match Ranging::new(&lp, &b, Options::default(), &never) {
            Ok(_) => return (lp, b),
            Err(Error::Singular) => {}
            Err(e) => panic!("{e}"),
        }
    }
}

fn vars(lp: &Lp<Rat>) -> Vec<Var> {
    (0..lp.c.len()).map(Var::Col).chain((0..lp.rows).map(Var::Row)).collect()
}

fn set(lp: &Lp<Rat>, p: Param, v: &Rat) -> Lp<Rat> {
    let mut lp = lp.clone();
    match p {
        Param::Cost(j) => lp.c[j] = v.clone(),
        Param::Side(w, s) => {
            let (l, u) = match w {
                Var::Col(j) => (&mut lp.l[j], &mut lp.u[j]),
                Var::Row(i) => (&mut lp.rl[i], &mut lp.ru[i]),
            };
            if s != Side::Upper {
                *l = Ext::Fin(v.clone());
            }
            if s != Side::Lower {
                *u = Ext::Fin(v.clone());
            }
        }
    }
    lp
}

fn textbook() -> (Lp<Rat>, Basis) {
    let a = [vec![z(1), z(0)], vec![z(0), z(2)], vec![z(3), z(2)]];
    let lp = Lp::dense(
        vec![z(-3), z(-5)],
        &a,
        vec![Ext::NegInf; 3],
        vec![fin(4, 1), fin(12, 1), fin(18, 1)],
        vec![fin(0, 1); 2],
        vec![Ext::PosInf; 2],
    );
    (lp.unwrap(), Basis { cols: vec![B, B], rows: vec![B, U, U] })
}

#[test]
fn the_textbook_case() {
    // max 3x + 5y as min -3x - 5y
    let (lp, b) = textbook();
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    assert_eq!(*r.objective(), z(-36));
    assert_eq!(r.x(), [z(2), z(6)]);
    assert_eq!(r.y(), [z(0), q(-3, 2), z(-1)]);
    let c = r.cost(0).unwrap();
    assert_eq!((c.lo.value, c.hi.value), (fin(-15, 2), fin(0, 1)));
    let s = r.side(Var::Row(2), Side::Upper).unwrap();
    assert_eq!((s.lo.value, s.hi.value), (fin(12, 1), fin(24, 1)));
    assert_eq!((s.lo.objective, s.hi.objective), (fin(-30, 1), fin(-42, 1)));
    let u = r.unique().unwrap();
    assert!(u.primal && u.dual);
    // the 100 percent rule: 1/2 + 1/2 is allowed, more is not claimed
    let p = |i| Param::Side(Var::Row(i), Side::Upper);
    let h = r.hundred_percent(&[(p(1), z(3)), (p(2), z(3))]).unwrap();
    assert_eq!((h.sides, h.within), (fin(1, 1), true));
    assert!(!r.hundred_percent(&[(p(1), z(3)), (p(2), z(4))]).unwrap().within);
}

#[test]
fn transport_with_a_degenerate_vertex() {
    // supplies 5, 5 (at most), demands 5, 5 (at least): one price of supply 1 upwards, none downwards
    let a = [[1, 1, 0, 0], [0, 0, 1, 1], [1, 0, 1, 0], [0, 1, 0, 1]].map(|r| r.map(z).to_vec());
    let (ni, pi, five) = (Ext::NegInf, Ext::PosInf, fin(5, 1));
    let lp = Lp::dense(
        [1, 3, 2, 1].map(z).to_vec(),
        &a,
        vec![ni.clone(), ni, five.clone(), five.clone()],
        vec![five.clone(), five, pi.clone(), pi.clone()],
        vec![fin(0, 1); 4],
        vec![pi; 4],
    )
    .unwrap();
    let b = Basis { cols: vec![B, L, L, B], rows: vec![B, B, L, L] };
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    assert_eq!(*r.objective(), z(10));
    let d = r.derivatives(Param::Side(Var::Row(0), Side::Upper)).unwrap();
    assert_eq!((d.left, d.right, d.two_sided), (Ext::NegInf, fin(0, 1), false));
    assert!(!r.unique().unwrap().dual);
    // a finite pair: demand 1 may rise only if supply 1 has room, else the price jumps
    let mut lp2 = lp.clone();
    lp2.ru[1] = fin(8, 1);
    let r = Ranging::new(&lp2, &b, Options::default(), &never).unwrap();
    let d = r.derivatives(Param::Side(Var::Row(2), Side::Lower)).unwrap();
    assert_eq!((d.left, d.right, d.two_sided), (fin(1, 1), fin(2, 1), false));
}

/// Every end: the basis is optimal there, not just beyond; the objective is that of a fresh analysis.
#[test]
fn ends_of_planted_programs() {
    let mut rng = Rng(77);
    let (mut ends, mut finite) = (0, 0);
    let eps = q(1, 1_000_000_007);
    for (n, m, fill, deg) in [(12, 8, 60, 0), (12, 8, 60, 40), (25, 15, 25, 20), (15, 25, 25, 20), (40, 30, 12, 5)] {
        let (lp, b) = regular(&mut rng, n, m, fill, deg);
        let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
        let own = r.basis();
        let mut params: Vec<Param> = (0..n).map(Param::Cost).collect();
        for v in vars(&lp) {
            params.extend([Side::Lower, Side::Upper, Side::Both].map(|s| Param::Side(v, s)));
        }
        for p in params {
            let g = match p {
                Param::Cost(j) => r.cost(j),
                Param::Side(v, s) => r.side(v, s),
            };
            let g = match g {
                Err(Error::BadRequest(_)) => continue,
                g => g.unwrap(),
            };
            assert!(!g.doubtful);
            let d = r.derivatives(p).unwrap();
            for (e, up) in [(&g.lo, false), (&g.hi, true)] {
                ends += 1;
                let Ext::Fin(v) = &e.value else { continue };
                finite += 1;
                if let Param::Side(Var::Col(j), _) = p {
                    if own.cols[j] == F {
                        // its infinite bound stops at the value 0; with it the status no longer exists
                        assert_eq!((v, e.enter, e.leave), (&z(0), None, None));
                        continue;
                    }
                }
                let at = set(&lp, p, v);
                let fresh = Ranging::new(&at, &own, Options::default(), &never).unwrap();
                assert_eq!(Ext::Fin(fresh.objective().clone()), e.objective);
                let out = if up { v.add(&eps) } else { v.sub(&eps) };
                let bad = Ranging::new(&set(&lp, p, &out), &own, Options::default(), &never).err();
                assert!(matches!(bad, Some(Error::PrimalInfeasible(..) | Error::DualInfeasible(_) | Error::BadBounds(_))), "{p:?} {bad:?}");
                // an interval of positive length on this side: its slope is the derivative
                if Ext::Fin(v.clone()) != g.current && g.current.fin().is_some() {
                    assert_eq!(Ext::Fin(g.slope.clone()), if up { d.right.clone() } else { d.left.clone() });
                }
            }
        }
    }
    println!("ends checked {ends}, finite {finite}");
}

/// Curves: every piece is certified by its basis at both ends, slopes are monotone, values fit.
#[test]
fn curves_of_planted_programs() {
    let mut rng = Rng(5);
    let mut pieces = 0;
    for (n, m, fill, deg) in [(12, 8, 60, 0), (12, 8, 60, 50), (30, 20, 25, 20), (20, 30, 25, 40)] {
        let (lp, b) = regular(&mut rng, n, m, fill, deg);
        let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
        for cost in [true, false] {
            let dc: Vec<i64> = (0..n).map(|_| rng.below(7) - 3).collect();
            let mut mv = vec![];
            for (i, v) in vars(&lp).into_iter().enumerate() {
                let (l, u) = match v {
                    Var::Col(j) => (&lp.l[j], &lp.u[j]),
                    Var::Row(i) => (&lp.rl[i], &lp.ru[i]),
                };
                let rate = z(rng.below(5) - 2);
                if l.fin().is_some() && u.fin().is_some() {
                    mv.push((v, Side::Both, rate, i));
                } else if l.fin().is_some() {
                    mv.push((v, Side::Lower, rate, i));
                } else if u.fin().is_some() {
                    mv.push((v, Side::Upper, rate, i));
                }
            }
            let (t0, t1) = (z(-10), z(10));
            let c = if cost {
                r.param_cost(&dc.iter().map(|x| z(*x)).collect::<Vec<_>>(), &t0, &t1, true)
            } else {
                r.param_sides(&mv.iter().map(|m| (m.0, m.1, m.2.clone())).collect::<Vec<_>>(), &t0, &t1, true)
            }
            .unwrap();
            for w in c.slope.windows(2) {
                assert!((w[1].sub(&w[0]).sgn() < 0) == cost && w[0] != w[1]);
            }
            for i in 0..c.slope.len() {
                assert_eq!(c.f[i].add(&c.slope[i].mul(&c.t[i + 1].sub(&c.t[i]))), c.f[i + 1]);
            }
            assert_eq!(c.legs.first().map(|l| &l.from), c.t.first());
            assert_eq!(c.legs.last().map(|l| &l.to), c.t.last());
            for l in &c.legs {
                pieces += 1;
                for t in [&l.from, &l.to] {
                    let mut at = lp.clone();
                    if cost {
                        for j in 0..n {
                            at.c[j] = at.c[j].add(&t.mul(&z(dc[j])));
                        }
                    } else {
                        for (v, _, rate, _) in &mv {
                            let (l, u) = match *v {
                                Var::Col(j) => (&mut at.l[j], &mut at.u[j]),
                                Var::Row(i) => (&mut at.rl[i], &mut at.ru[i]),
                            };
                            for e in [l, u] {
                                if let Ext::Fin(x) = e {
                                    *x = x.add(&t.mul(rate));
                                }
                            }
                        }
                    }
                    let f = Ranging::new(&at, &l.basis, Options::default(), &never).unwrap().objective().clone();
                    let k = c.t.windows(2).position(|w| w[0].compare(t).is_le() && t.compare(&w[1]).is_le()).unwrap();
                    assert_eq!(f, c.f[k].add(&c.slope[k].mul(&t.sub(&c.t[k]))));
                }
            }
        }
    }
    println!("pieces certified {pieces}");
    assert!(pieces > 20);
}

/// The upper bound and the lower bound of one variable are different conditions (a mistake of an earlier version).
#[test]
fn a_blocking_upper_side_is_not_mistaken_for_the_lower_one() {
    let a = [vec![z(5), z(0)], vec![z(7), q(2, 3)], vec![z(0), z(-3)]];
    let lp = Lp::dense(
        vec![z(0), z(-1)],
        &a,
        vec![fin(1, 1), fin(-2, 3), Ext::NegInf],
        vec![fin(4, 1), fin(7, 3), Ext::PosInf],
        vec![fin(0, 1), Ext::NegInf],
        vec![Ext::PosInf, fin(-7, 1)],
    )
    .unwrap();
    let b = Basis { cols: vec![B, U], rows: vec![B, L, B] };
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    let mv = [(Var::Col(0), Side::Lower, z(-3)), (Var::Row(0), Side::Lower, z(1)), (Var::Row(0), Side::Upper, z(-1)), (Var::Row(1), Side::Lower, z(1))];
    let c = r.param_sides(&mv, &z(0), &z(30), false).unwrap();
    // 7 x0 - 14/3 >= -2/3 + t and 5 x0 <= 4 - t leave nothing beyond t = 2/3
    assert_eq!((c.t, c.f, c.right), (vec![z(0), q(2, 3)], vec![z(7), z(7)], CurveEnd::Infeasible));
}

fn to_f64(lp: &Lp<Rat>) -> Lp<f64> {
    let v = |x: &[Rat]| x.iter().map(Rat::to_f64).collect::<Vec<_>>();
    let e = |x: &[Ext<Rat>]| {
        x.iter()
            .map(|x| match x {
                Ext::NegInf => Ext::NegInf,
                Ext::PosInf => Ext::PosInf,
                Ext::Fin(x) => Ext::Fin(x.to_f64()),
            })
            .collect::<Vec<_>>()
    };
    Lp { rows: lp.rows, c: v(&lp.c), ptr: lp.ptr.clone(), idx: lp.idx.clone(), val: v(&lp.val), rl: e(&lp.rl), ru: e(&lp.ru), l: e(&lp.l), u: e(&lp.u) }
}

fn agree(a: &Ext<f64>, b: &Ext<Rat>, size: f64) -> bool {
    match (a, b) {
        (Ext::Fin(a), Ext::Fin(b)) => (a - b.to_f64()).abs() <= 1e-8 * (size + b.to_f64().abs()),
        (Ext::NegInf, Ext::NegInf) | (Ext::PosInf, Ext::PosInf) => true,
        _ => false,
    }
}

/// f64 against the exact answer, also with rows and columns scaled by powers of two between 2^-20 and 2^20.
#[test]
fn f64_agrees_with_the_exact_answer_unless_doubtful() {
    let mut rng = Rng(2024);
    let (mut all, mut doubtful, mut wrong, mut wrong_doubtful) = (0, [0, 0], 0, 0);
    for round in 0..24 {
        let (n, m) = (10 + rng.below(20) as usize, 5 + rng.below(20) as usize);
        let (lp, b) = regular(&mut rng, n, m, 30, if round % 2 == 0 { 0 } else { 25 });
        let mut fl = to_f64(&lp);
        if round % 4 >= 2 {
            let mut p = |k: usize| (0..k).map(|_| 2f64.powi(rng.below(41) as i32 - 20)).collect::<Vec<_>>();
            let (rs, cs) = (p(m), p(n));
            let mul = |e: &mut Ext<f64>, s: f64| {
                if let Ext::Fin(x) = e {
                    *x *= s
                }
            };
            for i in 0..m {
                mul(&mut fl.rl[i], rs[i]);
                mul(&mut fl.ru[i], rs[i]);
            }
            for j in 0..n {
                mul(&mut fl.l[j], 1.0 / cs[j]);
                mul(&mut fl.u[j], 1.0 / cs[j]);
                fl.c[j] *= cs[j];
                for k in fl.ptr[j]..fl.ptr[j + 1] {
                    fl.val[k] *= cs[j] * rs[fl.idx[k]];
                }
            }
        }
        let ex = fl.to_exact().unwrap();
        let rf = Ranging::new(&fl, &b, Options::default(), &never).unwrap();
        let rx = Ranging::new(&ex, &b, Options::default(), &never).unwrap();
        let mut compare = |a: Range<f64>, x: Range<Rat>, size: f64| {
            all += 1;
            let ok = agree(&a.lo.value, &x.lo.value, size)
                && agree(&a.hi.value, &x.hi.value, size)
                && a.lo.block == x.lo.block
                && a.hi.block == x.hi.block
                && a.lo.enter == x.lo.enter
                && a.hi.leave == x.hi.leave;
            doubtful[usize::from(round % 4 >= 2)] += i32::from(a.doubtful);
            wrong += i32::from(!ok && !a.doubtful);
            wrong_doubtful += i32::from(!ok && a.doubtful);
        };
        for j in 0..n {
            compare(rf.cost(j).unwrap(), rx.cost(j).unwrap(), fl.c[j].abs());
        }
        for v in vars(&lp) {
            for s in [Side::Lower, Side::Upper] {
                let (a, x) = (rf.side(v, s).unwrap(), rx.side(v, s).unwrap());
                let size = a.current.fin().map_or(0.0, |x| x.abs());
                compare(a, x, size);
            }
        }
        let (a, x) = (rf.unique().unwrap(), rx.unique().unwrap());
        assert!(a.doubtful || (a.primal, a.dual) == (x.primal, x.dual));
    }
    println!("f64 ranges {all}, doubtful {} (plain) and {} (scaled), different and not doubtful {wrong}, different and doubtful {wrong_doubtful}", doubtful[0], doubtful[1]);
    assert_eq!(wrong, 0);
}

#[test]
fn errors() {
    let (lp, b) = textbook();
    let err = |lp: &Lp<Rat>, b: &Basis| Ranging::new(lp, b, Options::default(), &never).err();
    let basis = |s: &[Status]| Basis { cols: s[..2].to_vec(), rows: s[2..].to_vec() };
    assert_eq!(err(&lp, &b), None);
    assert_eq!(err(&lp, &basis(&[L, L, B, B, B])), Some(Error::DualInfeasible(Var::Col(0))));
    assert_eq!(err(&lp, &basis(&[B, B, U, B, U])), Some(Error::DualInfeasible(Var::Row(0))));
    assert_eq!(err(&lp, &basis(&[B, B, U, U, B])), Some(Error::PrimalInfeasible(Var::Row(2), Side::Upper)));
    assert_eq!(err(&lp, &basis(&[B, L, U, B, B])), Some(Error::DualInfeasible(Var::Col(1))));
    assert_eq!(err(&lp, &basis(&[B, L, B, U, U])), Some(Error::BasisSize { basic: 2, rows: 3 }));
    assert_eq!(err(&lp, &basis(&[B, L, U, B, U])), Some(Error::BasisSize { basic: 2, rows: 3 }));
    assert_eq!(err(&lp, &basis(&[U, B, B, B, U])), Some(Error::BadStatus(Var::Col(0))));
    assert_eq!(err(&lp, &basis(&[F, B, B, B, U])), Some(Error::BadStatus(Var::Col(0))));
    assert_eq!(err(&lp, &basis(&[B, B, B, L, U])), Some(Error::BadStatus(Var::Row(1))));
    assert_eq!(err(&lp, &Basis { cols: vec![B], rows: b.rows.clone() }).is_some(), true);
    // column 1 and row 1 are parallel
    assert_eq!(err(&lp, &basis(&[L, B, U, B, B])).is_some(), true);
    let mut bad = lp.clone();
    bad.val = vec![z(0); bad.val.len()];
    assert_eq!(err(&bad, &b), Some(Error::Singular));
    let mut bad = lp.clone();
    bad.l[0] = Ext::PosInf;
    assert_eq!(err(&bad, &b), Some(Error::BadBounds(Var::Col(0))));
    let mut bad = lp.clone();
    bad.rl[2] = fin(19, 1);
    assert_eq!(err(&bad, &b), Some(Error::BadBounds(Var::Row(2))));
    let mut bad = lp.clone();
    bad.idx[0] = 9;
    assert_eq!(err(&bad, &b), Some(Error::BadIndex));
    let mut bad = lp.clone();
    bad.idx[1] = bad.idx[0];
    assert_eq!(err(&bad, &b), Some(Error::BadIndex));
    for ptr in [vec![], vec![0], vec![0, 4, 2], vec![0, 9, 4], vec![1, 2, 4], vec![0, 2, usize::MAX]] {
        let mut bad = lp.clone();
        bad.ptr = ptr;
        assert!(matches!(err(&bad, &b), Some(Error::Dimension(_))));
    }
    let mut fl = to_f64(&lp);
    fl.val[0] = f64::NAN;
    assert_eq!(Ranging::new(&fl, &b, Options::default(), &never).err(), Some(Error::BadNumber));
    assert!(fl.to_exact().is_err());
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    assert_eq!(r.cost(2).err(), Some(Error::BadIndex));
    assert_eq!(r.side(Var::Row(3), Side::Lower).err(), Some(Error::BadIndex));
    assert_eq!(r.derivatives(Param::Cost(7)).err(), Some(Error::BadIndex));
    assert!(matches!(r.side(Var::Row(0), Side::Both), Err(Error::BadRequest(_))));
    assert!(matches!(r.derivatives(Param::Side(Var::Row(0), Side::Both)), Err(Error::BadRequest(_))));
    assert!(matches!(r.param_cost(&[z(1), z(1)], &z(1), &z(0), false), Err(Error::BadRequest(_))));
    assert!(matches!(r.param_cost(&[z(1)], &z(0), &z(1), false), Err(Error::Dimension(_))));
    assert!(matches!(r.param_sides(&[(Var::Row(0), Side::Lower, z(1))], &z(0), &z(1), false), Err(Error::BadRequest(_))));
    assert!(matches!(r.hundred_percent(&[(Param::Side(Var::Row(0), Side::Lower), z(1))]), Err(Error::BadRequest(_))));
}

/// One side of an equation together with a cost change: each alone is within its interval, both together are not.
#[test]
fn the_100_percent_rule_and_equations() {
    // min c x, 1 <= x <= 1 as a nonbasic column; one free-moving row
    let lp = Lp::dense(vec![z(1)], &[vec![z(1)]], vec![Ext::NegInf], vec![Ext::PosInf], vec![fin(1, 1)], vec![fin(1, 1)]).unwrap();
    let b = Basis { cols: vec![L], rows: vec![B] };
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    let (cost, side) = ((Param::Cost(0), z(-3)), (Param::Side(Var::Col(0), Side::Upper), z(1)));
    assert!(r.hundred_percent(&[cost.clone()]).unwrap().within);
    assert!(r.hundred_percent(&[side.clone()]).unwrap().within);
    assert!(matches!(r.hundred_percent(&[cost, side]), Err(Error::BadRequest(_))));
}

#[test]
fn empty_programs() {
    let none = Basis { cols: vec![], rows: vec![] };
    let lp = Lp::<Rat>::dense(vec![], &[], vec![], vec![], vec![], vec![]).unwrap();
    let r = Ranging::new(&lp, &none, Options::default(), &never).unwrap();
    assert_eq!(*r.objective(), z(0));
    assert!(r.unique().unwrap().primal && r.unique().unwrap().dual);
    let c = r.param_cost(&[], &z(-1), &z(1), true).unwrap();
    assert_eq!((c.t, c.f), (vec![z(-1), z(1)], vec![z(0), z(0)]));
    // no rows
    let lp = Lp::dense(vec![z(2)], &[], vec![], vec![], vec![fin(1, 1)], vec![fin(3, 1)]).unwrap();
    let r = Ranging::new(&lp, &Basis { cols: vec![L], rows: vec![] }, Options::default(), &never).unwrap();
    let c = r.param_cost(&[z(-1)], &z(0), &z(4), true).unwrap();
    assert_eq!((c.t, c.f, c.slope), (vec![z(0), z(2), z(4)], vec![z(2), z(0), z(-6)], vec![z(-1), z(-3)]));
    let g = r.cost(0).unwrap();
    assert_eq!((g.lo.value, g.lo.enter, g.lo.leave), (fin(0, 1), Some(Var::Col(0)), Some(Var::Col(0))));
    // no columns, one empty row
    let lp = Lp::<Rat>::dense(vec![], &[vec![]], vec![fin(-1, 1)], vec![fin(0, 1)], vec![], vec![]).unwrap();
    let r = Ranging::new(&lp, &Basis { cols: vec![], rows: vec![B] }, Options::default(), &never).unwrap();
    let d = r.derivatives(Param::Side(Var::Row(0), Side::Upper)).unwrap();
    assert_eq!((d.left, d.right), (Ext::NegInf, fin(0, 1)));
    assert!(!r.unique().unwrap().dual || r.unique().unwrap().dual);
}

/// Beale's degenerate vertex (the classical cycling example; data: D. Bu, Lecture 8, slide 4, see PROVENANCE.md): all face steps end.
#[test]
fn beale() {
    let a = [vec![q(1, 4), z(-60), q(-1, 25), z(9)], vec![q(1, 2), z(-90), q(-1, 50), z(3)], vec![z(0), z(0), z(1), z(0)]];
    let lp = Lp::dense(
        vec![q(-3, 4), z(150), q(-1, 50), z(6)],
        &a,
        vec![Ext::NegInf; 3],
        vec![fin(0, 1), fin(0, 1), fin(1, 1)],
        vec![fin(0, 1); 4],
        vec![Ext::PosInf; 4],
    )
    .unwrap();
    // start where the all-slack basis is optimal and walk back to the costs of the example
    let mut start = lp.clone();
    start.c = vec![z(0), z(150), z(0), z(6)];
    let r = Ranging::new(&start, &Basis { cols: vec![L; 4], rows: vec![B; 3] }, Options::default(), &never).unwrap();
    let c = r.param_cost(&[q(-3, 4), z(0), q(-1, 50), z(0)], &z(0), &z(1), true).unwrap();
    // the last basis proves the optimum -1/20 of the example itself
    let end = Ranging::new(&lp, &c.legs.last().unwrap().basis, Options::default(), &never).unwrap();
    assert_eq!((c.f.last(), end.objective()), (Some(&q(-1, 20)), &q(-1, 20)));
    assert!(!r.unique().unwrap().primal);
}

#[test]
fn cancel_at_every_poll() {
    let mut rng = Rng(9);
    let (lp, b) = regular(&mut rng, 14, 9, 50, 30);
    let work = |stop: &dyn Fn() -> bool| -> Result<(), Error> {
        let r = Ranging::new(&lp, &b, Options::default(), stop)?;
        r.cost(3)?;
        r.side(Var::Row(2), Side::Lower)?;
        r.derivatives(Param::Cost(1))?;
        r.unique()?;
        r.param_cost(&vec![z(1); 14], &z(-5), &z(5), false)?;
        Ok(())
    };
    let count = Cell::new(0u32);
    work(&|| {
        count.set(count.get() + 1);
        false
    })
    .unwrap();
    let total = count.get();
    assert!(total > 50);
    for k in 1..=total {
        count.set(0);
        let r = work(&|| {
            count.set(count.get() + 1);
            count.get() >= k
        });
        assert_eq!(r, Err(Error::Cancelled), "poll {k} of {total}");
    }
}

#[test]
fn limits() {
    let (lp, b) = textbook();
    let o = Options { max_fill: 3, ..Options::default() };
    assert_eq!(Ranging::new(&lp, &b, o, &never).err(), Some(Error::TooLarge));
    for t in [f64::NAN, -1.0, 1.0, f64::INFINITY] {
        let o = Options { dual_tol: t, ..Options::default() };
        assert!(matches!(Ranging::new(&lp, &b, o, &never).err(), Some(Error::BadRequest(_))));
    }
    let o = Options { max_pivots: 0, ..Options::default() };
    let r = Ranging::new(&lp, &b, o, &never).unwrap();
    assert_eq!(r.param_cost(&[z(-1), z(0)], &z(0), &z(10), false).err(), Some(Error::PivotLimit));
}

/// Numbers at the ends of the f64 range: an error or a finite answer, never NaN and never a panic.
#[test]
fn huge_and_tiny_f64() {
    let (lp, b) = textbook();
    let mut rng = Rng(31);
    let (mut fine, mut refused) = (0, 0);
    for _ in 0..3000 {
        let mut f = to_f64(&lp);
        let mut hit = |x: &mut f64| {
            if rng.chance(40) {
                *x *= 2f64.powi(rng.below(2040) as i32 - 1020)
            }
        };
        f.c.iter_mut().for_each(&mut hit);
        f.val.iter_mut().for_each(&mut hit);
        for e in f.ru.iter_mut() {
            if let Ext::Fin(x) = e {
                hit(x)
            }
        }
        let run = || -> Result<Vec<Ext<f64>>, Error> {
            let r = Ranging::new(&f, &b, Options::default(), &never)?;
            let mut out = vec![Ext::Fin(*r.objective())];
            for j in 0..2 {
                let g = r.cost(j)?;
                out.extend([g.lo.value, g.lo.objective, g.hi.value, g.hi.objective, Ext::Fin(g.slope)]);
            }
            for i in 0..3 {
                let g = r.side(Var::Row(i), Side::Upper)?;
                out.extend([g.lo.value, g.lo.objective, g.hi.value, g.hi.objective, Ext::Fin(g.slope)]);
                let d = r.derivatives(Param::Side(Var::Row(i), Side::Upper))?;
                out.extend([d.left, d.right]);
            }
            let c = r.param_cost(&[1.0, -1.0], &-1e300, &1e300, false)?;
            out.extend(c.f.into_iter().chain(c.t).chain(c.slope).map(Ext::Fin));
            Ok(out)
        };
        match run() {
            Ok(v) => {
                fine += 1;
                assert!(v.iter().all(|x| x.fin().is_none_or(|x| x.is_finite())));
            }
            Err(_) => refused += 1,
        }
        // the exact mode takes the same data
        let ex = f.to_exact().unwrap();
        if let Ok(r) = Ranging::new(&ex, &b, Options::default(), &never) {
            r.cost(0).unwrap();
            r.unique().unwrap();
        }
    }
    println!("huge and tiny: {fine} answered, {refused} refused");
}

/// The 64-bit path of `Rat` against fractions on i128 and the big path, around the 64-bit limits.
#[test]
fn rational_arithmetic() {
    let edge = [0, 1, -1, 2, 3, -7, 1 << 31, (1 << 32) + 1, i64::MAX, i64::MAX - 1, -i64::MAX, i64::MIN, i64::MIN + 2, 6_700_417];
    let mut v = vec![];
    for a in edge {
        for b in edge {
            v.extend(Rat::new(a, b));
        }
    }
    let mut n = 0;
    for a in &v {
        assert_eq!(Rat::parse(&a.to_string()).as_ref(), Some(a));
        assert_eq!(a.neg().neg(), *a);
        for b in &v {
            n += 1;
            let (x, y) = (a.to_big(), b.to_big());
            assert_eq!(a.add(b).to_big(), &x + &y);
            assert_eq!(a.sub(b).to_big(), &x - &y);
            assert_eq!(a.mul(b).to_big(), &x * &y);
            assert_eq!(a.sub(b).add(b), *a);
            assert_eq!(a.compare(b), x.cmp(&y));
            if !b.is_zero() {
                assert_eq!(a.div(b).to_big(), &x / &y);
                assert_eq!(a.div(b).mul(b), *a);
            }
        }
    }
    for x in [0.1, -1.5, 5e-324, f64::MAX, f64::MIN_POSITIVE, 1e22, -3e-200] {
        let r = Rat::from_f64(x).unwrap();
        assert!((r.to_f64() / x - 1.0).abs() < 1e-15, "{x}");
    }
    assert_eq!(Rat::from_f64(0.1).unwrap().sub(&q(1, 10)).sgn(), 1);
    assert!(Rat::from_f64(f64::NAN).is_none() && Rat::parse("1/0").is_none() && Rat::parse("--1").is_none() && Rat::parse("").is_none());
    println!("pairs {n}");
}

/// Basis matrices 1 / (i + j + 1): f64 loses all digits; the answer must be an error, right, or marked.
#[test]
fn ill_conditioned_bases() {
    let (mut right, mut marked, mut refused) = (0, 0, 0);
    for m in 2..14 {
        for shift in 0..4 {
            let a: Vec<Vec<f64>> = (0..m).map(|i| (0..m).map(|j| 1.0 / (i + j + 1 + shift) as f64).collect()).collect();
            let act: Vec<Ext<f64>> = a.iter().map(|r| Ext::Fin(r.iter().sum::<f64>())).collect();
            let c = (0..m).map(|j| (0..m).map(|i| a[i][j] * (1 + i % 3) as f64).sum()).collect();
            let lp = Lp::dense(c, &a, act, vec![Ext::PosInf; m], vec![Ext::Fin(0.0); m], vec![Ext::Fin(2.5); m]).unwrap();
            let b = Basis { cols: vec![B; m], rows: vec![L; m] };
            let ex = lp.to_exact().unwrap();
            let exact = Ranging::new(&ex, &b, Options::default(), &never);
            let r = match Ranging::new(&lp, &b, Options::default(), &never) {
                Err(_) => {
                    refused += 1;
                    continue;
                }
                Ok(r) => r,
            };
            if exact.is_err() {
                assert!(r.doubtful());
                marked += m;
                continue;
            }
            for i in 0..m {
                let g = r.side(Var::Row(i), Side::Lower).unwrap();
                if g.doubtful {
                    marked += 1;
                    continue;
                }
                let x = exact.as_ref().unwrap().side(Var::Row(i), Side::Lower).unwrap();
                let (g, x) = (g.hi.value.fin().unwrap(), x.hi.value.fin().unwrap().to_f64());
                assert!((g - x).abs() <= 1e-6 * x.abs(), "{m} {i} {g} {x}");
                right += 1;
            }
        }
    }
    println!("ill conditioned: right {right}, marked doubtful {marked}, refused bases {refused}");
}

/// Prices that cancel to zero, in numbers that are not binary fractions: still an optimal basis, not an error.
#[test]
fn degenerate_f64_with_rounding() {
    // LP_SEED tries other data
    let seed = std::env::var("LP_SEED").ok().and_then(|s| s.parse().ok()).unwrap_or(404);
    let mut rng = Rng(seed);
    let (mut n_ok, mut n_marked, mut different, mut curves, mut curves_marked) = (0, 0, 0, 0, 0);
    for _ in 0..200 {
        let (lp, b) = regular(&mut rng, 20, 14, 40, 40);
        // every column and row times a third, a seventh, ...: nothing is exact any more
        let mut p = |k: usize| (0..k).map(|_| z([3, 7, 11, 13][rng.below(4) as usize])).collect::<Vec<_>>();
        let (rs, cs) = (p(14), p(20));
        let mut ex = lp.clone();
        let div = |e: &mut Ext<Rat>, s: &Rat| {
            if let Ext::Fin(x) = e {
                *x = x.div(s)
            }
        };
        for i in 0..14 {
            div(&mut ex.rl[i], &rs[i]);
            div(&mut ex.ru[i], &rs[i]);
        }
        for j in 0..20 {
            div(&mut ex.l[j], &q(1, 1).div(&cs[j]));
            div(&mut ex.u[j], &q(1, 1).div(&cs[j]));
            ex.c[j] = ex.c[j].div(&cs[j]);
            for k in ex.ptr[j]..ex.ptr[j + 1] {
                ex.val[k] = ex.val[k].div(&cs[j]).div(&rs[ex.idx[k]]);
            }
        }
        let fl = to_f64(&ex);
        let (rf, rx) = (Ranging::new(&fl, &b, Options::default(), &never).unwrap(), Ranging::new(&ex, &b, Options::default(), &never).unwrap());
        n_ok += 1;
        n_marked += i32::from(rf.doubtful());
        for j in 0..20 {
            let (a, x) = (rf.cost(j).unwrap(), rx.cost(j).unwrap());
            let ok = agree(&a.lo.value, &x.lo.value, 1.0) && agree(&a.hi.value, &x.hi.value, 1.0);
            let (d, e) = (rf.derivatives(Param::Cost(j)).unwrap(), rx.derivatives(Param::Cost(j)).unwrap());
            let ok = ok && agree(&d.left, &e.left, 1.0) && agree(&d.right, &e.right, 1.0) && d.two_sided == e.two_sided;
            different += i32::from(!ok && !a.doubtful && !d.doubtful);
        }
        let dc: Vec<i64> = (0..20).map(|_| rng.below(9) - 4).collect();
        let a = rf.param_cost(&dc.iter().map(|x| *x as f64).collect::<Vec<_>>(), &-3.0, &3.0, false).unwrap();
        let x = rx.param_cost(&dc.iter().map(|x| z(*x)).collect::<Vec<_>>(), &z(-3), &z(3), false).unwrap();
        let near = |a: &[f64], x: &[Rat]| a.len() == x.len() && a.iter().zip(x).all(|(a, x)| agree(&Ext::Fin(*a), &Ext::Fin(x.clone()), 1.0));
        let mut mv = vec![];
        for v in vars(&ex) {
            let (l, u) = match v {
                Var::Col(j) => (&ex.l[j], &ex.u[j]),
                Var::Row(i) => (&ex.rl[i], &ex.ru[i]),
            };
            let rate = rng.below(5) - 2;
            mv.extend(l.fin().map(|_| (v, Side::Lower, rate)));
            mv.extend(u.fin().map(|_| (v, Side::Upper, rate)));
        }
        let b2 = rf.param_sides(&mv.iter().map(|m| (m.0, m.1, m.2 as f64)).collect::<Vec<_>>(), &-3.0, &3.0, false).unwrap();
        let y2 = rx.param_sides(&mv.iter().map(|m| (m.0, m.1, z(m.2))).collect::<Vec<_>>(), &z(-3), &z(3), false).unwrap();
        for (a, x) in [(a, x), (b2, y2)] {
            curves += 1;
            curves_marked += i32::from(a.doubtful);
            different += i32::from(!a.doubtful && !(near(&a.t, &x.t) && near(&a.f, &x.f) && near(&a.slope, &x.slope) && a.left == x.left && a.right == x.right));
        }
        let (a, x) = (rf.unique().unwrap(), rx.unique().unwrap());
        different += i32::from((a.primal, a.dual) != (x.primal, x.dual) && !a.doubtful);
    }
    println!("degenerate with rounding: bases {n_ok}, marked {n_marked}, curves {curves}, marked {curves_marked}, different and not doubtful {different}");
    assert_eq!(different, 0);
}

const INF: f64 = f64::INFINITY;

fn ext(v: &[f64]) -> Vec<Ext<f64>> {
    let one = |x: &f64| if *x == INF { Ext::PosInf } else if *x == -INF { Ext::NegInf } else { Ext::Fin(*x) };
    v.iter().map(one).collect()
}

fn small(c: &[f64], a: &[&[f64]], rows: (&[f64], &[f64]), cols: (&[f64], &[f64])) -> Lp<f64> {
    let a: Vec<Vec<f64>> = a.iter().map(|r| r.to_vec()).collect();
    Lp::dense(c.to_vec(), &a, ext(rows.0), ext(rows.1), ext(cols.0), ext(cols.1)).unwrap()
}

/// A basic x that is zero up to rounding must not become an infinite objective (a mistake of round 1).
#[test]
fn a_slope_of_rounding_noise_is_zero() {
    let a: [&[f64]; 3] = [&[-71., 98., 97.], &[-72., 20., 20.], &[26., -78., -78.]];
    let lp = small(&[-361., 22., 23.], &a, (&[-513., -48., 442.], &[-511., INF, 442.]), (&[-8., -INF, -6.], &[-1., 1., INF]));
    let b = Basis { cols: vec![B, B, B], rows: vec![U, L, L] };
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    let g = r.cost(1).unwrap();
    assert_eq!((g.slope, g.doubtful), (0.0, false));
    assert_eq!(g.lo.value, Ext::NegInf);
    assert!((g.lo.objective.fin().unwrap() - 223.0).abs() < 1e-9);
    let d = r.derivatives(Param::Cost(1)).unwrap();
    assert_eq!((d.left, d.right), (Ext::Fin(0.0), Ext::Fin(0.0)));
}

/// x1 + K x3 >= 3, x2 - K x3 >= 4 with costs C, C, c3: the price of x3 is c3 - C K + C K. In f64 c3 is lost.
#[test]
fn a_zero_that_lost_a_term_is_doubtful() {
    let program = |k: f64, c: [f64; 3], l: f64| small(&c, &[&[1., 0., k], &[0., 1., -k]], (&[3., 4.], &[INF; 2]), (&[l, l, 0.], &[INF; 3]));
    let b = Basis { cols: vec![B, B, L], rows: vec![L, L] };
    for (k, c3, l) in [(1e8, 1.0, 0.0), (1e8, -1.0, -INF), (1e6, -5e-5, -INF)] {
        let lp = program(k, [k, k, c3], l);
        // an error would do as well, but not an unmarked answer
        if let Ok(r) = Ranging::new(&lp, &b, Options::default(), &never) {
            assert!(r.doubtful() && r.cost(2).unwrap().doubtful && r.unique().unwrap().doubtful, "{k} {c3}");
            assert!(r.derivatives(Param::Cost(2)).unwrap().doubtful);
        }
    }
    // harmless sizes are not marked, whatever the units
    for s in [1.0, 1e-30, 1e30] {
        let lp = program(7.0, [7.0 * s, 7.0 * s, 0.0], 0.0);
        assert!(!Ranging::new(&lp, &b, Options::default(), &never).unwrap().doubtful());
    }
    // the price of the basic x3 itself, a zero of the LU solve: y3 = c3 - K C + K C
    let a: [&[f64]; 3] = [&[1., 0., 1e8], &[0., 1., -1e8], &[0., 0., 1.]];
    let lp = small(&[1e8, 1e8, -1.0], &a, (&[3., 4., 5.], &[INF; 3]), (&[-INF; 3], &[INF; 3]));
    if let Ok(r) = Ranging::new(&lp, &Basis { cols: vec![B; 3], rows: vec![L; 3] }, Options::default(), &never) {
        assert!(r.doubtful());
    }
    // values: 1e8 x1 - 1e8 x2 + x3 <= 0 at (1e8, 1e8, 1) is violated by 1
    let lp = small(&[0.0; 3], &[&[1e8, -1e8, 1.]], (&[-INF], &[0.]), (&[1e8, 1e8, 1.], &[INF; 3]));
    if let Ok(r) = Ranging::new(&lp, &Basis { cols: vec![L; 3], rows: vec![B] }, Options::default(), &never) {
        assert!(r.doubtful());
    }
}

/// An entry too small for the ratio test that would have ended the interval first is not passed over in silence.
#[test]
fn an_ignored_entry_is_doubtful() {
    // exact: x0 <= 1 from the second row; its entry is 1e-15 of the first
    let lp = small(&[1.0], &[&[1e15], &[1.0]], (&[-INF; 2], &[1e20, 1.0]), (&[0.0], &[INF]));
    let r = Ranging::new(&lp, &Basis { cols: vec![L], rows: vec![B, B] }, Options::default(), &never).unwrap();
    assert!(!r.doubtful());
    let g = r.side(Var::Col(0), Side::Lower).unwrap();
    assert!(g.doubtful || g.hi.value == Ext::Fin(1.0));
}

/// The same loss in the rates of a curve and in its later bases.
#[test]
fn a_lost_term_marks_the_curve() {
    let k = 1e6;
    let lp = small(&[0., 0., 1.], &[&[1., 0., k], &[0., 1., -k]], (&[3., 4.], &[INF; 2]), (&[-INF, -INF, 0.], &[INF; 3]));
    let b = Basis { cols: vec![B, B, L], rows: vec![L, L] };
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    assert!(!r.doubtful());
    // exact: unbounded from t = 200
    assert!(r.param_cost(&[k, k, -0.005], &0.0, &1000.0, false).map_or(true, |c| c.doubtful));
}

/// Only the second basis of the curve loses a term: x4, x5 with costs 2 K t give way to x1, x2 with costs K at t = 1/2,
/// and then the price of x3 is 1 - K K + K K.
#[test]
fn a_term_lost_in_a_later_basis_marks_the_curve() {
    let k = 1e8;
    let a: [&[f64]; 2] = [&[1., 0., k, 1., 0.], &[0., 1., -k, 0., 1.]];
    let lp = small(&[k, k, 1., 0., 0.], &a, (&[3., 4.], &[INF; 2]), (&[0.; 5], &[INF; 5]));
    let r = Ranging::new(&lp, &Basis { cols: vec![L, L, L, B, B], rows: vec![L, L] }, Options::default(), &never).unwrap();
    let curve = |t: f64| r.param_cost(&[0., 0., 0., 2. * k, 2. * k], &0., &t, false).unwrap();
    let c = curve(0.25);
    assert_eq!((c.t, c.doubtful), (vec![0.0, 0.25], false));
    let c = curve(1.0);
    assert_eq!((c.t, c.doubtful), (vec![0.0, 0.5, 1.0], true));
}

/// Rooms, sums and crossing times that are not finite f64 are errors, never a yes.
#[test]
fn overflow_is_an_error() {
    let one = Basis { cols: vec![L], rows: vec![] };
    let run = |c: f64, l: f64, u: f64| small(&[c], &[], (&[], &[]), (&[l], &[u]));
    let lp = run(0.0, -1.5e308, 1.5e308);
    let r = Ranging::new(&lp, &one, Options::default(), &never).unwrap();
    let change = (Param::Side(Var::Col(0), Side::Lower), 1.7e308);
    assert_eq!(r.hundred_percent(&[change.clone(), change]).err(), Some(Error::Overflow));
    let lp = run(1e-300, 0.0, INF);
    let r = Ranging::new(&lp, &one, Options::default(), &never).unwrap();
    assert_eq!(r.hundred_percent(&[(Param::Cost(0), -1e300)]).err(), Some(Error::Overflow));
    let close = |r: &Ranging<f64>, v: f64, t: f64| r.param_sides(&[(Var::Col(0), Side::Lower, v), (Var::Col(0), Side::Upper, -v)], &0.0, &t, false);
    let lp = run(0.0, -1e308, 1e308);
    let r = Ranging::new(&lp, &one, Options::default(), &never).unwrap();
    assert_eq!(close(&r, 1e300, 1e9).err(), Some(Error::Overflow));
    // the rate of closing overflows, the bounds do not
    let lp = run(0.0, -1e307, 1e307);
    let r = Ranging::new(&lp, &one, Options::default(), &never).unwrap();
    assert_eq!(close(&r, 1e308, 0.05).err(), Some(Error::Overflow));
}

/// f64: the 100 percent rule at a sum of 1 up to rounding is marked; exact mode decides it.
#[test]
fn a_sum_of_one_up_to_rounding_is_doubtful() {
    let (lp, b) = textbook();
    let fl = to_f64(&lp);
    let r = Ranging::new(&fl, &b, Options::default(), &never).unwrap();
    let p = |i| Param::Side(Var::Row(i), Side::Upper);
    assert!(r.hundred_percent(&[(p(1), 3.0), (p(2), 3.0)]).unwrap().doubtful);
    assert!(!r.hundred_percent(&[(p(1), 3.0), (p(2), 2.0)]).unwrap().doubtful);
}

/// A basic variable with equal bounds has no sign condition, so the rule holds for one of its sides with a cost change.
#[test]
fn the_100_percent_rule_and_a_basic_equation() {
    let lp = Lp::dense(vec![z(1)], &[vec![z(1)]], vec![fin(0, 1)], vec![fin(0, 1)], vec![fin(0, 1)], vec![Ext::PosInf]).unwrap();
    let r = Ranging::new(&lp, &Basis { cols: vec![L], rows: vec![B] }, Options::default(), &never).unwrap();
    let h = r.hundred_percent(&[(Param::Cost(0), z(1)), (Param::Side(Var::Row(0), Side::Lower), z(-1))]).unwrap();
    assert!(h.within);
}

/// A blocking variable and the opposite bound at the same place up to rounding: `Crossing`, as in exact mode.
#[test]
fn a_tie_with_the_crossing_in_f64() {
    // x0 basic: x0 = s / 10 with x0 <= 3 / 10 (rounded up in f64), and the row s <= 3
    for u in [0.3 - 3e-17, 0.3, 0.1 * 3.0] {
        let lp = small(&[1.0], &[&[10.0]], (&[1.0], &[3.0]), (&[-INF], &[u]));
        let r = Ranging::new(&lp, &Basis { cols: vec![B], rows: vec![L] }, Options::default(), &never).unwrap();
        for u in [u, u * (1.0 - 2e-16), u * (1.0 - 4e-16)] {
            let mut lp = lp.clone();
            lp.u[0] = Ext::Fin(u);
            let r = Ranging::new(&lp, &r.basis(), Options::default(), &never).unwrap();
            let g = r.side(Var::Row(0), Side::Lower).unwrap();
            assert_eq!((g.hi.value, g.hi.block, g.hi.enter), (Ext::Fin(3.0), Block::Crossing, None));
        }
    }
}

/// f64 against exact on small integer programs, some columns nearly parallel: every public result agrees or is marked.
#[test]
fn nearly_parallel_columns() {
    compare_with_exact("nearly parallel", 17, &[9, 100, 1000, 10_000_000], |rng, n, m, size| {
        let mut a: Vec<Vec<i64>> = (0..m).map(|_| (0..n).map(|_| rng.below(2 * size + 1) - size).collect()).collect();
        for j in 1..n {
            if rng.chance(40) {
                let (k, sign) = (rng.below(j as i64) as usize, if rng.chance(50) { 1 } else { -1 });
                a.iter_mut().for_each(|r| r[j] = sign * r[k] + rng.below(3) - 1);
            }
        }
        a
    });
}

/// LP_SEED and LP_COUNT (programs per size of the entries) try other data.
fn compare_with_exact(name: &str, seed: u64, sizes: &[i64], matrix: impl Fn(&mut Rng, usize, usize, i64) -> Vec<Vec<i64>>) {
    let env = |s: &str, d| std::env::var(s).ok().and_then(|s| s.parse().ok()).unwrap_or(d);
    let mut rng = Rng(env("LP_SEED", seed));
    let count = env("LP_COUNT", 1000);
    let mut total = 0;
    for &size in sizes {
        let (mut bases, mut marked, mut results, mut bad) = (0, 0, 0, 0);
        for _ in 0..count {
            let (n, m) = (1 + rng.below(5) as usize, 1 + rng.below(4) as usize);
            let (ex, b) = around(&mut rng, n, m, 30, |rng| matrix(rng, n, m, size));
            let fl = to_f64(&ex);
            let Ok(rx) = Ranging::new(&ex, &b, Options::default(), &never) else { continue };
            // an error is not a wrong answer
            let Ok(rf) = Ranging::new(&fl, &b, Options::default(), &never) else { continue };
            bases += 1;
            marked += i32::from(rf.doubtful());
            let near = |a: &Ext<f64>, x: &Ext<Rat>, unit: f64| match (a, x) {
                (Ext::Fin(a), Ext::Fin(x)) => (a - x.to_f64()).abs() <= 1e-5 * (unit + x.to_f64().abs()),
                (a, x) => a.fin().is_none() && x.fin().is_none() && (*a == Ext::PosInf) == (*x == Ext::PosInf),
            };
            let f = 1.0 + rx.objective().to_f64().abs();
            let mut check = |ok: bool, doubtful: bool| {
                results += 1;
                bad += i32::from(!ok && !doubtful);
            };
            let mut params: Vec<Param> = (0..n).map(Param::Cost).collect();
            for v in vars(&ex) {
                params.extend([Side::Lower, Side::Upper, Side::Both].map(|s| Param::Side(v, s)));
            }
            for p in params {
                let (g, x) = match p {
                    Param::Cost(j) => (rf.cost(j), rx.cost(j)),
                    Param::Side(v, s) => (rf.side(v, s), rx.side(v, s)),
                };
                let (Ok(g), Ok(x)) = (g, x) else { continue };
                let unit = 1.0 + g.current.fin().map_or(0.0, |c| c.abs());
                let mut ok = near(&Ext::Fin(g.slope), &Ext::Fin(x.slope.clone()), 1.0);
                for (g, x) in [(&g.lo, &x.lo), (&g.hi, &x.hi)] {
                    ok &= near(&g.value, &x.value, unit) && near(&g.objective, &x.objective, f);
                }
                check(ok, g.doubtful);
                let (Ok(g), Ok(x)) = (rf.derivatives(p), rx.derivatives(p)) else { continue };
                check(near(&g.left, &x.left, 1.0) && near(&g.right, &x.right, 1.0) && g.two_sided == x.two_sided, g.doubtful);
            }
            if let (Ok(g), Ok(x)) = (rf.unique(), rx.unique()) {
                check((g.primal, g.dual) == (x.primal, x.dual), g.doubtful);
            }
            let dc: Vec<i64> = (0..n).map(|_| rng.below(7) - 3).collect();
            let mut mv = vec![];
            for (v, (l, u)) in vars(&ex).into_iter().zip(ex.l.iter().zip(&ex.u).chain(ex.rl.iter().zip(&ex.ru))) {
                let rate = rng.below(5) - 2;
                mv.extend(l.fin().map(|_| (v, Side::Lower, rate)));
                mv.extend(u.fin().map(|_| (v, Side::Upper, rate)));
            }
            let curves = [
                (rf.param_cost(&dc.iter().map(|x| *x as f64).collect::<Vec<_>>(), &-5.0, &5.0, false), rx.param_cost(&dc.iter().map(|x| z(*x)).collect::<Vec<_>>(), &z(-5), &z(5), false)),
                (
                    rf.param_sides(&mv.iter().map(|m| (m.0, m.1, m.2 as f64)).collect::<Vec<_>>(), &-5.0, &5.0, false),
                    rx.param_sides(&mv.iter().map(|m| (m.0, m.1, z(m.2))).collect::<Vec<_>>(), &z(-5), &z(5), false),
                ),
            ];
            for (g, x) in curves {
                let (Ok(g), Ok(x)) = (g, x) else { continue };
                // breakpoints may lie closer together than rounding can tell, so compare the ends and the exact points
                let at = |t: f64| {
                    let k = g.t.windows(2).position(|w| t <= w[1]).unwrap_or(g.slope.len().saturating_sub(1));
                    g.f[k] + g.slope.get(k).map_or(0.0, |s| s * (t - g.t[k]))
                };
                let close = |a: Option<&f64>, x: Option<&Rat>| match (a, x) {
                    (Some(a), Some(x)) => (a - x.to_f64()).abs() <= 1e-5,
                    (a, x) => a.is_none() && x.is_none(),
                };
                let mut ok = g.left == x.left && g.right == x.right && close(g.t.first(), x.t.first()) && close(g.t.last(), x.t.last());
                if ok {
                    let big = x.f.iter().fold(f, |a, x| a.max(x.to_f64().abs()));
                    ok = x.t.iter().zip(&x.f).all(|(t, v)| (at(t.to_f64()) - v.to_f64()).abs() <= 1e-5 * big);
                }
                check(ok, g.doubtful);
            }
        }
        println!("{name}, entries to {size}: bases {bases}, marked {marked}, results {results}, different and not doubtful {bad}");
        total += bad;
    }
    assert_eq!(total, 0);
}

/// Prices far below the costs, over basic columns that are nearly parallel.
#[test]
fn small_prices_over_nearly_parallel_columns() {
    let run = |lp: &Lp<f64>, price: f64| {
        let (n, m) = (lp.c.len(), lp.rows);
        let b = Basis { cols: (0..n).map(|j| if j < m { B } else { L }).collect(), rows: vec![L; m] };
        let r = Ranging::new(lp, &b, Options::default(), &never)?;
        let (g, d, u) = (r.side(Var::Col(m), Side::Lower)?, r.derivatives(Param::Side(Var::Col(m), Side::Lower))?, r.unique()?);
        let c = r.cost(m)?;
        assert!(r.doubtful() || (r.reduced_costs()[m] == price && u.primal), "{:?}", r.reduced_costs());
        assert!(g.doubtful || g.slope == price);
        assert!(d.doubtful || (d.left == Ext::Fin(price) && d.right == Ext::Fin(price) && d.two_sided));
        assert!(c.doubtful || c.lo.value == Ext::Fin(lp.c[m] - price));
        assert!(u.doubtful || u.primal);
        Ok::<bool, Error>(r.doubtful())
    };
    let a = small(
        &[8717511078., 8717515512., -6758724329.],
        &[&[6638070., 6638067., -4968304.], &[7293688., 7293697., -5802691.]],
        (&[16615648., 17569442.], &[INF; 2]),
        (&[-54., -42., 2.], &[INF; 3]),
    );
    assert!(run(&a, 2.0).is_ok());
    // not optimal: the price is -1
    let b = small(
        &[-20082808., -20082808., -924066245.],
        &[&[-309158., -309143., -838582.], &[283144., 283129., -358395.]],
        (&[-5738610., -376345.], &[INF; 2]),
        (&[-51., -44., 5.], &[INF; 3]),
    );
    let r = run(&b, -1.0);
    assert!(r == Err(Error::DualInfeasible(Var::Col(2))) || r == Ok(true), "{r:?}");
    let c = small(
        &[-118308264., -8556., -118312474., 7452133.],
        &[&[-56082., 6., -56060., -88951.], &[-48528., -12., -48550., 42672.], &[-87384., 0., -87372., 36349.]],
        (&[326690., 522212., 859058.], &[INF; 3]),
        (&[-42., -514., -800., 2.], &[100., 700., 583., INF]),
    );
    assert!(run(&c, 9.0).is_ok());
}

/// The same at random: a true price of +-1 to +-99, two basic columns that differ by at most 20 per entry.
/// LP_SEED and LP_COUNT (programs per size) try other data.
#[test]
fn random_small_prices() {
    let env = |s: &str, d| std::env::var(s).ok().and_then(|s| s.parse().ok()).unwrap_or(d);
    let mut rng = Rng(env("LP_SEED", 5));
    let count = env("LP_COUNT", 5000);
    for (size, m) in [(1000i64, 3usize), (100_000, 3), (1_000_000, 2), (10_000_000, 2), (10_000_000, 3)] {
        let (mut right, mut marked, mut refused, mut wrong) = (0, 0, 0, 0);
        for _ in 0..count {
            let mut a: Vec<Vec<i64>> = (0..m).map(|_| (0..=m).map(|_| rng.below(2 * size + 1) - size).collect()).collect();
            a.iter_mut().for_each(|r| r[1] = r[0] + rng.below(41) - 20);
            let y: Vec<i64> = (0..m).map(|_| 1 + rng.below(1000)).collect();
            let mut price = 1 + rng.below(99);
            if rng.chance(50) {
                price = -price;
            }
            let c: Vec<f64> = (0..=m).map(|j| ((0..m).map(|i| a[i][j] * y[i]).sum::<i64>() + if j == m { price } else { 0 }) as f64).collect();
            let x: Vec<i64> = (0..=m).map(|_| rng.below(100) - 50).collect();
            let rl: Vec<f64> = a.iter().map(|r| r.iter().zip(&x).map(|(p, q)| p * q).sum::<i64>() as f64).collect();
            let l: Vec<f64> = x.iter().enumerate().map(|(j, x)| (x - if j < m { 5 } else { 0 }) as f64).collect();
            let rows: Vec<Vec<f64>> = a.iter().map(|r| r.iter().map(|x| *x as f64).collect()).collect();
            let lp = Lp::dense(c.clone(), &rows, ext(&rl), vec![Ext::PosInf; m], ext(&l), vec![Ext::PosInf; m + 1]).unwrap();
            let b = Basis { cols: (0..=m).map(|j| if j < m { B } else { L }).collect(), rows: vec![L; m] };
            match Ranging::new(&lp, &b, Options::default(), &never) {
                Err(Error::Singular) => refused += 1,
                Err(e) => {
                    if price < 0 && e == Error::DualInfeasible(Var::Col(m)) {
                        right += 1
                    } else {
                        wrong += 1
                    }
                }
                Ok(r) if r.doubtful() => marked += 1,
                Ok(r) => {
                    let g = r.cost(m).unwrap();
                    let ok = price > 0 && r.reduced_costs()[m] == price as f64 && (g.doubtful || g.lo.value == Ext::Fin(c[m] - price as f64));
                    if ok {
                        right += 1
                    } else {
                        wrong += 1
                    }
                }
            }
        }
        println!("small prices, entries to {size}, {m} rows: right {right}, marked {marked}, refused {refused}, different and not doubtful {wrong}");
        assert_eq!(wrong, 0);
    }
}

/// Ordinary programs with a few entries d * 10^k, k <= 8. Everything is compared as in
/// `nearly_parallel_columns`.
#[test]
fn a_few_big_entries() {
    compare_with_exact("big entries", 23, &[3, 9], |rng, n, m, size| {
        let mut a: Vec<Vec<i64>> = (0..m).map(|_| (0..n).map(|_| rng.below(2 * size + 1) - size).collect()).collect();
        for _ in 0..1 + rng.below(3) {
            let (i, j) = (rng.below(m as i64) as usize, rng.below(n as i64) as usize);
            a[i][j] = (rng.below(19) - 9) * 10i64.pow(rng.below(9) as u32);
        }
        a
    });
}

/// An entry of 1e-16 beside entries of size 1 in a row of the tableau blocks at once.
#[test]
fn a_tiny_entry_at_price_zero_is_not_passed_over() {
    // basic x0 = (r0 - x1 - 1e-16 x2): the price of x2 is 0, so the cost of x0 cannot rise at all
    let lp = small(&[1., 5., 1e-16], &[&[1., 1., 1e-16]], (&[1.], &[INF]), (&[0.; 3], &[INF; 3]));
    let b = Basis { cols: vec![B, L, L], rows: vec![L] };
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    let g = r.cost(0).unwrap();
    assert!(g.doubtful || g.hi.value == Ext::Fin(1.0), "{g:?}");
}

/// The objective, the slopes and the values of curves lose no term in silence.
#[test]
fn terms_of_the_objective() {
    let k = 1e8;
    let own = [Basis { cols: vec![L, L, U], rows: vec![] }, Basis { cols: vec![L, B, B], rows: vec![L, U] }];
    let one = |c: &[f64], l: &[f64], u: &[f64]| small(c, &[], (&[], &[]), (l, u));
    let lp = one(&[1., k, -k], &[1., k, -INF], &[INF, INF, k]);
    let r = Ranging::new(&lp, &own[0], Options::default(), &never).unwrap();
    assert_eq!((*r.objective(), r.doubtful()), (1.0, false));
    // two rows hold x1 and x2
    let lp = small(&[1., k, -k], &[&[0., 1., 0.], &[0., 0., 1.]], (&[k, -INF], &[INF, k]), (&[1., -INF, -INF], &[INF; 3]));
    let r = Ranging::new(&lp, &own[1], Options::default(), &never).unwrap();
    assert_eq!((*r.objective(), r.doubtful()), (1.0, false));
    let lp = one(&[5., 5. * k, -5. * k], &[1., k, -INF], &[INF, INF, k]);
    let r = Ranging::new(&lp, &own[0], Options::default(), &never).unwrap();
    let c = r.param_cost(&[1., k, -k], &0., &1., false).unwrap();
    assert_eq!((c.f, c.slope, c.doubtful), (vec![5., 6.], vec![1.], false));
    let lp = one(&[1., k, -k], &[0., 0., -INF], &[INF, INF, 0.]);
    let r = Ranging::new(&lp, &own[0], Options::default(), &never).unwrap();
    let mv = [(Var::Col(0), Side::Lower, 1.), (Var::Col(1), Side::Lower, k), (Var::Col(2), Side::Upper, k)];
    let c = r.param_sides(&mv, &0., &1., false).unwrap();
    assert_eq!((c.f, c.slope, c.doubtful), (vec![0., 1.], vec![1.], false));
    // too much even for twice the digits: 1e40 - 1e40 + 1
    let lp = one(&[1., 1e20, -1e20], &[1., 1e20, -INF], &[INF, INF, 1e20]);
    let r = Ranging::new(&lp, &own[0], Options::default(), &never).unwrap();
    assert!(r.doubtful());
    let (g, d) = (r.cost(0).unwrap(), r.derivatives(Param::Cost(0)).unwrap());
    assert!(g.doubtful && d.doubtful);
}

/// The limits hold for a whole call, not for each direction.
#[test]
fn limits_of_a_whole_call() {
    // 80 columns in [-1, 1], costs 2 j - 79 + t: 40 flips on each side of t = 0
    let n = 80;
    let c: Vec<f64> = (0..n).map(|j| (2 * j - 79) as f64).collect();
    let lp = small(&c, &[], (&[], &[]), (&vec![-1.; n as usize], &vec![1.; n as usize]));
    let b = Basis { cols: c.iter().map(|c| if *c > 0. { L } else { U }).collect(), rows: vec![] };
    let curve = |max_pivots, max_fill| {
        let o = Options { max_pivots, max_fill, ..Options::default() };
        Ranging::new(&lp, &b, o, &never).unwrap().param_cost(&[1.; 80], &-1000., &1000., true).map(|c| (c.slope.len(), c.legs.len()))
    };
    // 81 pieces; the one around 0 is walked, and kept, once in each direction
    assert_eq!(curve(80, 82 * 80), Ok((81, 82)));
    assert_eq!(curve(79, 82 * 80), Err(Error::PivotLimit));
    assert_eq!(curve(40, 82 * 80), Err(Error::PivotLimit));
    assert_eq!(curve(80, 82 * 80 - 1), Err(Error::TooLarge));
    let lp = small(&[0., 0.], &[], (&[], &[]), (&[0., 0.], &[1., 1.]));
    let o = |max_pivots| Options { max_pivots, ..Options::default() };
    let b = Basis { cols: vec![L, L], rows: vec![] };
    // uniqueness: both columns flip
    assert_eq!(Ranging::new(&lp, &b, o(1), &never).unwrap().unique().err(), Some(Error::PivotLimit));
    assert!(!Ranging::new(&lp, &b, o(2), &never).unwrap().unique().unwrap().primal);
    // derivatives: x0 = 5 - x1 + x2, all costs 0; one flip on each side
    let lp3 = small(&[0.; 3], &[&[1., 1., -1.]], (&[5.], &[5.]), (&[0.; 3], &[10., 1., 1.]));
    let b3 = Basis { cols: vec![B, L, L], rows: vec![L] };
    assert_eq!(Ranging::new(&lp3, &b3, o(1), &never).unwrap().derivatives(Param::Cost(0)).err(), Some(Error::PivotLimit));
    let d = Ranging::new(&lp3, &b3, o(2), &never).unwrap().derivatives(Param::Cost(0)).unwrap();
    assert_eq!((d.left, d.right), (Ext::Fin(6.), Ext::Fin(4.)));
    // a free column with price 0 is brought into the basis, which counts too
    let lp = small(&[0.], &[&[1.]], (&[0.], &[0.]), (&[-INF], &[INF]));
    let b = Basis { cols: vec![F], rows: vec![B] };
    assert_eq!(Ranging::new(&lp, &b, o(0), &never).unwrap().unique().err(), Some(Error::PivotLimit));
    assert!(Ranging::new(&lp, &b, o(2), &never).unwrap().unique().unwrap().primal);
}

/// Two bounds that meet at the requested end up to rounding; the basis of a single point.
#[test]
fn ends_and_bases_of_short_curves() {
    let lp = small(&[1.], &[], (&[], &[]), (&[0.1], &[0.3]));
    let r = Ranging::new(&lp, &Basis { cols: vec![L], rows: vec![] }, Options::default(), &never).unwrap();
    let c = r.param_sides(&[(Var::Col(0), Side::Lower, 0.1)], &0., &2., false).unwrap();
    assert_eq!((c.right, c.t, c.doubtful), (CurveEnd::Reached, vec![0., 2.], true));
    for (t0, t1) in [(0., 0.), (1., 1.), (-1., -1.)] {
        let c = r.param_cost(&[0.5], &t0, &t1, true).unwrap();
        assert_eq!((c.t, c.legs), (vec![t0], vec![Leg { from: t0, to: t0, basis: r.basis() }]));
    }
}

/// f64: places closer together than 1e-12 count as a tie, with a mark; slopes that differ in the last digits do not.
#[test]
fn near_ties_are_doubtful() {
    let run = |gap: f64| {
        let lp = small(&[1., 1. + gap], &[], (&[], &[]), (&[0., 0.], &[1., 1.]));
        let r = Ranging::new(&lp, &Basis { cols: vec![L, L], rows: vec![] }, Options::default(), &never).unwrap();
        r.param_cost(&[-1., -1.], &0., &4., false).unwrap()
    };
    let c = run(0.);
    assert_eq!((c.t, c.slope, c.doubtful), (vec![0., 1., 4.], vec![0., -2.], false));
    assert!(run(1e-13).doubtful);
    let c = run(1e-7);
    assert_eq!((c.t.len(), c.doubtful), (4, false));
    // the slope changes by a relative 2.6e-13 at t = 1: a true breakpoint
    let lp = small(&[1., 0.], &[], (&[], &[]), (&[0., 1e12], &[1., 1e12]));
    let r = Ranging::new(&lp, &Basis { cols: vec![L, L], rows: vec![] }, Options::default(), &never).unwrap();
    let c = r.param_cost(&[-1., 4.], &0., &4., false).unwrap();
    assert_eq!((c.t, c.doubtful), (vec![0., 1., 4.], false));
}

/// x_{i+1} = g x_i for k steps, then x_{i+1} = x_i / g for k steps. The last value is near 1, those in the
/// middle are products that leave the range in which double-double keeps its digits.
fn chain(g: f64, k: usize, last: (f64, f64)) -> (Lp<f64>, Basis) {
    let m = 2 * k;
    let (mut ptr, mut idx, mut val) = (vec![0], vec![], vec![]);
    for j in 0..=m {
        if j > 0 {
            idx.push(j - 1);
            val.push(1.0);
        }
        if j < m {
            idx.push(j);
            val.push(if j < k { -g } else { -1.0 / g });
        }
        ptr.push(idx.len());
    }
    let (mut l, mut u, mut c) = (vec![-INF; m + 1], vec![INF; m + 1], vec![0.0; m + 1]);
    (l[0], u[0], c[0]) = (1.0, 3.0, 1.0);
    (l[m], u[m]) = last;
    let lp = Lp { rows: m, c, ptr, idx, val, rl: ext(&vec![0.0; m]), ru: ext(&vec![0.0; m]), l: ext(&l), u: ext(&u) };
    let mut cols = vec![B; m + 1];
    cols[0] = L;
    (lp, Basis { cols, rows: vec![L; m] })
}

#[test]
fn products_that_underflow_are_not_trusted() {
    for (g, k) in [(1e-3, 107), (1e-23, 14), (1e-20, 16), (0.1, 322), (1e-3, 108)] {
        let run = |last| {
            let (lp, b) = chain(g, k, last);
            Ranging::new(&lp, &b, Options::default(), &never).map(|r| (r.x()[2 * k], r.doubtful()))
        };
        // no bound; a bound that is violated; a bound that holds
        assert!(run((-INF, INF)).map_or_else(|e| e == Error::Overflow, |r| r.1), "{g} {k}");
        assert!(run((-INF, 0.99999)).map_or_else(|e| e == Error::Overflow, |r| r.1), "{g} {k}");
        assert!(run((0.9999, INF)).map_or_else(|e| e == Error::Overflow, |r| r.1), "{g} {k}");
    }
    // the same chain a little shorter: every number is accurate and nothing is marked
    let (lp, b) = chain(1e-3, 60, (0.9999, 1.0001));
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    assert!((r.x()[120] - 1.0).abs() < 1e-13 && !r.doubtful());
    // the basis is fine (all values are 0), but the row and the column of the tableau, the rates of a curve and of the
    // derivatives, and the extra solves of `unique` go through the chain
    let (mut lp, b) = chain(1e-3, 107, (-INF, INF));
    lp.l[0] = Ext::Fin(0.0);
    lp.c[0] = 0.0;
    let r = Ranging::new(&lp, &b, Options::default(), &never).unwrap();
    assert!(!r.doubtful());
    let marked = |r: Result<bool, Error>| r.map_or_else(|e| e == Error::Overflow, |d| d);
    let low = (Var::Col(0), Side::Lower);
    assert!(marked(r.cost(214).map(|g| g.doubtful)));
    assert!(marked(r.side(low.0, low.1).map(|g| g.doubtful)));
    assert!(marked(r.derivatives(Param::Cost(214)).map(|g| g.doubtful)));
    assert!(marked(r.derivatives(Param::Side(low.0, low.1)).map(|g| g.doubtful)));
    assert!(marked(r.param_sides(&[(low.0, low.1, 1.0)], &0.0, &1.0, false).map(|g| g.doubtful)));
    assert!(marked(r.unique().map(|g| g.doubtful)));
}
