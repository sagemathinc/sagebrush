//! Longest common block by a suffix array.
//!
//! SA-IS: Nong, Zhang, Chan, IEEE Trans. Computers 60(10), 2011, Section 3 (algorithms A3.3 and A3.4).
//! LCP: Kasai, Lee, Arimura, Arikawa, Park, CPM 2001, Section 3.2 (GetHeight).

use crate::{Error, Ticker};

const EMPTY: u32 = u32::MAX;

fn is_lms(stype: &[bool], i: usize) -> bool {
    i > 0 && stype[i] && !stype[i - 1]
}

fn bucket_heads(count: &[u32], out: &mut Vec<u32>) {
    out.clear();
    let mut sum = 0;
    for &c in count {
        out.push(sum);
        sum += c;
    }
}

fn bucket_ends(count: &[u32], out: &mut Vec<u32>) {
    out.clear();
    let mut sum = 0;
    for &c in count {
        sum += c;
        out.push(sum);
    }
}

/// Steps 2 and 3 of A3.3: from the placed LMS suffixes, induce the L-type and then the S-type ones.
fn induce(s: &[u32], stype: &[bool], count: &[u32], sa: &mut [u32], tick: &mut Ticker) -> Result<(), Error> {
    let mut bucket = Vec::with_capacity(count.len());
    bucket_heads(count, &mut bucket);
    for i in 0..sa.len() {
        tick.step(1)?;
        let p = sa[i];
        if p != EMPTY && p > 0 && !stype[p as usize - 1] {
            let c = s[p as usize - 1] as usize;
            sa[bucket[c] as usize] = p - 1;
            bucket[c] += 1;
        }
    }
    bucket_ends(count, &mut bucket);
    for i in (0..sa.len()).rev() {
        tick.step(1)?;
        let p = sa[i];
        if p != EMPTY && p > 0 && stype[p as usize - 1] {
            let c = s[p as usize - 1] as usize;
            bucket[c] -= 1;
            sa[bucket[c] as usize] = p - 1;
        }
    }
    Ok(())
}

/// Definition 3.3: equal in length, symbols and types.
fn same_lms_substring(s: &[u32], stype: &[bool], p: usize, q: usize) -> bool {
    let mut d = 0;
    loop {
        if p + d >= s.len() || q + d >= s.len() || s[p + d] != s[q + d] || stype[p + d] != stype[q + d] {
            return false;
        }
        if d > 0 {
            let (x, y) = (is_lms(stype, p + d), is_lms(stype, q + d));
            if x || y {
                return x && y;
            }
        }
        d += 1;
    }
}

/// Suffix array of `s`, whose last symbol is 0 and occurs nowhere else; all symbols are below `k`.
pub(crate) fn suffix_array(s: &[u32], k: usize, tick: &mut Ticker) -> Result<Vec<u32>, Error> {
    let n = s.len();
    if n <= 1 {
        return Ok(vec![0; n]);
    }
    let mut stype = vec![false; n];
    stype[n - 1] = true;
    for i in (0..n - 1).rev() {
        stype[i] = s[i] < s[i + 1] || (s[i] == s[i + 1] && stype[i + 1]);
    }
    let mut count = vec![0u32; k];
    for &c in s {
        count[c as usize] += 1;
    }
    tick.step(n as u64)?;

    // A3.4: LMS suffixes in any order inside their buckets, then induce: this sorts the LMS substrings.
    let mut bucket = Vec::with_capacity(k);
    bucket_ends(&count, &mut bucket);
    let mut sa = vec![EMPTY; n];
    let mut lms = Vec::new();
    for i in 1..n {
        if is_lms(&stype, i) {
            lms.push(i as u32);
            let c = s[i] as usize;
            bucket[c] -= 1;
            sa[bucket[c] as usize] = i as u32;
        }
    }
    induce(s, &stype, &count, &mut sa, tick)?;

    // Name them. Two LMS positions are at least 2 apart, so p/2 is a free slot.
    let mut name_at = vec![EMPTY; n / 2 + 1];
    let mut names = 0u32;
    let mut last: Option<usize> = None;
    for &p in &sa {
        let p = p as usize;
        if p >= n || !is_lms(&stype, p) {
            continue;
        }
        if let Some(q) = last {
            if !same_lms_substring(s, &stype, q, p) {
                names += 1;
            }
        }
        name_at[p / 2] = names;
        last = Some(p);
    }
    let names = names as usize + 1;
    let reduced: Vec<u32> = lms.iter().map(|&p| name_at[p as usize / 2]).collect();
    drop(name_at);
    tick.step(n as u64)?;
    let order = if names < reduced.len() {
        suffix_array(&reduced, names, tick)?
    } else {
        let mut order = vec![0u32; reduced.len()];
        for (i, &c) in reduced.iter().enumerate() {
            order[c as usize] = i as u32;
        }
        order
    };

    // A3.3.
    sa.fill(EMPTY);
    bucket_ends(&count, &mut bucket);
    for &r in order.iter().rev() {
        let p = lms[r as usize];
        let c = s[p as usize] as usize;
        bucket[c] -= 1;
        sa[bucket[c] as usize] = p;
    }
    induce(s, &stype, &count, &mut sa, tick)?;
    Ok(sa)
}

/// Longest common block of `text[..split]` and `text[split..]` without symbols 0 and 1:
/// `(i, j, len)` as positions in the text, largest `len`, then smallest `i`, then smallest `j`.
/// `text` ends with its only 0, and `text[split - 1]` is 1.
pub(crate) fn longest_common(
    text: &[u32],
    split: usize,
    symbols: usize,
    tick: &mut Ticker,
) -> Result<Option<(usize, usize, usize)>, Error> {
    let n = text.len();
    let sa = suffix_array(text, symbols, tick)?;
    let mut rank = vec![0u32; n];
    for (r, &p) in sa.iter().enumerate() {
        rank[p as usize] = r as u32;
    }
    // lcp[r]: common prefix of the suffixes of rank r - 1 and r, cut at the first separator.
    let mut lcp = vec![0u32; n];
    let mut h = 0usize;
    let mut best = 0u32;
    for i in 0..n {
        let r = rank[i] as usize;
        if r == 0 {
            h = 0;
            continue;
        }
        let q = sa[r - 1] as usize;
        let from = h;
        while i + h < n && q + h < n && text[i + h] > 1 && text[i + h] == text[q + h] {
            h += 1;
        }
        tick.step((h - from) as u64 + 1)?;
        lcp[r] = h as u32;
        if (i < split) != (q < split) {
            best = best.max(h as u32);
        }
        h = h.saturating_sub(1);
    }
    drop(rank);
    if best == 0 {
        return Ok(None);
    }
    let mut found: Option<(usize, usize)> = None;
    let (mut lo_a, mut lo_b) = (usize::MAX, usize::MAX);
    for r in 0..=n {
        if r == n || lcp[r] < best {
            if lo_a != usize::MAX && lo_b != usize::MAX && found.map_or(true, |(i, _)| lo_a < i) {
                found = Some((lo_a, lo_b));
            }
            lo_a = usize::MAX;
            lo_b = usize::MAX;
        }
        if r < n {
            let p = sa[r] as usize;
            if p < split {
                lo_a = lo_a.min(p);
            } else {
                lo_b = lo_b.min(p);
            }
        }
    }
    tick.step(n as u64)?;
    Ok(found.map(|(i, j)| (i, j, best as usize)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suffix_arrays_of_all_short_texts() {
        let mut never = || false;
        let mut tick = Ticker::new(&mut never);
        for k in 1..=4u32 {
            for n in 0..=(if k == 4 { 6 } else { 8 }) {
                for code in 0..(k as u64).pow(n) {
                    let mut s: Vec<u32> = (0..n).map(|t| (code / (k as u64).pow(t) % k as u64) as u32 + 1).collect();
                    s.push(0);
                    let mut want: Vec<u32> = (0..s.len() as u32).collect();
                    want.sort_by(|&x, &y| s[x as usize..].cmp(&s[y as usize..]));
                    assert_eq!(suffix_array(&s, k as usize + 1, &mut tick).unwrap(), want, "{s:?}");
                }
            }
        }
    }
}
