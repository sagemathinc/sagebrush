//! Fixed numbers for every public function, output field and option, not computed by this crate.
//!
//! The tables FAQ, TWO and EXACT are printed, and compared with this file, by check/fixed.py: fractions, all
//! permutations and FAQ steps in 50 digits. "Published" marks numbers from the literature or SciPy's documentation.
use qap::*;
use std::cmp::Ordering;

fn never() -> bool {
    false
}

/// The generator of check/fixed.py.
struct Numbers(u64);

impl Numbers {
    fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn matrix(&mut self, n: usize, kind: u8) -> Vec<f64> {
        let mut one = || {
            let u = self.unit();
            match kind {
                b'z' => u - 0.5,
                b'i' => (u * 9.0).floor() - 2.0,
                b'b' => (u * 2.0).floor(),
                b't' => (u * 4.0).floor() / 10.0,
                _ => u,
            }
        };
        let x: Vec<f64> = (0..n * n).map(|_| one()).collect();
        if kind != b's' {
            return x;
        }
        (0..n * n).map(|k| x[(k / n).max(k % n) * n + (k / n).min(k % n)]).collect()
    }
    fn order(&mut self, n: usize) -> Vec<usize> {
        let mut p: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            p.swap(i, (self.unit() * (i + 1) as f64) as usize);
        }
        p
    }
    fn pairs(&mut self, n: usize, m: usize) -> Vec<(usize, usize)> {
        let (r, c) = (self.order(n), self.order(n));
        r.into_iter().zip(c).take(m).collect()
    }
}

/// seed, n, kinds of A and B, maximize, matched pairs, start, shuffled, max_iter, tol; then p, f(p), nit, converged; and
/// a step shorter than all before it, with its length ||P_old - P_new|| / sqrt(m).
type FaqCase = (u64, usize, &'static str, bool, usize, char, bool, usize, f64, &'static [usize], f64, usize, bool, usize, f64);

#[rustfmt::skip]
const FAQ: &[FaqCase] = &[
    (100, 5, "gg", false, 0, 'b', false, 30, 0.03, &[1, 3, 2, 0, 4], 6.461221279619159, 2, true, 1, 0.8944271909999159),
    (200, 7, "gg", true, 0, 'b', false, 30, 0.03, &[2, 6, 4, 3, 5, 0, 1], 15.496444517371124, 4, true, 2, 0.4838035440547097),
    (300, 7, "zz", false, 0, 'b', false, 30, 0.001, &[3, 4, 0, 6, 2, 1, 5], -1.4330466340939714, 30, false, 29, 0.014884026836911026),
    (400, 6, "gs", false, 0, 'b', false, 30, 0.03, &[5, 2, 3, 0, 1, 4], 7.500011432784495, 4, true, 1, 0.9128709291752769),
    (500, 6, "zs", true, 0, 'g', false, 30, 0.03, &[3, 1, 0, 5, 4, 2], 1.4366888300584133, 18, true, 18, 0.029410976477065125),
    (601, 6, "sg", false, 0, 'b', false, 30, 0.03, &[3, 2, 1, 0, 4, 5], 8.837805074534907, 9, true, 4, 0.16827910732259815),
    (700, 6, "sz", true, 0, 'g', false, 30, 0.03, &[0, 1, 5, 3, 2, 4], 1.3014585938020735, 20, true, 20, 0.029405736691642457),
    (800, 7, "ss", false, 0, 'b', false, 30, 0.03, &[6, 0, 5, 4, 2, 3, 1], 7.98378729234868, 22, true, 22, 0.026478779708110998),
    (900, 6, "ss", true, 0, 'g', false, 30, 0.01, &[5, 0, 2, 3, 1, 4], 11.53386046549245, 30, false, 30, 0.013580126408781654),
    (1000, 8, "gg", false, 2, 'b', false, 30, 0.03, &[6, 4, 7, 0, 5, 2, 3, 1], 13.001193868265164, 6, true, 6, 0.016678627823092686),
    (1100, 8, "zz", true, 3, 'g', false, 30, 0.03, &[3, 5, 2, 0, 6, 1, 7, 4], 0.5857668886469847, 19, true, 19, 0.029493119275342032),
    (1200, 8, "gs", false, 2, 'g', false, 30, 0.03, &[0, 2, 3, 4, 7, 5, 1, 6], 14.461817766973862, 12, true, 12, 0.02874905966672548),
    (1303, 8, "ss", false, 2, 'b', false, 30, 0.03, &[6, 4, 7, 2, 0, 1, 3, 5], 11.361348664534692, 3, true, 1, 0.9128709291752769),
    (1401, 6, "zz", false, 0, 'u', false, 30, 0.03, &[0, 1, 2, 3, 5, 4], -0.8405691339341674, 20, true, 20, 0.029045834188628248),
    (1501, 7, "gg", true, 1, 'u', false, 30, 0.03, &[0, 3, 2, 5, 4, 1, 6], 12.36949836426644, 20, true, 20, 0.029386369002434822),
    (1601, 7, "zz", false, 2, 'g', true, 30, 0.03, &[4, 5, 1, 0, 2, 6, 3], -0.9314707178683487, 5, true, 5, 0.025828577698633417),
    (1702, 6, "gg", false, 0, 'g', true, 30, 0.03, &[3, 0, 1, 5, 2, 4], 7.400295171831494, 3, true, 2, 1.0),
    (1800, 6, "zz", false, 0, 'g', false, 2, 0.001, &[3, 1, 4, 5, 2, 0], -0.3497172920757615, 2, false, 2, 0.6614151066335047),
    (1900, 6, "gg", true, 0, 'u', true, 1, 0.03, &[3, 2, 1, 5, 4, 0], 10.026841878131876, 1, false, 1, 0.8874331619120195),
    (2000, 7, "zz", false, 0, 'b', false, 30, 0.4, &[2, 4, 6, 1, 0, 3, 5], -1.9568320422693612, 4, true, 2, 0.7235376146519766),
];

#[test]
fn faq_in_fifty_digits() {
    for case in FAQ {
        let &(seed, n, kinds, maximize, matched, kind, shuffled, max_iter, tol, p, fun, nit, converged, step, length) = case;
        let mut r = Numbers(seed);
        let (a, b) = (r.matrix(n, kinds.as_bytes()[0]), r.matrix(n, kinds.as_bytes()[1]));
        let pairs = r.pairs(n, matched);
        let m = n - matched;
        let mut first = vec![0.0; m * m];
        if kind == 'g' {
            for w in [0.5, 0.25, 0.125, 0.125] {
                for (i, j) in r.order(m).into_iter().enumerate() {
                    first[i * m + j] += w;
                }
            }
        } else if kind == 'u' {
            first.fill_with(|| r.unit());
        }
        let start = match kind {
            'g' => Start::Given(&first),
            'u' => Start::Uniforms(&first),
            _ => Start::Barycenter,
        };
        let order = shuffled.then(|| r.order(m));
        let o = FaqOptions { maximize, partial_match: &pairs, start, shuffle: order.as_deref(), max_iter, tol };
        let run = |o: &FaqOptions| faq(n, &a, &b, o, &mut never).unwrap();
        assert_eq!(run(&o), Faq { col_ind: p.to_vec(), fun, nit, converged }, "seed {seed}");
        // the length of the step, to 11 digits: tol on either side of it
        let above = run(&FaqOptions { tol: length * (1.0 + 1e-11), ..o });
        let below = run(&FaqOptions { tol: length * (1.0 - 1e-11), max_iter: step, ..o });
        assert_eq!((above.nit, above.converged, below.nit, below.converged), (step, true, step, false), "seed {seed}");
    }
}

/// seed, n, kinds, maximize, matched pairs, guessed pairs (they may clash with the match), fill, max_tests; then p, f(p),
/// nit, tests, moves, local_optimum.
type TwoCase = (u64, usize, &'static str, bool, usize, usize, bool, u64, &'static [usize], f64, u64, u64, u64, bool);

#[rustfmt::skip]
const TWO: &[TwoCase] = &[
    (100, 6, "gg", false, 0, 0, false, 1000000, &[4, 2, 0, 5, 1, 3], 9.442520808917283, 50, 37, 6, true),
    (200, 9, "gg", true, 0, 0, true, 1000000, &[2, 1, 7, 4, 8, 3, 0, 6, 5], 24.02006450586126, 159, 131, 9, true),
    (300, 9, "zz", false, 3, 0, true, 1000000, &[5, 0, 6, 3, 1, 7, 4, 2, 8], -2.277682671328443, 37, 27, 4, true),
    (400, 10, "ii", false, 0, 4, true, 1000000, &[3, 4, 0, 6, 5, 8, 2, 9, 7, 1], 114.0, 125, 103, 10, true),
    (500, 10, "ii", true, 3, 5, false, 1000000, &[6, 4, 2, 9, 1, 3, 5, 7, 8, 0], 675.0, 89, 70, 9, true),
    (600, 8, "tt", false, 0, 0, false, 1000000, &[3, 0, 7, 1, 4, 2, 5, 6], 0.9, 149, 122, 7, true),
    (700, 8, "tt", true, 0, 0, true, 1000000, &[7, 2, 1, 4, 0, 5, 3, 6], 1.83, 136, 110, 9, true),
    (800, 7, "sz", false, 2, 2, true, 1000000, &[0, 4, 5, 3, 1, 6, 2], -1.4650352983875117, 20, 13, 2, true),
    (900, 11, "bb", false, 0, 0, true, 1000000, &[0, 4, 9, 6, 10, 7, 3, 8, 2, 1, 5], 24.0, 242, 210, 9, true),
    (1000, 10, "gz", false, 0, 0, false, 60, &[2, 6, 7, 4, 3, 5, 0, 1, 8, 9], -1.9725990826873225, 74, 60, 11, false),
    (1100, 13, "zz", true, 0, 0, false, 1000000, &[0, 4, 1, 9, 7, 2, 6, 5, 8, 3, 10, 11, 12], 5.020587301903008, 204, 176, 9, true),
];

#[test]
fn two_opt_in_whole_numbers() {
    for case in TWO {
        let &(seed, n, kinds, maximize, matched, guessed, filled, limit, p, fun, nit, tests, moves, local_optimum) = case;
        let mut r = Numbers(seed);
        let (a, b) = (r.matrix(n, kinds.as_bytes()[0]), r.matrix(n, kinds.as_bytes()[1]));
        let (pairs, guess) = (r.pairs(n, matched), r.pairs(n, guessed));
        let left = n - (0..n).filter(|i| pairs.iter().any(|s| s.0 == *i)).count();
        let used = guess.iter().filter(|g| pairs.iter().all(|s| s.0 != g.0 && s.1 != g.1)).count();
        let fill = filled.then(|| r.order(left - used));
        let max_tests = (limit < 1_000_000).then_some(limit);
        let o = TwoOptOptions { maximize, partial_match: &pairs, partial_guess: &guess, fill: fill.as_deref(), max_tests };
        let got = two_opt(n, &a, &b, &o, &mut never).unwrap();
        assert_eq!(got, TwoOpt { col_ind: p.to_vec(), fun, nit, tests, moves, local_optimum }, "seed {seed}");
    }
}

/// seed, n, kinds, maximize, matched pairs; then p, f(p), and how many permutations share the optimum.
type ExactCase = (u64, usize, &'static str, bool, usize, &'static [usize], f64, usize);

#[rustfmt::skip]
const EXACT: &[ExactCase] = &[
    (100, 4, "gg", false, 0, &[1, 3, 2, 0], 5.262484029133077, 1),
    (200, 5, "zz", true, 0, &[4, 0, 2, 1, 3], 1.0308724929630522, 1),
    (300, 6, "tt", false, 0, &[1, 2, 0, 5, 4, 3], 0.62, 1),
    (400, 6, "tt", true, 0, &[4, 3, 2, 5, 1, 0], 1.02, 1),
    (500, 6, "bb", false, 0, &[3, 0, 1, 2, 5, 4], 5.0, 3),
    (600, 6, "ii", true, 2, &[0, 1, 3, 4, 2, 5], 145.0, 1),
    (700, 6, "zg", false, 2, &[3, 0, 1, 4, 5, 2], 0.2642793470823884, 1),
    (800, 7, "ss", false, 0, &[1, 4, 5, 0, 2, 3, 6], 6.65560288595469, 1),
    (900, 7, "ii", false, 0, &[5, 1, 0, 6, 4, 2, 3], -13.0, 1),
    (1000, 7, "bb", true, 0, &[6, 0, 3, 5, 4, 1, 2], 14.0, 1),
    (1100, 7, "zz", false, 3, &[3, 5, 4, 1, 2, 6, 0], -0.6003067214801263, 1),
];

#[test]
fn exact_from_all_permutations() {
    for &(seed, n, kinds, maximize, matched, p, fun, _) in EXACT {
        let mut r = Numbers(seed);
        let (a, b) = (r.matrix(n, kinds.as_bytes()[0]), r.matrix(n, kinds.as_bytes()[1]));
        let pairs = r.pairs(n, matched);
        assert_eq!(exact(n, &a, &b, maximize, &pairs, &mut never), Ok((p.to_vec(), fun)), "seed {seed}");
        assert_eq!(objective(n, &a, &b, p, &mut never), Ok(fun), "seed {seed}");
    }
}

/// Published: the examples in the documentation of SciPy 1.18.1's quadratic_assignment; the maximum of the second and
/// the third problem are in SciPy's own tests, which take them from a paper by Umeyama.
#[test]
fn examples_of_the_documentation() {
    let real = |x: [i32; 16]| x.map(f64::from);
    let one = (
        real([0, 80, 150, 170, 80, 0, 130, 100, 150, 130, 0, 120, 170, 100, 120, 0]),
        real([0, 5, 2, 7, 0, 0, 3, 8, 0, 0, 0, 3, 0, 0, 0, 0]),
    );
    let two = (real([0, 5, 8, 6, 5, 0, 5, 1, 8, 5, 0, 2, 6, 1, 2, 0]), real([0, 1, 8, 4, 1, 0, 5, 2, 8, 5, 0, 5, 4, 2, 5, 0]));
    let three = (real([0, 3, 4, 2, 0, 0, 1, 2, 1, 0, 0, 1, 0, 0, 1, 0]), real([0, 4, 2, 4, 0, 0, 1, 0, 0, 2, 0, 2, 0, 1, 2, 0]));
    let run = |x: &([f64; 16], [f64; 16]), maximize| {
        let r = faq(4, &x.0, &x.1, &FaqOptions { maximize, ..Default::default() }, &mut never).unwrap();
        (r.col_ind, r.fun, r.nit)
    };
    let best = |x: &([f64; 16], [f64; 16]), maximize| exact(4, &x.0, &x.1, maximize, &[], &mut never).unwrap();
    assert_eq!(run(&one, false), (vec![0, 3, 2, 1], 3260.0, 9));
    assert_eq!(best(&one, false), (vec![0, 3, 2, 1], 3260.0));
    assert_eq!(run(&two, false), (vec![1, 0, 3, 2], 178.0, 13));
    // from there, 2-exchange: 17 is the documented nit
    let guess = [(0, 1), (1, 0), (2, 3), (3, 2)];
    let r = two_opt(4, &two.0, &two.1, &TwoOptOptions { partial_guess: &guess, ..Default::default() }, &mut never).unwrap();
    assert_eq!((r.col_ind, r.fun, r.nit, r.local_optimum), (vec![1, 2, 3, 0], 176.0, 17, true));
    assert_eq!(best(&two, false), (vec![1, 2, 3, 0], 176.0));
    assert_eq!(best(&two, true), (vec![2, 3, 0, 1], 286.0));
    assert_eq!(run(&two, true), (vec![2, 3, 0, 1], 286.0, 2));
    assert_eq!(best(&three, false), (vec![1, 2, 3, 0], 10.0));
    assert_eq!(best(&three, true), (vec![0, 3, 1, 2], 40.0));
    assert_eq!(run(&three, true).1, 37.0);
}

/// Published: QAPLIB's problem chr12c (Christofides and Benavent), its best permutation and 11156 (as in SciPy's tests).
#[test]
fn chr12c_of_qaplib() {
    let n = 12;
    let mut a = vec![0.0; n * n];
    let edges = [(0, 1, 90), (0, 2, 10), (1, 3, 23), (2, 4, 43), (3, 5, 88), (4, 6, 26), (5, 7, 16), (6, 8, 1), (7, 9, 96), (8, 10, 29), (9, 11, 37)];
    for (i, j, x) in edges {
        (a[i * n + j], a[j * n + i]) = (f64::from(x), f64::from(x));
    }
    #[rustfmt::skip]
    let b = [
        0, 36, 54, 26, 59, 72, 9, 34, 79, 17, 46, 95, 36, 0, 73, 35, 90, 58, 30, 78, 35, 44, 79, 36,
        54, 73, 0, 21, 10, 97, 58, 66, 69, 61, 54, 63, 26, 35, 21, 0, 93, 12, 46, 40, 37, 48, 68, 85,
        59, 90, 10, 93, 0, 64, 5, 29, 76, 16, 5, 76, 72, 58, 97, 12, 64, 0, 96, 55, 38, 54, 0, 34,
        9, 30, 58, 46, 5, 96, 0, 83, 35, 11, 56, 37, 34, 78, 66, 40, 29, 55, 83, 0, 44, 12, 15, 80,
        79, 35, 69, 37, 76, 38, 35, 44, 0, 64, 39, 33, 17, 44, 61, 48, 16, 54, 11, 12, 64, 0, 70, 86,
        46, 79, 54, 68, 5, 0, 56, 15, 39, 70, 0, 18, 95, 36, 63, 85, 76, 34, 37, 80, 33, 86, 18, 0,
    ].map(f64::from);
    let p = [6, 4, 0, 2, 9, 3, 7, 5, 8, 10, 1, 11];
    assert_eq!(objective(n, &a, &b, &p, &mut never), Ok(11156.0));
    // an optimum is a local one: 66 exchanges tested, none made
    let pairs: Vec<(usize, usize)> = p.into_iter().enumerate().collect();
    let r = two_opt(n, &a, &b, &TwoOptOptions { partial_guess: &pairs, ..Default::default() }, &mut never).unwrap();
    assert_eq!(r, TwoOpt { col_ind: p.to_vec(), fun: 11156.0, nit: 78, tests: 66, moves: 0, local_optimum: true });
    // all of it matched: returned as it is
    let r = faq(n, &a, &b, &FaqOptions { partial_match: &pairs, ..Default::default() }, &mut never).unwrap();
    assert_eq!(r, Faq { col_ind: p.to_vec(), fun: 11156.0, nit: 0, converged: true });
}

/// Past the block sizes of the products (64 and 512). B is A with a hidden order, so the maximum is the sum of the
/// squares of A (Cauchy and Schwarz); nothing but a right gradient finds it.
#[test]
fn a_hidden_order_of_520() {
    let n = 520;
    let mut r = Numbers(7);
    let a = r.matrix(n, b'g');
    let q = r.order(n);
    let mut b = vec![0.0; n * n];
    for i in 0..n {
        for j in 0..n {
            b[q[i] * n + q[j]] = a[i * n + j];
        }
    }
    let mut squares = ExactSum::new();
    a.iter().for_each(|x| squares.add(*x, *x));
    let pairs: Vec<(usize, usize)> = (0..3).map(|i| (i, q[i])).collect();
    let o = FaqOptions { maximize: true, partial_match: &pairs, max_iter: 4, ..Default::default() };
    let got = faq(n, &a, &b, &o, &mut never).unwrap();
    assert_eq!((got.col_ind, Some(got.fun)), (q, squares.round()));
}

/// Decisions that rounding would get wrong. The right answers are worked out beside them.
#[test]
fn close_decisions() {
    let two = |n, a: &[f64], b: &[f64], pairs: &[(usize, usize)]| {
        let r = two_opt(n, a, b, &TwoOptOptions { partial_match: pairs, ..Default::default() }, &mut never).unwrap();
        (r.col_ind, r.moves)
    };
    let e = |k: i32| 2f64.powi(k);
    // (2^27 + 1)(2^27 - 1) - 2^54 = -1, but 0 in f64
    let a = [e(26) + 1.0, e(26), -e(26), -e(26)];
    let b = [1.0 - e(26), e(26), -e(26), e(26)];
    assert_eq!(two(2, &a, &b, &[]), (vec![1, 0], 1));
    // three times (2^27 + 1)(2^27 - 1) = 2^54 - 1, less 2^54, 2^54 and 2 (2^53 - 1): -1, but 2 when each product is rounded
    let (h, l, w) = (e(27) + 1.0, e(27) - 1.0, e(27));
    let a = [w, 2., h, h, 0., 0., 0., 0., h, 0., 0., 0., w, 0., 0., 0.];
    let b = [0., 0., 0., 0., 1.0 - e(53), -w, l, l, 0., l, 0., 0., 0., -w, 0., 0.];
    assert_eq!(two(4, &a, &b, &[(2, 2), (3, 3)]), (vec![1, 0, 2, 3], 1));
    // products of 0.51, 0.51 and -1.4 times 2^-1074: the sum is below 0, but 1 + 1 - 1 when each is rounded
    let t = e(-537);
    let a = [0., t, t, 0., 0., 0., t, 0., 1.];
    let b = [0., 0., 0., -1.4 * t, 0., 0.51 * t, 0., 0.51 * t, 1.];
    assert_eq!(two(3, &a, &b, &[(2, 2)]), (vec![1, 0, 2], 1));
    // all six equal, and too long to be compared without a margin: the first in the order (9 times 0.1^2 in fractions)
    assert_eq!(exact(3, &[0.1; 9], &[0.1; 9], false, &[], &mut never), Ok((vec![0, 1, 2], 0.09000000000000001)));
    // f([0, 1]) - f([1, 0]) = (2^27 - 1 - (2^27 - 2)) (2^26 - 1 - (2^26 - 2)) = 1, of values near 2^55
    let (x, y) = (e(27) - 1.0, e(26) - 1.0);
    let (a, b) = ([x, x, x, x - 1.0], [y, y, y, y - 1.0]);
    assert_eq!(exact(2, &a, &b, false, &[], &mut never).unwrap().0, [1, 0]);
    assert_eq!(exact(2, &a, &b, true, &[], &mut never).unwrap().0, [0, 1]);
    // the same with 1 + 2^-40 for a difference far below what the search allows for rounding
    let a = [1.0 + e(-40), 0.3, 0.3, 1.0];
    let b = [1.0 + e(-9), 0.7, 0.7, 1.0];
    assert_eq!(exact(2, &a, &b, false, &[], &mut never).unwrap().0, [1, 0]);
    assert_eq!(exact(2, &a, &b, true, &[], &mut never).unwrap().0, [0, 1]);
}

#[test]
fn exact_sums() {
    let e = |k: i32| 2f64.powi(k);
    let sum = |terms: &[(f64, f64)]| {
        let mut s = ExactSum::default();
        terms.iter().for_each(|t| s.add(t.0, t.1));
        s
    };
    // (1 + 2^-52)^2 - 1 - 2^-51 = 2^-104, and its negative
    let u = 1.0 + e(-52);
    let mut s = sum(&[(u, u), (-1.0, 1.0)]);
    s.sub(e(-51), 1.0);
    assert_eq!((s.round(), s.sign()), (Some(e(-104)), Ordering::Greater));
    let t = sum(&[(e(-52), e(-51))]);
    assert_eq!((s.minus(&t).round(), s.minus(&t).sign()), (Some(-e(-104)), Ordering::Less));
    assert_eq!((s.minus(&s).round(), s.minus(&s).sign()), (Some(0.0), Ordering::Equal));
    assert_eq!((ExactSum::new().round(), ExactSum::new().sign()), (Some(0.0), Ordering::Equal));
    // the tie to the even neighbour, and a tail that decides it
    let big = e(53);
    assert_eq!(sum(&[(big, 1.0), (1.0, 1.0)]).round(), Some(big));
    assert_eq!(sum(&[(big, 1.0), (3.0, 1.0)]).round(), Some(big + 4.0));
    let least = f64::from_bits(1);
    assert_eq!(sum(&[(big, 1.0), (1.0, 1.0), (least, least)]).round(), Some(big + 2.0));
    assert_eq!(sum(&[(-big, 1.0), (-1.0, 1.0), (least, -least)]).round(), Some(-big - 2.0));
    // rounding up into the next power of two
    assert_eq!(sum(&[(big - 1.0, 1.0), (0.5, 1.0)]).round(), Some(big));
    // subnormal: half of the least number goes to 0, three quarters to it; 2^-1022 - 2^-1075 to 2^-1022
    assert_eq!(sum(&[(least, 0.5)]).round(), Some(0.0));
    assert_eq!(sum(&[(least, 0.75)]).round(), Some(least));
    assert_eq!(sum(&[(e(-1022), 1.0), (least, -0.5)]).round(), Some(e(-1022)));
    assert_eq!(sum(&[(e(-1040), 3.0), (least, 1.0)]).round(), Some(3.0 * e(-1040) + least));
    // the largest number, the tie above it, and a value below that tie
    let half = e(970);
    assert_eq!(sum(&[(f64::MAX, 1.0)]).round(), Some(f64::MAX));
    assert_eq!(sum(&[(f64::MAX, 1.0), (half, 1.0)]).round(), None);
    assert_eq!(sum(&[(f64::MAX, 1.0), (half, 1.0), (-least, least)]).round(), Some(f64::MAX));
    assert_eq!(sum(&[(-f64::MAX, f64::MAX)]).round(), None);
    // terms far beyond an f64 that cancel
    assert_eq!(sum(&[(f64::MAX, f64::MAX), (0.1, 1.0), (-f64::MAX, f64::MAX)]).round(), Some(0.1));
}

/// Only `exact` has a largest size, that of its margin's proof; the others take whatever fits in memory.
#[test]
fn sizes() {
    let n = 4100;
    let mut z = vec![0.0; n * n];
    z[n * n - 1] = 3.0;
    assert_eq!(objective(n, &z, &z, &(0..n).collect::<Vec<_>>(), &mut never), Ok(9.0));
    assert_eq!(EXACT_MAX_N, 10);
    let z = [0.0; 121];
    assert_eq!(exact(11, &z, &z, false, &[], &mut never), Err(Error::TooLarge));
    assert_eq!(exact(10, &z[..100], &z[..100], false, &[(0, 9)], &mut never), Ok((vec![9, 0, 1, 2, 3, 4, 5, 6, 7, 8], 0.0)));
}

/// The start of two_opt and its exact decisions are heard by the callback too, and so is `objective`.
#[test]
fn polls() {
    let n = 700;
    let z = vec![0.1; n * n];
    let count = |max_tests| {
        let mut polls = 0;
        let o = TwoOptOptions { max_tests: Some(max_tests), ..Default::default() };
        two_opt(n, &z, &z, &o, &mut || { polls += 1; false }).unwrap();
        polls
    };
    // three transposes and twice the largest entries: 8 n^2 steps each, and as many for f at the end, 2^20 a poll
    let start = count(0);
    assert!(start >= 12, "{start}"); // (a poll starts the count anew, so somewhat fewer than 48 n^2 / 2^20 = 22)
    // 256 n steps for each of 100 exact decisions
    assert!(count(100) >= start + 12);
    assert_eq!(two_opt(n, &z, &z, &Default::default(), &mut || true), Err(Error::Cancelled));
    assert_eq!(objective(n, &z, &z, &(0..n).collect::<Vec<_>>(), &mut || true), Err(Error::Cancelled));
}

#[test]
fn messages() {
    let all = [
        (Error::Shape, "square"),
        (Error::NotFinite, "finite"),
        (Error::TooLarge, "too large for this method"),
        (Error::PartialMatch, "partial match"),
        (Error::PartialGuess, "partial guess"),
        (Error::Order, "permutation of the free positions"),
        (Error::Start, "start must be a doubly stochastic"),
        (Error::NotBalanced, "could not be balanced"),
        (Error::Option, "must be positive"),
        (Error::Overflow, "too large for a double"),
        (Error::Memory, "memory"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, words) in all {
        assert!(e.to_string().contains(words), "{e}");
    }
}
