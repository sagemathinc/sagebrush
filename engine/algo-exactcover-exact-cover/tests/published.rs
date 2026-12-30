//! Published solution counts, and the published sizes of the search tree,
//! which depend on every choice the search makes. Sources: PROVENANCE.md.

mod families;
use exact_cover::Problem;
use families::*;

fn problem(f: &Family) -> Problem {
    Problem::new(f.primary, f.secondary, &f.options, 1 << 26, &mut || false).unwrap()
}

/// (solutions, nodes)
fn run(f: &Family) -> (u128, u64) {
    let page = problem(f).count(None, u64::MAX, &mut || false).unwrap();
    assert!(page.next.is_none());
    (page.count.to_u128().unwrap(), page.nodes)
}

/// The ways to put a queen in each of the files `at..n`, by trying every rank: the counts to compare with.
fn placed(n: u32, at: u32, ranks: u32, up: u32, down: u32) -> u128 {
    if at == n {
        return 1;
    }
    let free = |r: &u32| ranks >> r & 1 == 0 && up >> (at + r) & 1 == 0 && down >> (at + n - r) & 1 == 0;
    (0..n).filter(free).map(|r| placed(n, at + 1, ranks | 1 << r, up | 1 << (at + r), down | 1 << (at + n - r))).sum()
}

#[test]
fn queens_solutions_and_nodes() {
    for n in 0..11 {
        let want = placed(n, 0, 0, 0, 0);
        assert_eq!((run(&queens(n, true)).0, run(&queens(n, false)).0), (want, want), "{n} queens");
    }
    // Knuth, "Applications to queens", for some n: nodes, R-nodes
    for (n, nodes, r_nodes) in [(6, 93, 115), (8, 1_049, 1_223), (10, 11_578, 16_471), (12, 211_716, 312_729)] {
        assert_eq!(run(&queens(n, true)).1, nodes, "{n} queens");
        assert_eq!(run(&queens(n, false)).1, r_nodes, "{n} queens, ranks only");
    }
}

#[test]
fn scott_pentominoes() {
    let all = pentominoes(8, 8, &CENTRE, |_, _| true);
    assert_eq!((all.primary, all.options.len()), (72, 1568));
    // X at 23 (rank 2, file 3), at 24: the paper's solutions and nodes. The
    // paper places the X in advance (its level 0 is our level 1), so our tree
    // has one node more, the root.
    for (centre, want) in [((1, 2), (19, 10_421 + 1)), ((1, 3), (20, 12_900 + 1))] {
        let f = pentominoes(8, 8, &CENTRE, |name, c| name != 'X' || x_at(c) == centre);
        assert_eq!(run(&f), want);
    }
    // X at 33 and the P not turned over. The paper does not say which form is
    // "turned over": one gives its node count, the other is its mirror image
    for (side, want) in [(true, 14_045 + 1), (false, 14_460)] {
        let f = pentominoes(8, 8, &CENTRE, |name, c| match name {
            'X' => x_at(c) == (2, 2),
            'P' => p_side(c) == side,
            _ => true,
        });
        assert_eq!(run(&f), (26, want));
    }
}

#[test]
fn pentominoes_6_by_10() {
    // X in one quarter of the board: 2339 solutions
    let f = pentominoes(6, 10, &[], |name, c| name != 'X' || (x_at(c).0 < 3 && x_at(c).1 < 5));
    let (solutions, nodes) = run(&f);
    println!("6 x 10: {solutions} solutions, {nodes} nodes");
    assert_eq!(solutions, 2339);
}

#[test]
fn oeis_counts() {
    // A002860
    for (n, want) in [(1, 1), (2, 2), (3, 12), (4, 576), (5, 161_280)] {
        assert_eq!(run(&latin(n)).0, want, "Latin squares of order {n}");
    }
    // A004003
    for (n, want) in [(0, 1), (1, 2), (2, 36), (3, 6728)] {
        assert_eq!(run(&dominoes(2 * n, 2 * n, 1)).0, want);
    }
    // A000110
    for (n, want) in [(0, 1), (1, 1), (2, 2), (3, 5), (4, 15), (5, 52), (6, 203), (7, 877), (8, 4140), (9, 21147), (10, 115_975)] {
        assert_eq!(run(&partitions(n)).0, want);
    }
}

#[test]
fn counts_beyond_64_and_128_bits() {
    // 16 copies of each domino: 2^72 choices for each of the 6728 tilings
    let p = problem(&dominoes(6, 6, 16));
    let page = p.count(None, u64::MAX, &mut || false).unwrap();
    assert_eq!(page.count.to_u128(), Some(6728 << 72));
    let single: Vec<Vec<u32>> = (0..300 * 7).map(|k| vec![k / 7]).collect();
    let page = Problem::new(300, 0, &single, 1 << 26, &mut || false).unwrap().count(None, u64::MAX, &mut || false).unwrap();
    assert_eq!(page.nodes, 301);
    // 7^300, compared by dividing by 7
    let mut limbs = page.count.limbs().to_vec();
    for _ in 0..300 {
        let rest = limbs.iter_mut().rev().fold(0u128, |r, x| {
            let t = r << 64 | u128::from(*x);
            *x = (t / 7) as u64;
            t % 7
        });
        assert_eq!(rest, 0);
    }
    assert_eq!(limbs.iter().sum::<u64>(), 1);
    assert_eq!(page.count.to_u128(), None);
}
