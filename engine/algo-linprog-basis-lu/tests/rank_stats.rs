//! Counts of wrong ranks, quoted in RESULTS.md. Run with `--nocapture` to see them.
#![allow(dead_code, unused_imports)]
use lp_basis_lu::{BasisLu, ColMatrix, Error, Options, MAX_ROWS, MAX_UPDATES};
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

/// `all` with the environment variable LP_BASIS_LU_FULL set (the counts of RESULTS.md), else `few`, so that `cargo test` stays short.
fn few_or_all(few: usize, all: usize) -> usize {
    if std::env::var_os("LP_BASIS_LU_FULL").is_some() { all } else { few }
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

/// Integer bases with one column made an exact combination of two others: how often is the rank m - 1 missed?
#[test]
fn missed_dependencies() {
    let mut rng = Rng(3);
    let (mut seen, mut missed, mut bad_repair) = (0, 0, 0);
    for case in 0..few_or_all(9000, 60_000) {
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
        seen += 1;
        if lu.rank() != m - 1 { missed += 1; continue; }
        assert_eq!(lu.ftran(&vec![1.0; m], NEVER), Err(Error::Singular { rank: m - 1 }));
        assert_eq!(lu.update(0, &[0], &[1.0], NEVER), Err(Error::Singular { rank: m - 1 }));
        let fix = lu.slack_repair();
        assert_eq!(fix.len(), 1);
        assert!([q, a, b].contains(&fix[0].0) || case % 5 > 0);
        cols[fix[0].0] = vec![(fix[0].1, 1.0)];
        let lu = factor(&cols).unwrap();
        if lu.rank() != m { bad_repair += 1; }
    }
    eprintln!("{seen} singular bases, dependency missed in {missed}, bad repairs {bad_repair}");
    assert!(seen > few_or_all(7500, 50_000) && missed <= 10 && bad_repair == 0);
}

/// Random real bases are nonsingular with probability 1: how often is a dependency reported?
#[test]
fn false_alarms() {
    let mut g = Rng(5);
    let mut total = 0;
    for (m, k, n) in [(10, 3, few_or_all(4000, 20_000)), (30, 3, few_or_all(1600, 8000)), (30, 30, few_or_all(400, 3000)), (100, 4, few_or_all(100, 600)), (150, 150, few_or_all(4, 40)), (400, 4, few_or_all(8, 40)),
        (400, 400, few_or_all(0, 2))] {
        for _ in 0..n {
            let cols: Vec<Col> = (0..m)
                .map(|j| {
                    let mut c: Vec<usize> = if k == m { (0..m).collect() } else { (0..k).map(|_| g.below(m)).chain([j]).collect() };
                    c.sort_unstable();
                    c.dedup();
                    c.iter().map(|&i| (i, 2.0 * g.unit() - 1.0)).collect()
                })
                .collect();
            assert_eq!(factor(&cols).unwrap().rank(), m);
            total += 1;
        }
    }
    eprintln!("{total} nonsingular bases, no false alarm");
}
