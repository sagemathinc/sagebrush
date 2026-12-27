//! The memory the datasets are in: one region of the module's memory, grown
//! a page at a time at its end and compacted when its free words are in
//! pieces, so that whether a dataset fits depends on the live datasets'
//! sizes alone, not on what was made and released before.
//!
//! The region is words of 8 bytes.  The datasets' blocks fill it from the
//! front (up to `top`), and a table of them ([`Block`], [`ENTRY`] words each,
//! the newest first) ends where the region ends, so the table's own memory
//! is counted with the blocks'.  Between the two is the gap.
//!
//! A new block goes in the gap; else in a released block's place, if that is
//! not much too large; else the region grows; else (or if at least a quarter
//! of it is dead: then what moves pays for itself) the live blocks move
//! together, and the region grows by what is still missing.
//!
//! What fits: with L the sum of the live blocks' words, k their number and w
//! the new one's, compacting leaves a gap of C - L - ENTRY k words of the
//! region's C.  So the new block is refused only if L + w + ENTRY (k + 1) >
//! C + the words the region may still grow by, that is, if a new instance
//! under the same bound couldn't hold these datasets either.  Nothing else in
//! the module grows its memory (wasm.rs keeps the heap to the pages the module
//! starts with), and nothing here allocates.

use crate::work::{tick, STRIDE};

/// The words of a table entry.
pub const ENTRY: usize = std::mem::size_of::<Block>() / 8;
/// The words of a page (64 KiB).
pub const PAGE_WORDS: usize = 8192;
/// (4 GiB, the most a region can have)
const MOST_WORDS: u64 = 1 << 29;

/// A dataset's entry in the table: n samples of f features, its outputs, and
/// where its buffers are: X (float32), y (float64) and the mask (bytes, when
/// it has one), each from a word's start.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Block {
    pub handle: u32,
    pub n: u32,
    pub f: u32,
    pub outputs: u32,
    /// its first word
    at: u32,
    /// its words (as many as it needs, or more in a released block's place) << 3, and the flags
    room: u32,
}

const MASKED: u32 = 1;
const SEALED: u32 = 2;
const LIVE: u32 = 4;

impl Block {
    /// A dataset's block, not yet placed, or None when no region can hold it.
    pub fn new(handle: u32, n: u32, f: u32, outputs: u32, masked: bool) -> Option<Block> {
        let b = Block { handle, n, f, outputs, at: 0, room: LIVE | if masked { MASKED } else { 0 } };
        // (each product is below 2^64, and so is a sum of terms below 2^30)
        let parts = [(n as u64 * f as u64).div_ceil(2), n as u64 * outputs as u64, if masked { (f as u64).div_ceil(8) } else { 0 }];
        (parts.iter().all(|&p| p < MOST_WORDS) && parts.iter().sum::<u64>() < MOST_WORDS).then_some(b)
    }

    pub fn masked(&self) -> bool {
        self.room & MASKED != 0
    }
    pub fn sealed(&self) -> bool {
        self.room & SEALED != 0
    }
    fn live(&self) -> bool {
        self.room & LIVE != 0
    }
    fn len(&self) -> usize {
        (self.room >> 3) as usize
    }
    fn set_len(&mut self, len: usize) {
        self.room = (len as u32) << 3 | self.room & 7;
    }

    /// The elements of X and y.
    fn sizes(&self) -> (usize, usize) {
        (self.n as usize * self.f as usize, self.n as usize * self.outputs as usize)
    }
    /// The words its buffers need.
    pub fn need(&self) -> usize {
        let (x, y) = self.sizes();
        x.div_ceil(2) + y + if self.masked() { (self.f as usize).div_ceil(8) } else { 0 }
    }
}

/// A dataset's buffers.
pub struct Buffers<'a> {
    pub x: &'a mut [f32],
    pub y: &'a mut [f64],
    pub mask: Option<&'a mut [u8]>,
}

pub struct Region {
    space: Space,
    /// the end of the last block
    top: usize,
    /// the table's entries, those of released blocks included
    count: usize,
    /// the live ones
    live: usize,
    /// the words these need
    words: usize,
}

impl Region {
    pub const fn new() -> Region {
        Region { space: Space::new(), top: 0, count: 0, live: 0, words: 0 }
    }

    /// From now on the region may grow by at most `pages`.
    pub fn begin(&mut self, pages: usize) {
        self.space.limit = self.space.pages().saturating_add(pages);
    }

    /// The words the live datasets' buffers need.
    pub fn live_words(&self) -> usize {
        self.words
    }

    fn gap(&self) -> usize {
        self.space.words - self.top - self.count * ENTRY
    }
    /// The gap that compacting leaves.
    fn free(&self) -> usize {
        self.space.words - self.words - self.live * ENTRY
    }

    /// Place a new block; its handle is above every other's.  Err: the pages
    /// the region would have had to grow by.
    pub fn add(&mut self, mut b: Block) -> Result<(), usize> {
        let need = b.need();
        if self.gap() < need + ENTRY {
            if let Some(i) = self.place(need) {
                let table = self.table();
                (b.at, b.room) = (table[i].at, b.room & 7);
                b.set_len(table[i].len());
                table.copy_within(0..i, 1);
                table[0] = b;
                self.live += 1;
                self.words += need;
                return Ok(());
            }
            self.make_room(need + ENTRY)?;
        }
        b.at = self.top as u32;
        b.set_len(need);
        self.top += need;
        self.count += 1;
        self.table()[0] = b;
        self.live += 1;
        self.words += need;
        Ok(())
    }

    /// The smallest released block that `need` words fit in, at most twice as large.
    fn place(&mut self, need: usize) -> Option<usize> {
        if self.count == self.live {
            return None;
        }
        let fits = |b: &Block| !b.live() && b.len() >= need && b.len() <= 2 * need;
        self.table().iter().enumerate().filter(|(_, b)| fits(b)).min_by_key(|(_, b)| b.len()).map(|(i, _)| i)
    }

    /// Make the gap at least `ask` words.
    fn make_room(&mut self, ask: usize) -> Result<(), usize> {
        let (gap, free) = (self.gap(), self.free());
        if (free - gap) * 4 < self.space.words && self.grow((ask - gap).div_ceil(PAGE_WORDS)) {
            return Ok(());
        }
        let least = ask.saturating_sub(free).div_ceil(PAGE_WORDS);
        if !self.grow(least) {
            return Err(least);
        }
        self.compact();
        Ok(())
    }

    fn grow(&mut self, pages: usize) -> bool {
        let before = self.space.words;
        if pages == 0 {
            return true;
        }
        if !self.space.grow(pages) {
            return false;
        }
        // (the table ends where the region ends)
        let size = self.count * ENTRY;
        self.space.shift(before - size, self.space.words - size, size);
        true
    }

    /// Move the live blocks together, in the order they are in, each trimmed to what it needs.
    fn compact(&mut self) {
        let table = self.table();
        // the live entries to the table's end
        let mut to = table.len();
        for i in (0..table.len()).rev() {
            if table[i].live() {
                to -= 1;
                table[to] = table[i];
            }
        }
        self.count -= to;
        self.table().sort_unstable_by_key(|b| b.at);
        let mut top = 0;
        for i in 0..self.count {
            let b = &mut self.table()[i];
            let (from, need) = (b.at as usize, b.need());
            b.at = top as u32;
            b.set_len(need);
            if from != top {
                for lo in (0..need).step_by(STRIDE as usize) {
                    let some = (need - lo).min(STRIDE as usize);
                    self.space.shift(from + lo, top + lo, some);
                    tick(some as u64);
                }
            }
            top += need;
        }
        self.top = top;
        self.table().sort_unstable_by_key(|b| std::cmp::Reverse(b.handle));
    }

    /// Release a dataset: whether it existed.
    pub fn release(&mut self, handle: u32) -> bool {
        let Some(i) = self.find(handle) else { return false };
        let b = &mut self.table()[i];
        b.room &= !LIVE;
        let (at, need, last) = (b.at as usize, b.need(), b.at as usize + b.len());
        self.live -= 1;
        self.words -= need;
        if self.live == 0 {
            (self.top, self.count) = (0, 0);
            return true;
        }
        if last == self.top {
            self.top = at;
            self.table()[i].set_len(0);
        }
        // (an entry that names no words is of no use: those at the table's front go)
        while !self.table()[0].live() && self.table()[0].len() == 0 {
            self.count -= 1;
        }
        true
    }

    fn find(&mut self, handle: u32) -> Option<usize> {
        let table = self.table();
        let i = table.binary_search_by(|b| handle.cmp(&b.handle)).ok()?;
        table[i].live().then_some(i)
    }

    /// A live dataset's entry.
    pub fn get(&mut self, handle: u32) -> Option<Block> {
        self.find(handle).map(|i| self.table()[i])
    }

    pub fn seal(&mut self, handle: u32) {
        if let Some(i) = self.find(handle) {
            self.table()[i].room |= SEALED;
        }
    }

    /// A live dataset's buffers.
    // SAFETY: a live block's words, from `at` for need() words, are the region's, below `top`, no
    // other block's and not the table's; within them the three buffers follow one another, each
    // whole in its own words (x.div_ceil(2), y, f.div_ceil(8)), so they don't overlap.  Every bit
    // pattern is an f32, an f64 and a u8, a word's alignment is enough for each, and the
    // borrow of the region keeps it from growing or moving a block meanwhile.
    #[allow(unsafe_code)]
    pub fn buffers(&mut self, handle: u32) -> Option<Buffers<'_>> {
        let b = self.get(handle)?;
        let (x, y) = b.sizes();
        let at = b.at as usize;
        let (py, pm) = (at + x.div_ceil(2), at + x.div_ceil(2) + y);
        Some(unsafe {
            Buffers {
                x: std::slice::from_raw_parts_mut(self.space.at(at).cast::<f32>(), x),
                y: std::slice::from_raw_parts_mut(self.space.at(py).cast::<f64>(), y),
                mask: b.masked().then(|| std::slice::from_raw_parts_mut(self.space.at(pm).cast::<u8>(), b.f as usize)),
            }
        })
    }

    // SAFETY: the table's `count` entries are the region's last count * ENTRY words, above `top`
    // (add makes room before it counts one), Block is ENTRY words of u32s (any bit pattern is one),
    // and the borrow of the region keeps it from growing meanwhile.
    #[allow(unsafe_code)]
    fn table(&mut self) -> &mut [Block] {
        if self.count == 0 {
            return &mut [];
        }
        unsafe { std::slice::from_raw_parts_mut(self.space.at(self.space.words - self.count * ENTRY).cast::<Block>(), self.count) }
    }
}

/// The region's words: the module's memory after the pages it starts with.
#[cfg(target_arch = "wasm32")]
struct Space {
    base: usize,
    words: usize,
    /// the most pages the module's memory may have
    limit: usize,
}

#[cfg(target_arch = "wasm32")]
impl Space {
    const fn new() -> Space {
        Space { base: 0, words: 0, limit: 0 }
    }

    fn pages(&self) -> usize {
        std::arch::wasm32::memory_size(0)
    }

    /// Grow by `pages`, or not at all.
    fn grow(&mut self, pages: usize) -> bool {
        let now = self.pages();
        // (never the address space's last page: the address after a buffer may not wrap to 0)
        if now.saturating_add(pages) > self.limit.min(65535) || (self.words > 0 && self.base + self.words * 8 != now * PAGE_WORDS * 8) {
            return false;
        }
        if std::arch::wasm32::memory_grow(0, pages) == usize::MAX {
            return false;
        }
        if self.words == 0 {
            self.base = now * PAGE_WORDS * 8;
        }
        self.words += pages * PAGE_WORDS;
        true
    }

    fn at(&mut self, word: usize) -> *mut u64 {
        std::ptr::with_exposed_provenance_mut(self.base + word * 8)
    }
}

/// (for the native tests: a vector, with a number of pages as its memory)
#[cfg(not(target_arch = "wasm32"))]
struct Space {
    store: Vec<u64>,
    words: usize,
    limit: usize,
}

#[cfg(not(target_arch = "wasm32"))]
impl Space {
    const fn new() -> Space {
        Space { store: Vec::new(), words: 0, limit: usize::MAX }
    }

    fn pages(&self) -> usize {
        self.words / PAGE_WORDS
    }

    fn grow(&mut self, pages: usize) -> bool {
        let words = pages.saturating_mul(PAGE_WORDS);
        if self.pages().saturating_add(pages) > self.limit || self.store.try_reserve_exact(words).is_err() {
            return false;
        }
        self.words += words;
        self.store.resize(self.words, 0);
        true
    }

    fn at(&mut self, word: usize) -> *mut u64 {
        self.store[word..].as_mut_ptr()
    }
}

impl Space {
    /// Copy `len` words from word `from` to word `to` (they may overlap).
    // SAFETY: both ranges are the region's (checked), initialized words, and no reference into
    // the region is live beside this one; ptr::copy allows an overlap.
    #[allow(unsafe_code)]
    fn shift(&mut self, from: usize, to: usize, len: usize) {
        assert!(from.max(to) + len <= self.words);
        if len > 0 {
            let (a, b) = (self.at(from).cast_const(), self.at(to));
            unsafe { std::ptr::copy(a, b, len) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The pages a new region needs for blocks of these words.
    fn pages(blocks: &[usize]) -> usize {
        blocks.iter().map(|w| w + ENTRY).sum::<usize>().div_ceil(PAGE_WORDS)
    }

    struct Rng(u64);
    impl Rng {
        fn below(&mut self, n: u64) -> u64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (self.0 >> 33) % n
        }
    }

    /// Every element of a dataset is of its handle, so a block that moved wrongly, or was written over, shows.
    fn fill(r: &mut Region, h: u32) {
        let b = r.buffers(h).unwrap();
        b.x.iter_mut().enumerate().for_each(|(i, v)| *v = (h % 4096 * 1024 + i as u32 % 1024) as f32);
        b.y.iter_mut().enumerate().for_each(|(i, v)| *v = -(h as f64) - i as f64);
        if let Some(m) = b.mask {
            m.fill(h as u8);
        }
    }
    fn whole(r: &mut Region, h: u32) -> bool {
        let Some(b) = r.buffers(h) else { return false };
        b.x.iter().enumerate().all(|(i, &v)| v == (h % 4096 * 1024 + i as u32 % 1024) as f32)
            && b.y.iter().enumerate().all(|(i, &v)| v == -(h as f64) - i as f64)
            && b.mask.is_none_or(|m| m.iter().all(|&v| v == h as u8))
    }

    #[test]
    fn what_fits_a_new_region_fits_after_any_history_and_nothing_live_is_touched() {
        let _g = crate::work::tests_serial();
        let mut refused = [0; 3];
        for seed in 0..30 {
            let mut g = Rng(seed);
            let (largest, most) = [(100, 4), (600, 12), (6000, 60)][seed as usize % 3];
            let bound = 2 + g.below(most) as usize;
            let (mut r, mut live, mut next) = (Region::new(), Vec::<Block>::new(), 0);
            for _ in 0..600 {
                if g.below(5) < 2 && !live.is_empty() {
                    let gone = live.remove(g.below(live.len() as u64) as usize);
                    assert!(r.release(gone.handle) && !r.release(gone.handle) && r.get(gone.handle).is_none());
                } else {
                    next += 1;
                    let b = Block::new(next, 1 + g.below(largest) as u32, 1 + g.below(30) as u32, 1 + g.below(3) as u32, g.below(2) == 0).unwrap();
                    let mut all: Vec<usize> = live.iter().map(Block::need).collect();
                    all.push(b.need());
                    r.begin(bound - r.space.pages());
                    match r.add(b) {
                        Ok(()) => {
                            assert!(pages(&all) <= bound);
                            fill(&mut r, next);
                            live.push(b);
                        }
                        Err(more) => {
                            assert!(pages(&all) > bound);
                            assert_eq!(r.space.pages() + more, pages(&all));
                            refused[seed as usize % 3] += 1;
                        }
                    }
                }
                assert!(r.space.pages() <= bound);
                assert_eq!(r.live_words(), live.iter().map(Block::need).sum::<usize>());
                for b in &live {
                    assert!(whole(&mut r, b.handle), "seed {seed}: dataset {}", b.handle);
                }
                if g.below(100) == 0 {
                    live.drain(..).for_each(|b| assert!(r.release(b.handle)));
                }
            }
        }
        assert!(refused.iter().all(|&k| k > 20), "{refused:?}");
    }

    #[test]
    fn datasets_released_in_any_order_leave_room_without_moving_much() {
        let _g = crate::work::tests_serial();
        sagebrush_interrupt::hooks::reset();
        // a large dataset stays, small ones of one size come and go beside it, in a region with no more pages
        let mut r = Region::new();
        r.add(Block::new(1, 1, 1, 1, false).unwrap()).unwrap();
        r.add(Block::new(2, 100_000, 20, 1, false).unwrap()).unwrap();
        for h in 3..13 {
            r.add(Block::new(h, 1000, 20, 1, false).unwrap()).unwrap();
        }
        r.begin(0);
        let before = sagebrush_interrupt::hooks::total();
        for h in 13..5013 {
            assert!(r.release(h - 10));
            r.add(Block::new(h, 1000, 20, 1, false).unwrap()).unwrap();
        }
        // (compacting once is some 270 polls)
        let polls = sagebrush_interrupt::hooks::total() - before;
        assert!(polls < 1000, "{polls}");
    }

    #[test]
    fn a_dataset_no_region_can_hold_has_no_block() {
        assert!(Block::new(1, u32::MAX, u32::MAX, u32::MAX, true).is_none());
        assert!(Block::new(1, 1 << 29, 1, 1, false).is_none());
        assert!(Block::new(1, 1 << 28, 1, 1, false).is_some());
    }
}
