use lp_basis_lu::{BasisLu, ColMatrix, Error, Options, MAX_ROWS};
use std::cell::Cell;

const NEVER: &dyn Fn() -> bool = &|| false;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.next() >> 11) % n as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

type Col = Vec<(usize, f64)>;

fn matrix(m: usize, cols: &[Col]) -> ColMatrix {
    let (mut p, mut r, mut v) = (vec![0], vec![], vec![]);
    for c in cols {
        c.iter().for_each(|e| {
            r.push(e.0);
            v.push(e.1)
        });
        p.push(r.len());
    }
    ColMatrix::new(m, cols.len(), &p, &r, &v).unwrap()
}

fn factor(cols: &[Col]) -> Result<BasisLu, Error> {
    let m = cols.len();
    BasisLu::factor(&matrix(m, cols), &(0..m).collect::<Vec<_>>(), Options::default(), NEVER)
}

/// A random column with k distinct rows and small integer entries.
fn column(rng: &mut Rng, m: usize, k: usize) -> Col {
    let mut c: Col = vec![];
    while c.len() < k.min(m) {
        let i = rng.below(m);
        if c.iter().all(|e| e.0 != i) {
            let s = if rng.below(2) == 0 { 1.0 } else { -1.0 };
            c.push((i, s * (1 + rng.below(9)) as f64));
        }
    }
    c
}

/// A nonsingular-looking basis: a random diagonal under a shuffle, and random entries.
fn random_basis(rng: &mut Rng, m: usize, k: usize) -> Vec<Col> {
    let mut perm: Vec<usize> = (0..m).collect();
    (1..m).rev().for_each(|i| perm.swap(i, rng.below(i + 1)));
    perm.iter()
        .map(|&i| {
            let extra = rng.below(k + 1);
            let mut c = column(rng, m, extra);
            c.retain(|e| e.0 != i);
            c.push((i, (10 + rng.below(9)) as f64));
            c
        })
        .collect()
}

/// max |r| / (norm(B) norm(x) + norm(a)) for Bx = a or B'x = a, with exact products and sums where they fit.
fn residual(cols: &[Col], x: &[f64], a: &[f64], trans: bool) -> f64 {
    let m = cols.len();
    let mut r = a.to_vec();
    let mut row = vec![0.0f64; m];
    for (j, c) in cols.iter().enumerate() {
        for &(i, v) in c {
            let (i, j) = if trans { (j, i) } else { (i, j) };
            r[i] = (-v).mul_add(x[j], r[i]);
            row[i] += v.abs();
        }
    }
    let top = |v: &[f64]| v.iter().fold(0.0f64, |a, x| a.max(x.abs()));
    top(&r) / (top(&row) * top(x) + top(a)).max(f64::MIN_POSITIVE)
}

fn dense(m: usize, idx: &[u32], val: &[f64]) -> Vec<f64> {
    let mut d = vec![0.0; m];
    idx.iter().zip(val).for_each(|(&i, &v)| d[i as usize] = v);
    d
}

fn split(c: &Col) -> (Vec<u32>, Vec<f64>) {
    (c.iter().map(|e| e.0 as u32).collect(), c.iter().map(|e| e.1).collect())
}

/// `check` for fresh factors: residuals far below the guarantee.
fn check_solves(lu: &mut BasisLu, cols: &[Col], rng: &mut Rng) {
    check(lu, cols, rng, 1e-12)
}

/// Residuals of both solves, dense and sparse, are at most tol; y'(Bx) = (B'y)'x. Below tol = 1e-9 dense and
/// sparse answers are also compared (the bases here are well enough conditioned for that).
fn check(lu: &mut BasisLu, cols: &[Col], rng: &mut Rng, tol: f64) {
    let m = cols.len();
    let rhs = column(rng, m, 1 + rng.0 as usize % 4);
    let (i, v) = split(&rhs);
    let a = dense(m, &i, &v);
    let near = |p: &[f64], q: &[f64]| {
        if tol >= 1e-9 { return; }
        let top = p.iter().fold(1e-300f64, |a, x| a.max(x.abs()));
        assert!(p.iter().zip(q).all(|(x, y)| (x - y).abs() <= 1e-8 * top), "dense and sparse differ");
    };
    let x = lu.ftran(&a, NEVER).unwrap().x;
    assert!(residual(cols, &x, &a, false) <= tol);
    let s = lu.ftran_sparse(&i, &v, NEVER).unwrap();
    let z = dense(m, &s.idx, &s.val);
    assert!(residual(cols, &z, &a, false) <= tol);
    near(&x, &z);
    let y = lu.btran(&a, NEVER).unwrap().x;
    assert!(residual(cols, &y, &a, true) <= tol);
    let s = lu.btran_sparse(&i, &v, NEVER).unwrap();
    let z = dense(m, &s.idx, &s.val);
    assert!(residual(cols, &z, &a, true) <= tol);
    near(&y, &z);
    let dot = |p: &[f64], q: &[f64]| p.iter().zip(q).map(|(x, y)| x * y).sum::<f64>();
    // y'a - a'x = y'r - s'x for the two residuals r and s, each at most tol (norm(B) norm + norm(a))
    let top = |v: &[f64]| v.iter().fold(0.0f64, |a, x| a.max(x.abs()));
    let norm = 300.0 * m as f64;
    let bound = tol * m as f64 * (top(&y) * (norm * top(&x) + top(&a)) + top(&x) * (norm * top(&y) + top(&a)));
    assert!((dot(&y, &a) - dot(&a, &x)).abs() <= bound);
}

#[test]
fn random_bases_and_updates() {
    let mut rng = Rng(7);
    let (mut updates, mut refused) = (0, 0);
    for case in 0..300 {
        let m = 1 + rng.below(60);
        let mut cols = random_basis(&mut rng, m, 1 + case % 6);
        let mut lu = factor(&cols).unwrap();
        if lu.rank() < m {
            continue;
        }
        check_solves(&mut lu, &cols, &mut rng);
        for _ in 0..100 {
            let c = column(&mut rng, m, 1 + case % 5);
            let (i, v) = split(&c);
            let p = rng.below(m);
            let before = lu.factors();
            match lu.update(p, &i, &v, NEVER) {
                Ok(u) => {
                    updates += 1;
                    cols[p] = c;
                    if u.refactor() {
                        assert_eq!(u.ask_count, lu.updates() >= 100);
                        lu.refactor(NEVER).unwrap();
                        if lu.rank() < m {
                            break;
                        }
                    }
                }
                Err(Error::ZeroPivot { .. }) => {
                    refused += 1;
                    assert_eq!(before, lu.factors());
                }
                Err(e) => panic!("{e}"),
            }
        }
        if lu.rank() == m {
            check(&mut lu, &cols, &mut rng, 1e-9);
        }
    }
    println!("updates {updates}, refused {refused}");
    assert!(updates > 10_000 && refused > 100);
}

#[test]
fn hundred_updates_without_refactoring_match_a_fresh_factorisation() {
    let mut rng = Rng(99);
    for _ in 0..20 {
        let m = 200;
        let mut cols = random_basis(&mut rng, m, 3);
        let mut lu = factor(&cols).unwrap();
        while lu.updates() < 100 {
            let p = rng.below(m);
            let c = column(&mut rng, m, 3);
            let (i, v) = split(&c);
            // as a ratio test would, take only a slot with a sound alpha
            let e = lu.prepare(&i, &v, NEVER).unwrap();
            let top = e.alpha().val.iter().fold(0.0f64, |a, x| a.max(x.abs()));
            let at = e.alpha().idx.iter().position(|&i| i as usize == p).map_or(0.0, |k| e.alpha().val[k]);
            if at.abs() > 0.05 * top {
                let u = lu.replace(p, &e, NEVER).unwrap();
                assert!(!u.ask_disagreement && !u.ask_small_pivot);
                cols[p] = c;
            }
        }
        check(&mut lu, &cols, &mut rng, 1e-10);
        let mut fresh = factor(&cols).unwrap();
        let a: Vec<f64> = (0..m).map(|_| rng.unit() - 0.5).collect();
        let (x, y) = (lu.ftran(&a, NEVER).unwrap().x, fresh.ftran(&a, NEVER).unwrap().x);
        let top = x.iter().fold(0.0f64, |a, x| a.max(x.abs()));
        assert!(x.iter().zip(&y).all(|(p, q)| (p - q).abs() <= 1e-7 * top));
    }
}

#[test]
fn structured_bases_have_no_fill() {
    let m = 50;
    let perm: Vec<Col> = (0..m).map(|j| vec![((7 * j + 3) % m, 2.0)]).collect();
    let lower: Vec<Col> = (0..m).map(|j| (j..m).map(|i| (i, 1.0 + (i * j % 5) as f64)).collect()).collect();
    let upper: Vec<Col> = (0..m).map(|j| (0..=j).map(|i| (i, 1.0 + (i * j % 5) as f64)).collect()).collect();
    let spike: Vec<Col> = (0..m).map(|j| if j == 9 { (0..m).map(|i| (i, 1.0 + i as f64)).collect() } else { vec![(j, 1.0)] }).collect();
    let stairs: Vec<Col> = (0..m).map(|j| (j..(j + 3).min(m)).map(|i| (i, 1.0 + (i + j) as f64)).collect()).collect();
    for cols in [perm, lower, upper, spike, stairs] {
        let mut lu = factor(&cols).unwrap();
        let i = lu.info();
        assert_eq!((lu.rank(), i.nucleus, i.factor_entries), (m, 0, i.basis_entries));
        check_solves(&mut lu, &cols, &mut Rng(5));
    }
    // arrows: full first row, column and diagonal. The good order pivots on the diagonal first, so no fill.
    let arrow: Vec<Col> =
        (0..m).map(|j| if j == 0 { (0..m).map(|i| (i, if i == 0 { 100.0 } else { 1.0 })).collect() } else { vec![(0, 1.0), (j, 1.0)] }).collect();
    let mut lu = factor(&arrow).unwrap();
    let i = lu.info();
    assert_eq!((i.nucleus, i.factor_entries), (m, i.basis_entries));
    check_solves(&mut lu, &arrow, &mut Rng(6));
}

#[test]
fn singular_bases_name_a_repair() {
    let mut rng = Rng(3);
    let mut seen = 0;
    for case in 0..300 {
        let m = 3 + rng.below(40);
        let mut cols = random_basis(&mut rng, m, 1 + case % 5);
        if factor(&cols).unwrap().rank() < m {
            continue;
        }
        // column q becomes an integer combination of two others
        let q = rng.below(m);
        let (a, b) = ((q + 1) % m, (q + 2) % m);
        let mut d = vec![0.0; m];
        cols[a].iter().for_each(|e| d[e.0] += 2.0 * e.1);
        cols[b].iter().for_each(|e| d[e.0] -= 3.0 * e.1);
        cols[q] = d.iter().copied().enumerate().filter(|e| e.1 != 0.0).collect();
        let mut lu = factor(&cols).unwrap();
        assert_eq!(lu.rank(), m - 1);
        let g = lu.factors();
        let listed = g.l.iter().map(|x| x.1.len()).sum::<usize>() + g.u.iter().map(|x| 1 + x.2.len()).sum::<usize>();
        assert_eq!((lu.entries(), lu.info().factor_entries), (listed, listed));
        assert_eq!(lu.ftran(&vec![1.0; m], NEVER), Err(Error::Singular { rank: m - 1 }));
        assert_eq!(lu.update(0, &[0], &[1.0], NEVER), Err(Error::Singular { rank: m - 1 }));
        let fix = lu.slack_repair();
        assert_eq!(fix.len(), 1);
        assert!([q, a, b].contains(&fix[0].0) || case % 5 > 0);
        cols[fix[0].0] = vec![(fix[0].1, 1.0)];
        let mut lu = factor(&cols).unwrap();
        assert_eq!(lu.rank(), m);
        check_solves(&mut lu, &cols, &mut rng);
        seen += 1;
    }
    assert!(seen > 200);
    // rank 0, and rank 1 of dense ones
    // the entries of U in dependent slots are not kept, and not counted
    let two = factor(&[vec![(0, -1.0), (1, -2.0)], vec![(0, -2.0), (1, -4.0)]]).unwrap();
    assert_eq!((two.rank(), two.info().factor_entries, two.entries()), (1, 2, 2));
    let three = factor(&[vec![(0, 1.0)], vec![(0, 1.0), (1, 1.0)], vec![(0, 1.0), (1, 1.0)]]).unwrap();
    assert_eq!((three.rank(), three.info().factor_entries, three.entries()), (2, 3, 3));
    let zero = factor(&vec![vec![]; 4]).unwrap();
    assert_eq!((zero.rank(), zero.slack_repair().len()), (0, 4));
    let ones = factor(&vec![(0..30).map(|i| (i, 1.0)).collect(); 30]).unwrap();
    assert_eq!((ones.rank(), ones.slack_repair().len()), (1, 29));
}

#[test]
fn dense_singular_integers() {
    let mut rng = Rng(12);
    for m in [5, 20, 60, 120] {
        for _ in 0..5 {
            let mut d: Vec<Vec<f64>> = (0..m).map(|_| (0..m).map(|_| rng.below(19) as f64 - 9.0).collect()).collect();
            d[1] = (0..m).map(|i| (2..m).map(|j| d[j][i]).sum()).collect();
            let cols: Vec<Col> = d.iter().map(|c| c.iter().copied().enumerate().collect()).collect();
            assert_eq!(factor(&cols).unwrap().rank(), m - 1, "m = {m}");
        }
    }
}

#[test]
fn zero_pivots_are_refused() {
    let cols: Vec<Col> = vec![vec![(0, 2.0), (1, 1.0)], vec![(0, 1.0), (1, 3.0)], vec![(2, 5.0), (0, 1.0)]];
    let mut lu = factor(&cols).unwrap();
    let before = lu.factors();
    // a copy of column 1 in place of column 0, a zero column, a column with nothing for slot 2
    for (p, c) in [(0, cols[1].clone()), (1, vec![]), (2, vec![(0, 1.0), (1, 7.0)])] {
        let (i, v) = split(&c);
        assert!(matches!(lu.update(p, &i, &v, NEVER), Err(Error::ZeroPivot { .. })));
    }
    assert_eq!(before, lu.factors());
    assert_eq!(lu.updates(), 0);
    check_solves(&mut lu, &cols, &mut Rng(1));
}

#[test]
fn bad_input_gives_errors() {
    let nan = f64::NAN;
    assert_eq!(ColMatrix::new(2, 1, &[0, 1], &[2], &[1.0]).unwrap_err(), Error::IndexOutOfRange { index: 2, limit: 2 });
    assert_eq!(ColMatrix::new(2, 1, &[0, 2], &[1, 1], &[1.0, 2.0]).unwrap_err(), Error::RepeatedIndex { index: 1 });
    assert_eq!(ColMatrix::new(2, 1, &[0, 1], &[1], &[nan]).unwrap_err(), Error::NonFinite);
    assert_eq!(ColMatrix::new(2, 1, &[0, 1], &[1], &[f64::INFINITY]).unwrap_err(), Error::NonFinite);
    for (n, p) in [(1, vec![]), (1, vec![0]), (1, vec![1, 1]), (1, vec![0, 2]), (2, vec![0, 9, 1]), (usize::MAX, vec![0, 1])] {
        assert!(matches!(ColMatrix::new(2, n, &p, &[1], &[1.0]), Err(Error::Shape(_))));
    }
    assert!(matches!(ColMatrix::new(MAX_ROWS + 1, 0, &[0], &[], &[]), Err(Error::TooLarge { .. })));
    let a = ColMatrix::new(2, 1, &[0, 1], &[1], &[4.0]).unwrap();
    let o = Options::default();
    let f = |b: &[usize], o| BasisLu::factor(&a, b, o, NEVER).map(|f| f.rank());
    assert_eq!(f(&[0, 1], o), Ok(2));
    assert_eq!(f(&[0, 2], o), Ok(1));
    assert_eq!(f(&[0, 3], o), Err(Error::IndexOutOfRange { index: 3, limit: 3 }));
    assert_eq!(f(&[0, usize::MAX], o), Err(Error::IndexOutOfRange { index: usize::MAX, limit: 3 }));
    assert_eq!(f(&[1, 1], o), Err(Error::RepeatedIndex { index: 1 }));
    assert!(matches!(f(&[0], o), Err(Error::Shape(_))));
    for bad in [Options { tau: 0.0, ..o }, Options { tau: nan, ..o }, Options { tau: 1.5, ..o }, Options { rank_tol: nan, ..o },
        Options { rank_tol: 0.2, ..o }, Options { max_entries: 0, ..o }] {
        assert!(matches!(f(&[0, 1], bad), Err(Error::BadOption(_))));
    }
    assert_eq!(f(&[0, 1], Options { max_entries: 1, ..o }), Err(Error::TooLarge { size: 2, limit: 1 }));
    // explicit zeros are dropped, so they don't count
    let z = ColMatrix::new(2, 2, &[0, 2, 3], &[0, 1, 1], &[1.0, 0.0, 1.0]).unwrap();
    let f = |limit| BasisLu::factor(&z, &[0, 1], Options { max_entries: limit, ..o }, NEVER).map(|f| f.rank());
    assert_eq!((f(2), f(1)), (Ok(2), Err(Error::TooLarge { size: 2, limit: 1 })));
    let mut lu = BasisLu::factor(&a, &[0, 1], o, NEVER).unwrap();
    assert!(matches!(lu.ftran(&[1.0], NEVER), Err(Error::Shape(_))));
    assert_eq!(lu.btran(&[1.0, nan], NEVER), Err(Error::NonFinite));
    assert_eq!(lu.ftran_sparse(&[5], &[1.0], NEVER), Err(Error::IndexOutOfRange { index: 5, limit: 2 }));
    assert_eq!(lu.btran_sparse(&[1, 1], &[1.0, 1.0], NEVER), Err(Error::RepeatedIndex { index: 1 }));
    assert!(matches!(lu.ftran_sparse(&[1], &[], NEVER), Err(Error::Shape(_))));
    assert_eq!(lu.update(2, &[0], &[1.0], NEVER), Err(Error::IndexOutOfRange { index: 2, limit: 2 }));
    assert_eq!(lu.update(0, &[0], &[nan], NEVER), Err(Error::NonFinite));
    let e = lu.prepare(&[1], &[3.0], NEVER).unwrap();
    lu.replace(0, &e, NEVER).unwrap();
    assert_eq!(lu.replace(0, &e, NEVER), Err(Error::Stale));
    let mut other = BasisLu::factor(&a, &[0, 1], o, NEVER).unwrap();
    assert_eq!(other.replace(0, &e, NEVER), Err(Error::Stale));
    assert_eq!(lu.ftran(&[0.0; 2], NEVER).unwrap().x, [0.0; 2]);
}

#[test]
fn the_empty_basis() {
    let a = ColMatrix::new(0, 3, &[0; 4], &[], &[]).unwrap();
    let mut lu = BasisLu::factor(&a, &[], Options::default(), NEVER).unwrap();
    assert_eq!(lu.rank(), 0);
    assert!(lu.ftran(&[], NEVER).unwrap().x.is_empty());
    assert!(lu.btran_sparse(&[], &[], NEVER).unwrap().idx.is_empty());
    assert!(lu.update(0, &[], &[], NEVER).is_err());
    lu.refactor(NEVER).unwrap();
}

#[test]
fn many_updates_without_a_new_factorisation() {
    let mut lu = factor(&[vec![(0, 1.0)]]).unwrap();
    for k in 0..5000 {
        assert_eq!(lu.update(0, &[0], &[1.0 + k as f64], NEVER).unwrap().ask_count, k + 1 >= 100);
    }
    assert_eq!(lu.ftran(&[10_000.0], NEVER).unwrap().x, [2.0]);
    lu.refactor(NEVER).unwrap();
    assert_eq!((lu.updates(), lu.ftran(&[10_000.0], NEVER).unwrap().x), (0, vec![2.0]));
}

/// The passes over all of B that come before and after the elimination poll too: 3 of them read the 2m entries at least, and more
/// than m = 1 000 000 rows are no reason to refuse.
#[test]
fn more_rows_than_a_million_and_polls_in_every_pass() {
    let m = 1_200_000;
    let (ptr, row): (Vec<usize>, Vec<usize>) = ((0..=m).map(|j| (2 * j).min(2 * m - 1)).collect(), (0..m).flat_map(|j| [j, j + 1]).filter(|&i| i < m).collect());
    let a = ColMatrix::new(m, m, &ptr, &row, &vec![1.0; 2 * m - 1]).unwrap();
    let polls = std::cell::Cell::new(0);
    let count = || { polls.set(polls.get() + 1); false };
    let mut lu = BasisLu::factor(&a, &(0..m).collect::<Vec<_>>(), Options::default(), &count).unwrap();
    assert!(polls.get() > 8 * m / 131_072, "{}", polls.get());
    let x = lu.ftran(&vec![1.0; m], NEVER).unwrap().x;
    assert!(x.iter().enumerate().all(|(i, &x)| x == if i % 2 == 0 { 1.0 } else { 0.0 }));
}

/// Every place where the cancel function is polled may be the last; the object must still work afterwards.
#[test]
fn cancelling_anywhere_is_clean() {
    let mut rng = Rng(21);
    let m = 400;
    let cols: Vec<Col> = (0..m).map(|_| (0..m).map(|i| (i, rng.unit() - 0.5)).collect()).collect();
    let a = matrix(m, &cols);
    let basis: Vec<usize> = (0..m).collect();
    let polls = Cell::new(0usize);
    let limit = Cell::new(usize::MAX);
    let cancel = || {
        polls.set(polls.get() + 1);
        polls.get() > limit.get()
    };
    let mut lu = BasisLu::factor(&a, &basis, Options::default(), &cancel).unwrap();
    let total = polls.get();
    assert!(total > 50, "{total} polls");
    for stop in [0, 1, 2, total / 2, total - 1] {
        polls.set(0);
        limit.set(stop);
        assert_eq!(BasisLu::factor(&a, &basis, Options::default(), &cancel).map(|_| ()), Err(Error::Cancelled));
    }
    let rhs: Vec<f64> = (0..m).map(|i| i as f64).collect();
    let before = lu.factors();
    for stop in 0..6 {
        for what in 0..3 {
            polls.set(0);
            limit.set(stop);
            let e = match what {
                0 => lu.ftran(&rhs, &cancel).err(),
                1 => lu.btran(&rhs, &cancel).err(),
                _ => lu.prepare(&(0..m as u32).collect::<Vec<_>>(), &rhs, &cancel).err(),
            };
            assert!(e.is_none() || e == Some(Error::Cancelled));
            if stop == 0 {
                assert!(e.is_some());
            }
            assert_eq!(before, lu.factors());
            check_solves(&mut lu, &cols, &mut rng);
        }
    }
}

#[test]
fn badly_scaled_bases() {
    // D1 B D2 with powers of two up to 2^+-400: same rank, and the guarantee holds or an error comes back
    let mut rng = Rng(77);
    let (mut good, mut errors) = (0, 0);
    for case in 0..200 {
        let m = 2 + rng.below(30);
        let e = [3, 30, 100, 400][case % 4];
        let two = |rng: &mut Rng| 2f64.powi(rng.below(2 * e + 1) as i32 - e as i32);
        let base = random_basis(&mut rng, m, 3);
        if factor(&base).unwrap().rank() < m {
            continue;
        }
        let row: Vec<f64> = (0..m).map(|_| two(&mut rng)).collect();
        let cols: Vec<Col> = base.iter().map(|c| { let s = two(&mut rng); c.iter().map(|&(i, v)| (i, v * s * row[i])).collect() }).collect();
        let mut lu = factor(&cols).unwrap();
        assert_eq!(lu.rank(), m);
        let a: Vec<f64> = (0..m).map(|_| two(&mut rng)).collect();
        for r in [lu.ftran(&a, NEVER), lu.btran(&a, NEVER)] {
            match r {
                Ok(s) => { assert!(s.quality.relative <= 0.7e-9 && s.x.iter().all(|x| x.is_finite())); good += 1 }
                Err(Error::Overflow | Error::Residual { .. }) => errors += 1,
                Err(e) => panic!("{e}"),
            }
        }
    }
    println!("good {good}, errors {errors}");
    assert!(good > 4 * errors);
}

#[test]
fn extreme_magnitudes() {
    let one = |v: f64, a: f64| factor(&[vec![(0, v)]]).unwrap().ftran(&[a], NEVER).map(|s| s.x[0]);
    assert_eq!(one(1e308, 1e308), Ok(1.0));
    assert_eq!(one(5e-324, 5e-324), Ok(1.0));
    assert_eq!(one(1e-300, 1e-305), Ok(1e-305 / 1e-300));
    assert_eq!(one(1.0, 5e-324), Ok(5e-324));
    assert_eq!(one(1e-200, 1e200), Err(Error::Overflow));
    // the exact solution 1e-400 is not a number of the format
    assert!(matches!(one(1e200, 1e-200), Err(Error::Residual { .. })));
}

/// Chain columns {j: 0.1, j + 1: 1} beside columns that make later rows longer: with tau = 0.1 the 0.1 has the least
/// Markowitz count, and each step multiplies the entries by 10. tau = 0.5 forbids it.
#[test]
fn growth_raises_tau() {
    let (k, mut rng) = (25, Rng(8));
    let mut cols: Vec<Col> = (0..k).map(|j| vec![(j, 0.1), (j + 1, 1.0)]).collect();
    for e in 0..k {
        cols.push((e..2 * k).map(|i| (i, 1.0 + rng.below(9) as f64)).collect());
    }
    let a = matrix(2 * k, &cols);
    let all: Vec<usize> = (0..2 * k).collect();
    let mut lu = factor(&cols).unwrap();
    assert_eq!((lu.info().tau, lu.rank()), (0.5, 2 * k));
    check_solves(&mut lu, &cols, &mut rng);
    let lu = BasisLu::factor(&a, &all, Options { tau: 0.9, ..Options::default() }, NEVER).unwrap();
    assert_eq!(lu.info().tau, 0.9);
}

/// Wilkinson's matrix: entries double at each step for every tau. Either answer is allowed, a bad solution isn't.
#[test]
fn growth_that_no_tau_prevents() {
    let mut rng = Rng(15);
    for m in [20, 60, 200] {
        let cols: Vec<Col> = (0..m)
            .map(|j| if j == m - 1 { (0..m).map(|i| (i, 1.0)).collect() } else { (j..m).map(|i| (i, if i == j { 1.0 } else { -1.0 })).collect() })
            .collect();
        let mut lu = factor(&cols).unwrap();
        let a: Vec<f64> = (0..m).map(|_| rng.unit() - 0.5).collect();
        for t in [false, true] {
            match if t { lu.btran(&a, NEVER) } else { lu.ftran(&a, NEVER) } {
                Ok(s) => assert!(residual(&cols, &s.x, &a, t) <= 1e-9),
                Err(e) => assert!(matches!(e, Error::Residual { .. } | Error::Overflow | Error::Singular { .. }), "{e}"),
            }
        }
    }
}

/// Numbers from 5e-324 to 1.8e308 in random places: no panic, no solution with a number that is not finite.
#[test]
fn extreme_fuzz() {
    let mut rng = Rng(1001);
    let pick = [5e-324, 1e-310, 1e-200, 1e-30, 1.0, -1.0, 3.0, 1e30, -1e200, 1.7e308, f64::MAX, 0.0];
    let (mut solved, mut errors, mut updates) = (0, 0, 0);
    for case in 0..4000 {
        let m = 1 + rng.below(12);
        let wild = 3 + case % 10;
        let v = |rng: &mut Rng| pick[(4 + pick.len() + rng.below(wild) - wild / 2) % pick.len()];
        let cols: Vec<Col> = (0..m).map(|_| { let k = 1 + rng.below(4); column(&mut rng, m, k).iter().map(|e| (e.0, v(&mut rng))).collect() }).collect();
        let Ok(mut lu) = factor(&cols) else { errors += 1; continue };
        for _ in 0..6 {
            let k = rng.below(4);
            let c: Col = column(&mut rng, m, k).iter().map(|e| (e.0, v(&mut rng))).collect();
            let (i, x) = split(&c);
            for r in [lu.ftran_sparse(&i, &x, NEVER), lu.btran_sparse(&i, &x, NEVER)] {
                match r {
                    Ok(s) => { assert!(s.val.iter().all(|x| x.is_finite()) && s.quality.relative <= 0.7e-9); solved += 1 }
                    Err(_) => errors += 1,
                }
            }
            match lu.update(rng.below(m), &i, &x, NEVER) {
                Ok(u) => { assert!(u.pivot.is_finite() && u.pivot != 0.0); updates += 1 }
                Err(_) => errors += 1,
            }
        }
    }
    println!("solved {solved}, errors {errors}, updates {updates}");
    assert!(solved > 5000 && updates > 1000);
}

/// The time of a sparse solve does not grow with m: polls of `cancel` count the work.
#[test]
fn sparse_solves_do_little_work() {
    // builds with debug assertions scan the work arrays at each use, so there are few solves with the largest m
    for (m, solves) in [(100_000, 1000), (1_000_000, 20)] {
        let cols: Vec<Col> = (0..m).map(|j| if j % 10 == 9 { vec![(j, 2.0)] } else { vec![(j, 2.0), (j + 1, 1.0)] }).collect();
        let mut lu = factor(&cols).unwrap();
        assert_eq!(lu.info().nucleus, 0);
        let n = Cell::new(0);
        let count = || { n.set(n.get() + 1); false };
        for k in 0..solves {
            let s = lu.ftran_sparse(&[k * 10], &[1024.0], &count).unwrap();
            assert_eq!(s.idx.len(), 10);
            let s = lu.btran_sparse(&[k * 10 + 9], &[1024.0], &count).unwrap();
            assert_eq!(s.idx.len(), 10);
        }
        // one poll at the start of each call and none for work
        assert_eq!(n.get(), 2 * solves);
    }
}

/// Node-arc bases: +-1 entries cancel exactly in the row etas. That once left a work array dirty (found by the bench on
/// m = 100 000), after which updates went wrong and solves ended with `Residual`.
#[test]
fn network_bases_with_exact_cancellation() {
    let mut rng = Rng(31);
    for m in [40, 300, 2000] {
        let mut cols: Vec<Col> = (0..m).map(|j| if j == 0 { vec![(0, 1.0)] } else { vec![(j, 1.0), (rng.below(j), -1.0)] }).collect();
        let mut lu = factor(&cols).unwrap();
        for _ in 0..10 * 100 {
            let i = rng.below(m);
            let c = vec![(i, 1.0), ((i + 1 + rng.below(m - 1)) % m, -1.0)];
            let (idx, val) = split(&c);
            let e = lu.prepare(&idx, &val, NEVER).unwrap();
            // all of alpha is 0 or +-1 for a network
            assert!(e.alpha().val.iter().all(|x| x.abs() == 1.0));
            let Some(&p) = e.alpha().idx.get(rng.below(e.alpha().idx.len().max(1))) else { continue };
            let u = lu.replace(p as usize, &e, NEVER).unwrap();
            assert_eq!((u.pivot.abs(), u.disagreement), (1.0, 0.0));
            cols[p as usize] = c;
            if u.ask_count {
                check_solves(&mut lu, &cols, &mut rng);
                lu.refactor(NEVER).unwrap();
            }
        }
        check_solves(&mut lu, &cols, &mut rng);
    }
}

/// N columns keep one entry that is only rounding noise and no pivot; then the only pivot left has a row and a column of
/// N entries each, which means N^2 new ones. The limit must stop this before they are stored, and `cancel` be polled.
#[test]
fn one_pivot_can_not_pass_the_entry_limit() {
    let n = 1000;
    let mut rng = Rng(41);
    let mut cols: Vec<Col> = vec![
        std::iter::once((0, 1e10)).chain((2..n + 2).map(|i| (i, 1.0 + rng.unit()))).collect(),
        (2..n + 2).map(|i| (i, 1.0)).collect(),
    ];
    cols.extend((0..n).map(|_| vec![(0, 1.0), (1, 1.0 + 5e-14 * rng.unit())]));
    let a = matrix(n + 2, &cols);
    let all: Vec<usize> = (0..n + 2).collect();
    for limit in [10_000, 100_000] {
        let e = BasisLu::factor(&a, &all, Options { max_entries: limit, ..Options::default() }, NEVER).map(|_| ());
        // `size` counts one column of fill more than is stored
        assert!(matches!(e, Err(Error::TooLarge { size, limit: l }) if l == limit && size <= limit + n + 2), "{e:?}");
    }
    // within that one pivot: 700 000 entries are more than 5 times the work between two polls
    let polls = Cell::new(0);
    let stop = || { polls.set(polls.get() + 1); polls.get() > 4 };
    let e = BasisLu::factor(&a, &all, Options { max_entries: 700_000, ..Options::default() }, &stop).map(|_| ());
    assert_eq!(e, Err(Error::Cancelled));
}

/// Row singletons that are refused one after the other in one full column: each used to scan the whole column again.
#[test]
fn refused_row_singletons_cost_little() {
    let m = 20_000;
    let full = |small: f64, large: f64, at: usize| (0..m).map(|i| (i, if i == at { large } else { small })).collect::<Col>();
    // all others empty; or a second column that keeps the row of the large entry from being a singleton
    let mut one: Vec<Col> = vec![vec![]; m];
    one[0] = full(1e-100, 1e100, m - 1);
    let mut two = one.clone();
    two[1] = full(0.0, 1.0, m - 1);
    two[1].push((m, 1.0));
    two[2] = vec![(m - 1, 1.0), (m, 2.0)];
    two.push(vec![]);
    for (cols, rank) in [(one, 1), (two, 3)] {
        let polls = Cell::new(0);
        let count = || { polls.set(polls.get() + 1); false };
        let k = cols.len();
        let lu = BasisLu::factor(&matrix(k, &cols), &(0..k).collect::<Vec<_>>(), Options::default(), &count).unwrap();
        assert_eq!(lu.rank(), rank);
        assert!(polls.get() < 60, "{} polls", polls.get());
    }
}

/// tau = 1e-9 finds a pivot in every row of both, with a bad residual; tau = 0.5 misses one without growth, and that is
/// the answer (SPEC.md, step 3). The first basis has rank 6 exactly: keeping the larger rank would hide it.
#[test]
fn a_dependence_found_later_counts() {
    let singular: Vec<Col> = vec![vec![(0, -2.4716796875), (5, -0.011638641357421875)], vec![(1, -0.005092620849609375), (0, 0.00814056396484375), (6, -0.02114105224609375)], vec![(2, 0.0018439292907714844), (5, -2.2197265625)], vec![(0, 1.2130813598632812), (1, 0.9836769104003906), (2, -0.0009219646453857422), (3, 54.44028091430664), (4, 4.8812255859375), (5, 30.02974510192871), (6, 0.021959304809570312)], vec![(4, -9.63671875), (6, -0.0894775390625), (3, -0.00556182861328125), (0, -0.113616943359375)], vec![(5, 14.45703125), (4, 0.03143310546875)], vec![(6, 0.003276824951171875), (3, -108.875), (1, -1.9775390625), (0, 0.1754150390625)]];
    // exactly of rank 4, with a condition number near 1e15
    let nearly: Vec<Col> = vec![vec![(0, 0.6766752667477808), (1, 0.001645244163082998), (2, -21739.124517481156), (3, 2756.198740799577)], vec![(0, 0.00020930771734803418), (1, 0.7019826793257474), (3, 1.4453379128377786e-05)], vec![(0, -0.33812832565654233), (1, 0.7011600572442201), (2, 10869.562258740578), (3, -1378.0993559464093)], vec![(1, 5226.205037756523), (2, -0.00025827260746243667), (3, 0.531215323217771)]];
    for (cols, rank) in [(singular, 6), (nearly, 3)] {
        let m = cols.len();
        let lu = BasisLu::factor(&matrix(m, &cols), &(0..m).collect::<Vec<_>>(), Options { tau: 1e-9, ..Options::default() }, NEVER).unwrap();
        assert_eq!((lu.rank(), lu.info().tau), (rank, 0.5));
    }
}
