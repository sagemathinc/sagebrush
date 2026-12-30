//! `cancel` is asked often enough, and its yes ends the call.
mod common;
use sagebrush_phonetic_stem::*;

/// A call that throws its value away.
type Call<'a> = &'a dyn Fn(Cancel) -> Result<(), Error>;

/// Every loop over 2^18 characters looks 4 times. Here each call has several such loops,
/// one after the other, and the least number of looks is more than the others can make without any one
/// of them. A Stop at the first look, in the middle and at the last stops the call.
#[test]
fn long_loops_check() {
    const N: usize = (1 << 18) + 16;
    let ones = "1".repeat(N);
    let letters = "a".repeat(N);
    let marks = format!("a'{}", "\u{301}".repeat(N));
    let stop_mark_digits = format!("a. {ones}");
    let long_abbreviation = common::abbreviations([ones.as_str()]).unwrap();
    let after_abbreviation = format!("{ones}. A");
    let none = Abbreviations::default();
    let words = "ab ".repeat(N / 16);
    let pairs = "ab".repeat(N / 2);
    let many: Vec<String> = (0..N / 16).map(|i| i.to_string()).collect();
    let many = || many.iter().map(|s| s.as_str());
    let mut x = 1u32;
    let scrambled: String = (0..N)
        .map(|_| {
            x = x.wrapping_mul(1664525).wrapping_add(1013904223);
            (b'a' + ((x >> 16) % 26) as u8) as char
        })
        .collect();
    let calls: &[(&str, u64, Call)] = &[
        // eight a window, 32; reading and lowering 4 each, and one inside lowering
        ("one long token in a profile", 41, &|c| Profile::from_text(&letters, 9, c).map(drop)),
        // the same, and joining the runs of windows and of n-grams
        ("sorting n-grams", 90, &|c| Profile::from_text(&scrambled, N, c).map(drop)),
        // look-ahead from the quote, the segment itself, its kind
        ("word look-ahead", 12, &|c| tokens(&marks, c).map(drop)),
        ("kind of a long token", 8, &|c| tokens(&ones, c).map(drop)),
        ("sentence look-ahead", 8, &|c| sentences(&stop_mark_digits, &none, c).map(drop)),
        ("long abbreviation in the text", 9, &|c| sentences(&after_abbreviation, &long_abbreviation, c).map(drop)),
        ("long abbreviation in the list", 5, &|c| Abbreviations::new([ones.as_str()], c).map(drop)),
        ("many abbreviations", 2, &|c| Abbreviations::new(many(), c).map(drop)),
        ("many stop words", 1, &|c| StopWords::new(many(), false, c).map(drop)),
        // the entry, and the word that is looked up
        ("lower case of a long word", 12, &|c| StopWords::new([letters.as_str()], true, c)?.contains(&letters, c).map(drop)),
        // sentences, segment, characters, folding, syllables
        ("counts of one long word", 20, &|c| text_counts(&letters, &none, c).map(drop)),
        ("counts of many words", 2, &|c| text_counts(&words, &none, c).map(drop)),
        // folding, coding
        ("metaphone", 12, &|c| metaphone(&pairs, MetaphoneRules::Philips, None, c).map(drop)),
        ("folding", 4, &|c| fold(&letters, c).map(drop)),
        // folding, and each loop over the word
        ("Porter", 16, &|c| porter_stem(&(letters.clone() + "ational"), PorterRules::Original, c).map(drop)),
        ("Porter2", 12, &|c| porter2_stem(&letters, c).map(drop)),
        ("Soundex", 8, &|c| soundex(&letters, SoundexVariant::American, c).map(drop)),
        ("NYSIIS", 8, &|c| nysiis(&letters, None, c).map(drop)),
        ("Cologne", 8, &|c| cologne(&letters, c).map(drop)),
        ("match rating", 16, &|c| match_rating_compare(&letters, &letters, c).map(drop)),
        ("syllables", 8, &|c| syllables(&letters, c).map(drop)),
    ];
    check_all(calls);
    // a word much longer than every entry is not lowered at all
    let one = common::stop_words(["x"], true).unwrap();
    assert_eq!(one.contains(&letters, &mut || panic!("asked")), Ok(false));
}

/// `least` questions at least in each call; a yes to one of them ends it, and it isn't asked again.
fn check_all(calls: &[(&str, u64, Call)]) {
    for (name, least, f) in calls {
        let mut n = 0;
        f(&mut || {
            n += 1;
            false
        })
        .unwrap();
        assert!(n >= *least, "{name}: asked {n} times, at least {least} wanted");
        for k in [1, (n / 2).max(1), n] {
            let mut asked = 0;
            let end = f(&mut || {
                asked += 1;
                asked >= k
            });
            assert_eq!((end, asked), (Err(Error::Cancelled), k), "{name}: {k} of {n}");
        }
    }
}

/// Tokens and entries that are each shorter than 2^16 characters, and fewer than 4096 of them: the work of
/// one call counts together.
#[test]
fn short_pieces_check() {
    let none = Abbreviations::default();
    // 2^20 characters at least in each text
    let split = |c: &str, n: usize| format!("{} ", c.repeat(n)).repeat((1 << 20) / (n + 1) + 1);
    let letters = split("a", 60000);
    let middle = split("a", 5000);
    let digits = split("7", 60000);
    let greek = split("\u{3b1}", 60000);
    let list: Vec<&str> = letters.split(' ').collect();
    let numbers: Vec<&str> = digits.split(' ').filter(|s| !s.is_empty()).collect();
    let all = common::tokens(&letters).unwrap();
    let stop_word = common::stop_words([list[0]], true).unwrap();
    let stop_word_as_is = common::stop_words([list[0]], false).unwrap();
    // full stops, each with a look-ahead over 30 000 digits that finds no small letter
    let looks = format!("a. {}!", "1".repeat(30000)).repeat(35);
    let marks = format!("a'{}", "\u{301}".repeat(30000)).repeat(35);
    let number = common::abbreviations([numbers[0]]).unwrap();
    let after_number = format!("{}. A ", numbers[0]).repeat(18);
    let dots = ".".repeat(30000) + "a" + &".".repeat(30000);
    let dots = || (0..18).map(|_| dots.as_str());
    let quotes = "'".repeat(1 << 20);
    let lines = "\n".repeat(1 << 20) + "a";
    let grams: Vec<String> = (0..70000).map(|i| i.to_string()).collect();
    let grams = || grams.iter().map(|s| s.as_str());
    let ranked = common::from_ranked(grams()).unwrap();
    let signs = "!".repeat(1 << 17);
    let signs_split = common::tokens(&signs).unwrap();
    let calls: &[(&str, u64, Call)] = &[
        ("tokens of 60000 letters", 16, &|c| tokens(&letters, c).map(drop)),
        ("tokens of 5000 letters", 16, &|c| tokens(&middle, c).map(drop)),
        ("tokens of 60000 digits", 32, &|c| tokens(&digits, c).map(drop)),
        ("tokens of 60000 Greek letters", 16, &|c| tokens(&greek, c).map(drop)),
        ("word boundaries", 16, &|c| word_boundaries(&letters, c).map(drop)),
        ("Tokens", 16, &|c| {
            let mut it = Tokens::new(&letters, c);
            it.by_ref().count();
            it.ok()
        }),
        ("word look-aheads", 32, &|c| tokens(&marks, c).map(drop)),
        ("sentence look-aheads", 32, &|c| sentences(&looks, &none, c).map(drop)),
        ("abbreviations in the text", 49, &|c| sentences(&after_number, &number, c).map(drop)),
        // hashing alone, then lowering too
        ("stop words", 16, &|c| remove_stop_words(&letters, &all, &stop_word_as_is, c).map(drop)),
        ("stop words, ignoring case", 49, &|c| remove_stop_words(&letters, &all, &stop_word, c).map(drop)),
        ("a stop list", 16, &|c| StopWords::new(list.iter().copied(), false, c).map(drop)),
        ("a stop list, ignoring case", 49, &|c| StopWords::new(list.iter().copied(), true, c).map(drop)),
        ("tokens that are no words", 2, &|c| remove_stop_words(&signs, &signs_split, &stop_word, c).map(drop)),
        ("a stop list of empty entries", 2, &|c| StopWords::new((0..1 << 17).map(|_| ""), false, c).map(drop)),
        // looked through, then hashed
        ("a list of abbreviations", 32, &|c| Abbreviations::new(numbers.iter().copied(), c).map(drop)),
        ("abbreviations with full stops", 24, &|c| Abbreviations::new(dots(), c).map(drop)),
        // sentences, segments, characters, folding, syllables
        ("counts", 81, &|c| text_counts(&letters, &none, c).map(drop)),
        ("counts after empty lines", 64, &|c| text_counts(&lines, &none, c).map(drop)),
        ("a profile of quotes", 32, &|c| Profile::from_text(&quotes, 9, c).map(drop)),
        // entries, ranks
        ("a ready list", 2, &|c| Profile::from_ranked(grams(), c).map(drop)),
        ("ranked", 1, &|c| ranked.ranked(c).map(drop)),
        ("distance", 1, &|c| distance(&ranked, &ranked, 1, c).map(drop)),
    ];
    check_all(calls);
}
