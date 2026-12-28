//! Sparse lines (columns or rows) in one arena; a line that outgrows its place moves to the end.

use crate::{Error, Ticker};

#[derive(Debug, Clone, Default)]
pub(crate) struct Lines {
    start: Vec<usize>,
    len: Vec<u32>,
    cap: Vec<u32>,
    idx: Vec<u32>,
    val: Vec<f64>,
    live: usize,
}

impl Lines {
    pub fn with_capacity(lines: usize, entries: usize) -> Self {
        Lines {
            start: Vec::with_capacity(lines),
            len: Vec::with_capacity(lines),
            cap: Vec::with_capacity(lines),
            idx: Vec::with_capacity(entries),
            val: Vec::with_capacity(entries),
            live: 0,
        }
    }

    /// `n` lines with room for `counts[k]` entries each.
    pub fn with_counts(counts: &[u32]) -> Self {
        let total = counts.iter().map(|&c| c as usize).sum();
        let mut start = Vec::with_capacity(counts.len());
        let mut at = 0usize;
        for &c in counts {
            start.push(at);
            at += c as usize;
        }
        Lines { start, len: vec![0; counts.len()], cap: counts.to_vec(), idx: vec![0; total], val: vec![0.0; total], live: 0 }
    }

    pub fn add_line(&mut self, entries: impl Iterator<Item = (u32, f64)>) {
        let at = self.idx.len();
        for (i, v) in entries {
            self.idx.push(i);
            self.val.push(v);
        }
        let n = self.idx.len() - at;
        self.start.push(at);
        self.len.push(n as u32);
        self.cap.push(n as u32);
        self.live += n;
    }

    pub fn lines(&self) -> usize {
        self.start.len()
    }
    /// Entries in all lines.
    pub fn live(&self) -> usize {
        self.live
    }
    #[inline]
    pub fn len(&self, k: usize) -> usize {
        self.len[k] as usize
    }
    #[inline]
    pub fn idx(&self, k: usize) -> &[u32] {
        let s = self.start[k];
        &self.idx[s..s + self.len[k] as usize]
    }
    #[inline]
    pub fn iter(&self, k: usize) -> impl Iterator<Item = (u32, f64)> + '_ {
        let s = self.start[k];
        let e = s + self.len[k] as usize;
        self.idx[s..e].iter().copied().zip(self.val[s..e].iter().copied())
    }

    pub fn push(&mut self, k: usize, i: u32, v: f64) {
        let (s, n) = (self.start[k], self.len[k] as usize);
        if n == self.cap[k] as usize {
            let cap = 2 * n + 4;
            let at = self.idx.len();
            self.idx.reserve(cap);
            self.val.reserve(cap);
            self.idx.extend_from_within(s..s + n);
            self.val.extend_from_within(s..s + n);
            self.idx.resize(at + cap, 0);
            self.val.resize(at + cap, 0.0);
            self.start[k] = at;
            self.cap[k] = cap as u32;
        }
        let at = self.start[k] + n;
        self.idx[at] = i;
        self.val[at] = v;
        self.len[k] += 1;
        self.live += 1;
    }

    /// Removes entry `i` of line `k`, if it is there.
    pub fn remove(&mut self, k: usize, i: u32) {
        if let Some(q) = self.idx(k).iter().position(|&x| x == i) {
            let s = self.start[k];
            let last = s + self.len[k] as usize - 1;
            self.idx.swap(s + q, last);
            self.val.swap(s + q, last);
            self.len[k] -= 1;
            self.live -= 1;
        }
    }

    pub fn clear(&mut self, k: usize) {
        self.live -= self.len[k] as usize;
        self.len[k] = 0;
    }

    /// The same lines without gaps.
    pub fn compact(&self) -> Self {
        let mut out = Lines::with_capacity(self.lines(), self.live);
        for k in 0..self.lines() {
            out.add_line(self.iter(k));
        }
        out
    }

    /// Removes the gaps when they, not the entries, take most of the arena.
    pub fn tidy(&mut self) {
        if self.idx.len() > 4 * (self.live + self.lines()) {
            *self = self.compact();
        }
    }

    #[cfg(test)]
    pub fn arena(&self) -> usize {
        self.idx.len()
    }

    /// The transpose, with `n` lines; the indices must be below `n`.
    pub fn transpose(&self, n: usize, t: &mut Ticker) -> Result<Self, Error> {
        let mut counts = vec![0u32; n];
        for k in 0..self.lines() {
            t.tick(self.len(k) + 1)?;
            for &i in self.idx(k) {
                counts[i as usize] += 1;
            }
        }
        let mut out = Lines::with_counts(&counts);
        for k in 0..self.lines() {
            t.tick(self.len(k) + 1)?;
            for (i, v) in self.iter(k) {
                let i = i as usize;
                let at = out.start[i] + out.len[i] as usize;
                out.idx[at] = k as u32;
                out.val[at] = v;
                out.len[i] += 1;
            }
        }
        out.live = self.live;
        Ok(out)
    }
}
