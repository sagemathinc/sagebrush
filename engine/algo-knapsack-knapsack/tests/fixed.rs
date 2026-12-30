//! Fixed results of every public function and every output field.
//!
//! The numbers are not published ones. They come from `check/fixed_values.py`, which computes them in Python integers and
//! fractions by full tables, by trying all x, and by the formulas of SPEC.md, without any code of this crate. The only
//! exceptions are the numbers of the tests named `recorded_...`: these were read off this solver, to notice a change of the search.
use knapsack::Bound::{Finite, Unbounded};
use knapsack::*;

const METHODS: [Method; 4] = [Method::Auto, Method::Core, Method::WeightTable, Method::ProfitTable];
const N: Bound = Unbounded;

fn go(p: &[u64], w: &[u64], b: &[Bound], c: u64, o: &Options) -> Solution {
    solve(p, w, b, c, o, &mut || false).unwrap()
}
fn fin(b: &[u64]) -> Vec<Bound> {
    b.iter().map(|&b| Finite(b)).collect()
}

struct Case {
    p: Vec<u64>,
    w: Vec<u64>,
    b: Vec<Bound>,
    c: u64,
    /// Optimum, its least weight, the canonical x, and the linear bound after common factors are taken out.
    value: u128,
    weight: u64,
    x: Vec<u64>,
    linear: u128,
}

fn weakly() -> Case {
    Case {
        p: vec![64, 81, 37, 90, 52, 73, 45, 98, 59, 76],
        w: vec![58, 79, 36, 85, 61, 70, 47, 93, 52, 71],
        b: fin(&[1; 10]),
        c: 330,
        value: 353,
        weight: 330,
        x: vec![1, 1, 0, 0, 0, 1, 0, 0, 1, 1],
        linear: 356,
    }
}
fn strongly() -> Case {
    Case {
        p: vec![33, 47, 28, 41, 59, 38],
        w: vec![23, 37, 18, 31, 49, 28],
        b: fin(&[3, 2, 1, 4, 2, 3]),
        c: 211,
        value: 291,
        weight: 211,
        x: vec![3, 1, 1, 1, 0, 2],
        linear: 293,
    }
}
/// Profits have the factor 6 and weights the factor 4, but for the items of weight or profit 0.
fn factors() -> Case {
    Case {
        p: vec![60, 5, 0, 42, 96, 30, 0],
        w: vec![44, 0, 8, 36, 76, 28, 0],
        b: fin(&[2, 3, 5, 4, 1, 3, 2]),
        c: 231,
        value: 303,
        weight: 228,
        x: vec![2, 3, 0, 1, 1, 1, 0],
        linear: 303,
    }
}
fn subset_sum() -> Case {
    Case {
        p: vec![12, 7, 12, 9, 7, 15],
        w: vec![12, 7, 12, 9, 7, 15],
        b: fin(&[2, 3, 1, 2, 2, 1]),
        c: 53,
        value: 53,
        weight: 53,
        x: vec![2, 2, 0, 0, 0, 1],
        linear: 53,
    }
}
fn large() -> Case {
    Case {
        p: vec![(1 << 62) + 12345, (1 << 61) + 999, (3 << 60) + 7, (1 << 63) + 5, (1 << 59) + 1, (1 << 62) - 3],
        w: vec![(1 << 62) + 1, (1 << 61) + 3, (3 << 60) - 11, (1 << 63) + 9, (1 << 59) + 77, (1 << 62) + 8],
        b: fin(&[1, 2, 1, 1, 3, 1]),
        c: u64::MAX - (1 << 60),
        value: 17293822569102716997,
        weight: 17293822569102704639,
        x: vec![1, 0, 1, 1, 0, 0],
        linear: 17293822569102718991,
    }
}
fn periodic() -> Case {
    Case {
        p: vec![40, 27, 31, 12],
        w: vec![13, 9, 11, 4],
        b: vec![N; 4],
        c: 1_000_000_000_000_000_005,
        value: 3076923076923076936,
        weight: 1_000_000_000_000_000_005,
        x: vec![76923076923076921, 0, 0, 8],
        linear: 3076923076923076938,
    }
}

fn cases() -> Vec<Case> {
    vec![
        weakly(),
        strongly(),
        factors(),
        subset_sum(),
        large(),
        periodic(),
        Case {
            p: vec![31, 45, 58, 20, 40],
            w: vec![17, 23, 31, 11, 22],
            b: vec![N; 5],
            c: 135,
            value: 258,
            weight: 134,
            x: vec![0, 4, 1, 1, 0],
            linear: 262,
        },
        // equal ratios, so that only the order of the items decides between x = (15,1,0,0), (12,3,0,0), ...
        Case { p: vec![14, 21, 10, 7], w: vec![6, 9, 5, 4], b: vec![N; 4], c: 100, value: 231, weight: 99, x: vec![15, 1, 0, 0], linear: 233 },
        Case {
            p: vec![50, 31, 64, 17, 45, 9],
            w: vec![31, 20, 39, 11, 29, 7],
            b: vec![N, Finite(2), Finite(1), N, Finite(3), Finite(4)],
            c: 187,
            value: 300,
            weight: 186,
            x: vec![6, 0, 0, 0, 0, 0],
            linear: 302,
        },
        // two equal items, the one without bound second; and equal ratios with a huge number of periods in reach
        Case { p: vec![5, 5, 3], w: vec![3, 3, 2], b: vec![Finite(2), N, Finite(1)], c: 13, value: 20, weight: 12, x: vec![2, 2, 0], linear: 21 },
        Case { p: vec![6, 2], w: vec![3, 1], b: vec![Finite(2), N], c: 1000, value: 2000, weight: 1000, x: vec![2, 994], linear: 2000 },
        // of two solutions of the same value the lighter one is found only by a search below its weight
        Case { p: vec![54, 24], w: vec![54, 21], b: fin(&[2, 2]), c: 77, value: 78, weight: 75, x: vec![1, 1], linear: 78 },
        // the best value is reached at weights 11 and 13
        Case { p: vec![1, 7, 4], w: vec![1, 5, 4], b: fin(&[1, 2, 3]), c: 13, value: 15, weight: 11, x: vec![1, 2, 0], linear: 17 },
        Case {
            p: vec![22, 13, 30, 8],
            w: vec![7, 5, 10, 3],
            b: vec![N, Finite(2), Finite(4), N],
            c: 1_000_000_000_000_002,
            value: 3142857142857146,
            weight: 1_000_000_000_000_001,
            x: vec![142857142857143, 0, 0, 0],
            linear: 3142857142857149,
        },
    ]
}

/// Value, bound, status, x, weight, flag and method, for all methods and both modes.
#[test]
fn optimal_and_canonical() {
    for t in cases() {
        for method in METHODS {
            if t.p[0] > 1 << 60 && matches!(method, Method::WeightTable | Method::ProfitTable) {
                continue; // no table of 2^64 cells
            }
            for canonical in [false, true] {
                let o = Options { method, canonical, ..Options::default() };
                let s = go(&t.p, &t.w, &t.b, t.c, &o);
                let what = format!("{:?} {method:?} {canonical}", t.p);
                assert_eq!((s.value, s.upper_bound, s.status, s.canonical), (t.value, t.value, Status::Optimal, canonical), "{what}");
                let sum = |a: &[u64]| -> u128 { a.iter().zip(&s.x).map(|(&a, &k)| a as u128 * k as u128).sum() };
                assert_eq!((sum(&t.p), sum(&t.w)), (s.value, s.weight as u128), "{what}");
                // both tables and the canonical mode give the least weight
                if canonical || matches!(s.method, Used::WeightTable | Used::ProfitTable) {
                    assert_eq!(s.weight, t.weight, "{what}");
                }
                if canonical {
                    assert_eq!(s.x, t.x, "{what}");
                }
                match method {
                    // the periods are fixed first, and then all copies left fit
                    _ if t.c == 1000 && !canonical => assert_eq!((s.method, s.work), (Used::Greedy, 0), "{what}"),
                    Method::WeightTable => assert_eq!(s.method, Used::WeightTable, "{what}"),
                    Method::ProfitTable => assert_eq!(s.method, Used::ProfitTable, "{what}"),
                    Method::Core => assert!(matches!(s.method, Used::Core | Used::Greedy), "{what}"),
                    // the first solution meets the linear bound
                    Method::Auto if t.value == t.linear && !canonical && t.p[0] != 12 => assert_eq!((s.method, s.work), (Used::Greedy, 0), "{what}"),
                    Method::Auto => {}
                }
            }
            // No work allowed: the linear bound is all that is known.
            let s = go(&t.p, &t.w, &t.b, t.c, &Options { method, work_limit: 0, ..Options::default() });
            assert_eq!((s.upper_bound, s.work, s.canonical), (t.linear, 0, false), "{:?} {method:?}", t.p);
            assert_eq!(s.status == Status::Optimal, s.value == t.linear, "{:?} {method:?}", t.p);
        }
    }
}

/// The best of the first solutions, for one input each where only this one is so good: filling up, one more group,
/// a swap, the break group alone, and the greedy solution itself.
#[test]
fn first_solutions() {
    let cases: [(&[u64], &[u64], u64, u128, u64, &[u64], u128); 6] = [
        (&[50, 45, 20, 11], &[10, 11, 5, 4], 19, 81, 19, &[1, 0, 1, 1], 86),
        (&[50, 45, 12, 21], &[10, 14, 4, 8], 18, 71, 18, &[1, 0, 0, 1], 75),
        (&[100, 20, 45], &[10, 4, 10], 22, 145, 20, &[1, 0, 1], 155),
        (&[9, 17, 80, 1], &[1, 2, 10, 10], 10, 80, 10, &[0, 0, 1, 0], 82),
        (&[50, 30, 20], &[10, 11, 12], 20, 50, 10, &[1, 0, 0], 70),
        // a swap gives 50 as well, with weight 17: the lighter one is taken
        (&[34, 16, 5, 11], &[9, 8, 3, 4], 17, 50, 16, &[1, 0, 1, 1], 53),
    ];
    for (p, w, c, value, weight, x, bound) in cases {
        let b = vec![Finite(1); p.len()];
        for method in METHODS {
            let s = go(p, w, &b, c, &Options { method, work_limit: 0, ..Options::default() });
            assert_eq!((s.value, s.weight, &s.x[..], s.upper_bound), (value, weight, x, bound), "{p:?} {method:?}");
            assert_eq!((s.status, s.canonical, s.work), (Status::Limit, false, 0));
            // they are optimal here, which a search has to prove
            let s = go(p, w, &b, c, &Options { method, ..Options::default() });
            assert_eq!((s.value, &s.x[..], s.upper_bound, s.status), (value, x, value, Status::Optimal), "{p:?} {method:?}");
        }
    }
}

/// The core stops after the groups 2 and 1 (work 2 + 4). The best open state is overweight, its bound is
/// 66 + 56 - ceil(3 * 24/16) = 117; the optimum is 112 and the linear bound 118.
#[test]
fn bound_at_a_work_limit() {
    let (p, w) = ([24, 42, 56, 56, 31, 18], [16, 34, 46, 47, 27, 17]);
    let o = Options { method: Method::Core, work_limit: 6, ..Options::default() };
    let s = go(&p, &w, &[Finite(1); 6], 93, &o);
    assert_eq!((s.value, s.upper_bound, s.status, s.work, s.method), (98, 117, Status::Limit, 6, Used::Core));
    let s = go(&p, &w, &[Finite(1); 6], 93, &Options { work_limit: u64::MAX, ..o });
    assert_eq!((s.value, s.weight, s.x, s.status), (112, 93, vec![0, 0, 1, 1, 0, 0], Status::Optimal));
}

/// Tables: pieces times (capacity + 1), or pieces times (linear bound + 1).
#[test]
fn work_of_the_tables() {
    for (t, by_weight, by_profit) in [(weakly(), 3310, 3570), (strongly(), 2544, 3528)] {
        for (method, work) in [(Method::WeightTable, by_weight), (Method::ProfitTable, by_profit)] {
            assert_eq!(go(&t.p, &t.w, &t.b, t.c, &Options { method, ..Options::default() }).work, work);
        }
        // Auto takes the smaller one
        assert_eq!(go(&t.p, &t.w, &t.b, t.c, &Options::default()).method, Used::WeightTable);
    }
    let s = go(&[50, 30, 20], &[10, 11, 12], &[Finite(1); 3], 20, &Options::default());
    assert_eq!((s.method, s.work), (Used::ProfitTable, 3 * 8)); // profits 5, 3, 2, bound 7
    // Two pieces, the profits too large for the other table: at 2 * 2^17 cells still a table, one more is too many.
    let (p, w) = ([1 << 40, (1 << 40) - 1], [70_001, 70_002]);
    for (c, used) in [((1 << 17) - 1, Used::WeightTable), (1 << 17, Used::Core)] {
        assert_eq!(go(&p, &w, &[Finite(1); 2], c, &Options::default()).method, used);
    }
}

/// Work of the core, without and with the canonical pass. Read off this solver, not computed independently.
const RECORDED: [(fn() -> Case, u64, u64); 5] =
    [(weakly, 290, 392), (strongly, 40, 112), (subset_sum, 50, 346), (large, 64, 142), (periodic, 334, 670)];

#[test]
fn recorded_work_of_the_core() {
    for (t, plain, canonical) in RECORDED {
        let t = t();
        for (canonical, work) in [(false, plain), (true, canonical)] {
            let s = go(&t.p, &t.w, &t.b, t.c, &Options { method: Method::Core, canonical, ..Options::default() });
            assert_eq!((s.work, s.method), (work, Used::Core), "{:?} {canonical}", t.p);
        }
    }
}

/// Which of several optimal solutions is found, the method, and the work. Value and weight are computed independently
/// (all of them have the least weight); x and the work are read off this solver.
#[test]
fn recorded_choice_among_equal_solutions() {
    type Row<'a> = (&'a [u64], &'a [u64], Vec<Bound>, u64, Method, bool, (u128, u64, &'a [u64], u64));
    let sums: &[u64] = &[1, 3, 6, 2, 11, 2, 1];
    let rows: [Row; 4] = [
        (&[4, 8], &[3, 8], fin(&[1, 3]), 10, Method::Core, true, (8, 8, &[0, 1], 6)),
        (&[16, 54, 19], &[14, 53, 19], vec![N, Finite(3), N], 109, Method::Core, false, (118, 108, &[5, 0, 2], 46)),
        (sums, sums, fin(&[1, 1, 3, 1, 3, 1, 1]), 36, Method::Core, false, (36, 36, &[1, 1, 3, 1, 1, 0, 1], 58)),
        (&[8, 2], &[8, 2], vec![Finite(1), N], 19, Method::WeightTable, false, (18, 18, &[0, 9], 20)),
    ];
    for (p, w, b, c, method, canonical, want) in rows {
        let s = go(p, w, &b, c, &Options { method, canonical, ..Options::default() });
        assert_eq!((s.value, s.weight, &s.x[..], s.work), want, "{p:?}");
        assert_eq!(s.method, if method == Method::Core { Used::Core } else { Used::WeightTable }, "{p:?}");
    }
}

/// Value and upper bound min(K * scaled optimum + N (K - 1), linear bound) of the approximation, for inputs where all optimal
/// solutions of the scaled problem have the same value.
#[test]
fn approximation() {
    type Row<'a> = (&'a [u64], &'a [u64], &'a [u64], u64, (u64, u64), u128, u128, Status, u64);
    let large_eps = (1 << 60, 12 * (1 << 60) - 5);
    let a: (&[u64], &[u64], &[u64]) = (&[483, 314, 226, 485], &[48, 35, 20, 56], &[1, 3, 3, 3]);
    let b: (&[u64], &[u64], &[u64]) = (&[478, 250, 385, 523, 332], &[47, 25, 34, 45, 32], &[1, 3, 2, 2, 1]);
    let rows: [Row; 7] = [
        // K = 11, N = 5, scaled optimum 82
        (&[285, 514, 316, 324, 374], &[33, 46, 37, 31, 44], &[1; 5], 102, (1, 15), 925, 952, Status::Approximate, 515),
        // K = 18, N = 7, scaled optimum 90; the optimum is 1651
        (a.0, a.1, a.2, 173, (1, 12), 1648, 1739, Status::Approximate, 1218),
        (a.0, a.1, a.2, 173, large_eps, 1648, 1739, Status::Approximate, 1218),
        // K = 19, N = 5, scaled optimum 56: here the linear bound 1143 is the smaller one
        (&[568, 325, 418], &[54, 30, 43], &[1, 3, 2], 106, (1, 10), 1068, 1143, Status::Approximate, 535),
        // K = 8, N = 9, scaled optimum 189 with value 1514: the first solution has 1516
        (&[207, 337, 682, 550, 416], &[23, 34, 59, 47, 35], &[2, 3, 1, 2, 2], 137, (1, 20), 1516, 1575, Status::Approximate, 1242),
        // K = 2, N = 6, scaled optimum 317
        (b.0, b.1, b.2, 61, (1, 30), 635, 640, Status::Approximate, 372),
        // K = 0: solved exactly
        (b.0, b.1, b.2, 61, (1, 200), 635, 635, Status::Optimal, 372),
    ];
    for (p, w, b, c, eps, value, upper, status, cells) in rows {
        for method in METHODS {
            for canonical in [false, true] {
                let o = Options { method, canonical, ..Options::default() };
                let s = fptas(p, w, &fin(b), c, eps, &o, &mut || false).unwrap();
                assert_eq!((s.value, s.upper_bound, s.status, s.canonical), (value, upper, status, false), "{p:?} {eps:?} {method:?}");
                let sum = |a: &[u64]| -> u64 { a.iter().zip(&s.x).map(|(a, k)| a * k).sum() };
                assert_eq!((sum(p) as u128, sum(w)), (value, s.weight), "{p:?} {eps:?} {method:?}");
                if method == Method::WeightTable {
                    assert_eq!((s.work, s.method), (cells, Used::WeightTable));
                }
            }
        }
    }
}

/// The first solution is taken when it is good enough: 290 = (1 - 3/293) * 293 exactly, but not for a slightly smaller eps.
#[test]
fn approximation_without_a_search() {
    let t = strongly();
    let run = |t: &Case, eps, o: &Options| fptas(&t.p, &t.w, &t.b, t.c, eps, o, &mut || false).unwrap();
    let none = Options { work_limit: 0, ..Options::default() };
    let s = run(&t, (3, 293), &none);
    assert_eq!((s.value, s.weight, s.upper_bound, s.status, s.method, s.work), (290, 210, 293, Status::Approximate, Used::Greedy, 0));
    let s = run(&t, (2999, 293_000), &none);
    assert_eq!((s.value, s.upper_bound, s.status), (290, 293, Status::Limit));
    let s = run(&t, (2999, 293_000), &Options::default());
    assert_eq!((s.value, s.upper_bound, s.status), (291, 291, Status::Optimal));
    // weight-0 items count on both sides, and the bound is met
    let t = factors();
    let s = run(&t, (1, 1000), &none);
    assert_eq!((s.value, s.weight, s.upper_bound, s.status, s.x), (303, 228, 303, Status::Optimal, t.x));
    // everything fits
    let s = fptas(&[5, 6], &[2, 3], &fin(&[2, 1]), 7, (1, 2), &none, &mut || false).unwrap();
    assert_eq!((s.value, s.weight, s.upper_bound, s.status, s.canonical, s.x), (16, 7, 16, Status::Optimal, false, vec![2, 1]));
}

#[test]
fn constants_and_texts() {
    assert_eq!(MAX_ITEMS, 67_108_864);
    let o = Options::default();
    assert_eq!((o.canonical, o.method, o.work_limit, o.memory_limit), (false, Method::Auto, u64::MAX, 1_342_177_280));
    let texts = [
        (Error::Length, "profits, weights and bounds differ in length"),
        (Error::TooManyItems, "more than 67108864 items"),
        (Error::Unbounded(7), "unbounded: item 7 has weight 0, positive profit and no bound"),
        (Error::Overflow, "the optimum does not fit in 128 bits"),
        (Error::Epsilon, "eps must satisfy 0 < eps < 1"),
        (Error::Cancelled, "cancelled"),
        (Error::Memory, "out of memory"),
    ];
    for (e, text) in texts {
        assert_eq!(e.to_string(), text);
    }
}

/// 600000 items of weight 1 whose profits are 1 to 600000 in mixed order: the best 1000 have the sum 599500500.
/// The set-up sorts them in parts and asks the callback between the parts.
#[test]
fn long_set_up_is_polled() {
    let n = 600_000u64;
    let p: Vec<u64> = (0..n).map(|j| j * 7919 % n + 1).collect();
    let (w, b) = (vec![1; n as usize], vec![Finite(1); n as usize]);
    let mut calls = 0;
    let s = solve(&p, &w, &b, 1000, &Options::default(), &mut || {
        calls += 1;
        false
    });
    let s = s.unwrap();
    assert_eq!((s.value, s.weight, s.status, s.method), (599_500_500, 1000, Status::Optimal, Used::Greedy));
    assert!(s.x.iter().zip(&p).all(|(&x, &p)| x == (p > n - 1000) as u64));
    assert!(calls >= 10, "{calls}");
    for stop in 1..=calls {
        let mut k = 0;
        let r = solve(&p, &w, &b, 1000, &Options::default(), &mut || {
            k += 1;
            k == stop
        });
        assert_eq!((r.err(), k), (Some(Error::Cancelled), stop));
        if stop == 4 {
            break; // the same few places again and again
        }
    }
}
