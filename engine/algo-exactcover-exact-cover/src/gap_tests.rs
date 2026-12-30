//! How much is gone through between two questions of the cancel check. The
//! work is counted by `touched`, not by the Gate that is being tested. And the
//! replay's choice of items against the search's.

use crate::links::Links;
use crate::replay::Fewest;
use crate::{copied, filled, Cursor, Error, Gate, PageLimits, Problem, BLOCK, INTERVAL, TOUCHED};

/// Runs f and returns the most links gone through without a question (up to
/// the first one and after the last one included), and all of them.
fn gap(f: impl FnOnce(&mut dyn FnMut() -> bool)) -> (u64, u64) {
    TOUCHED.with(|t| t.set(0));
    let (mut last, mut most) = (0, 0);
    f(&mut || {
        let now = TOUCHED.with(|t| t.get());
        most = most.max(now - last);
        last = now;
        false
    });
    let end = TOUCHED.with(|t| t.get());
    (most.max(end - last), end)
}

const ALL: PageLimits = PageLimits { solutions: u64::MAX, nodes: u64::MAX, words: u64::MAX };

/// Sets up, counts, lists, and replays the cursors where these stopped; in all
/// of this no stretch may pass one interval and one option's length. Returns
/// the longest one of the count and the list.
fn check(name: &str, primary: u32, secondary: u32, options: &[Vec<u32>], nodes: u64) -> u64 {
    let p = Problem::new(primary, secondary, options, u64::MAX, &mut || false).unwrap();
    let longest = options.iter().map(Vec::len).max().unwrap() as u64;
    let (mut a, mut b): (Option<Cursor>, Option<Cursor>) = (None, None);
    let runs = [
        gap(|c| drop(Problem::new(primary, secondary, options, u64::MAX, c).unwrap())),
        gap(|c| a = p.count(None, nodes, c).unwrap().next),
        gap(|c| b = p.solutions(None, &PageLimits { nodes, ..ALL }, c).unwrap().next),
        gap(|c| drop(p.count(a.as_ref(), 0, c).unwrap())),
        gap(|c| drop(p.solutions(b.as_ref(), &PageLimits { nodes: 0, ..ALL }, c).unwrap())),
        gap(|c| drop(p.solutions(b.as_ref(), &PageLimits { nodes, ..ALL }, c).unwrap())),
    ];
    println!("{name}: (longest stretch, all) {runs:?}, promised {}", INTERVAL + longest);
    for (most, all) in runs {
        assert!(most <= INTERVAL + longest, "{name}: {most} of {all} links without a question");
    }
    runs[1].0.max(runs[2].0)
}

#[test]
fn no_long_stretch_without_a_question() {
    // siblings that share all their secondary items: when one is taken the
    // others are gone from every list, so going from one to the next meets
    // only empty lists
    let (n, l) = (1500, 1500);
    let shared: Vec<Vec<u32>> = (0..n).map(|k| (0..=l).chain([l + 1 + k]).collect()).collect();
    assert!(check("shared", 1, l + n, &shared, u64::from(n)) >= INTERVAL);
    // the same with no item in common but the first: lists of one option
    let apart: Vec<Vec<u32>> = (0..300).map(|k| std::iter::once(0).chain(1 + 300 * k..301 + 300 * k).collect()).collect();
    assert!(check("apart", 1, 90_000, &apart, 300) >= INTERVAL);
    // deep and narrow: nearly all work is choosing the next item
    let deep: Vec<Vec<u32>> = (0..3000).map(|k| vec![k / 2]).collect();
    assert!(check("deep", 1500, 0, &deep, 1500) >= INTERVAL);
    // the same with equal options: the product along the path
    let copies: Vec<Vec<u32>> = (0..4000).map(|k| vec![k / 2 % 1000]).collect();
    assert!(check("copies", 1000, 0, &copies, 1001) >= INTERVAL);
    // an option longer than the interval, a hundred times
    let long: Vec<Vec<u32>> = (0..100).map(|k| (0..40_000).chain([40_000 + k]).collect()).collect();
    assert!(check("long", 1, 40_099, &long, 100) >= INTERVAL);
}

/// Two long options that meet in item 2: taking the first covers the second,
/// so one is gone through in the middle of the other. With `pad` more primary
/// items of three options each, looking for the next item adds an interval.
#[test]
fn long_options_that_meet() {
    for (l, pad, solo) in [(100, 14_000, false), (100_000, 0, false), (100_000, 14_000, true), (30_000, 14_000, true), (30_000, 20_000, false)] {
        // primary: 0, 1 and the padding; secondary: the common item, then l
        // items for each long option
        let common = 2 + pad;
        let mut options: Vec<Vec<u32>> = (0..2).map(|k| [k, common].into_iter().chain(common + 1 + k * l..common + 1 + (k + 1) * l).collect()).collect();
        if solo {
            options.extend([vec![0], vec![1]]);
        }
        options.extend((0..3 * pad).map(|k| vec![2 + k / 3]));
        // it comes close to the bound, so the two did meet
        let most = check(&format!("meet {l} {pad} {solo}"), common, 1 + 2 * l, &options, 3);
        assert!(most >= u64::from(l) + INTERVAL / 2, "{most}");
    }
    // the common item last: `untake` goes backwards, and meets the other
    // option at its first step
    let l = 100_000;
    let last: Vec<Vec<u32>> = (0..2).map(|k| std::iter::once(k).chain(2 + k * l..2 + (k + 1) * l).chain([2 + 2 * l]).collect()).chain([vec![0], vec![1]]).collect();
    assert!(check("meet at the end", 2, 1 + 2 * l, &last, 4) > u64::from(l));
    // three in a row, each met by the next, all three open at once
    let l = 50_000;
    let chain: Vec<Vec<u32>> = (0..4).map(|k| [k, 4 + k, 5 + k].into_iter().chain(9 + k * l..9 + (k + 1) * l).collect()).collect();
    assert!(check("chain", 4, 5 + 4 * l, &chain, 3) > u64::from(l));
    // an option whose twenty items are each held by another long option, with
    // or without a common primary item
    for common in [false, true] {
        let mut star: Vec<Vec<u32>> = vec![std::iter::once(0).chain(21..41).collect()];
        star.extend((0..20).map(|k| [1 + k, 21 + k].into_iter().chain(41 + k * 20_000..41 + (k + 1) * 20_000).collect()));
        if common {
            star.iter_mut().skip(1).for_each(|o| o.push(0));
        }
        let most = check(&format!("star {common}"), if common { 1 } else { 21 }, 20 * 20_001 + if common { 20 } else { 0 }, &star, 20);
        assert!(most > 20_000);
    }
}

/// The product of the classes' sizes along a path longer than an interval. A
/// cursor written by hand leads to the solution, since the way down from the
/// root is quadratic.
#[test]
fn long_paths_with_equal_options() {
    let n = 40_000;
    let options: Vec<Vec<u32>> = (0..2 * n).map(|k| vec![k / 2]).collect();
    let p = Problem::new(n, 0, &options, u64::MAX, &mut || false).unwrap();
    let from = Cursor { path: (0..n).map(|k| 2 * k).collect(), ..p.count(None, 0, &mut || false).unwrap().next.unwrap() };
    let (most, all) = gap(|c| {
        let page = p.count(Some(&from), 1, c).unwrap();
        assert_eq!((page.count.limbs().len(), page.count.limbs().last(), page.next), (626, Some(&1), None)); // 2^40000
    });
    println!("long path: {most} of {all}");
    assert!(most <= INTERVAL + 1, "{most} of {all}");
}

/// The same with the product beginning at eight places of an interval: each of
/// the unused secondary items is one unit of work before it. Work that the
/// product does not charge then passes the bound at one of them at least.
#[test]
fn products_begin_anywhere_in_an_interval() {
    let n = 12_000;
    let options: Vec<Vec<u32>> = (0..2 * n).map(|k| vec![k / 2]).collect();
    for pad in (0..8).map(|k| k * 2048) {
        let p = Problem::new(n, pad, &options, u64::MAX, &mut || false).unwrap();
        let from = Cursor { path: (0..n).map(|k| 2 * k).collect(), ..p.count(None, 0, &mut || false).unwrap().next.unwrap() };
        let (most, all) = gap(|c| {
            let page = p.count(Some(&from), 1, c).unwrap();
            assert_eq!((page.count.limbs().len(), page.count.limbs().last()), (188, Some(&(1 << 32)))); // 2^12000
        });
        assert!(most <= INTERVAL + 1, "{pad}: {most} of {all}");
    }
}

/// A new vector is filled in blocks, with a question before each but the first.
#[test]
fn blocks_of_new_vectors() {
    for (n, questions) in [(0, 0), (1, 0), (BLOCK, 0), (BLOCK + 1, 1), (3 * BLOCK, 2), (3 * BLOCK + 5, 3)] {
        let mut asked = 0;
        let mut count = || {
            asked += 1;
            false
        };
        let gate = &mut Gate::new(&mut count).unwrap();
        let v = filled(n, 7u32, gate).unwrap();
        assert!(v.len() == n && v.iter().all(|&x| x == 7));
        let mut v = v;
        v.iter_mut().zip(0..).for_each(|(x, k)| *x = k);
        assert!(copied(&v, gate).unwrap() == v);
        assert_eq!(asked, 1 + 2 * questions, "{n}");
        let mut left = 1 + questions;
        let mut stop = || {
            left -= 1;
            left < 0
        };
        let gate = &mut Gate::new(&mut stop).unwrap();
        assert!(filled(n, 0u8, gate).is_ok());
        assert_eq!(filled(BLOCK + 1, 0u8, gate), Err(Error::Cancelled));
        assert_eq!(gate.left, INTERVAL);
    }
}

/// Options without a primary item are in no list, in both kinds of tree. The
/// results cannot show it, since secondary items are never branched on.
#[test]
fn idle_options_are_not_linked() {
    let options = [vec![0, 2], vec![2], vec![2, 3], vec![3], vec![], vec![1, 0], vec![0, 1], vec![1, 3]];
    let p = Problem::new(2, 2, &options, 1 << 12, &mut || false).unwrap();
    let go = &mut || false;
    let gate = &mut Gate::new(go).unwrap();
    for (merged, want) in [(false, [3, 3, 1, 1]), (true, [2, 2, 1, 1])] {
        let links = Links::new(&p, merged, gate).unwrap();
        assert_eq!([1, 2, 3, 4].map(|h| links.size(h)), want);
    }
}

/// The ends of the solutions in a page are 32-bit numbers, so that many words
/// are the most, whatever the caller allows (16 GB, too much for a real page).
#[test]
fn words_of_a_page_are_capped() {
    let m = u64::from(u32::MAX);
    for (words, want) in [(0, 0), (5, 5), (m - 1, m - 1), (m, m), (m + 1, m), (u64::MAX, m)] {
        assert_eq!(PageLimits { words, ..ALL }.max_words(), want);
    }
}

#[test]
fn stops_when_told() {
    let shared: Vec<Vec<u32>> = (0..500).map(|k| (0..=500).chain([501 + k]).collect()).collect();
    let p = Problem::new(1, 1000, &shared, u64::MAX, &mut || false).unwrap();
    let (mut asked, mut at) = (0, 0);
    let r = p.count(None, u64::MAX, &mut || {
        asked += 1;
        at = TOUCHED.with(|t| t.get());
        asked > 40
    });
    assert_eq!(r, Err(Error::Cancelled));
    // nothing more is gone through after the answer
    assert_eq!((asked, TOUCHED.with(|t| t.get())), (41, at));
}

/// The tree of winners against the search's own scan, at every level of random
/// descents through random problems, dead ends and solutions included.
#[test]
fn replay_chooses_as_the_search_does() {
    let mut state = 1u64;
    let mut below = |n: u32| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 33) as u32 % n
    };
    let go = &mut || false;
    let gate = &mut Gate::new(go).unwrap();
    let (mut levels, mut ends) = (0, 0);
    for round in 0..40_000 {
        let (primary, secondary) = (below(if round % 100 == 0 { 70 } else { 12 }), below(6));
        let items = primary + secondary;
        let options: Vec<Vec<u32>> = (0..below(5 * items + 1))
            .map(|_| {
                let mut o: Vec<u32> = (0..below(5)).map(|_| below(items)).collect();
                o.sort();
                o.dedup();
                o
            })
            .collect();
        let p = Problem::new(primary, secondary, &options, 1 << 24, &mut || false).unwrap();
        let mut links = Links::new(&p, round % 2 == 0, gate).unwrap();
        let mut fewest = Fewest::new(&links, primary as usize, gate).unwrap();
        loop {
            let h = links.choose(gate).unwrap();
            assert_eq!(fewest.choose(), h, "{primary} {secondary} {options:?}");
            levels += 1;
            let Some(h) = h.filter(|&h| links.size(h) > 0) else { break };
            let mut x = links.down(h);
            for _ in 0..below(links.size(h)) {
                x = links.down(x);
            }
            links.cover(h, gate).unwrap();
            links.take(x, gate).unwrap();
            fewest.follow(&links, x, gate).unwrap();
        }
        ends += 1;
    }
    println!("{ends} descents, {levels} choices compared");
    assert!(levels > 100_000);
}
