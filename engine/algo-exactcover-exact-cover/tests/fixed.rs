//! Fixed numbers for every public function and every field of the results.
//! Unless a line says otherwise they come from `check/fixed.py`, which works
//! them out from SPEC.md with plain lists and Python integers and uses
//! nothing of this crate.

mod families;
use exact_cover::{Count, CountPage, Cursor, Error, Kind, PageLimits, Problem, SolutionPage, Solutions, Stop};
use families::{dominoes, latin, partitions, Family};

const ALL: PageLimits = PageLimits { solutions: u64::MAX, nodes: u64::MAX, words: u64::MAX };
const MIXED_HASH: u64 = 0xc0e6_1212_0dc6_a55e;

/// Primary items 0, 1, 2 and secondary items 3, 4, with an empty option, one
/// without a primary item, equal options, and items in any order.
const MIXED: [&[u32]; 13] = [&[0, 3], &[1], &[3, 0], &[2, 4], &[1, 2], &[1, 4], &[], &[4], &[0], &[2], &[0, 3], &[1, 2, 4], &[2]];

fn mixed(primary: u32, secondary: u32) -> Problem {
    Problem::new(primary, secondary, &MIXED, 1 << 12, &mut || false).unwrap()
}

fn problem(f: &Family) -> Problem {
    Problem::new(f.primary, f.secondary, &f.options, 1 << 20, &mut || false).unwrap()
}

fn list(p: &Problem, from: Option<&Cursor>, limits: PageLimits) -> SolutionPage {
    p.solutions(from, &limits, &mut || false).unwrap()
}

fn count(p: &Problem, from: Option<&Cursor>, nodes: u64) -> CountPage {
    p.count(from, nodes, &mut || false).unwrap()
}

fn cursor(kind: Kind, path: &[u32]) -> Option<Cursor> {
    Some(Cursor { kind, problem: MIXED_HASH, path: path.to_vec() })
}

fn rows(s: &Solutions) -> Vec<Vec<u32>> {
    s.iter().map(<[u32]>::to_vec).collect()
}

#[test]
fn stored_options() {
    let p = mixed(3, 2);
    assert_eq!(p.options(), 13);
    let want: [&[u32]; 13] = [&[0, 3], &[1], &[0, 3], &[2, 4], &[1, 2], &[1, 4], &[], &[4], &[0], &[2], &[0, 3], &[1, 2, 4], &[2]];
    for (o, want) in want.iter().enumerate() {
        assert_eq!(p.option(o), Some(*want));
    }
    assert_eq!((p.option(13), p.option(usize::MAX)), (None, None));
    // the formula of SPEC.md section 6 by hand
    assert_eq!(Problem::memory_words(7, 5, 11, 40), Some(428));
}

/// All 28 solutions in order; the 41 nodes; pages under each of the limits.
#[test]
fn a_listing_in_full() {
    let p = mixed(3, 2);
    let mut want: Vec<Vec<u32>> = vec![];
    for a in [0, 2, 8, 10] {
        for rest in [&[1, 3][..], &[1, 9], &[1, 12], &[4], &[5, 9], &[5, 12], &[11]] {
            let mut s = [&[a], rest].concat();
            s.sort();
            want.push(s);
        }
    }
    let whole = list(&p, None, ALL);
    assert_eq!((rows(&whole.solutions), whole.nodes, whole.stop, whole.next), (want.clone(), 41, Stop::Done, None));
    assert_eq!((whole.solutions.len(), whole.solutions.is_empty()), (28, false));
    assert_eq!((whole.solutions.get(0), whole.solutions.get(16), whole.solutions.get(28)), (Some(&[0, 1, 3][..]), Some(&[1, 8, 12][..]), None));

    let nine = list(&p, None, PageLimits { solutions: 9, ..ALL });
    assert_eq!((rows(&nine.solutions), nine.nodes, nine.stop), (want[..9].to_vec(), 15, Stop::Solutions));
    assert_eq!(nine.next, cursor(Kind::Solutions, &[2, 1, 12]));
    let nodes = list(&p, nine.next.as_ref(), PageLimits { nodes: 7, ..ALL });
    assert_eq!((rows(&nodes.solutions), nodes.nodes, nodes.stop), (want[9..14].to_vec(), 7, Stop::Nodes));
    assert_eq!(nodes.next, cursor(Kind::Solutions, &[8, 1]));
    // five solutions of 4, 4, 4, 3 and 4 words, and one word to spare
    let words = list(&p, nodes.next.as_ref(), PageLimits { words: 20, ..ALL });
    assert_eq!((rows(&words.solutions), words.nodes, words.stop), (want[14..19].to_vec(), 7, Stop::Words));
    assert_eq!(words.next, cursor(Kind::Solutions, &[8, 5, 12]));
    let last = list(&p, words.next.as_ref(), ALL);
    assert_eq!((rows(&last.solutions), last.nodes, last.stop, last.next), (want[19..].to_vec(), 12, Stop::Done, None));
    let empty = list(&p, None, PageLimits { solutions: 0, ..ALL });
    assert_eq!((empty.solutions.is_empty(), &empty.solutions), (true, &Solutions::default()));
    assert_eq!(empty.next, cursor(Kind::Solutions, &[]));
}

/// The counting tree has 17 nodes; each page's part of the 28.
#[test]
fn a_count_in_full() {
    let p = mixed(3, 2);
    let whole = count(&p, None, u64::MAX);
    assert_eq!((whole.count.limbs(), whole.nodes, whole.next), (&[28][..], 17, None));
    let paths: [&[u32]; 17] = [&[], &[0], &[0, 1], &[0, 1, 3], &[0, 1, 9], &[0, 4], &[0, 5], &[0, 5, 9], &[0, 11], &[8], &[8, 1], &[8, 1, 3], &[8, 1, 9], &[8, 4], &[8, 5], &[8, 5, 9], &[8, 11]];
    let ways = [0, 0, 0, 3, 6, 3, 0, 6, 3, 0, 0, 1, 2, 1, 0, 2, 1];
    for (k, path) in paths.into_iter().enumerate() {
        let from = cursor(Kind::Count, path);
        let next = paths.get(k + 1).and_then(|path| cursor(Kind::Count, path));
        let one = count(&p, from.as_ref(), 1);
        assert_eq!((one.count.to_u128(), one.nodes, one.next), (Some(ways[k]), 1, next), "node {k}");
        let rest = count(&p, from.as_ref(), u64::MAX);
        assert_eq!((rest.count.to_u128(), rest.nodes), (Some(ways[k..].iter().sum()), 17 - k as u64), "from node {k}");
    }
}

/// The hash in a cursor, and that it sees each thing it is made of.
#[test]
fn hashes() {
    let hash = |p: &Problem| count(p, None, 0).next.unwrap().problem;
    assert_eq!(hash(&mixed(3, 2)), MIXED_HASH);
    assert_eq!(list(&mixed(3, 2), None, PageLimits { nodes: 0, ..ALL }).next.unwrap().problem, MIXED_HASH);
    assert_eq!(hash(&mixed(2, 3)), 0x24bd_0c90_a134_b88c);
    assert_eq!(hash(&Problem::new::<[u32; 0]>(0, 0, &[], 64, &mut || false).unwrap()), 0xd94d_1218_6c0f_2fb7);
    assert_eq!(hash(&problem(&latin(4))), 0x8c96_ee1b_0513_6ea7);

    let new = |primary, secondary, options: &[Vec<u32>]| Problem::new(primary, secondary, options, 1 << 12, &mut || false).unwrap();
    let refused = |a: &Problem, b: &Problem| {
        for (a, b) in [(a, b), (b, a)] {
            let listing = list(a, None, PageLimits { nodes: 0, ..ALL }).next;
            assert_eq!(b.solutions(listing.as_ref(), &ALL, &mut || false), Err(Error::CursorProblem));
            assert_eq!(b.count(count(a, None, 0).next.as_ref(), 1, &mut || false), Err(Error::CursorProblem));
        }
    };
    let options = [vec![0, 1], vec![2], vec![1, 2], vec![0]];
    // another item becomes primary; one more secondary item that nothing uses
    refused(&new(2, 1, &options), &new(1, 2, &options));
    refused(&new(2, 1, &options), &new(2, 2, &options));
    // the same entries in a row, cut into options elsewhere
    refused(&new(3, 0, &[vec![0, 1], vec![2]]), &new(3, 0, &[vec![0], vec![1, 2]]));
    // one more empty option at the end; the options in another order
    refused(&new(3, 0, &[vec![0, 1]]), &new(3, 0, &[vec![0, 1], vec![]]));
    refused(&new(3, 0, &[vec![0, 1], vec![2]]), &new(3, 0, &[vec![2], vec![0, 1]]));
}

#[test]
fn tree_sizes_and_pages_of_families() {
    let (first, second) = (&[1, 3, 4, 11, 15][..], &[0, 15, 18, 27, 48, 51, 90, 57, 63][..]);
    let deep = &[0, 5, 10, 15, 18, 23, 24, 29, 33, 43, 51, 57, 36, 46, 54, 60][..];
    // count, nodes; count in the first 100 nodes, and the next one
    for (f, whole, nodes, part, next) in [
        (dominoes(4, 4, 1), 36, 133, 26, Some(first)),
        (dominoes(4, 5, 3), 5_609_655, 359, 1_476_225, Some(second)),
        (latin(3), 12, 88, 12, None),
        (latin(4), 576, 4745, 10, Some(deep)),
        (partitions(6), 203, 406, 49, Some(&[0, 53][..])),
    ] {
        let p = problem(&f);
        let all = count(&p, None, u64::MAX);
        assert_eq!((all.count.to_u128(), all.nodes, all.next), (Some(whole), nodes, None));
        let page = count(&p, None, 100);
        assert_eq!((page.count.to_u128(), page.nodes, page.next.as_ref().map(|c| &c.path[..])), (Some(part), nodes.min(100), next));
        if let Some(c) = &page.next {
            let mut sum = count(&p, Some(c), u64::MAX);
            assert_eq!(sum.nodes, nodes - 100);
            sum.count.add(&page.count).unwrap();
            assert_eq!(sum.count.to_u128(), Some(whole));
        }
    }
}

/// The product of `copies`, as the count of a problem with one item for each.
fn product(copies: &[u32]) -> Count {
    let options: Vec<Vec<u32>> = (0..).zip(copies).flat_map(|(i, &c)| (0..c).map(move |_| vec![i])).collect();
    count(&Problem::new(copies.len() as u32, 0, &options, 1 << 24, &mut || false).unwrap(), None, u64::MAX).count
}

#[test]
fn large_counts() {
    let text = |c: &Count| c.to_decimal(&mut || false).unwrap();
    let c = product(&[3; 80]); // two limbs
    assert_eq!(c.limbs(), [4389419161382147137, 8012732698178659004]);
    assert_eq!((c.to_u128(), text(&c)), (Some(147808829414345923316083210206383297601), "147808829414345923316083210206383297601".into()));
    let c = product(&[3; 81]); // three
    assert_eq!((c.limbs(), c.to_u128()), (&[13168257484146441411, 5591454020826425396, 1][..], None));
    assert_eq!(text(&c), "443426488243037769948249630619149892803");
    let c = product(&[7; 60]);
    assert_eq!(c.limbs(), [11356156128796840097, 2495702684283770200, 1492942068484]);
    assert_eq!(text(&c), "508021860739623365322188197652216501772434524836001");
    let c = product(&[10; 40]); // whole chunks of zeros in the middle
    assert_eq!(c.limbs(), [13399722918938673152, 7145508105175220139, 29]);
    assert_eq!(text(&c), format!("1{}", "0".repeat(40)));
    let c = product(&[12345; 12]);
    assert_eq!(c.limbs(), [17894766231196132129, 5024299287466616072, 36817448349]);
    assert_eq!(text(&c), "12528328468279800008275836185265394560488525390625");
    // 3^80 + 3^81 = 4 * 3^80, both ways round
    for (a, b) in [(80, 81), (81, 80)] {
        let mut sum = product(&vec![3; a]);
        sum.add(&product(&vec![3; b])).unwrap();
        assert_eq!(text(&sum), "591235317657383693264332840825533190404");
    }
    assert_eq!(
        text(&product(&[7; 300])),
        "33838570200749104093688312191360663049723538032163586311882583029937928817155484694868047033872426464394494995988271332913954603498574472214519578172866008667274238025742281231442261927858597726462360331182430633401319955052400299452568317841001584180001"
    );
}

/// Products below and above 2^64 in one count, by hand: one option that holds
/// all 70 items (1 way), then two for each item alone (2^70 ways), then five
/// that hold all but the last item, which has two of its own (10 ways).
#[test]
fn small_and_large_products_together() {
    let options: Vec<Vec<u32>> = std::iter::once((0..70).collect()).chain((0..140).map(|k| vec![k / 2])).chain((0..5).map(|_| (0..69).collect())).collect();
    let p = Problem::new(70, 0, &options, 1 << 16, &mut || false).unwrap();
    let c = count(&p, None, u64::MAX).count;
    assert_eq!((c.limbs(), c.to_u128()), (&[11, 64][..], Some((1 << 70) + 11)));
}

#[test]
fn defaults_and_messages() {
    // as documented
    assert_eq!(PageLimits::default(), PageLimits { solutions: 1000, nodes: 16_777_216, words: 4_194_304 });
    assert_eq!((Count::default().limbs().len(), Solutions::default().len(), Solutions::default().get(0)), (0, 0, None));
    for (e, want) in [
        (Error::TooLarge, "the exact cover problem is too large for 32-bit links"),
        (Error::MemoryLimit { needed: 5, limit: 4 }, "the exact cover problem may need 5 words of memory, over the limit of 4"),
        (Error::Allocation, "out of memory"),
        (Error::ItemOutOfRange { option: 1, item: 2 }, "option 1 holds item 2, which does not exist"),
        (Error::RepeatedItem { option: 1, item: 2 }, "option 1 holds item 2 twice"),
        (Error::CursorProblem, "the cursor belongs to a different problem"),
        (Error::CursorKind, "the cursor belongs to the other kind of search (solutions or count)"),
        (Error::CursorStep { level: 3 }, "the cursor is not a position of this search (level 3)"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), want);
    }
}

/// How often the cancel check is asked, by hand: with n = 2^22 items and no
/// option, once at the start, before 3 of the 4 blocks of the first vector and
/// 4 of the 5 of the second (n + 1 entries), and for 2 n + 2 units 512 times.
#[test]
fn questions_while_vectors_are_filled() {
    let mut asked = 0;
    let mut new = |stop_at: u32| {
        asked = 0;
        let r = Problem::new::<[u32; 0]>(1 << 22, 0, &[], u64::MAX, &mut || {
            asked += 1;
            asked == stop_at
        });
        (r.map(|p| p.options()), asked)
    };
    assert_eq!(new(0), (Ok(0), 520));
    for stop_at in 1..=8 {
        assert_eq!(new(stop_at), (Err(Error::Cancelled), stop_at));
    }
}
