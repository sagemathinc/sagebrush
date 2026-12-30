//! The validated problem: options as sorted item lists, and the classes of
//! equal options.

use crate::{copied, filled, room, touched, Error, Gate};

/// An exact cover problem, checked once and never changed.
///
/// Items `0..primary` are primary (covered exactly once), items
/// `primary..primary + secondary` secondary (covered at most once). Options
/// are numbered from 0 in the order given.
#[derive(Clone, Debug)]
pub struct Problem {
    pub(crate) primary: usize,
    pub(crate) items: usize,
    /// option o holds entry[start[o]..start[o + 1]], ascending
    pub(crate) start: Vec<u32>,
    pub(crate) entry: Vec<u32>,
    /// for the first option of each class of equal options the size of the
    /// class, 0 for the others and for options without a primary item
    pub(crate) copies: Vec<u32>,
    /// whether no class has two options
    pub(crate) distinct: bool,
    /// a hash of all of the above, to notice a cursor of another problem
    pub(crate) mark: u64,
}

const NONE: u32 = u32::MAX;

impl Problem {
    /// The bound, in 32-bit words, on the memory that a problem with this
    /// many items, options and entries (the sum of the options' lengths) uses
    /// in any call, its own storage included and a page's solutions excluded.
    /// None if it is too large to number.
    pub fn memory_words(primary: u32, secondary: u32, options: u64, entries: u64) -> Option<u64> {
        let items = u64::from(primary) + u64::from(secondary);
        let nodes = items.checked_add(entries)?.checked_add(1)?;
        if nodes >= u64::from(NONE) || options >= u64::from(NONE) {
            return None;
        }
        Some(5 * entries + 4 * options + 10 * items + 64) // each term below 2^36
    }

    /// Checks and stores a problem. `memory_limit` is in 32-bit words and is
    /// compared with [`Problem::memory_words`] before anything is allocated.
    /// An empty option and equal options are allowed; see SPEC.md.
    pub fn new<R: AsRef<[u32]>>(
        primary: u32,
        secondary: u32,
        options: &[R],
        memory_limit: u64,
        cancel: &mut dyn FnMut() -> bool,
    ) -> Result<Problem, Error> {
        let gate = &mut Gate::new(cancel)?;
        // the number of options first: there may be very many empty ones
        Self::memory_words(primary, secondary, options.len() as u64, 0).ok_or(Error::TooLarge)?;
        let mut entries = 0u64;
        for o in options {
            entries = entries.saturating_add(o.as_ref().len() as u64);
            touched();
            gate.spend(1)?;
        }
        let needed = Self::memory_words(primary, secondary, options.len() as u64, entries).ok_or(Error::TooLarge)?;
        if needed > memory_limit {
            return Err(Error::MemoryLimit { needed, limit: memory_limit });
        }
        // everything is below 2^32 - 1 from here on, so u32 and usize agree
        let (primary, items) = (primary as usize, primary as usize + secondary as usize);
        let (rows, entries) = (options.len(), entries as usize);

        // validate and copy, and count how many options hold each item
        let mut last = filled(items, NONE, gate)?;
        let mut bucket = filled(items + 1, 0u32, gate)?;
        let mut start = room(rows + 1)?;
        start.push(0u32);
        let mut entry = room(entries)?;
        for (o, option) in options.iter().enumerate() {
            let option = option.as_ref();
            if option.len() > entries - entry.len() {
                return Err(Error::TooLarge); // an AsRef that changed its answer
            }
            for &item in option {
                let i = item as usize;
                if i >= items {
                    return Err(Error::ItemOutOfRange { option: o, item });
                }
                if last[i] == o as u32 {
                    return Err(Error::RepeatedItem { option: o, item });
                }
                last[i] = o as u32;
                bucket[i] += 1;
                entry.push(item);
                touched();
                gate.spend(1)?;
            }
            start.push(entry.len() as u32);
            touched();
            gate.spend(1)?;
        }
        drop(last);
        let total = entry.len();

        // list the options of each item, ascending: bucket[i] becomes the end
        // of item i's part of `holder`, then, filling backwards, its start
        let mut sum = 0u32;
        for b in &mut bucket {
            sum += *b;
            *b = sum;
            touched();
            gate.spend(1)?;
        }
        let mut holder = filled(total, 0u32, gate)?;
        for o in (0..rows).rev() {
            for &item in &entry[start[o] as usize..start[o + 1] as usize] {
                let b = &mut bucket[item as usize];
                *b -= 1;
                holder[*b as usize] = o as u32;
                touched();
                gate.spend(1)?;
            }
            touched();
            gate.spend(1)?;
        }

        // go through the items in ascending order: this writes every option
        // again, sorted, and splits the options into classes that agree on
        // the items so far
        let mut fill = copied(&start[..rows], gate)?;
        let mut class = filled(rows, 0u32, gate)?;
        // for each class: the last item that split it, and the class it made
        let mut split = room(total + 1)?;
        split.push((NONE, 0u32));
        for i in 0..items {
            for &o in &holder[bucket[i] as usize..bucket[i + 1] as usize] {
                let o = o as usize;
                entry[fill[o] as usize] = i as u32;
                fill[o] += 1;
                let old = class[o] as usize;
                if split[old].0 != i as u32 {
                    split[old] = (i as u32, split.len() as u32);
                    split.push((NONE, 0));
                }
                class[o] = split[old].1;
                touched();
                gate.spend(1)?;
            }
            touched();
            gate.spend(1)?;
        }

        // count the classes at their first options
        let mut copies = filled(rows, 0u32, gate)?;
        let mut first = split;
        for x in &mut first {
            x.0 = NONE;
            touched();
            gate.spend(1)?;
        }
        let mut distinct = true;
        let mut mark = 0xcbf2_9ce4_8422_2325u64;
        let mut mix = |w: u32| mark = (mark ^ u64::from(w)).wrapping_mul(0x0000_0100_0000_01b3);
        mix(primary as u32);
        mix((items - primary) as u32);
        mix(rows as u32);
        for o in 0..rows {
            let option = &entry[start[o] as usize..start[o + 1] as usize];
            mix(option.len() as u32);
            touched();
            gate.spend(1)?;
            gate.spend(option.len() as u64)?;
            for &i in option {
                touched();
                mix(i);
            }
            if option.first().is_some_and(|&i| (i as usize) < primary) {
                let f = &mut first[class[o] as usize].0;
                if *f == NONE {
                    *f = o as u32;
                }
                distinct &= *f == o as u32;
                copies[*f as usize] += 1;
            }
        }
        Ok(Problem { primary, items, start, entry, copies, distinct, mark })
    }

    /// The number of options, those that no solution can use included.
    pub fn options(&self) -> usize {
        self.copies.len()
    }

    /// Option o as an ascending list of items; None if there is no option o.
    pub fn option(&self, o: usize) -> Option<&[u32]> {
        (o < self.options()).then(|| self.row(o))
    }

    pub(crate) fn row(&self, o: usize) -> &[u32] {
        &self.entry[self.start[o] as usize..self.start[o + 1] as usize]
    }

    /// Whether option o has a primary item (otherwise no solution uses it).
    pub(crate) fn usable(&self, o: usize) -> bool {
        self.row(o).first().is_some_and(|&i| (i as usize) < self.primary)
    }
}
