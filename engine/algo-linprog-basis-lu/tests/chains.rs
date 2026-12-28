//! Long chains of updates on badly scaled entries, with every flag heeded, some of them, or none. Whether a new basis is singular is decided
//! exactly: a double is an integer times a power of two, so the rank modulo the prime 2^61 - 31 can be computed. It is never
//! above the true rank, and below it only by an accident of probability about m / 2^61.
use lp_basis_lu::{BasisLu, ColMatrix, Error, Options};

const NEVER: &dyn Fn() -> bool = &|| false;
const P: u64 = (1 << 61) - 31;
const BIG_M: f64 = -1.0;

/// `all` with the environment variable LP_BASIS_LU_FULL set (the counts of RESULTS.md), else `few`, so that `cargo test` stays short.
fn few_or_all(few: usize, all: usize) -> usize {
    if std::env::var_os("LP_BASIS_LU_FULL").is_some() { all } else { few }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Heed {
    All,
    /// Only a small pivot and a disagreement.
    Two,
    Nothing,
}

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
        ((self.next() >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    }
    /// N(0, 1) 10^U(-w, w), by Box and Muller. For w = BIG_M a digit d from 1 to 9, as +-d, +-d 1e6 or +-d 1e9.
    fn entry(&mut self, w: f64) -> f64 {
        if w == BIG_M {
            let d = (1 + self.below(9)) as f64 * if self.below(2) == 0 { 1.0 } else { -1.0 };
            return d * [1.0, 1.0, 1e6, 1e9][self.below(4)];
        }
        let n = (-2.0 * self.unit().ln()).sqrt() * (2.0 * std::f64::consts::PI * self.unit()).cos();
        n * 10f64.powf(w * (2.0 * self.unit() - 1.0))
    }
}

fn mul(a: u64, b: u64) -> u64 {
    // 2^61 = 31 modulo P
    let low = (1u128 << 61) - 1;
    let x = a as u128 * b as u128;
    let x = (x >> 61) * 31 + (x & low);
    let x = ((x >> 61) * 31 + (x & low)) as u64;
    if x >= P { x - P } else { x }
}

fn power(mut a: u64, mut e: u64) -> u64 {
    let mut r = 1;
    while e > 0 {
        if e & 1 == 1 {
            r = mul(r, a);
        }
        a = mul(a, a);
        e >>= 1;
    }
    r
}

/// A normal double modulo P.
fn residue(x: f64) -> u64 {
    if x == 0.0 {
        return 0;
    }
    let bits = x.to_bits();
    let mantissa = (bits & ((1 << 52) - 1)) | 1 << 52;
    // the order of 2 divides P - 1 (modulo 2^61 - 1 it is only 61, so that powers of two could collide)
    let e = ((bits >> 52 & 0x7ff) as i64 - 1075).rem_euclid(P as i64 - 1) as u64;
    let r = mul(mantissa % P, power(2, e));
    if x < 0.0 { P - r } else { r }
}

type Col = Vec<(usize, f64)>;

fn singular(cols: &[Col]) -> bool {
    let m = cols.len();
    let mut a = vec![vec![0u64; m]; m];
    for (j, c) in cols.iter().enumerate() {
        c.iter().for_each(|&(i, v)| a[j][i] = residue(v));
    }
    for k in 0..m {
        let Some(q) = (k..m).find(|&q| a[q][k] != 0) else { return true };
        a.swap(k, q);
        let inv = power(a[k][k], P - 2);
        for i in k + 1..m {
            let f = mul(a[i][k], inv);
            if f != 0 {
                for j in k..m {
                    a[i][j] = (a[i][j] + P - mul(f, a[k][j])) % P;
                }
            }
        }
    }
    false
}

fn factor(cols: &[Col]) -> BasisLu {
    factor_with(cols, Options::default())
}

fn factor_with(cols: &[Col], opts: Options) -> BasisLu {
    let m = cols.len();
    let (mut p, mut r, mut v) = (vec![0], vec![], vec![]);
    for c in cols {
        r.extend(c.iter().map(|e| e.0));
        v.extend(c.iter().map(|e| e.1));
        p.push(r.len());
    }
    let a = ColMatrix::new(m, m, &p, &r, &v).unwrap();
    BasisLu::factor(&a, &(0..m).collect::<Vec<_>>(), opts, NEVER).unwrap()
}

fn column(rng: &mut Rng, m: usize, w: f64) -> Col {
    let k = 1 + rng.below(m.min(4));
    let mut c: Col = vec![];
    while c.len() < k {
        let i = rng.below(m);
        if c.iter().all(|e| e.0 != i) {
            c.push((i, rng.entry(w)));
        }
    }
    c
}

#[derive(Default, Debug)]
struct Counts {
    tried: usize,
    accepted: usize,
    flagged: usize,
    /// Exactly singular new bases: all, accepted with a flag, accepted without one.
    singular: usize,
    singular_flagged: usize,
    singular_silent: usize,
    /// Those of `singular_silent` with no flag for a small pivot or a disagreement ignored before, in the same factors.
    silent_at_first: usize,
    /// Nonsingular ones refused, and those of them that a refactorisation and a second try did not accept.
    refused: usize,
    refused_twice: usize,
}

fn chains(seed: u64, runs: usize, steps: usize, max_m: usize, w: f64, heed: Heed) -> Counts {
    let mut rng = Rng(seed);
    let mut n = Counts::default();
    for _ in 0..runs {
        let m = 2 + rng.below(max_m - 1);
        let mut cols: Vec<Col> = (0..m).map(|j| vec![(j, rng.entry(w))]).collect();
        let mut lu = factor(&cols);
        let mut ignored = false;
        for _ in 0..steps {
            let (p, c) = (rng.below(m), column(&mut rng, m, w));
            let i: Vec<u32> = c.iter().map(|e| e.0 as u32).collect();
            let v: Vec<f64> = c.iter().map(|e| e.1).collect();
            let old = std::mem::replace(&mut cols[p], c);
            let bad = singular(&cols);
            n.tried += 1;
            n.singular += bad as usize;
            match lu.update(p, &i, &v, NEVER) {
                Ok(u) => {
                    n.accepted += 1;
                    let two = u.ask_disagreement || u.ask_small_pivot;
                    let up = two || heed != Heed::Two && u.refactor();
                    n.flagged += up as usize;
                    n.singular_flagged += (bad && up) as usize;
                    n.singular_silent += (bad && !up) as usize;
                    n.silent_at_first += (bad && !up && !ignored) as usize;
                    if up && heed != Heed::Nothing {
                        lu.refactor(NEVER).unwrap();
                    }
                    ignored |= two && heed == Heed::Nothing;
                    if bad || lu.rank() < m {
                        break;
                    }
                }
                Err(Error::ZeroPivot { .. }) => {
                    if !bad {
                        n.refused += 1;
                        lu.refactor(NEVER).unwrap();
                        ignored = false;
                        if lu.rank() == m && lu.update(p, &i, &v, NEVER).is_ok() {
                            continue;
                        }
                        n.refused_twice += 1;
                    }
                    cols[p] = old;
                    if lu.rank() < m {
                        break;
                    }
                }
                Err(_) => {
                    cols[p] = old;
                    lu.refactor(NEVER).unwrap();
                    ignored = false;
                    if lu.rank() < m {
                        break;
                    }
                }
            }
        }
    }
    n
}

/// Before the uncertainty of alpha_p was computed, some hundred of these were accepted with every flag down: an error of
/// earlier updates is in the pivot and in alpha_p times the old pivot alike, so the two agree.
#[test]
fn a_singular_basis_is_refused_or_flagged() {
    let cases = [
        (7, few_or_all(130, 2000), 100, 8, 2.0, Heed::All), (8, few_or_all(130, 2000), 100, 8, 1.0, Heed::All), (9, few_or_all(30, 500), 100, 25, 2.0, Heed::All),
        (10, few_or_all(130, 2000), 100, 4, 3.0, Heed::All), (11, few_or_all(70, 1000), 100, 8, 0.0, Heed::All), (12, few_or_all(13, 200), 900, 8, 2.0, Heed::Two),
        (13, few_or_all(3, 40), 900, 25, 1.0, Heed::Two),
    ];
    for (seed, runs, steps, max_m, w, heed) in cases {
        let n = chains(seed, runs, steps, max_m, w, heed);
        println!("m <= {max_m}, 10^(+-{w}), heeded {heed:?}: {n:?}");
        assert!(n.singular > few_or_all(40, 1000) && n.accepted > few_or_all(600, 10_000));
        assert_eq!(n.singular_silent, 0);
        // `ZeroPivot` may hit a sound basis after updates; then `refactor` and a second try help
        assert_eq!(n.refused_twice, 0);
        assert!(heed != Heed::All || n.refused * 1000 <= n.accepted);
    }
}

/// With entries of very different sizes. The flags describe one update: after one has been ignored, a singular basis can be
/// accepted with all of them down. Those that were heeded, or were never up, missed none.
#[test]
fn flags_count_only_if_the_earlier_ones_were_heeded() {
    for (seed, steps, heed) in [(1, 100, Heed::All), (2, 100, Heed::All), (3, 400, Heed::Two), (4, 400, Heed::Nothing), (5, 400, Heed::Nothing)] {
        let n = chains(seed, few_or_all(60, 1500), steps, 13, BIG_M, heed);
        println!("m <= 13, big entries, heeded {heed:?}: {n:?}");
        assert!(n.singular > few_or_all(400, 10_000) && n.accepted > few_or_all(2000, 50_000));
        assert_eq!(n.silent_at_first, 0);
        // with few runs none need turn up
        assert!(if heed == Heed::Nothing { n.singular_silent >= few_or_all(0, 1) } else { n.singular_silent == 0 });
    }
}

/// Fresh bases with entries of very different sizes, ranks decided exactly. A few nonsingular ones are called singular
/// (SPEC.md, "Not claimed"); this counts them.
#[test]
fn ranks_with_big_entries() {
    let mut rng = Rng(77);
    let (mut singular_ones, mut missed, mut wrong, mut wrong_at_half) = (0, 0, 0, 0);
    let all = few_or_all(8000, 40_000);
    for _ in 0..all {
        let m = 2 + rng.below(53);
        let mut perm: Vec<usize> = (0..m).collect();
        (1..m).rev().for_each(|i| perm.swap(i, rng.below(i + 1)));
        let mut cols: Vec<Col> = perm.iter().map(|&i| vec![(i, rng.entry(BIG_M))]).collect();
        for c in &mut cols {
            for _ in 0..rng.below(4) {
                let i = rng.below(m);
                if c.iter().all(|e| e.0 != i) {
                    c.push((i, rng.entry(BIG_M)));
                }
            }
        }
        let full = factor(&cols).rank() == m;
        if singular(&cols) {
            singular_ones += 1;
            missed += full as usize;
        } else if !full {
            wrong += 1;
            wrong_at_half += (factor_with(&cols, Options { tau: 0.5, ..Options::default() }).rank() < m) as usize;
        }
    }
    println!("{singular_ones} singular of {all}, missed {missed}; nonsingular ones called singular {wrong}, with tau = 0.5 {wrong_at_half}");
    assert!(singular_ones > few_or_all(2, 20) && missed == 0 && wrong < 20);
}

/// Digits d from 1 to `top` and, one in `often`, big entries: one column is exactly 2a - b of two others. The rank must be below m and
/// the slack repair nonsingular. Returns (singular bases, those of rank m found, of rank below m - 1, singular repairs).
fn dependences(seed: u64, runs: usize, max_m: usize, top: usize, often: usize, big: &[f64]) -> [usize; 4] {
    let mut rng = Rng(seed);
    let mut n = [0; 4];
    for _ in 0..runs {
        let m = 3 + rng.below(max_m - 2);
        let value = |rng: &mut Rng| {
            let d = (1 + rng.below(top)) as f64 * if rng.below(2) == 0 { 1.0 } else { -1.0 };
            if rng.below(often) == 0 { d * big[rng.below(big.len())] } else { d }
        };
        let mut perm: Vec<usize> = (0..m).collect();
        (1..m).rev().for_each(|i| perm.swap(i, rng.below(i + 1)));
        let mut cols: Vec<Col> = perm.iter().map(|&i| vec![(i, value(&mut rng))]).collect();
        for c in &mut cols {
            for _ in 0..rng.below(4) {
                let i = rng.below(m);
                if c.iter().all(|e| e.0 != i) {
                    c.push((i, value(&mut rng)));
                }
            }
        }
        let q = rng.below(m);
        let mut d = vec![0.0; m];
        cols[(q + 1) % m].iter().for_each(|e| d[e.0] += 2.0 * e.1);
        cols[(q + 2) % m].iter().for_each(|e| d[e.0] -= e.1);
        cols[q] = d.into_iter().enumerate().filter(|e| e.1 != 0.0).collect();
        let lu = factor(&cols);
        n[0] += 1;
        n[1] += (lu.rank() == m) as usize;
        for (p, i) in lu.slack_repair() {
            cols[p] = vec![(i, 1.0)];
        }
        n[2] += (lu.rank() + 1 < m) as usize;
        n[3] += (lu.rank() < m && singular(&cols)) as usize;
    }
    n
}

/// Before the uncertainty of the multipliers was counted, 1 to 4 % of such dependences were missed, also in bases of size 3.
#[test]
fn dependences_beside_big_entries() {
    for (seed, runs, max_m, top, often, big, missed) in [
        (1, 30_000, 6, 4, 4, &[1e4][..], 0),
        (2, 30_000, 6, 4, 4, &[1e6], 0),
        (3, 10_000, 30, 4, 5, &[1e4], 0),
        (4, 10_000, 30, 4, 5, &[1e6], 1),
        (5, 20_000, 13, 9, 2, &[1e6, 1e9], 2),
        (6, 5_000, 54, 9, 2, &[1e6, 1e9], 2),
    ] {
        let n = dependences(seed, few_or_all(runs / 5, runs), max_m, top, often, big);
        println!("m <= {max_m}, 1 to {top}, times {big:?}: {n:?} (singular, called nonsingular, rank below m - 1, singular repairs)");
        assert!(n[1] <= missed && n[3] <= missed, "{n:?}");
    }
}

/// Four entries in each column: digits 1 to 3 and, one in four, +-big. With `dependent` one column is 2a - b of two others.
fn wide_basis(rng: &mut Rng, m: usize, big: f64, dependent: bool) -> Vec<Col> {
    let value = |rng: &mut Rng| {
        let s = if rng.below(2) == 0 { 1.0 } else { -1.0 };
        if rng.below(4) == 0 { s * big } else { s * (1 + rng.below(3)) as f64 }
    };
    let mut perm: Vec<usize> = (0..m).collect();
    (1..m).rev().for_each(|i| perm.swap(i, rng.below(i + 1)));
    let mut cols: Vec<Col> = perm.iter().map(|&i| vec![(i, value(rng))]).collect();
    for c in &mut cols {
        while c.len() < 4 {
            let i = rng.below(m);
            if c.iter().all(|e| e.0 != i) {
                c.push((i, value(rng)));
            }
        }
    }
    if dependent {
        let mut d = vec![0.0; m];
        cols[1].iter().for_each(|e| d[e.0] += 2.0 * e.1);
        cols[2].iter().for_each(|e| d[e.0] -= e.1);
        cols[0] = d.into_iter().enumerate().filter(|e| e.1 != 0.0).collect();
    }
    cols
}

/// In a nucleus of some hundred rows the g_ij grow far beyond the entries. Before the second look half of the bases with m = 400, and all
/// with m = 700 and entries 10^6, were called singular. Beside each stands a singular one.
#[test]
fn large_nuclei_with_big_entries() {
    let mut rng = Rng(4);
    for (m, big, runs) in [(400, 1e6, few_or_all(2, 8)), (400, 1e4, few_or_all(1, 4)), (700, 1e6, few_or_all(1, 2)), (1000, 1e4, few_or_all(0, 1))] {
        let mut n = [0; 2];
        for _ in 0..runs {
            let cols = wide_basis(&mut rng, m, big, false);
            let mut lu = factor(&cols);
            if !singular(&cols) {
                n[0] += 1;
                assert_eq!(lu.rank(), m);
                assert!(lu.ftran(&vec![1.0; m], NEVER).unwrap().quality.relative < 1e-12);
            }
            let mut cols = wide_basis(&mut rng, m, big, true);
            let lu = factor(&cols);
            assert!(lu.rank() < m);
            if lu.rank() == m - 1 {
                n[1] += 1;
                lu.slack_repair().into_iter().for_each(|(p, i)| cols[p] = vec![(i, 1.0)]);
                assert!(!singular(&cols));
            }
        }
        println!("m = {m}, big entries {big:e}: {} nonsingular bases, {} of rank m - 1, all ranks right", n[0], n[1]);
        assert_eq!(n, [runs; 2]);
    }
}

/// Two of these singular bases were called nonsingular, without a warning, while an empty place forgot that l or u had cancelled
/// there. (The seed was chosen for that; with others it is rarer.)
#[test]
fn no_dependence_is_missed_beside_very_big_entries() {
    let mut rng = Rng(87_122);
    let runs = 6000;
    let missed = (0..runs).filter(|_| factor(&wide_basis(&mut rng, 50, 1e8, true)).rank() == 50).count();
    println!("{runs} singular bases, m = 50, big entries 1e8: {missed} called nonsingular");
    assert_eq!(missed, 0);
}

/// By cofactors along the first row; `a` is by rows.
fn det(a: &[Vec<i128>]) -> i128 {
    if a.is_empty() {
        return 1;
    }
    let minor = |j: usize| a[1..].iter().map(|r| r.iter().enumerate().filter(|e| e.0 != j).map(|e| *e.1).collect()).collect::<Vec<Vec<i128>>>();
    (0..a.len()).filter(|&j| a[0][j] != 0).map(|j| a[0][j] * det(&minor(j)) * if j % 2 == 0 { 1 } else { -1 }).sum()
}

/// The exact solution of a x = b, rounded, by Cramer's rule.
fn cramer(a: &[Vec<i128>], b: &[i128]) -> Vec<f64> {
    let d = det(a) as f64;
    (0..b.len())
        .map(|j| {
            let mut c = a.to_vec();
            c.iter_mut().zip(b).for_each(|(r, &v)| r[j] = v);
            det(&c) as f64 / d
        })
        .collect()
}

/// Solutions between updates, with every flag heeded, against exact ones: m <= 4, digits 1 to 4 or 1e5. A solution with
/// |r_i| <= w t_i has an error of at most w |B^-1| (|a| + |B| |x|), so about 2 w k beside the largest component, k the norm of |B^-1| |B|. One is
/// counted as wrong if its error is above that for w = 1e-11, the limit for refinement, or for its own `rowwise` if it was refined and that is up to 1e-9. Rows whose true terms are all 0 are common here.
#[test]
fn solutions_between_updates() {
    let mut rng = Rng(11);
    let (mut solves, mut refined, mut wrong) = (0, 0, 0);
    for _ in 0..4000 {
        let m = 2 + rng.below(3);
        let mut cols: Vec<Col> = (0..m).map(|j| vec![(j, 1.0)]).collect();
        let mut lu = factor(&cols);
        for _ in 0..30 {
            let (p, mut c) = (rng.below(m), column(&mut rng, m, 0.0));
            for e in &mut c {
                let v = if rng.below(4) == 0 { 1e5 } else { (1 + rng.below(4)) as f64 };
                e.1 = if rng.below(2) == 0 { v } else { -v };
            }
            let (i, v): (Vec<u32>, Vec<f64>) = c.iter().map(|&(i, v)| (i as u32, v)).unzip();
            let Ok(u) = lu.update(p, &i, &v, NEVER) else { continue };
            cols[p] = c;
            if u.refactor() {
                lu.refactor(NEVER).unwrap();
            }
            if lu.rank() < m {
                break;
            }
            let mut a = vec![vec![0i128; m]; m];
            cols.iter().enumerate().for_each(|(j, c)| c.iter().for_each(|&(i, v)| a[i][j] = v as i128));
            let transposed: Vec<Vec<i128>> = (0..m).map(|j| a.iter().map(|r| r[j]).collect()).collect();
            let rhs: Vec<i128> = (0..m).map(|_| if rng.below(3) == 0 { 1 + rng.below(3) as i128 } else { 0 }).collect();
            let b: Vec<f64> = rhs.iter().map(|&x| x as f64).collect();
            for (a, s) in [(&a, lu.ftran(&b, NEVER)), (&transposed, lu.btran(&b, NEVER))] {
                let (s, x) = (s.unwrap(), cramer(a, &rhs));
                solves += 1;
                refined += s.quality.refined as usize;
                let top = x.iter().fold(0.0f64, |t, v| t.max(v.abs()));
                let error = s.x.iter().zip(&x).fold(0.0f64, |t, (s, x)| t.max((s - x).abs())) / top;
                if error > 2e-11 {
                    // column k of the inverse
                    let inv: Vec<Vec<f64>> = (0..m).map(|k| cramer(a, &(0..m).map(|i| (i == k) as i128).collect::<Vec<_>>())).collect();
                    let row = |i: usize| (0..m).flat_map(|j| (0..m).map(move |k| (j, k))).map(|(j, k)| (inv[k][i] * a[k][j] as f64).abs()).sum::<f64>();
                    let w = if s.quality.refined && s.quality.rowwise <= 1e-9 { s.quality.rowwise.max(1e-11) } else { 1e-11 };
                    wrong += (error > 2.1 * w * (0..m).map(row).fold(0.0, f64::max)) as usize;
                }
            }
        }
    }
    println!("{solves} solves between updates, {refined} refined, {wrong} wrong");
    assert!(solves > 100_000 && refined > 1000);
    assert_eq!(wrong, 0);
}
