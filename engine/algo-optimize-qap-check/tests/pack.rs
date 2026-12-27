use qap::*;
use qap_check::*;

/// splitmix64, for the test cases only.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let z = (self.0 ^ self.0 >> 30).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let z = (z ^ z >> 27).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ z >> 31
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn order(&mut self, n: usize) -> Vec<usize> {
        let mut p: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            p.swap(i, self.below(i + 1));
        }
        p
    }
    /// A matrix of one of the kinds: uniform, small integers, 0 and 1, tenths (ties that round), wide range, signed.
    fn matrix(&mut self, n: usize, kind: usize) -> Vec<f64> {
        (0..n * n)
            .map(|_| match kind {
                0 => self.unit(),
                1 => self.below(9) as f64 - 2.0,
                2 => self.below(2) as f64,
                3 => self.below(4) as f64 / 10.0,
                4 => (self.unit() - 0.3) * 2f64.powi(self.below(80) as i32 - 40),
                5 => 0.1,
                6 => (self.unit() - 0.5) * 1e300,
                _ => (self.unit() - 0.5) * 1e-160,
            })
            .collect()
    }
    fn pairs(&mut self, n: usize, m: usize) -> Vec<(usize, usize)> {
        let (r, c) = (self.order(n), self.order(n));
        r.into_iter().zip(c).take(m).collect()
    }
}

fn never() -> bool {
    false
}

/// The kinds of B that go with a kind of A without overflow.
fn partner(rng: &mut Rng, kind: usize) -> usize {
    match kind {
        6 => 7,
        7 => 6 + rng.below(2),
        _ => rng.below(6),
    }
}

#[test]
fn exact_is_the_first_optimum() {
    let mut rng = Rng(1);
    for round in 0..600 {
        let n = round % 7;
        let kind = rng.below(8);
        let (a, b) = (rng.matrix(n, kind), { let k = partner(&mut rng, kind); rng.matrix(n, k) });
        let m = if round % 3 == 0 { rng.below(n + 1) } else { 0 };
        let seeds = rng.pairs(n, m);
        let maximize = round % 2 == 1;
        let (p, fun) = exact(n, &a, &b, maximize, &seeds, &mut never).unwrap();
        check_optimum(n, &a, &b, &seeds, maximize, &p, fun).unwrap_or_else(|e| panic!("round {round}, n {n}: {e}\n{p:?}"));
    }
}

#[test]
fn exact_at_seven_and_eight() {
    let mut rng = Rng(2);
    for (n, kind) in [(7, 0), (7, 1), (7, 2), (7, 3), (8, 0), (8, 1)] {
        let (a, b) = (rng.matrix(n, kind), rng.matrix(n, kind));
        let (p, fun) = exact(n, &a, &b, kind == 1, &[], &mut never).unwrap();
        check_optimum(n, &a, &b, &[], kind == 1, &p, fun).unwrap();
    }
}

#[test]
fn two_opt_ends_where_no_exchange_helps() {
    let mut rng = Rng(3);
    for round in 0..700 {
        let n = if round % 50 == 0 { 25 } else { 1 + rng.below(9) };
        let kind = rng.below(8);
        let (a, b) = (rng.matrix(n, kind), { let k = partner(&mut rng, kind); rng.matrix(n, k) });
        let (m, g) = (rng.below(n + 1) / 2, rng.below(n + 1));
        let (seeds, guess) = (rng.pairs(n, m), rng.pairs(n, g));
        let maximize = round % 2 == 1;
        let options = TwoOptOptions { maximize, partial_match: &seeds, partial_guess: &guess, ..Default::default() };
        let r = two_opt(n, &a, &b, &options, &mut never).unwrap();
        assert!(r.local_optimum);
        check_value(n, &a, &b, &seeds, &r.col_ind, r.fun).unwrap();
        check_exchanges(n, &a, &b, &seeds, maximize, &r.col_ind).unwrap_or_else(|e| panic!("round {round}: {e}"));
        if n <= 6 {
            let best = objective(n, &a, &b, &best_of_all(n, &a, &b, &seeds, maximize), &mut never).unwrap();
            assert!(if maximize { best >= r.fun } else { best <= r.fun });
        }
    }
}

/// The path of two_opt: each move is the first improving exchange in the order (i, j), found from the definition.
#[test]
fn two_opt_takes_the_first_exchange_that_helps() {
    let mut rng = Rng(4);
    for round in 0..500 {
        let n = 2 + rng.below(6);
        // (often tenths: exchanges that change nothing, but do after rounding)
        let kind = if round % 2 == 0 { 3 } else { rng.below(6) };
        let (a, b) = (rng.matrix(n, kind), rng.matrix(n, kind));
        let fill = rng.order(n);
        let r = two_opt(n, &a, &b, &TwoOptOptions { fill: Some(&fill), ..Default::default() }, &mut never).unwrap();
        let mut p = fill;
        let (mut tests, mut nit, mut moves) = (0, 0, 0);
        'scan: loop {
            for i in 0..n {
                nit += 1;
                for j in i + 1..n {
                    (tests, nit) = (tests + 1, nit + 1);
                    // (only this exchange is tested: the others are matched)
                    let others: Vec<_> = (0..n).filter(|&k| k != i && k != j).map(|k| (k, p[k])).collect();
                    if check_exchanges(n, &a, &b, &others, false, &p).is_err() {
                        p.swap(i, j);
                        moves += 1;
                        continue 'scan;
                    }
                }
            }
            break;
        }
        assert_eq!((r.col_ind, r.tests, r.nit, r.moves), (p, tests, nit, moves), "round {round}");
    }
}

#[test]
fn faq_steps_are_those_of_the_definition() {
    let mut rng = Rng(5);
    let (mut compared, mut long) = (0, 0);
    for round in 0..900 {
        let n = 1 + rng.below(9);
        let kind = [0, 0, 4, 1][rng.below(4)];
        let (mut a, mut b) = (rng.matrix(n, kind), rng.matrix(n, kind));
        if round % 4 < 2 {
            // both symmetric, A alone, or B alone
            for x in [(&mut a, 2), (&mut b, 1)].into_iter().filter(|x| round % 12 < 6 || round % 12 / 4 == x.1).map(|x| x.0) {
                for i in 0..n {
                    for j in 0..i {
                        x[i * n + j] = x[j * n + i];
                    }
                }
            }
        }
        let most = |x: &[f64]| x.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        if most(&a) == 0.0 || most(&b) == 0.0 {
            continue;
        }
        let s = if round % 3 == 0 { rng.below(n) } else { 0 };
        let seeds = rng.pairs(n, s);
        let m = n - s;
        // a doubly stochastic start: a mean of permutation matrices
        let mut start = vec![1.0 / m as f64; m * m];
        if round % 2 == 0 {
            start.fill(0.0);
            for _ in 0..4 {
                for (i, j) in rng.order(m).into_iter().enumerate() {
                    start[i * m + j] += 0.25;
                }
            }
        }
        let maximize = rng.below(2) == 1;
        let tol = [0.03, 1e-6][rng.below(2)];
        let options = FaqOptions { maximize, partial_match: &seeds, tol, max_iter: 1 + rng.below(40), ..Default::default() };
        let given = FaqOptions { start: Start::Given(&start), ..options };
        let r = faq(n, &a, &b, &given, &mut never).unwrap();
        check_value(n, &a, &b, &seeds, &r.col_ind, r.fun).unwrap();
        if round % 2 == 1 {
            // (carried sums against products: the same steps for the barycenter by name)
            let again = faq_again(n, &a, &b, &seeds, maximize, &start, options.max_iter, tol);
            let (x, y) = (most(&a), most(&b));
            if again.clear > 1e-7 * (x * y).max(1.0) {
                assert_eq!(faq(n, &a, &b, &options, &mut never).unwrap(), r, "round {round}");
            }
        }
        let again = faq_again(n, &a, &b, &seeds, maximize, &start, options.max_iter, tol);
        if again.clear > 1e-7 * (most(&a) * most(&b)).max(1.0) {
            compared += 1;
            long += usize::from(again.nit > 3);
            assert_eq!((r.col_ind, r.nit, r.converged), (again.p, again.nit, again.converged), "round {round}, n {n}");
        }
    }
    println!("{compared} compared, {long} of more than 3 steps");
    assert!(compared > 250 && long > 60, "{compared} {long}");
}

/// Uniforms are balanced by Sinkhorn's iteration, here on the matrix itself, and averaged with the barycenter.
#[test]
fn a_start_from_uniforms() {
    let mut rng = Rng(10);
    for _ in 0..80 {
        let m = 2 + rng.below(8);
        let (a, b, u) = (rng.matrix(m, 0), rng.matrix(m, 0), rng.matrix(m, 0));
        let mut k = u.clone();
        let sums = |k: &[f64], turn: bool| -> Vec<f64> {
            (0..m).map(|i| (0..m).map(|j| if turn { k[j * m + i] } else { k[i * m + j] }).sum()).collect()
        };
        let near = |s: &[f64]| s.iter().all(|x| (x - 1.0).abs() < 1e-3);
        let mut rounds = 0;
        while !(near(&sums(&k, false)) && near(&sums(&k, true))) || rounds == 1 {
            // columns, then rows (SciPy's first test comes after two such rounds)
            for turn in [true, false] {
                let s = sums(&k, turn);
                (0..m * m).for_each(|x| k[x] /= s[if turn { x % m } else { x / m }]);
            }
            rounds += 1;
        }
        let start: Vec<f64> = k.iter().map(|x| (x + 1.0 / m as f64) / 2.0).collect();
        // the first gradient's assignment decides little: compare with max_iter 1 and a tol that shows the length
        for tol in [0.03, 0.3, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 1.0] {
            let o = FaqOptions { max_iter: 1, tol, ..Default::default() };
            let x = faq(m, &a, &b, &FaqOptions { start: Start::Uniforms(&u), ..o }, &mut never).unwrap();
            let again = faq_again(m, &a, &b, &[], false, &start, 1, tol);
            if again.clear > 1e-9 {
                assert_eq!((x.col_ind, x.converged), (again.p, again.converged));
            }
        }
    }
}

#[test]
fn a_hidden_permutation_is_a_certificate() {
    let mut rng = Rng(6);
    let mut found = 0;
    for n in [5, 12, 30, 60] {
        for _ in 0..5 {
            let a = rng.matrix(n, 0);
            let q = rng.order(n);
            // B(q(i), q(j)) = A(i, j): the maximum is the sum of the squares
            let mut b = vec![0.0; n * n];
            for i in 0..n {
                for j in 0..n {
                    b[q[i] * n + q[j]] = a[i * n + j];
                }
            }
            let r = faq(n, &a, &b, &FaqOptions { maximize: true, ..Default::default() }, &mut never).unwrap();
            let best = objective(n, &a, &a, &(0..n).collect::<Vec<_>>(), &mut never).unwrap();
            assert!(r.fun <= best);
            if r.fun == best {
                assert_eq!(r.col_ind, q);
                found += 1;
            }
        }
    }
    println!("{found} of 20 found");
    assert!(found >= 15);
}

#[test]
fn shuffled_free_columns() {
    let mut rng = Rng(7);
    for _ in 0..60 {
        let n = 2 + rng.below(9);
        let (a, b) = (rng.matrix(n, 0), rng.matrix(n, 0));
        let s = rng.below(n);
        let seeds = rng.pairs(n, s);
        let order = rng.order(n - s);
        let plain = faq(n, &a, &b, &FaqOptions { partial_match: &seeds, ..Default::default() }, &mut never).unwrap();
        let mixed = FaqOptions { partial_match: &seeds, shuffle: Some(&order), ..Default::default() };
        // without ties the order only relabels the problem
        assert_eq!(faq(n, &a, &b, &mixed, &mut never).unwrap(), plain);
        // with a given start it relabels the start: row i, column k is free column order[k]
        let m = n - s;
        let mut start = vec![0.0; m * m];
        for _ in 0..4 {
            for (i, j) in rng.order(m).into_iter().enumerate() {
                start[i * m + j] += 0.25;
            }
        }
        let mut moved = vec![0.0; m * m];
        for i in 0..m {
            for k in 0..m {
                moved[i * m + order[k]] = start[i * m + k];
            }
        }
        let x = faq(n, &a, &b, &FaqOptions { start: Start::Given(&start), ..mixed }, &mut never).unwrap();
        let y = faq(n, &a, &b, &FaqOptions { start: Start::Given(&moved), partial_match: &seeds, ..Default::default() }, &mut never);
        assert_eq!(x, y.unwrap());
    }
}

/// Wrong results of each kind are refused.
#[test]
fn wrong_results_are_refused() {
    let mut rng = Rng(8);
    let n = 6;
    let (a, b) = (rng.matrix(n, 0), rng.matrix(n, 0));
    let seeds = [(2, 4)];
    let (p, fun) = exact(n, &a, &b, false, &seeds, &mut never).unwrap();
    check_optimum(n, &a, &b, &seeds, false, &p, fun).unwrap();
    // the inverse permutation, with its own value and with p's
    let mut inverse = vec![0; n];
    for (i, &j) in p.iter().enumerate() {
        inverse[j] = i;
    }
    assert!(check_value(n, &a, &b, &[], &inverse, fun).is_err());
    let own = objective(n, &a, &b, &inverse, &mut never).unwrap();
    assert!(check_optimum(n, &a, &b, &[], false, &inverse, own).is_err());
    // the neighbours of f(p), and f computed with B in place of B'
    for x in [f64::from_bits(fun.to_bits() + 1), f64::from_bits(fun.to_bits() - 1), 0.0, f64::NAN] {
        assert!(check_value(n, &a, &b, &seeds, &p, x).is_err());
    }
    // a broken seed, a repeated column, a permutation that isn't optimal, one that an exchange improves
    assert!(check_value(n, &a, &b, &[(2, 3)], &p, fun).is_err());
    let mut twice = p.clone();
    twice[0] = twice[1];
    assert!(check_value(n, &a, &b, &[], &twice, fun).is_err());
    let mut other = p.clone();
    other.swap(0, 1);
    let value = objective(n, &a, &b, &other, &mut never).unwrap();
    assert!(check_optimum(n, &a, &b, &seeds, false, &other, value).is_err());
    assert!(check_exchanges(n, &a, &b, &seeds, false, &other).is_err());
    // the largest number for a value beyond it: 1e400, and the tie half a step above; right for what is just below that
    let (most, half) = (f64::MAX, 2f64.powi(970));
    for sign in [1.0, -1.0] {
        assert!(check_value(1, &[1e200], &[sign * 1e200], &[], &[0], sign * most).is_err());
        let near = |x: f64| check_value(2, &[most, half, x, 0.0], &[sign; 4], &[], &[0, 1], sign * most);
        assert!(near(0.0).is_err() && near(-1.0).is_ok());
    }
    // not the first of two optimal ones
    let zero = vec![0.0; 9];
    assert!(check_optimum(3, &zero, &zero, &[], false, &[0, 2, 1], 0.0).is_err());
    assert!(check_optimum(3, &zero, &zero, &[], false, &[0, 1, 2], 0.0).is_ok());
}

#[test]
fn sums_of_products_are_rounded_once() {
    let mut rng = Rng(9);
    for round in 0..20_000 {
        let n = 1 + rng.below(4);
        let any = |r: &mut Rng| match r.below(5) {
            0 => f64::from_bits(r.next() & !(1 << 62)), // (up to 2)
            1 => f64::from_bits(r.next() % (1 << 53)),  // (near the smallest)
            2 => r.below(5) as f64 - 2.0,
            3 => 2f64.powi(r.below(500) as i32) * if r.below(2) == 0 { 1.0 } else { -1.0 },
            _ => r.unit(),
        };
        let a: Vec<f64> = (0..n * n).map(|_| any(&mut rng)).collect();
        let b: Vec<f64> = (0..n * n).map(|_| any(&mut rng)).collect();
        let p = rng.order(n);
        let fun = objective(n, &a, &b, &p, &mut never).unwrap();
        check_value(n, &a, &b, &[], &p, fun).unwrap_or_else(|e| panic!("round {round}: {e}"));
    }
    // ties: 2^53 + 1 and 2^53 + 3 go to the even neighbour, a tail far below decides otherwise
    let big = 2f64.powi(53);
    for (x, tail, want) in [(1.0, 0.0, big), (3.0, 0.0, big + 4.0), (1.0, f64::from_bits(1), big + 2.0), (1.0, -f64::from_bits(1), big)] {
        let a = [big, x, tail, 0.0];
        let fun = objective(2, &a, &[1.0; 4], &[0, 1], &mut never).unwrap();
        assert_eq!(fun, want);
        check_value(2, &a, &[1.0; 4], &[], &[0, 1], fun).unwrap();
    }
    // below the smallest number, and just past the largest
    let tiny = f64::from_bits(1);
    assert_eq!(objective(1, &[tiny], &[0.5], &[0], &mut never).unwrap(), 0.0);
    assert_eq!(objective(1, &[tiny], &[0.75], &[0], &mut never).unwrap(), tiny);
    assert_eq!(objective(1, &[-f64::MAX], &[1.0], &[0], &mut never).unwrap(), -f64::MAX);
    assert_eq!(objective(1, &[f64::MAX], &[1.0 + f64::EPSILON], &[0], &mut never), Err(Error::Overflow));
    assert_eq!(objective(2, &[f64::MAX, f64::MAX, -f64::MAX, 0.0], &[1.0; 4], &[1, 0], &mut never), Ok(f64::MAX));
}
