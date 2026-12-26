//! Independent checks for difflib-style output, written from the definitions in SPEC.md. No code is shared with `src/`.
//! Blocks are `(i, j, size)`; opcodes are `(tag, i1, i2, j1, j2)` with tag one of `r d i e`.

use std::collections::{BTreeMap, BTreeSet};

pub type Block = (usize, usize, usize);
pub type Op = (char, usize, usize, usize, usize);

/// Equal ranges, increasing, never adjacent, closed by the sentinel.
pub fn verify_blocks(a: &[u32], b: &[u32], blocks: &[Block]) -> Result<(), String> {
    match blocks.last() {
        Some(&l) if l == (a.len(), b.len(), 0) => {}
        _ => return Err("missing sentinel".into()),
    }
    let mut before: Option<Block> = None;
    for &(i, j, k) in &blocks[..blocks.len() - 1] {
        if k == 0 {
            return Err("empty block".into());
        }
        if i.checked_add(k).map_or(true, |e| e > a.len()) || j.checked_add(k).map_or(true, |e| e > b.len()) {
            return Err("block out of range".into());
        }
        if a[i..i + k] != b[j..j + k] {
            return Err("ranges differ".into());
        }
        if let Some((x, y, z)) = before {
            if x + z > i || y + z > j {
                return Err("overlap or wrong order".into());
            }
            if x + z == i && y + z == j {
                return Err("adjacent blocks not merged".into());
            }
        }
        before = Some((i, j, k));
    }
    Ok(())
}

/// The opcodes tile both sequences, have the right tags, and rebuild `b` from `a`.
pub fn verify_opcodes(a: &[u32], b: &[u32], ops: &[Op]) -> Result<(), String> {
    let (mut i, mut j) = (0, 0);
    let mut rebuilt = Vec::new();
    let mut last = ' ';
    for &(tag, i1, i2, j1, j2) in ops {
        if (i1, j1) != (i, j) || i2 < i1 || j2 < j1 || i2 > a.len() || j2 > b.len() {
            return Err("opcodes don't tile".into());
        }
        let fits = match tag {
            'r' => i2 > i1 && j2 > j1,
            'd' => i2 > i1 && j2 == j1,
            'i' => i2 == i1 && j2 > j1,
            'e' => i2 > i1 && a[i1..i2] == b[j1..j2],
            _ => false,
        };
        if !fits {
            return Err(format!("wrong tag {tag}"));
        }
        if (tag == 'e') == (last == 'e') && last != ' ' {
            return Err("neighbours should be one opcode".into());
        }
        last = tag;
        rebuilt.extend_from_slice(if tag == 'e' { &a[i1..i2] } else { &b[j1..j2] });
        i = i2;
        j = j2;
    }
    if i != a.len() || j != b.len() || rebuilt != b {
        return Err("opcodes don't cover the sequences".into());
    }
    Ok(())
}

/// The sets of junk and popular symbols of `b`, by counting.
pub fn kinds(b: &[u32], junk: &[u32], autojunk: bool) -> (BTreeSet<u32>, BTreeSet<u32>) {
    let mut count = BTreeMap::new();
    for &x in b {
        *count.entry(x).or_insert(0usize) += 1;
    }
    let junk: BTreeSet<u32> = junk.iter().copied().filter(|x| count.contains_key(x)).collect();
    let popular = count
        .iter()
        .filter(|(x, &c)| autojunk && b.len() >= 200 && !junk.contains(x) && c > b.len() / 100 + 1)
        .map(|(&x, _)| x)
        .collect();
    (junk, popular)
}

/// The longest match by trying every pair of start positions (cubic), then the extension rules.
pub fn longest_by_definition(
    a: &[u32],
    b: &[u32],
    junk: &BTreeSet<u32>,
    popular: &BTreeSet<u32>,
    r: [usize; 4],
) -> Block {
    let [alo, ahi, blo, bhi] = r;
    let mut best = (alo, blo, 0);
    for i in alo..ahi {
        for j in blo..bhi {
            let mut k = 0;
            while i + k < ahi && j + k < bhi && a[i + k] == b[j + k] && !junk.contains(&a[i + k]) && !popular.contains(&a[i + k]) {
                k += 1;
            }
            if k > best.2 {
                best = (i, j, k);
            }
        }
    }
    let (mut i, mut j, mut k) = best;
    if ahi <= alo || bhi <= blo {
        return best;
    }
    for phase in [false, true] {
        while i > alo && j > blo && a[i - 1] == b[j - 1] && junk.contains(&b[j - 1]) == phase {
            (i, j, k) = (i - 1, j - 1, k + 1);
        }
        while i + k < ahi && j + k < bhi && a[i + k] == b[j + k] && junk.contains(&b[j + k]) == phase {
            k += 1;
        }
    }
    (i, j, k)
}

/// All matching blocks from the definition, recursively. For small inputs.
pub fn blocks_by_definition(a: &[u32], b: &[u32], junk: &[u32], autojunk: bool) -> Vec<Block> {
    fn go(a: &[u32], b: &[u32], s: (&BTreeSet<u32>, &BTreeSet<u32>), r: [usize; 4], out: &mut Vec<Block>) {
        let [alo, ahi, blo, bhi] = r;
        if alo >= ahi || blo >= bhi {
            return;
        }
        let (i, j, k) = longest_by_definition(a, b, s.0, s.1, r);
        if k == 0 {
            return;
        }
        go(a, b, s, [alo, i, blo, j], out);
        match out.last_mut() {
            Some(p) if p.0 + p.2 == i && p.1 + p.2 == j => p.2 += k,
            _ => out.push((i, j, k)),
        }
        go(a, b, s, [i + k, ahi, j + k, bhi], out);
    }
    let (junk, popular) = kinds(b, junk, autojunk);
    let mut out = Vec::new();
    go(a, b, (&junk, &popular), [0, a.len(), 0, b.len()], &mut out);
    out.push((a.len(), b.len(), 0));
    out
}

/// The longest common block (no junk, no popular symbols) with a suffix automaton of `b`:
/// largest size, then smallest `i`, then smallest `j`. Near linear, for large inputs.
pub fn longest_by_automaton(a: &[u32], b: &[u32]) -> Block {
    struct State {
        next: BTreeMap<u32, usize>,
        link: usize,
        len: usize,
        first_end: usize,
    }
    const ROOT: usize = 0;
    let mut st = vec![State { next: BTreeMap::new(), link: usize::MAX, len: 0, first_end: 0 }];
    let mut last = ROOT;
    for (pos, &c) in b.iter().enumerate() {
        let cur = st.len();
        st.push(State { next: BTreeMap::new(), link: ROOT, len: st[last].len + 1, first_end: pos + 1 });
        let mut p = last;
        while p != usize::MAX && !st[p].next.contains_key(&c) {
            st[p].next.insert(c, cur);
            p = st[p].link;
        }
        if p != usize::MAX {
            let q = st[p].next[&c];
            if st[q].len == st[p].len + 1 {
                st[cur].link = q;
            } else {
                let clone = st.len();
                let copy = State {
                    next: st[q].next.clone(),
                    link: st[q].link,
                    len: st[p].len + 1,
                    first_end: st[q].first_end,
                };
                st.push(copy);
                while p != usize::MAX && st[p].next.get(&c) == Some(&q) {
                    st[p].next.insert(c, clone);
                    p = st[p].link;
                }
                st[q].link = clone;
                st[cur].link = clone;
            }
        }
        last = cur;
    }
    let (mut v, mut len) = (ROOT, 0);
    let mut best = (0, 0, 0);
    for (i, c) in a.iter().enumerate() {
        while v != ROOT && !st[v].next.contains_key(c) {
            v = st[v].link;
            len = st[v].len;
        }
        if let Some(&w) = st[v].next.get(c) {
            v = w;
            len += 1;
        }
        if len > best.2 {
            best = (i + 1 - len, st[v].first_end - len, len);
        }
    }
    best
}
