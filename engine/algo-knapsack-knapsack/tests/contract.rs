//! Conventions, errors, limits and extreme input. Optimality is tested in check/.
use knapsack::Bound::{Finite, Unbounded};
use knapsack::*;

fn go(p: &[u64], w: &[u64], b: &[Bound], c: u64, o: &Options) -> Result<Solution, Error> {
    solve(p, w, b, c, o, &mut || false)
}
fn canon() -> Options {
    Options { canonical: true, ..Options::default() }
}

#[test]
fn errors_in_order() {
    let o = Options::default();
    assert_eq!(go(&[1], &[1, 2], &[Finite(1)], 3, &o), Err(Error::Length));
    assert_eq!(go(&[1], &[1], &[], 3, &o), Err(Error::Length));
    assert_eq!(go(&[u64::MAX, u64::MAX, 1], &[0, 0, 0], &[Finite(u64::MAX), Finite(u64::MAX), Unbounded], 3, &o), Err(Error::Unbounded(2)));
    assert_eq!(go(&[u64::MAX; 2], &[0; 2], &[Finite(u64::MAX); 2], 3, &o), Err(Error::Overflow));
    for eps in [(0, 1), (1, 1), (2, 1), (0, 0), (1, 0)] {
        assert_eq!(fptas(&[1], &[1], &[Finite(1)], 1, eps, &o, &mut || false), Err(Error::Epsilon));
    }
    // weight 0 and profit 0 without bound is not an error
    assert_eq!(go(&[0], &[0], &[Unbounded], 3, &o).unwrap().x, [0]);
    // the zero-weight part fits, the total does not
    let big = [Finite(u64::MAX), Finite(2), Unbounded];
    assert_eq!(go(&[u64::MAX, u64::MAX, u64::MAX], &[0, 0, 1], &big, u64::MAX, &o), Err(Error::Overflow));
}

#[test]
fn conventions() {
    let s = go(&[5, 0, 7, 0, 3], &[0, 0, 9, 1, 2], &[Finite(4), Finite(3), Finite(1), Finite(1), Finite(9)], 7, &canon()).unwrap();
    assert_eq!((s.value, s.weight, s.x), (29, 6, vec![4, 0, 0, 0, 3]));
    let s = go(&[], &[], &[], 0, &canon()).unwrap();
    assert_eq!((s.value, s.status, s.canonical), (0, Status::Optimal, true));
    // least weight first, then early items
    let s = go(&[4, 2, 2, 4], &[5, 2, 2, 4], &[Finite(1); 4], 5, &canon()).unwrap();
    assert_eq!((s.weight, s.x), (4, vec![0, 1, 1, 0]));
}

#[test]
fn extreme_numbers() {
    let m = u64::MAX;
    for o in [Options::default(), canon()] {
        let s = go(&[m, m], &[1, 1], &[Unbounded, Unbounded], m, &o).unwrap();
        assert_eq!((s.value, s.weight), (m as u128 * m as u128, m));
        assert_eq!(s.x, [m, 0]);
        let s = go(&[m, m - 1, m], &[m, m - 1, 2], &[Finite(m), Unbounded, Finite(m / 4)], m, &o).unwrap();
        assert_eq!((s.value, s.status), (m as u128 * (m / 4) as u128, Status::Optimal));
        // w = 2 at the best ratio, everything near the top of the range
        let s = go(&[m, m, m - 1], &[2, 3, 2], &[Finite(m / 2 - 1), Unbounded, Finite(5)], m, &o).unwrap();
        assert_eq!(s.status, Status::Optimal);
        assert_eq!(s.value, m as u128 * (m / 2 - 1) as u128 + m as u128);
    }
}

#[test]
fn no_panic_on_extreme_mixtures() {
    let vals = [0, 1, 2, 3, 1 << 31, (1 << 62) - 1, 1 << 62, 1 << 63, u64::MAX - 1, u64::MAX];
    let bnds = [Finite(0), Finite(1), Finite(2), Finite(1 << 40), Finite(u64::MAX), Unbounded];
    let mut s = 12345u64;
    let mut pick = |n: usize| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 20) as usize % n
    };
    for t in 0..20000 {
        let n = pick(7);
        let p: Vec<u64> = (0..n).map(|_| vals[pick(10)]).collect();
        let w: Vec<u64> = (0..n).map(|_| vals[pick(10)]).collect();
        let b: Vec<Bound> = (0..n).map(|_| bnds[pick(6)]).collect();
        let c = vals[pick(10)];
        let o = Options {
            canonical: t % 2 == 0,
            method: [Method::Auto, Method::Core, Method::WeightTable, Method::ProfitTable][pick(4)],
            work_limit: 20000,
            memory_limit: 1 << 22,
        };
        for r in [go(&p, &w, &b, c, &o), fptas(&p, &w, &b, c, [(1, 10), (1, u64::MAX), (u64::MAX - 1, u64::MAX)][pick(3)], &o, &mut || false)] {
            let Ok(r) = r else { continue };
            let value: u128 = p.iter().zip(&r.x).map(|(&a, &k)| a as u128 * k as u128).sum();
            let weight: u128 = w.iter().zip(&r.x).map(|(&a, &k)| a as u128 * k as u128).sum();
            assert_eq!((value, weight), (r.value, r.weight as u128));
            assert!(weight <= c as u128 && r.upper_bound >= value, "{p:?} {w:?} {b:?} {c} {o:?} {r:?}");
        }
    }
}

/// Strongly correlated items, hard enough for a real search.
fn hard(n: u64) -> (Vec<u64>, Vec<u64>, Vec<Bound>, u64) {
    let mut s = 99u64;
    let w: Vec<u64> = (0..n)
        .map(|_| {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            1 + (s >> 33) % 10_000_000
        })
        .collect();
    let c = w.iter().sum::<u64>() / 3;
    (w.iter().map(|w| w + 1_000_000).collect(), w, vec![Finite(1); n as usize], c)
}

#[test]
fn cancel_and_limits() {
    let (p, w, b, c) = hard(300);
    let mut calls = 0;
    let r = solve(&p, &w, &b, c, &Options::default(), &mut || {
        calls += 1;
        calls > 20
    });
    assert_eq!((r, calls), (Err(Error::Cancelled), 21));
    assert_eq!(solve(&p, &w, &b, c, &Options::default(), &mut || true), Err(Error::Cancelled));
    let mut last = u128::MAX;
    for work_limit in [0, 1000, 100_000, 3_000_000] {
        let r = go(&p, &w, &b, c, &Options { work_limit, ..Options::default() }).unwrap();
        assert_eq!(r.status, Status::Limit);
        assert!(r.value < r.upper_bound && r.work <= work_limit && r.upper_bound <= last);
        last = r.upper_bound;
    }
    let r = go(&p, &w, &b, c, &Options { memory_limit: 100_000, ..Options::default() }).unwrap();
    assert_eq!(r.status, Status::Limit);
}

#[test]
fn same_result_every_time() {
    let (p, mut w, b, _) = hard(60);
    w.iter_mut().for_each(|w| *w = *w % 500 + 1);
    let c = w.iter().sum::<u64>() / 2;
    let one = go(&p, &w, &b, c, &canon()).unwrap();
    assert_eq!(one, go(&p, &w, &b, c, &canon()).unwrap());
}

const METHODS: [Method; 4] = [Method::Auto, Method::Core, Method::WeightTable, Method::ProfitTable];

/// Cancelling at every single poll ends the run at that poll, for every method, the canonical pass and the approximation.
#[test]
fn cancel_at_every_poll() {
    let (p, mut w, b, _) = hard(60);
    w.iter_mut().for_each(|w| *w = *w % 1000 + 1);
    let p: Vec<u64> = p.iter().zip(&w).map(|(_, w)| w + 300).collect();
    let c = w.iter().sum::<u64>() / 3;
    for method in METHODS {
        for canonical in [false, true] {
            for eps in [None, Some((1, 200))] {
                let o = Options { method, canonical, ..Options::default() };
                let run = |stop: u64| {
                    let mut calls = 0;
                    let mut f = || {
                        calls += 1;
                        calls >= stop
                    };
                    let r = match eps {
                        None => solve(&p, &w, &b, c, &o, &mut f),
                        Some(e) => fptas(&p, &w, &b, c, e, &o, &mut f),
                    };
                    (r, calls)
                };
                let (r, total) = run(u64::MAX);
                let work = r.unwrap().work;
                assert!(total >= work / (1 << 17), "{method:?} {canonical} {eps:?}: {total} polls for {work}");
                for stop in (1..=total).step_by(1 + total as usize / 20) {
                    assert_eq!(run(stop), (Err(Error::Cancelled), stop), "{method:?} {canonical} {eps:?}");
                }
            }
        }
    }
}

/// Polls per unit of work where the lists are long, and in the canonical pass alone.
#[test]
fn polls_keep_up_with_the_work() {
    let count = |p: &[u64], w: &[u64], b: &[Bound], c, o: &Options| {
        let mut calls = 0u64;
        let r = solve(p, w, b, c, o, &mut || {
            calls += 1;
            false
        });
        (r.unwrap(), calls)
    };
    // Merges of more than 2^17 states.
    let (p, w, b, c) = hard(300);
    let (r, calls) = count(&p, &w, &b, c, &Options { work_limit: 12_000_000, ..Options::default() });
    assert!(r.work > 8_000_000 && calls >= r.work >> 17, "{calls} polls for {}", r.work);
    // Subset sum: the value is found at once, nearly all work is the canonical pass.
    let (_, mut w, b, _) = hard(100);
    w.iter_mut().for_each(|w| *w = *w % 1000 + 1);
    let c = w.iter().sum::<u64>() / 2;
    let plain = count(&w, &w, &b, c, &Options::default());
    let canonical = count(&w, &w, &b, c, &canon());
    let (work, calls) = (canonical.0.work - plain.0.work, canonical.1 - plain.1);
    assert!(work > 1_000_000 && calls >= work >> 17, "{calls} polls for {work}");
}

/// Each limit in each place where it is tested.
#[test]
fn every_limit() {
    let (p, mut w, b, _) = hard(60);
    w.iter_mut().for_each(|w| *w = *w % 1000 + 1);
    let p: Vec<u64> = p.iter().zip(&w).map(|(_, w)| w + 300).collect();
    let c = w.iter().sum::<u64>() / 3;
    let best = go(&p, &w, &b, c, &canon()).unwrap();
    assert!(best.canonical);
    for method in METHODS {
        let free = Options { method, ..Options::default() };
        let work = go(&p, &w, &b, c, &free).unwrap().work;
        // exactly enough work, and one unit less
        assert_eq!(go(&p, &w, &b, c, &Options { work_limit: work, ..free }).unwrap().status, Status::Optimal);
        assert_eq!(go(&p, &w, &b, c, &Options { memory_limit: 2000, ..free }).unwrap().status, Status::Limit);
        for o in [Options { work_limit: work - 1, ..free }, Options { memory_limit: 100_000, ..free }] {
            let r = go(&p, &w, &b, c, &o).unwrap();
            // The last unit may only have been needed to prove a value already met by a bound.
            assert!(r.value <= best.value && best.value <= r.upper_bound && r.work <= o.work_limit);
            assert!(r.status == Status::Limit || r.value == best.value, "{method:?}");
        }
        // The proof of the value fits, the canonical pass doesn't.
        let both = go(&p, &w, &b, c, &Options { canonical: true, ..free }).unwrap().work;
        let r = go(&p, &w, &b, c, &Options { canonical: true, work_limit: both - 1, ..free }).unwrap();
        assert_eq!((r.status, r.canonical, r.value, r.weight), (Status::Optimal, false, best.value, best.weight), "{method:?}");
    }
    // Tables: the bytes are counted before anything is allocated.
    for method in [Method::WeightTable, Method::ProfitTable] {
        let r = go(&p, &w, &b, u64::MAX / 2, &Options { method, ..Options::default() }).unwrap();
        assert_eq!(r.status, Status::Optimal); // everything fits
        let big: Vec<u64> = w.iter().map(|w| w << 40).collect();
        let r = go(&big, &big, &b, c << 40 | 1, &Options { method, memory_limit: u64::MAX, ..Options::default() }).unwrap();
        assert!(r.status == Status::Limit || r.work < 1 << 32);
    }
}

/// The bytes of a table are those stated in SPEC.md: enough at that limit, refused one byte below.
#[test]
fn table_bytes() {
    let need = |size: u128, pieces: u128, cell: u128| (size.div_ceil(64) * pieces * 8 + 2 * size * cell + pieces * 32) as u64;
    let ones = [Finite(1); 3];
    let m = u64::MAX;
    let cases = [
        // weights, profits, capacity, method, cells per row, bytes per cell
        ([30, 40, 51], [31, 40, 50], 100, Method::WeightTable, 101, 8),
        ([30, 40, 51], [m, m - 1, m - 2], 100, Method::WeightTable, 101, 16),
        // greedy 31 + 40, and 30 left of 51 at profit 50: Dantzig bound 100
        ([30, 40, 51], [31, 40, 50], 100, Method::ProfitTable, 101, 8),
        // greedy 5, and 2^63 left of 2^63 + 1 at profit 4: Dantzig bound 8; items 1 and 2 are too heavy together
        ([1 << 63, (1 << 63) + 1, m], [5, 4, 1], m, Method::ProfitTable, 9, 16),
    ];
    for (w, p, c, method, size, cell) in cases {
        let bytes = need(size, 3, cell);
        let run = |memory_limit| go(&p, &w, &ones, c, &Options { method, memory_limit, ..Options::default() }).unwrap();
        assert_eq!(run(bytes).status, Status::Optimal, "{w:?} {p:?} {method:?}");
        let r = run(bytes - 1);
        assert_eq!((r.status, r.work <= 3 * size as u64), (Status::Limit, true), "{w:?} {p:?} {method:?}");
    }
}

#[test]
fn too_many_items() {
    let n = MAX_ITEMS + 1;
    let (p, b) = (vec![0u64; n], vec![Finite(0); n]);
    assert_eq!(go(&p, &p, &b, 1, &Options::default()), Err(Error::TooManyItems));
    assert_eq!(fptas(&p, &p, &b, 1, (0, 0), &Options::default(), &mut || false), Err(Error::TooManyItems));
    assert_eq!(go(&p[1..], &p[1..], &b[1..], 1, &Options::default()).unwrap().value, 0);
}

#[test]
fn a_table_that_is_not_made_is_not_work() {
    let o = Options { method: Method::WeightTable, memory_limit: 0, ..Options::default() };
    let s = go(&[31, 40, 50], &[30, 40, 51], &[Finite(1); 3], 100, &o).unwrap();
    assert_eq!((s.status, s.work), (Status::Limit, 0));
}

/// Two equal items whose copies together don't fit in 64 bits.
#[test]
fn equal_items_with_huge_bounds() {
    let half = 1u64 << 63;
    let s = go(&[1, 1, 1], &[1, 1, 2], &[Finite(half), Finite(half), Finite(half)], u64::MAX, &canon()).unwrap();
    assert_eq!((s.value, s.x), (u64::MAX as u128, vec![half, half - 1, 0]));
}

/// The scaled problem of ten pieces is only begun when the limit has room for all it takes: 512 bytes a piece.
#[test]
fn the_scaled_problem_counts_towards_the_memory_limit() {
    let p: Vec<u64> = (0..10u64).map(|j| 1_000_003 + 7919 * j * j).collect();
    let run = |memory_limit| {
        let options = Options { memory_limit, ..Options::default() };
        fptas(&p, &p, &[Bound::Finite(1); 10], 4_700_000, (1, 1000), &options, &mut || false).unwrap()
    };
    // (begun, it wants a table, which the same limit refuses)
    assert_eq!((run(5119).status, run(5119).method), (Status::Limit, Used::Greedy));
    assert_eq!((run(5120).status, run(5120).method), (Status::Limit, Used::ProfitTable));
    assert_eq!(run(1 << 20).status, Status::Approximate);
}
