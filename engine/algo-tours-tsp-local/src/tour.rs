//! A cyclic tour as an array with positions. Moves are given by cities, not by direction: a
//! reversal may turn the other side round instead, which is the same tour.

pub struct Tour {
    order: Vec<u32>,
    pos: Vec<u32>,
    /// Array elements touched, for the cancel polling.
    pub steps: usize,
}

impl Tour {
    pub fn new(order: Vec<u32>) -> Tour {
        let mut pos = vec![0; order.len()];
        for (i, &c) in order.iter().enumerate() {
            pos[c as usize] = i as u32;
        }
        Tour { order, pos, steps: 0 }
    }
    pub fn into_order(self) -> Vec<u32> {
        self.order
    }
    pub fn order(&self) -> &[u32] {
        &self.order
    }
    pub fn len(&self) -> usize {
        self.order.len()
    }
    #[inline]
    pub fn at(&self, i: usize) -> u32 {
        let n = self.order.len();
        self.order[if i >= n { i % n } else { i }]
    }
    #[inline]
    pub fn succ(&self, c: u32) -> u32 {
        let i = self.pos[c as usize] as usize + 1;
        self.order[if i == self.order.len() { 0 } else { i }]
    }
    #[inline]
    pub fn pred(&self, c: u32) -> u32 {
        let i = self.pos[c as usize] as usize;
        self.order[if i == 0 { self.order.len() - 1 } else { i - 1 }]
    }
    /// The neighbour after c, or before it.
    #[inline]
    pub fn step(&self, c: u32, forward: bool) -> u32 {
        if forward {
            self.succ(c)
        } else {
            self.pred(c)
        }
    }
    /// Number of steps from a to b in the given direction.
    #[inline]
    pub fn offset(&self, a: u32, b: u32, forward: bool) -> usize {
        let (a, b) = if forward { (a, b) } else { (b, a) };
        let (i, j) = (self.pos[a as usize] as usize, self.pos[b as usize] as usize);
        if j >= i {
            j - i
        } else {
            j + self.order.len() - i
        }
    }

    /// Reverses the stretch from a forward to b, or equivalently the rest.
    fn reverse(&mut self, a: u32, b: u32) {
        let n = self.order.len();
        let mut len = self.offset(a, b, true) + 1;
        let (mut i, mut j) = (self.pos[a as usize] as usize, self.pos[b as usize] as usize);
        if 2 * len > n {
            (i, j) = (if j + 1 == n { 0 } else { j + 1 }, if i == 0 { n - 1 } else { i - 1 });
            len = n - len;
        }
        self.steps += len;
        for _ in 0..len / 2 {
            let (x, y) = (self.order[i], self.order[j]);
            self.order[i] = y;
            self.order[j] = x;
            self.pos[y as usize] = i as u32;
            self.pos[x as usize] = j as u32;
            i = if i + 1 == n { 0 } else { i + 1 };
            j = if j == 0 { n - 1 } else { j - 1 };
        }
    }

    /// Replaces the edges (a,b), (c,d) by (a,c), (b,d). In one of the two directions a is
    /// followed by b, and then c must be followed by d.
    pub fn two_opt(&mut self, [a, b, c, d]: [u32; 4]) {
        if self.succ(a) == b {
            debug_assert!(self.succ(c) == d);
            self.reverse(b, c);
        } else {
            debug_assert!(self.succ(b) == a && self.succ(d) == c);
            self.reverse(a, d);
        }
    }
}
