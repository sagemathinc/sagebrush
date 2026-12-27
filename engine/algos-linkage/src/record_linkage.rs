//! Duplicate and matching records (engine/algo-linkage-record-linkage), for lib/_packs/linkage_record_linkage.py.
//!
//! Tables: arrays 0 to 3 of a call are the first table's columns, all of a kind one after the other: the characters of its
//! texts (UTF-8), the texts' lengths in characters (2^32 - 1: missing), its numbers (NaN: missing), its dates (512 year +
//! 32 month + day; 0: missing).  4 to 7 are the second table's, or None.  8 is each column's kind (0 text, 1 number, 2 date).
//! Long results (pairs, scores, patterns) go out in blocks, through the caller's function, so that a call needs no more
//! memory than its tables ask for, however many pairs there are.

use algohost::*;
use record_linkage as rl;
use record_linkage::{Blocker, Column, Comparator, Comparer, Date, EmOptions, FieldModel, FieldSpec, Key, Measure, Model, Pass, PatternCounts, ScoredPair, Table, TermFrequency, Warning};
use std::collections::HashMap;

const NONE: u32 = u32::MAX;
/// Rows of a block of pairs, and patterns that are counted before they go out.
const BLOCK: usize = 1 << 15;
const SEEN: usize = 1 << 14;

/// The pack's words for a wrong shape, range or size, in the order of `_ERRORS` in the Python file, after its first four.
const WORDS: [&str; 50] = [
    "columns of different length",
    "records",
    "no such column",
    "a pass without keys",
    "key columns of different types",
    "Soundex and prefixes need a text column",
    "prefix of length 0",
    "window must be at least 2",
    "records of a sorted pass",
    "tokens need a text column",
    "a pair outside the tables, or not i < j",
    "comparator does not fit the type of the column",
    "thresholds or tolerances",
    "a comparator needs a threshold",
    "levels",
    "no fields to compare",
    "compared columns of different types",
    "fields or levels",
    "number of patterns",
    "prefix weight must be in [0, 0.25]",
    "prefix length must be at most 4",
    "NaN as threshold",
    "NaN as weight",
    "floor must be in [0, 1]",
    "model and comparison have different levels",
    "probabilities of the model",
    "pattern code or count",
    "a pattern given twice",
    "no pairs",
    "counts too far apart",
    "infinite weight; smooth the model",
    "the total weight passes the f64 range",
    "error rates must be in [0, 1]",
    "masses must be >= 0 with a positive finite sum",
    "comparisons of distinct values",
    "fix_u needs one entry per field",
    "fixed parameters need start values",
    "levels of the model",
    "masses of the patterns",
    "pairs of one table need i < j",
    "pairs",
    "start values and counts have different levels",
    "sum of counts",
    "term frequencies need a text field",
    "term frequencies twice for a field",
    "text",
    "texts",
    "the likelihood passes the f64 range",
    "tokens",
    "tolerance",
];

fn code(e: rl::Error) -> i32 {
    use rl::Error::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        DuplicatePair(..) => own(0),
        ImpossiblePattern(_) => own(1),
        Numerical("a class has no mass") => own(2),
        Numerical(_) | TooManyPairs(_) => own(3),
        Shape(s) | Range(s) | TooLarge(s) => WORDS.iter().position(|w| *w == s).map_or(own(4 + WORDS.len() as u32), |k| own(4 + k as u32)),
    }
}

/// A poll at every 65 536th step.
fn tick(k: usize) -> Result<(), i32> {
    if k % 65_536 == 65_535 && stop() { Err(STOPPED) } else { Ok(()) }
}

/// The texts of a table, in order.
fn texts(call: &mut Call, at: usize) -> Result<std::vec::IntoIter<Option<String>>, i32> {
    let (bytes, lengths) = (call.u8s(at)?, call.u32s(at + 1)?);
    let mut rest = std::str::from_utf8(&bytes).map_err(|_| HOST)?;
    let mut out = Vec::new();
    out.try_reserve_exact(lengths.len()).map_err(|_| MEMORY)?;
    for (k, &n) in lengths.iter().enumerate() {
        tick(k)?;
        out.push(if n == NONE {
            None
        } else {
            let end = rest.char_indices().nth(n as usize).map_or(rest.len(), |x| x.0);
            let (one, more) = rest.split_at(end);
            rest = more;
            Some(one.to_owned())
        });
    }
    Ok(out.into_iter())
}

fn table(call: &mut Call, at: usize, rows: usize, kinds: &[u32]) -> Result<Table, i32> {
    let mut texts = texts(call, at)?;
    let (numbers, dates) = (call.f64s(at + 2)?, call.u32s(at + 3)?);
    let (mut numbers, mut dates) = (numbers.iter(), dates.iter());
    let mut columns = Vec::new();
    for kind in kinds {
        columns.push(match kind {
            0 => Column::Text(texts.by_ref().take(rows).collect()),
            1 => Column::Number(numbers.by_ref().take(rows).map(|x| Some(*x).filter(|x| !x.is_nan())).collect()),
            _ => Column::Date(dates.by_ref().take(rows).map(|d| Date::new((d >> 9) as u16, (d >> 5 & 15) as u8, (d & 31) as u8)).collect()),
        });
    }
    // (a table without columns has no rows: for the pack it is one of numbers that nothing asks for)
    if columns.is_empty() {
        columns.push(Column::Number(vec![None; rows]));
    }
    if columns.iter().any(|c| c.len() != rows) {
        return Err(HOST);
    }
    Table::new(columns).map_err(code)
}

/// Both tables: `rows_b` is negative if there is one.
fn tables(call: &mut Call, rows_a: f64, rows_b: f64) -> Result<(Table, Option<Table>), i32> {
    let kinds = call.u32s(8)?;
    let a = table(call, 0, rows_a as usize, &kinds)?;
    let b = if rows_b < 0.0 { None } else { Some(table(call, 4, rows_b as usize, &kinds)?) };
    Ok((a, b))
}

/// Numbers read one after the other.
struct Reader(std::vec::IntoIter<f64>);

impl Reader {
    fn next(&mut self) -> Result<f64, i32> {
        self.0.next().ok_or(HOST)
    }
    fn some(&mut self, n: usize) -> Result<Vec<f64>, i32> {
        (0..n).map(|_| self.next()).collect()
    }
    fn more(&self) -> bool {
        !self.0.as_slice().is_empty()
    }
}

/// The passes, each [kind, window or largest block, number of keys, and for a key its kind, column and length].
fn passes(x: Vec<f64>) -> Result<Vec<Pass>, i32> {
    let mut x = Reader(x.into_iter());
    let mut out = Vec::new();
    while x.more() {
        let (kind, size, n) = (x.next()?, x.next()? as usize, x.next()? as usize);
        let mut keys = Vec::new();
        for _ in 0..n {
            let (kind, column, length) = (x.next()?, x.next()? as usize, x.next()? as usize);
            keys.push(if kind == 0.0 { Key::Column(column) } else if kind == 1.0 { Key::Soundex(column) } else { Key::Prefix(column, length) });
        }
        out.push(match (kind as u32, &keys[..]) {
            (0, _) => Pass::Full,
            (1, _) => Pass::Exact(keys),
            (2, _) => Pass::Sorted { keys, window: size },
            (3, [Key::Column(column)]) => Pass::Tokens { column: *column, max_block: size },
            _ => return Err(HOST),
        });
    }
    Ok(out)
}

/// The compared fields, each [column, kind, number of parameters, parameters].
fn fields(x: Vec<f64>) -> Result<Vec<FieldSpec>, i32> {
    let mut x = Reader(x.into_iter());
    let mut out = Vec::new();
    while x.more() {
        let (column, kind, n) = (x.next()? as usize, x.next()?, x.next()? as usize);
        let mut p = x.some(n)?;
        let comparator = match kind as u32 {
            0 => Comparator::Exact,
            1 if n >= 2 => {
                let thresholds = p.split_off(2);
                Comparator::JaroWinkler { prefix_weight: p[0], max_prefix: p[1] as usize, thresholds }
            }
            2 => Comparator::Levenshtein { thresholds: p },
            3 => Comparator::Numeric { tolerances: p },
            4 if n >= 1 => Comparator::Date { swapped: p[0] != 0.0, day_tolerances: p[1..].iter().map(|d| *d as u32).collect() },
            _ => return Err(HOST),
        };
        out.push(FieldSpec { left: column, right: column, comparator });
    }
    Ok(out)
}

/// The model of an array: p, and for each field m and u.
fn model(x: Vec<f64>, levels: &[u32]) -> Result<Model, i32> {
    let mut x = Reader(x.into_iter());
    let p = x.next()?;
    let fields = levels.iter().map(|&n| Ok(FieldModel { m: x.some(n as usize)?, u: x.some(n as usize)? })).collect::<Result<_, i32>>()?;
    if x.more() { Err(HOST) } else { Ok(Model { p, fields }) }
}

fn levels(call: &mut Call, i: usize) -> Result<Vec<u32>, i32> {
    call.u32s(i)
}

/// A vector of digits (0 missing, else level + 1).
fn vector(digits: &[u8]) -> Vec<Option<u8>> {
    digits.iter().map(|d| d.checked_sub(1)).collect()
}

/// The patterns of array 0 (a row of digits each) with the counts of array 1 and the levels of array 2.
fn patterns(call: &mut Call) -> Result<(PatternCounts, Vec<u32>), i32> {
    let (digits, counts, levels) = (call.u8s(0)?, call.f64s(1)?, levels(call, 2)?);
    if digits.len() != counts.len() * levels.len() {
        return Err(HOST);
    }
    let sizes: Vec<usize> = levels.iter().map(|&n| n as usize).collect();
    let mut items = Vec::new();
    items.try_reserve_exact(counts.len()).map_err(|_| MEMORY)?;
    for (k, (d, c)) in digits.chunks_exact(levels.len().max(1)).zip(&counts).enumerate() {
        tick(k)?;
        items.push((PatternCounts::encode(&sizes, &vector(d)).map_err(code)?, *c));
    }
    Ok((PatternCounts::new(sizes, items).map_err(code)?, levels))
}

/// The pairs of arrays 0 and 1 with the weights of array 2.
fn scored(call: &mut Call) -> Result<Vec<ScoredPair>, i32> {
    let (i, j, w) = (call.u32s(0)?, call.u32s(1)?, call.f64s(2)?);
    if i.len() != j.len() || i.len() != w.len() {
        return Err(HOST);
    }
    let mut out = Vec::new();
    out.try_reserve_exact(i.len()).map_err(|_| MEMORY)?;
    out.extend(i.iter().zip(&j).zip(&w).map(|((&i, &j), &weight)| ScoredPair { i, j, weight }));
    Ok(out)
}

/// The pairs of arrays `at` and `at + 1`.
fn pairs_at(call: &mut Call, at: usize) -> Result<Vec<(u32, u32)>, i32> {
    let (i, j) = (call.u32s(at)?, call.u32s(at + 1)?);
    if i.len() != j.len() {
        return Err(HOST);
    }
    let mut out = Vec::new();
    out.try_reserve_exact(i.len()).map_err(|_| MEMORY)?;
    out.extend(i.into_iter().zip(j));
    Ok(out)
}

fn give_scored(call: &mut Call, v: &[ScoredPair]) -> Result<(), i32> {
    call.give(Array::U32(v.iter().map(|p| p.i).collect()), &[v.len()])?;
    call.give(Array::U32(v.iter().map(|p| p.j).collect()), &[v.len()])?;
    call.give_f64s(v.iter().map(|p| p.weight).collect())
}

/// Rows of numbers on their way to the caller's function.
struct Block {
    columns: usize,
    rows: Vec<f64>,
}

impl Block {
    fn new(columns: usize) -> Block {
        Block { columns, rows: Vec::with_capacity(columns * BLOCK) }
    }
    fn push(&mut self, row: &[f64]) -> Result<(), rl::Error> {
        self.rows.extend_from_slice(row);
        if self.rows.len() == self.columns * BLOCK { self.send() } else { Ok(()) }
    }
    /// (a function that raised stops the pack like Stop: the host knows which it was)
    fn send(&mut self) -> Result<(), rl::Error> {
        if self.rows.is_empty() {
            return Ok(());
        }
        callback(0, &self.rows, self.rows.len() / self.columns, &mut [0.0]).ok_or(rl::Error::Cancelled)?;
        self.rows.clear();
        Ok(())
    }
}

// What the packs' structures hold, in bytes on wasm32 (pointers of 4 bytes, 16 bytes at most for an allocation's head and
// rounding).  A list that doubles takes 4 times its items at most: the old one, the new one of twice the size, and the
// places of those before.  A hash table of n entries of s bytes: (s + 1) 16/7 n, and half of that again while it grows.
//
// The numbers of a call on tables, after the rows: the passes, the most keys of one, the bytes of the longest token column
// (both tables; 0 without such a pass), the text fields' number, their bytes and texts (a column counts for each field), all
// fields, the characters of the longest text.
const SIZES: usize = 8;

/// The tables of the arrays: 12 bytes a text and its allocation of up to 16 more than its bytes, 16 bytes a number, 6 a date.
fn of_tables(len: &[f64]) -> f64 {
    let one = |l: &[f64]| l[0] + 28.0 * l[1] + 16.0 * l[2] + 8.0 * l[3];
    one(&len[..4]) + one(&len[4..8])
}

/// `Blocker::new` and the candidates of a record.  A key tuple: 16 bytes a part, 16 for the text of a Soundex code and 16
/// around it.  An exact pass holds a table of tuples (12 + 4 bytes: 59) and pairs (8); a sorted one a list (20), sorted in
/// place, and two numbers (8).  Kept of each: at most 2 numbers a record of either table.  Tokens, at
/// most one for two bytes or a text: a table (12 + 4), pairs that double, their turned copy (8), sizes and starts.  The
/// candidates: a table's rows for each pass, two tables' for tokens, in a list that doubles.
fn of_blocks(n: f64, m: f64, x: &[f64]) -> f64 {
    let &[passes, keys, token_bytes, ..] = x else { return 0.0 };
    let all = n + m;
    let words = if token_bytes > 0.0 { (token_bytes + all) / 2.0 + 1.0 } else { 0.0 };
    passes * (8.0 * all + 12.0 * words + 512.0) + all * (88.0 + 32.0 * keys) + 130.0 * words + 16.0 * (passes + 2.0) * m
}

/// `Comparer::new`: a field's characters (4 bytes), its texts' starts, counts and numbers (4, 8, 4), and while it is made a
/// table of its texts (12 + 4 bytes: 59); other fields 8 bytes a row.  Comparing: a cache of 2^14 slots of 16 bytes a text field,
/// and lists of up to 9 bytes a character of the longest text (doubling).  Term frequencies: 8 bytes a text.
fn of_fields(n: f64, m: f64, x: &[f64]) -> f64 {
    let &[_, _, _, text_fields, bytes, texts, fields, longest] = x else { return 0.0 };
    4.0 * bytes + 24.0 * texts + 60.0 * (n + m) + 8.0 * fields * (n + m) + 262_160.0 * text_fields + 40.0 * longest + 1000.0 * fields
}

/// The largest single array of a call on tables: characters (4 bytes, doubled), key tuples or a table's slots, candidates.
fn largest(n: f64, m: f64, x: &[f64]) -> f64 {
    let &[passes, _, token_bytes, _, bytes, ..] = x else { return 0.0 };
    (8.0 * bytes).max(40.0 * (n + m)).max(20.0 * (token_bytes + n + m)).max(8.0 * (passes + 2.0) * m).max(300_000.0)
}

fn on_tables(x: &[f64], len: &[f64], columns: f64) -> Need {
    let (&[a, b, ..], true) = (x, x.len() >= 2 + SIZES && len.len() >= 9) else { return Need::default() };
    let (n, m, sizes) = (a, if b < 0.0 { a } else { b }, &x[2..2 + SIZES]);
    let block = 8.0 * columns * BLOCK as f64;
    Need {
        work: of_tables(len) + of_blocks(n, m, sizes) + of_fields(n, m, sizes) + block + 65_536.0,
        largest: largest(n, m, sizes).max(block),
        results: block,
    }
}

/// The pairs of a blocking plan.  Arrays: the tables, the passes (9).  Numbers: rows of the tables, their sizes, 1 to count
/// only.  Function: takes blocks of rows (i, j).  Result: [number of pairs].
pub const PAIRS: Kernel = Kernel {
    name: "linkage-pairs",
    what: "Blocking of records",
    need: |x, len| on_tables(x, len, 2.0),
    run: |call| {
        let [a, b, .., count] = call.numbers::<{ 3 + SIZES }>()?;
        let plan = passes(call.f64s(9)?)?;
        let (a, b) = tables(call, a, b)?;
        let blocker = Blocker::new(&a, b.as_ref(), &plan, &stop).map_err(code)?;
        drop((a, b));
        let mut n = 0.0;
        if count != 0.0 {
            n = blocker.count(&stop).map_err(code)? as f64;
        } else {
            let mut out = Block::new(2);
            blocker.for_each(&stop, |i, j| { n += 1.0; out.push(&[i as f64, j as f64]) }).and_then(|()| out.send()).map_err(code)?;
        }
        call.give_f64s(vec![n])
    },
};

/// How often each comparison vector occurs.  Arrays: the tables, the passes (9), the fields (10).  Numbers: rows, sizes.
/// Function: takes blocks of rows, the vector's code in two halves (2^32 first), its count, its digits (0 missing, else
/// level + 1); a vector can be in several blocks.  Result: the fields' levels.
pub const PATTERNS: Kernel = Kernel {
    name: "linkage-patterns",
    what: "Comparing records",
    // (the table of patterns is emptied at SEEN: 2 SEEN slots of 17 bytes and half again)
    need: |x, len| {
        let fields = x.get(2 + 6).copied().unwrap_or(0.0);
        let n = on_tables(x, len, 1.0);
        let block = 8.0 * (3.0 + fields) * SEEN as f64;
        Need { work: n.work + block + 60.0 * SEEN as f64, largest: n.largest.max(block), results: block.max(n.results) }
    },
    run: |call| {
        let [a, b, ..] = call.numbers::<{ 2 + SIZES }>()?;
        let (plan, specs) = (passes(call.f64s(9)?)?, fields(call.f64s(10)?)?);
        let (a, b) = tables(call, a, b)?;
        let comparer = Comparer::new(&a, b.as_ref(), &specs, &stop).map_err(code)?;
        let blocker = Blocker::new(&a, b.as_ref(), &plan, &stop).map_err(code)?;
        drop((a, b));
        let levels = comparer.levels();
        let mut seen: HashMap<u64, u32> = HashMap::with_capacity(SEEN);
        let width = 3 + levels.len();
        let mut rows: Vec<f64> = Vec::with_capacity(width * SEEN);
        let mut send = |seen: &mut HashMap<u64, u32>| {
            rows.clear();
            for (code, n) in seen.drain() {
                rows.extend([(code >> 32) as f64, (code & 0xffff_ffff) as f64, n as f64]);
                let mut code = code;
                for l in &levels {
                    let r = *l as u64 + 1;
                    rows.push((code % r) as f64);
                    code /= r;
                }
            }
            if rows.is_empty() { Some(()) } else { callback(0, &rows, rows.len() / width, &mut [0.0]) }.ok_or(rl::Error::Cancelled)
        };
        comparer
            .for_each_code(&blocker, &stop, |code| {
                let n = seen.entry(code).or_insert(0);
                *n += 1;
                if *n == u32::MAX || seen.len() == SEEN { send(&mut seen) } else { Ok(()) }
            })
            .and_then(|()| send(&mut seen))
            .map_err(code)?;
        call.give_u32s(levels)
    },
};

/// The weight of each pair.  Arrays: the tables, the passes (9), the fields (10), the model (11), their levels (12), term
/// frequencies [field, floor] in turn (13).  Numbers: rows, sizes, the least weight wanted.  Function: takes blocks of rows
/// (i, j, weight, probability of a match).  No result.
pub const SCORES: Kernel = Kernel {
    name: "linkage-scores",
    what: "Scoring pairs of records",
    need: |x, len| on_tables(x, len, 4.0),
    run: |call| {
        let [a, b, .., least] = call.numbers::<{ 3 + SIZES }>()?;
        let (plan, specs) = (passes(call.f64s(9)?)?, fields(call.f64s(10)?)?);
        let levels = levels(call, 12)?;
        let model = model(call.f64s(11)?, &levels)?;
        let terms: Vec<TermFrequency> = call.f64s(13)?.chunks_exact(2).map(|t| TermFrequency { field: t[0] as usize, floor: t[1] }).collect();
        let (a, b) = tables(call, a, b)?;
        let comparer = Comparer::new(&a, b.as_ref(), &specs, &stop).map_err(code)?;
        let blocker = Blocker::new(&a, b.as_ref(), &plan, &stop).map_err(code)?;
        drop((a, b));
        let mut out = Block::new(4);
        comparer
            .for_each_score(&blocker, &model, &terms, least, &stop, |p| out.push(&[p.i as f64, p.j as f64, p.weight, model.posterior(p.weight)]))
            .and_then(|()| out.send())
            .map_err(code)
    },
};

/// Texts compared one by one.  Arrays: characters and lengths of the first texts (0, 1) and of the second (2, 3), as in a
/// table; one text goes with all of the other side.  Numbers: the measure (0 Jaro, 1 Jaro-Winkler, 2 Levenshtein's distance, 3
/// his similarity), prefix weight, longest prefix, the characters of the longest text.  Result: the values, NaN if one is missing.
pub const TEXTS: Kernel = Kernel {
    name: "linkage-texts",
    what: "Comparing texts",
    // (the texts, two copies of the longest in 4 bytes a character and the work space, lists that double)
    need: |x, len| {
        let (&[.., longest], &[a, n, b, m]) = (x, len) else { return Need::default() };
        let rows = 8.0 * n.max(m);
        Need { work: a + b + 28.0 * (n + m) + 80.0 * longest + rows, largest: rows.max(12.0 * n.max(m)).max(8.0 * longest), results: rows }
    },
    run: |call| {
        let [measure, prefix_weight, max_prefix, _] = call.numbers()?;
        let measure = match measure as u32 {
            0 => Measure::Jaro,
            1 => Measure::JaroWinkler { prefix_weight, max_prefix: max_prefix as usize },
            2 => Measure::Levenshtein,
            _ => Measure::LevenshteinSimilarity,
        };
        let mut comparer = rl::TextComparer::new(measure).map_err(code)?;
        let (a, b) = (texts(call, 0)?, texts(call, 2)?);
        let (a, b) = (a.as_slice(), b.as_slice());
        let rows = if a.len() == 1 { b.len() } else { a.len() };
        if b.len() != rows && b.len() != 1 {
            return Err(HOST);
        }
        let mut out = Vec::new();
        out.try_reserve_exact(rows).map_err(|_| MEMORY)?;
        for k in 0..rows {
            out.push(match (&a[if a.len() == 1 { 0 } else { k }], &b[if b.len() == 1 { 0 } else { k }]) {
                (Some(x), Some(y)) => comparer.compare(x, y, &stop).map_err(code)?,
                _ => f64::NAN,
            });
        }
        call.give_f64s(out)
    },
};

/// Soundex codes.  Arrays: characters and lengths of the texts.  Result: four letters (ASCII) a text, zeros without a code.
pub const SOUNDEX: Kernel = Kernel {
    name: "linkage-soundex",
    what: "Soundex codes",
    need: |_, len| {
        let &[a, n] = len else { return Need::default() };
        Need { work: a + 32.0 * n, largest: 12.0 * n, results: 4.0 * n }
    },
    run: |call| {
        let a = texts(call, 0)?;
        let n = a.len();
        let mut out = Vec::new();
        out.try_reserve_exact(4 * n).map_err(|_| MEMORY)?;
        for (k, x) in a.enumerate() {
            tick(k)?;
            let code = x.as_deref().and_then(rl::soundex);
            out.extend_from_slice(code.as_deref().map_or(&[0; 4], |c| c.as_bytes()));
        }
        call.give(Array::U8(out), &[n, 4])
    },
};

/// The model by the EM algorithm.  Arrays: the patterns' digits, a row each, their counts, the levels, a start model or None,
/// for each field 1 if its u stays (uint8).  Numbers: tol, the most steps, 1 if p stays.  Results: the model, [log
/// likelihood, steps, 1 if converged, the last change], the warnings [kind, number] (0 not identifiable, 1 one class, 2 labels
/// exchanged, 3 field never seen).
pub const EM: Kernel = Kernel {
    name: "linkage-em",
    what: "The EM algorithm",
    // (a pattern: code and count 16 bytes, a row 24 in a list that doubles with its vector of 2 bytes a field, two
    // probabilities in a list that doubles; the matrix of the test for flat directions, 2 columns a field)
    need: |_, len| {
        let &[_, n, k, ..] = len else { return Need::default() };
        Need { work: n * (220.0 + 4.0 * k) + 40.0 * (2.0 * k + 2.0) * (2.0 * k + 2.0) + 60_000.0 * k, largest: 48.0 * n, results: 4200.0 * k + 64.0 }
    },
    run: |call| {
        let [tol, max_iter, fix_p] = call.numbers()?;
        let (counts, levels) = patterns(call)?;
        let start = call.f64s_or_none(3)?.map(|x| model(x, &levels)).transpose()?;
        let fix_u = call.u8s(4)?.iter().map(|x| *x != 0).collect();
        let options = EmOptions { tol, max_iter: max_iter as usize, start, fix_p: fix_p != 0.0, fix_u, keep_path: false };
        let r = rl::em(&counts, &options, &stop).map_err(code)?;
        let mut flat = vec![r.model.p];
        r.model.fields.iter().for_each(|f| flat.extend(f.m.iter().chain(&f.u)));
        call.give_f64s(flat)?;
        call.give_f64s(vec![r.log_likelihood, r.iterations as f64, r.converged as u32 as f64, r.change])?;
        let said: Vec<u32> = r.warnings.iter().flat_map(|w| match *w {
            Warning::NotIdentifiable(n) => [0, n as u32],
            Warning::DegenerateClass => [1, 0],
            Warning::LabelSwitching(k) => [2, k as u32],
            Warning::UnobservedField(k) => [3, k as u32],
        }).collect();
        call.give(Array::U32(said), &[r.warnings.len(), 2])
    },
};

/// The shares of the patterns among matches and non-matches.  Arrays: digits, counts, levels, the model.  Results: which
/// patterns have a positive count (their rows, sorted by code, are the order of the others), m, u.
pub const MASSES: Kernel = Kernel {
    name: "linkage-masses",
    what: "The patterns' shares",
    need: |_, len| {
        let &[_, n, k, ..] = len else { return Need::default() };
        Need { work: n * (80.0 + k) + 20_000.0 * k, largest: 24.0 * n, results: n * (16.0 + k) }
    },
    run: |call| {
        let (counts, levels) = patterns(call)?;
        let model = model(call.f64s(3)?, &levels)?;
        let got = rl::estimated_masses(&counts, &model, &stop).map_err(code)?;
        give_masses(call, &got, &levels)
    },
};

fn give_masses(call: &mut Call, got: &[(u64, f64, f64)], levels: &[u32]) -> Result<(), i32> {
    let mut digits = Vec::new();
    digits.try_reserve_exact(got.len() * levels.len()).map_err(|_| MEMORY)?;
    for (k, x) in got.iter().enumerate() {
        tick(k)?;
        let mut code = x.0;
        for l in levels {
            digits.push((code % (*l as u64 + 1)) as u8);
            code /= *l as u64 + 1;
        }
    }
    call.give(Array::U8(digits), &[got.len(), levels.len()])?;
    call.give_f64s(got.iter().map(|x| x.1).collect())?;
    call.give_f64s(got.iter().map(|x| x.2).collect())
}

/// All patterns without missing fields and their probabilities.  Arrays: the model, its levels.  Number: how many there are.
/// Results: their digits, m, u.
pub const SPACE: Kernel = Kernel {
    name: "linkage-space",
    what: "All comparison vectors",
    need: |x, len| {
        let (&[n], &[_, k]) = (x, len) else { return Need::default() };
        Need { work: n * (40.0 + k) + 10_000.0 * k, largest: n * k.max(24.0), results: n * (16.0 + k) }
    },
    run: |call| {
        let levels = levels(call, 1)?;
        let model = model(call.f64s(0)?, &levels)?;
        let got = rl::pattern_space(&model, usize::MAX, &stop).map_err(code)?;
        give_masses(call, &got, &levels)
    },
};

/// Weight and probability of a match of comparison vectors.  Arrays: their digits, the levels, the model.  Results: both.
pub const WEIGHTS: Kernel = Kernel {
    name: "linkage-weights",
    what: "Weights of comparison vectors",
    need: |_, len| {
        let &[d, k, _] = len else { return Need::default() };
        let n = d / k.max(1.0);
        Need { work: 16.0 * n + 10_000.0 * k, largest: 8.0 * n, results: 16.0 * n }
    },
    run: |call| {
        let (digits, levels) = (call.u8s(0)?, levels(call, 1)?);
        let model = model(call.f64s(2)?, &levels)?;
        model.check().map_err(code)?;
        let n = digits.len() / levels.len().max(1);
        let (mut w, mut p) = (Vec::new(), Vec::new());
        w.try_reserve_exact(n).and_then(|()| p.try_reserve_exact(n)).map_err(|_| MEMORY)?;
        for (k, d) in digits.chunks_exact(levels.len()).enumerate() {
            tick(k)?;
            let s = model.score(&vector(d)).map_err(code)?;
            w.push(s.weight);
            p.push(s.posterior);
        }
        call.give_f64s(w)?;
        call.give_f64s(p)
    },
};

/// The rule at given error rates.  Arrays: m, u.  Numbers: mu, lambda, 1 to split the patterns at the borders.  Results: the
/// probabilities of link, review and non-link, a row a pattern; [P(link | U), P(non-link | M), P(review | M), P(review | U),
/// least weight of a link, largest weight of a non-link (NaN: none), 1 if no review was needed].
pub const RULE: Kernel = Kernel {
    name: "linkage-rule",
    what: "The decision rule",
    // (the masses again, their order in a list that doubles, two shares, the rows twice)
    need: |_, len| {
        let &[n, _] = len else { return Need::default() };
        Need { work: 112.0 * n, largest: 24.0 * n, results: 24.0 * n + 56.0 }
    },
    run: |call| {
        let [mu, lambda, randomised] = call.numbers()?;
        let (m, u) = (call.f64s(0)?, call.f64s(1)?);
        let r = rl::decision_rule(&m, &u, mu, lambda, randomised != 0.0, &stop).map_err(code)?;
        call.give(Array::F64(r.actions.concat()), &[m.len(), 3])?;
        let or_nan = |x: Option<f64>| x.unwrap_or(f64::NAN);
        call.give_f64s(vec![r.false_links, r.missed, r.review_m, r.review_u, or_nan(r.upper), or_nan(r.lower), r.overlap as u32 as f64])
    },
};

/// One-to-one pairs of largest total weight.  Arrays: i, j, weights.  Numbers: the least weight, at most how many different i
/// and j there are.  Results: i, j, weights; [total, bound of its distance from the largest, the scale of the duals]; the
/// records i and their duals, the records j and theirs.
pub const ASSIGN: Kernel = Kernel {
    name: "linkage-assign",
    what: "One-to-one assignment",
    // (a pair: 16 bytes given, 16 kept, 16 to look for doubles, 8 for the records' numbers, 16 as an edge, 48 in the heap,
    // which doubles; a record: 184 bytes of lists, of which those of one search double, and 40 of results)
    need: |x, len| {
        let (&[_, r, c], &[n, ..]) = (x, len) else { return Need::default() };
        let all = r.min(n) + c.min(n);
        Need { work: 120.0 * n + 224.0 * all, largest: 32.0 * n, results: 28.0 * all }
    },
    run: |call| {
        let [least, _, _] = call.numbers()?;
        let pairs = scored(call)?;
        let r = rl::one_to_one(&pairs, least, &stop).map_err(code)?;
        drop(pairs);
        give_scored(call, &r.pairs)?;
        call.give_f64s(vec![r.total, r.gap_bound, r.scale as f64])?;
        for d in [r.left_duals, r.right_duals] {
            call.give(Array::U32(d.iter().map(|x| x.0).collect()), &[d.len()])?;
            // (at most 2^50: exact)
            call.give_f64s(d.iter().map(|x| x.1 as f64).collect())?;
        }
        Ok(())
    },
};

/// The heaviest pairs first.  Arrays: i, j, weights.  Numbers: the least weight, 1 for one table, at most how many different
/// i and j there are.  Results: i, j, weights.
pub const GREEDY: Kernel = Kernel {
    name: "linkage-greedy",
    what: "Greedy assignment",
    // (a pair: 16 bytes three times; a table of the records used, 8 bytes each)
    need: |x, len| {
        let (&[_, _, r, c], &[n, ..]) = (x, len) else { return Need::default() };
        Need { work: 64.0 * n + 40.0 * (r.min(n) + c.min(n)), largest: 24.0 * n, results: 16.0 * n }
    },
    run: |call| {
        let [least, one, _, _] = call.numbers()?;
        let pairs = scored(call)?;
        let got = rl::greedy(&pairs, least, one != 0.0, &stop).map_err(code)?;
        give_scored(call, &got)
    },
};

/// Connected components.  Arrays: i, j, weights.  Numbers: rows of the first table, of the second (negative: one table), the
/// least weight.  Results: the cluster of each record of either table, the clusters' sizes, [how many are not a pair or a
/// single record].
pub const CLUSTERS: Kernel = Kernel {
    name: "linkage-clusters",
    what: "Clusters of records",
    // (a pair 16 bytes, and 16 to look for doubles; a record: 4 for its parent, 8 for its label, sizes (4) and sides (8) in
    // lists that double, 4 for the sorted sizes)
    need: |x, len| {
        let (&[a, b, _], &[n, ..]) = (x, len) else { return Need::default() };
        let rows = a + b.max(0.0);
        Need { work: 32.0 * n + 80.0 * rows, largest: (16.0 * n).max(16.0 * rows), results: 8.0 * rows + 8.0 }
    },
    run: |call| {
        let [a, b, least] = call.numbers()?;
        let pairs = scored(call)?;
        let c = rl::clusters(a as usize, (b >= 0.0).then_some(b as usize), &pairs, least, &stop).map_err(code)?;
        for v in [c.left, c.right, c.sizes] {
            let n = v.len();
            call.give(Array::U32(v), &[n])?;
        }
        call.give_f64s(vec![c.not_one_to_one as f64])
    },
};

/// Predicted pairs against the truth.  Arrays: i, j, weights, i and j of the true pairs.  Numbers: the threshold, 1 for every
/// weight as threshold instead.  Results: thresholds, true pairs found, pairs predicted, and the place of the largest F
/// (none: an empty array).
pub const EVALUATE: Kernel = Kernel {
    name: "linkage-evaluate",
    what: "Precision and recall",
    // (a pair 16 bytes, 16 to look for doubles or as (weight, true), three results; a true pair 8 bytes twice)
    need: |_, len| {
        let &[n, _, _, m, _] = len else { return Need::default() };
        Need { work: 64.0 * n + 16.0 * m, largest: (16.0 * n).max(8.0 * m), results: 24.0 * n + 32.0 }
    },
    run: |call| {
        let [threshold, every] = call.numbers()?;
        let pairs = scored(call)?;
        let truth = pairs_at(call, 3)?;
        let rows = if every != 0.0 { pairs.len() } else { 1 };
        let mut out = [Vec::new(), Vec::new(), Vec::new()];
        for v in &mut out {
            v.try_reserve_exact(rows).map_err(|_| MEMORY)?;
        }
        let mut best: Option<(rl::Evaluation, usize)> = None;
        let mut take = |e: rl::Evaluation| {
            let k = out[0].len();
            if best.is_none_or(|(b, _)| rl::best_f(&[b, e]) == Some(e)) {
                best = Some((e, k));
            }
            for (v, x) in out.iter_mut().zip([e.threshold, e.true_positives as f64, (e.true_positives + e.false_positives) as f64]) {
                v.push(x);
            }
        };
        if every != 0.0 {
            rl::for_each_threshold(&pairs, &truth, &stop, take).map_err(code)?;
        } else {
            take(rl::evaluate(&pairs, &truth, threshold, &stop).map_err(code)?);
        }
        for v in out {
            call.give_f64s(v)?;
        }
        call.give_u32s(best.iter().map(|b| b.1).collect())
    },
};

/// How many true pairs a list has.  Arrays: i and j of the pairs, i and j of the true ones.  Numbers: rows of the tables, the
/// second negative for one table.  Result: [their number].
pub const FOUND: Kernel = Kernel {
    name: "linkage-found",
    what: "Pairs found by blocking",
    need: |_, len| {
        let &[n, _, m, _] = len else { return Need::default() };
        Need { work: 16.0 * (n + m), largest: 8.0 * n.max(m), results: 8.0 }
    },
    run: |call| {
        let [a, b] = call.numbers()?;
        let (pairs, truth) = (pairs_at(call, 0)?, pairs_at(call, 2)?);
        let s = rl::blocking_stats(a as usize, (b >= 0.0).then_some(b as usize), &pairs, Some(&truth), &stop).map_err(code)?;
        call.give_f64s(vec![s.found.map_or(0, |f| f.0) as f64])
    },
};

/// The probability of each level for a random pair of entries of a column.  Arrays: tables of one column, the field (10) or
/// None for equality only.  Numbers: rows, sizes.  Result: a row for each numerator and, last, the denominator, as four
/// uint32, the lowest first.
pub const CHANCES: Kernel = Kernel {
    name: "linkage-chances",
    what: "Levels of random pairs",
    // (for each table: a table of its values (16 + 4 bytes, 24 with their rounding), their rows and counts (4 and 16) in lists
    // that double; the values again as a table; and comparing these)
    need: |x, len| {
        let (&[a, b, ..], true) = (x, x.len() >= 2 + SIZES && len.len() >= 9) else { return Need::default() };
        let (n, m, sizes) = (a, if b < 0.0 { a } else { b }, &x[2..2 + SIZES]);
        let twice = if b < 0.0 { 2.0 } else { 1.0 };
        Need {
            work: 2.0 * twice * of_tables(len) + 180.0 * (n + m) + twice * of_fields(n, m, sizes) + 65_536.0,
            largest: largest(n, m, sizes).max(60.0 * n.max(m)),
            results: 16.0 * 257.0,
        }
    },
    run: |call| {
        let [a, b, ..] = call.numbers::<{ 2 + SIZES }>()?;
        let spec = call.f64s_or_none(10)?.map(fields).transpose()?;
        let (a, b) = tables(call, a, b)?;
        let (a, b) = (&a.columns()[0], b.as_ref().map(|b| &b.columns()[0]));
        let got = match spec.as_deref() {
            None => vec![rl::random_agreement(a, b, &stop).map_err(code)?],
            Some([f]) => rl::random_levels(a, b, &f.comparator, u64::MAX, &stop).map_err(code)?,
            _ => return Err(HOST),
        };
        let last = got.first().map(|g| g.denominator);
        let limbs: Vec<u32> = got.iter().map(|g| g.numerator).chain(last).flat_map(|x| [0, 32, 64, 96].map(|s| (x >> s) as u32)).collect();
        let rows = limbs.len() / 4;
        call.give(Array::U32(limbs), &[rows, 4])
    },
};
