//! Problem families shared by the tests and the timing example.
#![allow(dead_code)]

use std::collections::BTreeSet;

pub struct Family {
    pub primary: u32,
    pub secondary: u32,
    pub options: Vec<Vec<u32>>,
}

/// The N queens of Knuth's paper: ranks and files are primary, in organ pipe
/// order; diagonals are secondary. `files` false: files are secondary too.
pub fn queens(n: u32, files: bool) -> Family {
    // R(n/2) F(n/2) R(n/2 - 1) F(n/2 - 1) R(n/2 + 1) ...
    let mut order = vec![];
    for d in 0..=n {
        for x in [(n / 2).checked_sub(d), (d > 0).then_some(n / 2 + d)].into_iter().flatten() {
            if x < n {
                order.push(x);
            }
        }
    }
    let place = |x: u32| order.iter().position(|&y| y == x).unwrap() as u32;
    let mut options = vec![];
    for i in 0..n {
        for j in 0..n {
            let (r, f) = if files { (2 * place(i), 2 * place(j) + 1) } else { (place(i), n + j) };
            options.push(vec![r, f, 2 * n + i + j, 4 * n - 1 + n - 1 - i + j]);
        }
    }
    let primary = if files { 2 * n } else { n };
    Family { primary, secondary: (6 * n).saturating_sub(2) - primary.min(6 * n), options }
}

/// Dominoes on an a x b board, each placement given `copies` times.
pub fn dominoes(a: u32, b: u32, copies: u32) -> Family {
    let mut options = vec![];
    for i in 0..a {
        for j in 0..b {
            let c = i * b + j;
            for d in [(j + 1 < b).then_some(c + 1), (i + 1 < a).then_some(c + b)].into_iter().flatten() {
                (0..copies).for_each(|_| options.push(vec![c, d]));
            }
        }
    }
    Family { primary: a * b, secondary: 0, options }
}

/// Latin squares of order n: cell, row and symbol, column and symbol.
pub fn latin(n: u32) -> Family {
    let mut options = vec![];
    for r in 0..n {
        for c in 0..n {
            for s in 0..n {
                options.push(vec![r * n + c, n * n + r * n + s, 2 * n * n + c * n + s]);
            }
        }
    }
    Family { primary: 3 * n * n, secondary: 0, options }
}

/// All nonempty subsets of n items: the solutions are the set partitions.
pub fn partitions(n: u32) -> Family {
    let options = (1u32..1 << n).map(|m| (0..n).filter(|i| m >> i & 1 == 1).collect()).collect();
    Family { primary: n, secondary: 0, options }
}

type Shape = Vec<(i32, i32)>;

fn normal(mut s: Shape) -> Shape {
    let (a, b) = (s.iter().map(|p| p.0).min().unwrap(), s.iter().map(|p| p.1).min().unwrap());
    s.iter_mut().for_each(|p| *p = (p.0 - a, p.1 - b));
    s.sort();
    s
}

fn turns(s: &Shape) -> BTreeSet<Shape> {
    let mut all = BTreeSet::new();
    let mut t = s.clone();
    for k in 0..8 {
        t = t.iter().map(|&(x, y)| (y, -x)).collect();
        all.insert(normal(t.clone()));
        if k == 3 {
            t = t.iter().map(|&(x, y)| (x, -y)).collect();
        }
    }
    all
}

/// The twelve pentominoes on a board: first the cells by rank and file, then
/// the pieces F I L P N T U V W X Y Z.
pub fn pentominoes(rows: i32, cols: i32, hole: &[(i32, i32)], keep: impl Fn(char, &[(i32, i32)]) -> bool) -> Family {
    let pieces: [(char, [&str; 3]); 12] = [
        ('F', [".##", "##.", ".#."]),
        ('I', ["#####", "", ""]),
        ('L', ["####", "#", ""]),
        ('P', ["##", "##", "#"]),
        ('N', ["##", ".###", ""]),
        ('T', ["###", ".#.", ".#."]),
        ('U', ["#.#", "###", ""]),
        ('V', ["#", "#", "###"]),
        ('W', ["#", "##", ".##"]),
        ('X', [".#.", "###", ".#."]),
        ('Y', ["####", ".#", ""]),
        ('Z', ["##", ".#", ".##"]),
    ];
    let cells: Vec<(i32, i32)> = (0..rows).flat_map(|i| (0..cols).map(move |j| (i, j))).filter(|c| !hole.contains(c)).collect();
    let mut options = vec![];
    for (k, (name, picture)) in pieces.iter().enumerate() {
        let shape: Shape = (0..).zip(picture).flat_map(|(i, l)| (0..).zip(l.chars()).filter(|c| c.1 == '#').map(move |c| (i, c.0))).collect();
        assert_eq!(shape.len(), 5);
        for t in turns(&shape) {
            for (i, j) in (0..rows).flat_map(|i| (0..cols).map(move |j| (i, j))) {
                let at: Shape = t.iter().map(|p| (p.0 + i, p.1 + j)).collect();
                let places: Option<Vec<u32>> = at.iter().map(|p| cells.iter().position(|c| c == p).map(|x| x as u32)).collect();
                if let Some(places) = places.filter(|_| keep(*name, &at)) {
                    options.push([places, vec![(cells.len() + k) as u32]].concat());
                }
            }
        }
    }
    Family { primary: 12 + cells.len() as u32, secondary: 0, options }
}

pub const CENTRE: [(i32, i32); 4] = [(3, 3), (3, 4), (4, 3), (4, 4)];

/// Which of its two mirror forms a P has: the turn from the odd cell, by its
/// neighbour in the 2 x 2 block, to that one's other neighbour.
pub fn p_side(cells: &[(i32, i32)]) -> bool {
    let near = |a: (i32, i32)| cells.iter().copied().filter(move |b| (a.0 - b.0).abs() + (a.1 - b.1).abs() == 1);
    let odd = cells.iter().copied().find(|&c| near(c).count() == 1).unwrap();
    let a = near(odd).next().unwrap();
    // of a's three neighbours, the one that is neither odd nor opposite to it
    let b = near(a).find(|b| (b.0 - a.0) * (odd.0 - a.0) + (b.1 - a.1) * (odd.1 - a.1) == 0).unwrap();
    (odd.0 - a.0) * (b.1 - a.1) - (odd.1 - a.1) * (b.0 - a.0) > 0
}

/// The centre of the X, from its cells in order.
pub fn x_at(cells: &[(i32, i32)]) -> (i32, i32) {
    let mut c = cells.to_vec();
    c.sort();
    c[2]
}
