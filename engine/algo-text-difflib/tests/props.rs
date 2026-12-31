use difflib::*;
use difflib_check as check;

struct Rng(u64);
impl Rng {
    fn below(&mut self, m: usize) -> usize {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((self.0 >> 33) % m as u64) as usize
    }
    fn seq(&mut self, n: usize, k: usize) -> Vec<u32> {
        (0..n).map(|_| self.below(k) as u32).collect()
    }
    /// A copy of `a` with some deletions, insertions and changes.
    fn edit(&mut self, a: &[u32], k: usize, one_in: usize) -> Vec<u32> {
        let mut b = Vec::new();
        for &x in a {
            match self.below(3 * one_in) {
                0 => {}
                1 => b.push(self.below(k) as u32),
                2 => b.extend([self.below(k) as u32, x]),
                _ => b.push(x),
            }
        }
        b
    }
}

fn never() -> bool {
    false
}

fn s(x: &str) -> Vec<u32> {
    x.chars().map(|c| c as u32).collect()
}

fn blocks(a: &[u32], b: &[u32], junk: &[u32], auto: bool) -> Vec<(usize, usize, usize)> {
    let m = SequenceMatcher::new(a, b, junk, auto).unwrap();
    m.matching_blocks(&mut never).unwrap().iter().map(|m| (m.a, m.b, m.size)).collect()
}

fn ops(v: &[Opcode]) -> Vec<check::Op> {
    v.iter()
        .map(|c| {
            let t = match c.tag {
                Tag::Replace => 'r',
                Tag::Delete => 'd',
                Tag::Insert => 'i',
                Tag::Equal => 'e',
            };
            (t, c.i1, c.i2, c.j1, c.j2)
        })
        .collect()
}

fn check_all(a: &[u32], b: &[u32], junk: &[u32], auto: bool) {
    let m = SequenceMatcher::new(a, b, junk, auto).unwrap();
    let got = blocks(a, b, junk, auto);
    check::verify_blocks(a, b, &got).unwrap();
    check::verify_opcodes(a, b, &ops(&m.opcodes(&mut never).unwrap())).unwrap();
    let r = m.ratio(&mut never).unwrap();
    assert!(r <= m.quick_ratio() && m.quick_ratio() <= m.real_quick_ratio() && m.real_quick_ratio() <= 1.0);
}

#[test]
fn documented_examples() {
    // Python documentation, difflib.
    assert_eq!(blocks(&s("abxcd"), &s("abcd"), &[], true), [(0, 0, 2), (3, 2, 2), (5, 4, 0)]);
    let m = SequenceMatcher::new(&s(" abcd"), &s("abcd abcd"), &[], true).unwrap();
    assert_eq!(m.find_longest_match(0, 5, 0, 9, &mut never), Ok(Match { a: 0, b: 4, size: 5 }));
    let m = SequenceMatcher::new(&s(" abcd"), &s("abcd abcd"), &s(" "), true).unwrap();
    assert_eq!(m.find_longest_match(0, 5, 0, 9, &mut never), Ok(Match { a: 1, b: 0, size: 4 }));
    let m = SequenceMatcher::new(&s("qabxcd"), &s("abycdf"), &[], true).unwrap();
    let want = [('d', 0, 1, 0, 0), ('e', 1, 3, 0, 2), ('r', 3, 4, 2, 3), ('e', 4, 6, 3, 5), ('i', 6, 6, 5, 6)];
    assert_eq!(ops(&m.opcodes(&mut never).unwrap()), want);
    let m = SequenceMatcher::new(&s("abcd"), &s("bcde"), &[], true).unwrap();
    assert_eq!((m.ratio(&mut never), m.quick_ratio(), m.real_quick_ratio()), (Ok(0.75), 0.75, 1.0));
    let list: Vec<Vec<u32>> = ["ape", "apple", "peach", "puppy"].iter().map(|x| s(x)).collect();
    let list: Vec<&[u32]> = list.iter().map(|x| &x[..]).collect();
    assert_eq!(get_close_matches(&s("appel"), &list, 3, 0.6, &mut never), Ok(vec![1, 0]));
    // Ratcliff and Metzener's worked example: a score of 16 out of 24.
    let m = SequenceMatcher::new(&s("Pennsylvania"), &s("Pencilvaneya"), &[], true).unwrap();
    assert_eq!(m.ratio(&mut never), Ok(16.0 / 24.0));
}

#[test]
fn no_core_still_extends() {
    let m = SequenceMatcher::new(&s("ab"), &s("ab"), &s("ab"), true).unwrap();
    assert_eq!(m.find_longest_match(0, 2, 0, 2, &mut never), Ok(Match { a: 0, b: 0, size: 2 }));
    let m = SequenceMatcher::new(&s("xab"), &s("ab"), &s("ab"), true).unwrap();
    assert_eq!(m.find_longest_match(0, 3, 0, 2, &mut never), Ok(Match { a: 0, b: 0, size: 0 }));
}

#[test]
fn popular_threshold() {
    for (n, limit) in [(199, usize::MAX), (200, 3), (201, 3), (299, 3), (300, 4)] {
        for count in 1..=6 {
            let mut b: Vec<u32> = (10..10 + n as u32).collect();
            b[..count].fill(1);
            let m = SequenceMatcher::new(&[1], &b, &[], true).unwrap();
            assert_eq!(m.popular() == [1], count > limit, "{n} {count}");
            assert!(SequenceMatcher::new(&[1], &b, &[], false).unwrap().popular().is_empty());
            let m = SequenceMatcher::new(&[1], &b, &[1, 1, 7], true).unwrap();
            assert_eq!((m.junk(), m.popular()), (vec![1], vec![]));
        }
    }
}

/// Every pair over two symbols up to length 6 and three symbols up to length 4, with every junk set.
#[test]
fn all_small_pairs() {
    let mut cases = 0;
    for (k, len) in [(2u32, 6u32), (3, 4)] {
        let mut all = Vec::new();
        for n in 0..=len {
            for code in 0..k.pow(n) {
                all.push((0..n).map(|t| code / k.pow(t) % k).collect::<Vec<u32>>());
            }
        }
        for a in &all {
            for b in &all {
                for set in 0..1u32 << k {
                    let junk: Vec<u32> = (0..k).filter(|t| set >> t & 1 == 1).collect();
                    assert_eq!(blocks(a, b, &junk, true), check::blocks_by_definition(a, b, &junk, true), "{a:?} {b:?} {junk:?}");
                    cases += 1;
                }
                check_all(a, b, &[], true);
            }
        }
    }
    assert_eq!(cases, 127 * 127 * 4 + 121 * 121 * 8);
}

#[test]
fn random_against_the_definition() {
    let mut r = Rng(1);
    for round in 0..3000 {
        let k = 1 + r.below(12);
        let n = r.below(60);
        let a = r.seq(n, k);
        let b = if round % 2 == 0 { r.edit(&a, k + 1, 5) } else { let m = r.below(60); r.seq(m, k) };
        let junk = r.seq(round % 3, k);
        assert_eq!(blocks(&a, &b, &junk, true), check::blocks_by_definition(&a, &b, &junk, true));
        check_all(&a, &b, &junk, true);
    }
    // Long enough for popular symbols.
    for round in 0..60 {
        let k = [3, 30, 60, 120, 300][round % 5];
        let n = 190 + r.below(120);
        let a = r.seq(n, k);
        let b = if round % 2 == 0 { r.edit(&a, k, 6) } else { r.seq(n, k) };
        let junk = r.seq(round % 4, k);
        assert_eq!(blocks(&a, &b, &junk, true), check::blocks_by_definition(&a, &b, &junk, true));
        check_all(&a, &b, &junk, true);
    }
}

#[test]
fn large_first_block_against_an_automaton() {
    let mut r = Rng(5);
    for (n, k, one_in) in [(50_000, 2, 20), (50_000, 4, 50), (60_000, 26, 9), (60_000, 5000, 30), (40_000, 1, 10)] {
        let a = r.seq(n, k);
        for b in [r.edit(&a, k, one_in), r.seq(n, k)] {
            let m = SequenceMatcher::new(&a, &b, &[], false).unwrap();
            let got = m.find_longest_match(0, a.len(), 0, b.len(), &mut never).unwrap();
            assert_eq!((got.a, got.b, got.size), check::longest_by_automaton(&a, &b), "{n} {k}");
            check_all(&a, &b, &[], false);
        }
    }
}

#[test]
fn grouped() {
    let a: Vec<u32> = (0..40).collect();
    let mut b = a.clone();
    b[8] = 100;
    b[24] = 101;
    let m = SequenceMatcher::new(&a, &b, &[], true).unwrap();
    let g = |n| m.grouped_opcodes(n, &mut never).unwrap().iter().map(|g| ops(g)).collect::<Vec<_>>();
    assert_eq!(g(3)[0], [('e', 5, 8, 5, 8), ('r', 8, 9, 8, 9), ('e', 9, 12, 9, 12)]);
    assert_eq!(g(3)[1], [('e', 21, 24, 21, 24), ('r', 24, 25, 24, 25), ('e', 25, 28, 25, 28)]);
    // The 15 equal elements between the changes are split only if longer than 2n.
    assert_eq!((g(7).len(), g(8).len(), g(usize::MAX).len()), (2, 1, 1));
    assert_eq!(g(0)[0], [('e', 8, 8, 8, 8), ('r', 8, 9, 8, 9), ('e', 9, 9, 9, 9)]);
    // Calls don't change each other (CPython's cached list is overwritten).
    check::verify_opcodes(&a, &b, &ops(&m.opcodes(&mut never).unwrap())).unwrap();
    for x in [&a[..], &[]] {
        assert!(SequenceMatcher::new(x, x, &[], true).unwrap().grouped_opcodes(3, &mut never).unwrap().is_empty());
    }
}

#[test]
fn close_match_order_and_errors() {
    let list: [&[u32]; 6] = [&[1, 2, 9], &[1, 2, 8], &[1, 2, 9], &[1, 2, 3], &[7], &[]];
    let f = |n, c| get_close_matches(&[1, 2, 3], &list, n, c, &mut never);
    assert_eq!(f(9, 0.5), Ok(vec![3, 0, 2, 1]));
    assert_eq!(f(2, 0.5), Ok(vec![3, 0]));
    assert_eq!(f(9, 0.0), Ok(vec![3, 0, 2, 1, 4, 5]));
    assert_eq!(f(0, 0.5), Err(Error::BadCount));
    for c in [-0.1, 1.1, f64::NAN, f64::INFINITY] {
        assert_eq!(f(1, c), Err(Error::BadCutoff));
    }
    assert_eq!(get_close_matches(&[], &[&[], &[1]], 5, 1.0, &mut never), Ok(vec![0]));
}

#[test]
fn ranges_limits_and_cancel() {
    let m = SequenceMatcher::new(&[1, 2, 3], &[1, 2], &[], true).unwrap();
    assert_eq!(m.find_longest_match(0, 4, 0, 2, &mut never), Err(Error::BadRange));
    assert_eq!(m.find_longest_match(0, 3, 0, 3, &mut never), Err(Error::BadRange));
    assert_eq!(m.find_longest_match(usize::MAX, 3, 1, 2, &mut never), Ok(Match { a: usize::MAX, b: 1, size: 0 }));
    assert_eq!(m.find_longest_match(1, 2, 2, 0, &mut never), Ok(Match { a: 1, b: 2, size: 0 }));
    let long = vec![0u32; MAX_LEN + 1];
    assert_eq!(SequenceMatcher::new(&long, &[], &[], true).err(), Some(Error::TooLong));
    assert_eq!(SequenceMatcher::new(&[], &long, &[], true).err(), Some(Error::TooLong));
    assert_eq!(get_close_matches(&[1], &[&long], 1, 0.5, &mut never), Err(Error::TooLong));
    let x: Vec<u32> = (0..40_000).map(|i| i % 7).collect();
    let m = SequenceMatcher::new(&x, &x[3..], &[], false).unwrap();
    let mut polls = 0;
    m.matching_blocks(&mut || { polls += 1; false }).unwrap();
    for stop in 1..=polls {
        let mut left = stop;
        assert_eq!(m.matching_blocks(&mut || { left -= 1; left == 0 }), Err(Error::Cancelled));
    }
}

#[test]
fn the_check_refuses_broken_output() {
    let (a, b) = (s("abxabcd"), s("abcdabq"));
    let m = blocks(&a, &b, &[], true);
    assert_eq!(m, [(3, 0, 4), (7, 7, 0)]);
    assert!(check::verify_blocks(&a, &b, &m).is_ok());
    for bad in [
        vec![(3, 0, 4)],
        vec![],
        vec![(3, 0, 2), (5, 2, 2), (7, 7, 0)],
        vec![(3, 0, 3), (5, 2, 2), (7, 7, 0)],
        vec![(3, 0, 5), (7, 7, 0)],
        vec![(2, 0, 4), (7, 7, 0)],
        vec![(3, 0, 4), (0, 4, 2), (7, 7, 0)],
        vec![(3, 0, 4), (7, 7, 0), (7, 7, 0)],
    ] {
        assert!(check::verify_blocks(&a, &b, &bad).is_err(), "{bad:?}");
    }
    let good = [('i', 0, 0, 0, 1), ('e', 0, 2, 1, 3)];
    assert!(check::verify_opcodes(&[1, 2], &[0, 1, 2], &good).is_ok());
    for bad in [
        vec![good[0]],
        vec![good[1]],
        vec![('r', 0, 0, 0, 1), good[1]],
        vec![good[0], ('e', 0, 1, 1, 2), ('e', 1, 2, 2, 3)],
        vec![('e', 0, 2, 0, 2), ('i', 2, 2, 2, 3)],
    ] {
        assert!(check::verify_opcodes(&[1, 2], &[0, 1, 2], &bad).is_err(), "{bad:?}");
    }
    // Same length, later i or later j: "ab" is at a = 0, 3 and at b = 0, 3.
    let none = Default::default();
    let first = check::longest_by_definition(&s("abxab"), &s("abyab"), &none, &none, [0, 5, 0, 5]);
    assert_eq!(first, (0, 0, 2));
    assert_eq!(check::longest_by_automaton(&s("abxab"), &s("abyab")), first);
    for bad in [(3, 0, 2), (0, 3, 2)] {
        assert_ne!(first, bad);
    }
}

/// Long first inputs find the classes of their symbols another way than short ones: a symbol that the second one lacks matches nothing
/// there, also between two symbols of it.
#[test]
fn a_long_input_with_a_symbol_the_other_lacks() {
    for n in [4095u32, 4096, 5000] {
        let b: Vec<u32> = (1..=n).map(|k| 2 * k).collect();
        let last = n as usize - 1;
        for (at, symbol) in [(100, 201), (100, 203), (0, 1), (last, 2 * n + 1), (last, 2 * n - 1)] {
            let mut a = b.clone();
            a[at] = symbol;
            let mut want = vec![(0, 0, at), (at + 1, at + 1, last - at), (n as usize, n as usize, 0)];
            want.retain(|m| m.2 > 0 || m.0 == n as usize);
            want.dedup();
            assert_eq!(blocks(&a, &b, &[], false), want, "{n} {at} {symbol}");
            let m = SequenceMatcher::new(&a, &b, &[], false).unwrap();
            assert_eq!(m.quick_ratio(), 2.0 * last as f64 / (2.0 * n as f64));
        }
    }
}
