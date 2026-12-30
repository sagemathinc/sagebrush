#![allow(dead_code)]
//! Random tasks, handed both to the kernel and to check/.
use fill::*;
use fill_check as chk;

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ z >> 30).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ z >> 27).wrapping_mul(0x94d049bb133111eb);
        z ^ z >> 31
    }
    pub fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    pub fn pick<T: Copy>(&mut self, v: &[T]) -> T {
        v[self.below(v.len() as u64) as usize]
    }
}

#[derive(Clone, Debug)]
pub struct Case {
    pub missing: Vec<bool>,
    pub axis: chk::Axis,
    pub codes: Option<Vec<i64>>,
    pub count: usize,
    pub rules: Rules,
}

pub fn end(e: End) -> chk::Beyond {
    match e {
        End::Leave => chk::Beyond::Leave,
        End::Hold => chk::Beyond::Hold,
        End::Extrapolate => chk::Beyond::Extrapolate,
    }
}

impl Case {
    pub fn index(&self) -> Index<'_> {
        match &self.axis {
            chk::Axis::Position => Index::Position,
            chk::Axis::Int(v) => Index::Int(v),
            chk::Axis::Float(v) => Index::Float(v),
        }
    }
    pub fn groups(&self) -> Option<Groups<'_>> {
        self.codes.as_ref().map(|codes| Groups { codes, count: self.count })
    }
    pub fn task(&self) -> chk::Task {
        let r = &self.rules;
        chk::Task {
            missing: self.missing.clone(),
            axis: self.axis.clone(),
            group: self.codes.clone().unwrap_or(vec![0; self.missing.len()]),
            limit: r.limit,
            forward: r.direction != Direction::Backward,
            backward: r.direction != Direction::Forward,
            inside: r.area != Some(Area::Outside),
            outside: r.area != Some(Area::Inside),
            gap: match r.max_gap {
                None => chk::Gap::None,
                Some(MaxGap::Rows(k)) => chk::Gap::Rows(k),
                Some(MaxGap::Span(k)) => chk::Gap::Span(k),
                Some(MaxGap::SpanFloat(k)) => chk::Gap::SpanFloat(k),
            },
            below: end(r.below),
            above: end(r.above),
            last_duplicate: r.duplicates == Duplicates::Last,
        }
    }
}

/// A finite double of any size, often awkward.
pub fn wild(r: &mut Rng) -> f64 {
    match r.below(8) {
        0 => r.pick(&[0.0, -0.0, f64::MAX, -f64::MAX, 5e-324, -5e-324, f64::MIN_POSITIVE, 1.0, -1.0, 1.7e308, -1.7e308]),
        1..=3 => r.below(20) as f64 - 10.0,
        4 => 1.0 + r.below(9) as f64 * f64::EPSILON,
        5 | 6 => (r.next() as i64 as f64) * 2f64.powi(r.below(80) as i32 - 90),
        _ => loop {
            let v = f64::from_bits(r.next());
            if v.is_finite() {
                break v;
            }
        },
    }
}

pub fn case(r: &mut Rng, floats: bool) -> Case {
    let n = if r.below(12) == 0 { r.below(40) } else { r.below(11) } as usize;
    let dense = r.pick(&[1, 5, 9]);
    let missing = (0..n).map(|_| r.below(10) < dense).collect();
    let codes = (r.below(3) == 0).then(|| (0..n).map(|_| r.below(4) as i64 - 1).collect::<Vec<_>>());
    let sorted = r.below(3) > 0;
    let axis = match r.below(if floats { 3 } else { 2 }) {
        0 => chk::Axis::Position,
        1 => {
            let kind = r.below(3);
            let mut v: Vec<i64> = (0..n)
                .map(|_| match kind {
                    0 => r.below(8) as i64,
                    1 => i64::MAX - r.below(12) as i64,
                    _ => r.pick(&[i64::MIN, i64::MAX, 0, r.0 as i64]) ^ r.below(16) as i64,
                })
                .collect();
            if sorted {
                v.sort();
            }
            chk::Axis::Int(v)
        }
        _ => {
            let kind = r.below(4);
            let mut v: Vec<f64> = (0..n)
                .map(|_| match kind {
                    0 => r.below(8) as f64 / 4.0,
                    1 => wild(r),
                    // infinite and overflowing distances together
                    2 => r.pick(&[f64::INFINITY, f64::NEG_INFINITY, f64::MAX, -f64::MAX, 1.7e308, -1.7e308, 1e308, -1e308, 0.0, 5e-324]),
                    _ => r.pick(&[f64::INFINITY, f64::NEG_INFINITY, 0.0, -0.0, 1.0, 2.5, 7.0]),
                })
                .collect();
            if sorted {
                v.sort_by(f64::total_cmp);
            }
            chk::Axis::Float(v)
        }
    };
    let e = [End::Leave, End::Hold, End::Extrapolate];
    let small = r.below(9);
    let max_gap = match r.below(4) {
        0 => Some(MaxGap::Rows(r.below(5))),
        1 => match &axis {
            chk::Axis::Float(v) => Some(MaxGap::SpanFloat(if small == 0 {
                r.pick(&[f64::INFINITY, f64::MAX, 1.7e308])
            } else if small < 4 && n > 1 && (v[n - 1] - v[0]).is_finite() {
                (v[n - 1] - v[0]).abs()
            } else {
                small as f64 / 4.0
            })),
            chk::Axis::Int(_) if small == 0 => Some(MaxGap::Span(u64::MAX - 5)),
            _ => Some(MaxGap::Span(small)),
        },
        _ => None,
    };
    let rules = Rules {
        limit: r.pick(&[None, None, Some(0), Some(1), Some(2), Some(3), Some(u64::MAX)]),
        direction: r.pick(&[Direction::Forward, Direction::Backward, Direction::Both]),
        area: r.pick(&[None, None, Some(Area::Inside), Some(Area::Outside)]),
        max_gap,
        below: r.pick(&e),
        above: r.pick(&e),
        duplicates: r.pick(&[Duplicates::First, Duplicates::Last]),
    };
    Case { missing, axis, codes, count: 3, rules }
}

pub fn states(s: &[State]) -> Vec<u8> {
    s.iter().map(|s| *s as u8).collect()
}
